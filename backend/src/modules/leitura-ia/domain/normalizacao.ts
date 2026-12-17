import { codigoCid, cpfValido } from '../../../shared/domain/valores/documentos';
import { soDigitos, textoOuNulo } from '../../../shared/domain/valores/texto';

/**
 * Validação e normalização do que a IA leu (mesmas regras do legado, api/src/core/ia.ts).
 * Em duas fases, para o domínio não fazer I/O:
 *  1. `chavesDeBusca`: o que precisa ser cruzado com o cadastro (CPF, CID, procedimento, unidade);
 *  2. `montarSugestao`: com o que o caso de uso encontrou no banco, monta a sugestão para o formulário.
 * Cada campo vira {valor, confianca, valido, motivo?, id?, nome?}.
 */

/** Campo como a IA manda: `{valor, confianca}` ou o valor direto. */
interface CampoBruto {
  valor: unknown;
  confianca?: unknown;
}

export interface CampoSugerido {
  valor: string | null;
  /** 0 a 1; fora disso ou ausente, null. */
  confianca: number | null;
  valido: boolean;
  motivo?: string;
  /** Quando casou com o cadastro (procedimento, unidade). */
  id?: number;
  /** Nome oficial (CID). */
  nome?: string;
}

export interface Encontrado<Id> {
  id: Id;
  nome: string;
}

export type Sugestao = Record<string, CampoSugerido | Encontrado<string>>;

export interface ChavesDeBusca {
  /** CPF com DV válido (só então se procura o paciente por ele). */
  cpf: string | null;
  /** CNS com 15 dígitos: sem CPF válido, o paciente é procurado por ele (CPF OU CNS, Regulação 16/12/2026). */
  cns: string | null;
  cid: string | null;
  /** Código SIGTAP com 10 dígitos. */
  codigoSigtap: string | null;
  procedimentoNome: string | null;
  /** Nome da unidade sem o prefixo UBS/PSF/ESF/USF/UPA/CS. */
  unidadeNome: string | null;
}

export interface EncontradosNoCadastro {
  paciente: Encontrado<string> | null;
  cid: { codigo: string; nome: string } | null;
  procedimento: Encontrado<number> | null;
  unidade: Encontrado<number> | null;
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const campo = (c: unknown): CampoBruto => (ehObjeto(c) && 'valor' in c ? (c as unknown as CampoBruto) : { valor: c ?? null });
const confianca = (c: CampoBruto): number | null =>
  typeof c.confianca === 'number' && c.confianca >= 0 && c.confianca <= 1 ? c.confianca : null;
/** Texto livre: só tipos simples (um objeto lido pela IA não vira "[object Object]"). */
const texto = (v: unknown): string | null =>
  typeof v === 'string' || typeof v === 'number' ? textoOuNulo(v) : null;
const digitos = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? soDigitos(v) : '');

const PREFIXO_DE_UNIDADE = /^(UBS|PSF|ESF|USF|UPA|CS)\s+/i;

/** Aceita AAAA-MM-DD, DD/MM/AAAA, DD-MM-AAAA (também com ponto) e DD/MM/AA (> 30 = 19xx). Data inexistente: null. */
export function lerData(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let iso = m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  if (!iso && (m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    const ano = m[3].length === 2 ? (Number(m[3]) > 30 ? `19${m[3]}` : `20${m[3]}`) : m[3];
    iso = `${ano}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

export function chavesDeBusca(bruto: Record<string, unknown>): ChavesDeBusca {
  const cpf = digitos(campo(bruto.cpf).valor);
  const cns = digitos(campo(bruto.cns).valor);
  const cid = codigoCid(texto(campo(bruto.cid).valor));
  const cod = digitos(campo(bruto.codigoSigtap).valor);
  const unidade = texto(campo(bruto.unidadeSolicitante).valor);
  return {
    cpf: cpf.length === 11 && cpfValido(cpf) ? cpf : null,
    cns: cns.length === 15 ? cns : null,
    cid: cid || null,
    codigoSigtap: cod.length === 10 ? cod : null,
    procedimentoNome: texto(campo(bruto.procedimento).valor),
    unidadeNome: unidade ? unidade.replace(PREFIXO_DE_UNIDADE, '') || null : null,
  };
}

/** Monta a sugestão. `hoje` (AAAA-MM-DD, America/Sao_Paulo) barra datas futuras. */
export function montarSugestao(bruto: Record<string, unknown>, hoje: string, achados: EncontradosNoCadastro): Sugestao {
  const s: Sugestao = {};
  const por = (k: string, c: CampoBruto, valor: string | null, valido: boolean, extra: Partial<CampoSugerido> = {}) => {
    s[k] = { valor, confianca: confianca(c), valido: valor !== null && valido, ...extra };
  };

  for (const k of ['pacienteNome', 'nomeMae', 'medico', 'crm', 'observacoes']) {
    const c = campo(bruto[k]);
    const t = texto(c.valor);
    por(k, c, t ? t.replace(/\s+/g, ' ') : null, !!t);
  }
  {
    const c = campo(bruto.telefone);
    const d = digitos(c.valor);
    por('telefone', c, d || null, d.length >= 10 && d.length <= 11);
  }
  {
    // CPF: confere os dígitos verificadores. CNS: 15 dígitos.
    // Paciente já cadastrado (achado pelo CPF válido ou, sem ele, pelo CNS): o front avisa e usa o cadastro.
    const c = campo(bruto.cpf);
    const d = digitos(c.valor);
    const cpfOk = d.length === 11 && cpfValido(d);
    por('cpf', c, d || null, cpfOk, cpfOk ? {} : { motivo: 'CPF inválido ou ilegível' });
    const cc = campo(bruto.cns);
    const dc = digitos(cc.valor);
    const cnsOk = dc.length === 15;
    por('cns', cc, dc || null, cnsOk, dc && !cnsOk ? { motivo: 'CNS deve ter 15 dígitos' } : {});
    if ((cpfOk || cnsOk) && achados.paciente) s.pacienteExistente = { id: achados.paciente.id, nome: achados.paciente.nome };
  }
  for (const k of ['nascimento', 'dataSolicitacao']) {
    const c = campo(bruto[k]);
    const d = lerData(c.valor);
    const lido = c.valor && typeof c.valor !== 'object' ? String(c.valor).slice(0, 40) : null;
    por(k, c, d, !!d && d <= hoje, lido && !d ? { motivo: `Data ilegível: ${lido}` } : {});
  }
  {
    // CID: existe na tabela oficial (SIGTAP).
    const c = campo(bruto.cid);
    const cod = codigoCid(texto(c.valor));
    const x = cod ? achados.cid : null;
    por('cid', c, cod || null, !!x, x ? { nome: x.nome } : cod ? { motivo: 'CID não encontrado no SIGTAP' } : {});
  }
  {
    // Procedimento: primeiro pelo código SIGTAP; senão pelo nome, no catálogo do município.
    const cc = campo(bruto.codigoSigtap);
    const cod = digitos(cc.valor);
    const cp = campo(bruto.procedimento);
    const nome = texto(cp.valor);
    const p = achados.procedimento;
    por('codigoSigtap', cc, cod || null, cod.length === 10);
    por('procedimento', cp.valor ? cp : cc, p?.nome ?? nome, !!p, p ? { id: p.id } : { motivo: 'Procedimento fora do catálogo: escolha manualmente' });
  }
  {
    // Unidade solicitante: casa pelo nome (ignora os prefixos UBS/PSF/ESF...).
    const c = campo(bruto.unidadeSolicitante);
    const nome = texto(c.valor);
    const u = achados.unidade;
    por('unidadeSolicitante', c, u?.nome ?? nome, !!u, u ? { id: u.id } : nome ? { motivo: 'Unidade não cadastrada: escolha manualmente' } : {});
  }
  return s;
}

/** Quantos campos vieram com valor (para a auditoria). */
export const camposLidos = (s: Sugestao): number =>
  Object.values(s).filter((c) => 'valor' in c && !!(c as CampoSugerido).valor).length;
