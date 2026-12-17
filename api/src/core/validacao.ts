/**
 * Validações de documentos sem dependências: usadas pelas regras (api/worker) e pelo extrator de IA (extrator/).
 */

export const soDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/** CPF pelos dois dígitos verificadores. */
export function cpfValido(c: string): boolean {
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += +c[i] * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === +c[9] && dv(10) === +c[10];
}

/** CNS (Cartão Nacional de Saúde): 15 dígitos, começa com 1, 2, 7, 8 ou 9 e soma ponderada (15..1) múltipla de 11. */
export function cnsValido(c: string): boolean {
  if (!/^[12789]\d{14}$/.test(c)) return false;
  let s = 0;
  for (let i = 0; i < 15; i++) s += +c[i] * (15 - i);
  return s % 11 === 0;
}

/** Data em DD/MM/AAAA, DD-MM-AA ou AAAA-MM-DD → AAAA-MM-DD (ou null se não for uma data real). */
export function dataIso(v: unknown): string | null {
  const s = String(v ?? '').trim();
  let a: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (r) [a, m, d] = [+r[1], +r[2], +r[3]];
  else {
    // Também datas TABULADAS (caixinhas ou células): "1 | 8 | 25", "1 8 25", "1 / 8 / 25".
    r = /^(\d{1,2})(?:\s*[/.\-|]\s*|\s+)(\d{1,2})(?:\s*[/.\-|]\s*|\s+)(\d{2}|\d{4})$/.exec(s);
    if (!r) return null;
    [d, m, a] = [+r[1], +r[2], +r[3]];
    if (a < 100) a += a > (new Date().getFullYear() % 100) ? 1900 : 2000;
  }
  const dt = new Date(Date.UTC(a, m - 1, d));
  if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** Data de hoje (AAAA-MM-DD) no fuso de Brasília. `toISOString` usa UTC e vira o dia às 21h. */
export const hojeBrasil = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

/** CID-10 sem ponto, como no SIGTAP ("H25.9" → "H259"). */
export const cidCodigo = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

/** Texto sem acento, minúsculo e com espaços simples (para casar nomes de unidade/procedimento). */
export const normalizar = (v: unknown) =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
