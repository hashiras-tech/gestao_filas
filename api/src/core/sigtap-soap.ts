/**
 * Cliente do web service SOAP oficial do SIGTAP (Ministério da Saúde / DATASUS).
 * WSDL: https://servicos.saude.gov.br/sigtap/ProcedimentoService/v1?wsdl — operação `detalharProcedimento`.
 * Autenticação WS-Security UsernameToken; o DATASUS publica um usuário de acesso público (padrão abaixo).
 * Sem dependências: monta o envelope à mão e lê a resposta por expressões regulares (roda no Worker e no Node).
 */

export const SIGTAP_SOAP_URL = 'https://servicos.saude.gov.br/sigtap/ProcedimentoService/v1';
export interface CredenciaisSigtap { usuario?: string; senha?: string }

export interface ProcedimentoOficial {
  codigo: string;
  nome: string;
  grupo: { codigo: string; nome: string } | null;
  subgrupo: { codigo: string; nome: string } | null;
  forma: { codigo: string; nome: string } | null;
  competenciaInicial: string | null;
  complexidade: string | null;
  financiamento: string | null;
  instrumentos: string[];
  valorSH: number;
  valorSA: number;
  valorSP: number;
  valorAmbulatorial: number;
  valorHospitalar: number;
  valor: number;
  /** Primeiros CIDs vinculados (o serviço pagina em no máximo 20 por chamada). */
  cids: { codigo: string; nome: string }[];
}

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const desc = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Conteúdo do primeiro <prefixo:tag>…</prefixo:tag> (qualquer prefixo de namespace). */
function tag(xml: string, nome: string): string | null {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`));
  return m ? m[1] : null;
}
function todas(xml: string, nome: string): string[] {
  return [...xml.matchAll(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`, 'g'))].map((m) => m[1]);
}
const texto = (xml: string | null, nome: string) => {
  const v = xml === null ? null : tag(xml, nome);
  return v === null ? null : desc(v.replace(/<[^>]+>/g, ' ').trim());
};
const num = (v: string | null) => (v === null || v === '' ? 0 : Number(v));
const par = (xml: string | null) => (xml === null ? null : { codigo: texto(xml, 'codigo') ?? '', nome: texto(xml, 'nome') ?? '' });

const INSTRUMENTO: Record<string, string> = { '01': 'BPA', '02': 'BPA', '03': 'AIH', '04': 'AIH', '05': 'AIH', '06': 'APAC', '07': 'APAC' };

function envelope(codigo: string, c: CredenciaisSigtap) {
  return `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"
 xmlns:proc="http://servicos.saude.gov.br/sigtap/v1/procedimentoservice"
 xmlns:pro="http://servicos.saude.gov.br/schema/sigtap/procedimento/v1/procedimento"
 xmlns:det="http://servicos.saude.gov.br/wsdl/mensageria/sigtap/v1/detalheadicional"
 xmlns:pag="http://servicos.saude.gov.br/wsdl/mensageria/v1/paginacao">
<soap:Header><wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
<wsse:UsernameToken><wsse:Username>${esc(c.usuario || 'SIGTAP.PUBLICO')}</wsse:Username>
<wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText">${esc(c.senha || 'sigtap#2015public')}</wsse:Password>
</wsse:UsernameToken></wsse:Security></soap:Header>
<soap:Body><proc:requestDetalharProcedimento>
<pro:codigoProcedimento>${esc(codigo)}</pro:codigoProcedimento>
<proc:DetalhesAdicionais><det:DetalheAdicional><det:categoriaDetalheAdicional>CIDS</det:categoriaDetalheAdicional>
<det:Paginacao><pag:registroInicial>1</pag:registroInicial><pag:quantidadeRegistros>20</pag:quantidadeRegistros></det:Paginacao>
</det:DetalheAdicional></proc:DetalhesAdicionais>
</proc:requestDetalharProcedimento></soap:Body></soap:Envelope>`;
}

export class SigtapIndisponivel extends Error {}

/** Detalha um procedimento no SIGTAP oficial (competência vigente). `null` = código inexistente. */
export async function detalharProcedimentoOficial(codigo: string, cred: CredenciaisSigtap = {}): Promise<ProcedimentoOficial | null> {
  if (!/^\d{10}$/.test(codigo)) return null;
  let resp: Response;
  try {
    resp = await fetch(SIGTAP_SOAP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' },
      body: envelope(codigo, cred),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new SigtapIndisponivel(`SIGTAP fora do ar: ${(e as Error).message}`);
  }
  const xml = await resp.text();
  if (!resp.ok) {
    // Falha de negócio vem em MSFalha/Mensagem (ex.: SIGTAP_043 "Código do procedimento informado é inválido").
    const codFalha = texto(xml, 'codigo');
    const falha = texto(xml, 'descricao') ?? texto(xml, 'Reason') ?? `HTTP ${resp.status}`;
    if (codFalha === 'SIGTAP_043' || /inv[aá]lido|n[aã]o encontrad|inexistente/i.test(falha)) return null;
    throw new SigtapIndisponivel(`SIGTAP respondeu erro: ${falha.slice(0, 200)}`);
  }
  const p = tag(xml, 'Procedimento');
  if (!p) return null;
  const forma = tag(p, 'FormaOrganizacao');
  const sub = forma ? tag(forma, 'Subgrupo') : null;
  const grupo = sub ? tag(sub, 'Grupo') : null;
  const sh = num(texto(p, 'valorSH')), sa = num(texto(p, 'valorSA')), sp = num(texto(p, 'valorSP'));
  const hosp = Math.round((sh + sp) * 100) / 100;
  const instr = todas(p, 'InstrumentoRegistro').map((i) => INSTRUMENTO[texto(i, 'codigo') ?? ''] ?? null).filter((x): x is string => !!x);
  return {
    codigo: texto(p, 'codigo') ?? codigo,
    nome: texto(p, 'nome') ?? '',
    grupo: par(grupo), subgrupo: par(sub), forma: par(forma),
    competenciaInicial: texto(p, 'competenciaInicial'),
    complexidade: texto(p, 'complexidade'),
    financiamento: texto(tag(p, 'TipoFinanciamento'), 'nome'),
    instrumentos: [...new Set(instr)],
    valorSH: sh, valorSA: sa, valorSP: sp,
    valorAmbulatorial: sa, valorHospitalar: hosp, valor: sa > 0 ? sa : hosp,
    cids: todas(p, 'CIDVinculado').map((c) => ({ codigo: texto(c, 'codigo') ?? '', nome: texto(c, 'nome') ?? '' }))
      .filter((c) => c.codigo),
  };
}
