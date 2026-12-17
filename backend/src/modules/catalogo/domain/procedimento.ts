/** Regras do catálogo de procedimentos do município (funções puras). */

export const TIPOS_DE_PROCEDIMENTO = ['CIRURGIA', 'CONSULTA', 'EXAME', 'OUTRO'] as const;
export type TipoDeProcedimento = (typeof TIPOS_DE_PROCEDIMENTO)[number];

/** Exames laboratoriais ficam fora do catálogo e da busca (decisão da reunião). */
export const SUBGRUPO_LABORATORIO = '0202';

export const ehTipoDeProcedimento = (v: unknown): v is TipoDeProcedimento =>
  typeof v === 'string' && (TIPOS_DE_PROCEDIMENTO as readonly string[]).includes(v);

/** Código SIGTAP: 10 dígitos, sem pontuação. */
export const ehCodigoSigtap = (v: string): boolean => /^\d{10}$/.test(v);

/** Tipo sugerido pelo grupo/subgrupo do SIGTAP: 04 cirúrgicos, 0301 consultas, 02 diagnósticos. */
export function tipoPorGrupo(codigo: string): TipoDeProcedimento {
  if (codigo.startsWith('04')) return 'CIRURGIA';
  if (codigo.startsWith('0301')) return 'CONSULTA';
  if (codigo.startsWith('02')) return 'EXAME';
  return 'OUTRO';
}

/** Tipo informado, se válido; senão o tipo pelo grupo do SIGTAP. */
export const tipoDoProcedimento = (informado: unknown, codigo: string): TipoDeProcedimento =>
  ehTipoDeProcedimento(informado) ? informado : tipoPorGrupo(codigo);
