/** Normalizações de entrada usadas por todo o domínio. Funções puras. */
export const soDigitos = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

/** Texto aparado ou null quando vazio. */
export const textoOuNulo = (v: unknown): string | null => {
  const s = String(v ?? '').trim();
  return s || null;
};

/** Inteiro ou undefined quando ausente/não numérico (trunca decimais). */
export const inteiro = (v: unknown): number | undefined =>
  v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? undefined : Math.trunc(Number(v));

/** Minúsculas, sem acentos, espaços simples (comparação de nomes). */
export const normalizar = (v: unknown): string =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ehUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Data civil válida no formato AAAA-MM-DD (rejeita 2026-02-30). */
export const ehDataIso = (v: unknown): v is string => {
  if (typeof v !== 'string' || !DATA_ISO.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
