import { Injectable } from '@nestjs/common';
import { ErroServicoIndisponivel } from '../../../../shared/domain/erros';
import { Configuracao } from '../../../../shared/infrastructure/config/configuracao';
import { SigtapOficial } from '../../application/portas/sigtap-oficial';
import { ehCodigoSigtap } from '../../domain/procedimento';
import { ProcedimentoOficial } from '../../domain/procedimento-oficial';

/**
 * Cliente do web service SOAP oficial do SIGTAP (Ministério da Saúde / DATASUS).
 * WSDL: https://servicos.saude.gov.br/sigtap/ProcedimentoService/v1?wsdl — operação `detalharProcedimento`.
 * Autenticação WS-Security UsernameToken; o DATASUS publica um usuário de acesso público (padrão abaixo).
 * Sem dependências: monta o envelope à mão e lê a resposta por expressões regulares.
 */
export const SIGTAP_SOAP_URL = 'https://servicos.saude.gov.br/sigtap/ProcedimentoService/v1';
export const SIGTAP_USUARIO_PUBLICO = 'SIGTAP.PUBLICO';
export const SIGTAP_SENHA_PUBLICA = 'sigtap#2015public';
const TIMEOUT_MS = 15_000;

/** Escapa para conteúdo XML (o código e as credenciais vão dentro do envelope). */
export const escaparXml = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const desescapar = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(+n))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

const padrao = (nome: string, flags?: string) =>
  new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`, flags);

/** Conteúdo do primeiro <prefixo:tag>…</prefixo:tag> (qualquer prefixo de namespace). */
const tag = (xml: string, nome: string): string | null => xml.match(padrao(nome))?.[1] ?? null;
const todas = (xml: string, nome: string): string[] => [...xml.matchAll(padrao(nome, 'g'))].map((m) => m[1]);
const texto = (xml: string | null, nome: string): string | null => {
  const v = xml === null ? null : tag(xml, nome);
  return v === null ? null : desescapar(v.replace(/<[^>]+>/g, ' ').trim());
};
const num = (v: string | null) => (v === null || v === '' ? 0 : Number(v) || 0);
const par = (xml: string | null) => (xml === null ? null : { codigo: texto(xml, 'codigo') ?? '', nome: texto(xml, 'nome') ?? '' });

/** Código do instrumento de registro no SIGTAP -> sigla usada no sistema. */
const INSTRUMENTO: Record<string, string> = { '01': 'BPA', '02': 'BPA', '03': 'AIH', '04': 'AIH', '05': 'AIH', '06': 'APAC', '07': 'APAC' };

export function envelopeSoap(codigo: string, usuario: string, senha: string): string {
  return `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"
 xmlns:proc="http://servicos.saude.gov.br/sigtap/v1/procedimentoservice"
 xmlns:pro="http://servicos.saude.gov.br/schema/sigtap/procedimento/v1/procedimento"
 xmlns:det="http://servicos.saude.gov.br/wsdl/mensageria/sigtap/v1/detalheadicional"
 xmlns:pag="http://servicos.saude.gov.br/wsdl/mensageria/v1/paginacao">
<soap:Header><wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
<wsse:UsernameToken><wsse:Username>${escaparXml(usuario)}</wsse:Username>
<wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText">${escaparXml(senha)}</wsse:Password>
</wsse:UsernameToken></wsse:Security></soap:Header>
<soap:Body><proc:requestDetalharProcedimento>
<pro:codigoProcedimento>${escaparXml(codigo)}</pro:codigoProcedimento>
<proc:DetalhesAdicionais><det:DetalheAdicional><det:categoriaDetalheAdicional>CIDS</det:categoriaDetalheAdicional>
<det:Paginacao><pag:registroInicial>1</pag:registroInicial><pag:quantidadeRegistros>20</pag:quantidadeRegistros></det:Paginacao>
</det:DetalheAdicional></proc:DetalhesAdicionais>
</proc:requestDetalharProcedimento></soap:Body></soap:Envelope>`;
}

/** Lê o <Procedimento> da resposta de `detalharProcedimento`. `null` se não houver. */
export function lerProcedimento(xml: string, codigo: string): ProcedimentoOficial | null {
  const p = tag(xml, 'Procedimento');
  if (!p) return null;
  const forma = tag(p, 'FormaOrganizacao');
  const sub = forma ? tag(forma, 'Subgrupo') : null;
  const grupo = sub ? tag(sub, 'Grupo') : null;
  const sh = num(texto(p, 'valorSH'));
  const sa = num(texto(p, 'valorSA'));
  const sp = num(texto(p, 'valorSP'));
  const hospitalar = Math.round((sh + sp) * 100) / 100;
  const instrumentos = todas(p, 'InstrumentoRegistro')
    .map((i) => INSTRUMENTO[texto(i, 'codigo') ?? ''] ?? null)
    .filter((x): x is string => !!x);
  return {
    codigo: texto(p, 'codigo') ?? codigo,
    nome: texto(p, 'nome') ?? '',
    grupo: par(grupo),
    subgrupo: par(sub),
    forma: par(forma),
    competenciaInicial: texto(p, 'competenciaInicial'),
    complexidade: texto(p, 'complexidade'),
    financiamento: texto(tag(p, 'TipoFinanciamento'), 'nome'),
    instrumentos: [...new Set(instrumentos)],
    valorSH: sh,
    valorSA: sa,
    valorSP: sp,
    valorAmbulatorial: sa,
    valorHospitalar: hospitalar,
    valor: sa > 0 ? sa : hospitalar,
    cids: todas(p, 'CIDVinculado')
      .map((c) => ({ codigo: texto(c, 'codigo') ?? '', nome: texto(c, 'nome') ?? '' }))
      .filter((c) => c.codigo),
  };
}

/** Adaptador real da porta SigtapOficial (fetch global com timeout). */
@Injectable()
export class SigtapSoap extends SigtapOficial {
  constructor(private readonly cfg: Configuracao) {
    super();
  }

  async detalhar(codigo: string): Promise<ProcedimentoOficial | null> {
    if (!ehCodigoSigtap(codigo)) return null;
    const usuario = this.cfg.v.SIGTAP_USUARIO || SIGTAP_USUARIO_PUBLICO;
    const senha = this.cfg.v.SIGTAP_SENHA || SIGTAP_SENHA_PUBLICA;
    let status: number;
    let ok: boolean;
    let xml: string;
    try {
      const resp = await fetch(SIGTAP_SOAP_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' },
        body: envelopeSoap(codigo, usuario, senha),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      ({ status, ok } = resp);
      xml = await resp.text();
    } catch (e) {
      throw new ErroServicoIndisponivel(`SIGTAP fora do ar: ${(e as Error).message}`);
    }
    if (!ok) {
      // Falha de negócio vem em MSFalha/Mensagem (ex.: SIGTAP_043 "Código do procedimento informado é inválido").
      const codFalha = texto(xml, 'codigo');
      const falha = texto(xml, 'descricao') ?? texto(xml, 'Reason') ?? `HTTP ${status}`;
      if (codFalha === 'SIGTAP_043' || /inv[aá]lido|n[aã]o encontrad|inexistente/i.test(falha)) return null;
      throw new ErroServicoIndisponivel(`SIGTAP respondeu erro: ${falha.slice(0, 200)}`);
    }
    return lerProcedimento(xml, codigo);
  }
}
