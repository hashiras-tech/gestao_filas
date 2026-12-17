/** Geradores de documentos válidos para testes (nunca use dados reais de pacientes). */
let seq = 0;

export function cpf(): string {
  seq++;
  const base = String(100000000 + ((Date.now() + seq * 7919) % 899999999)).slice(0, 9).split('').map(Number);
  if (base.every((d) => d === base[0])) base[8] = (base[8] + 1) % 10;
  const dv = (n: number[]) => {
    const s = n.reduce((a, d, i) => a + d * (n.length + 1 - i), 0);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(base);
  const d2 = dv([...base, d1]);
  return [...base, d1, d2].join('');
}

/** CNS provisório (começa com 7) com soma ponderada múltipla de 11. */
export function cns(): string {
  for (;;) {
    seq++;
    const corpo = ('7' + String(Date.now() + seq * 104729).slice(-13)).padEnd(14, '0');
    const s = corpo.split('').reduce((a, d, i) => a + Number(d) * (15 - i), 0);
    const d = (11 - (s % 11)) % 11;
    if (d < 10) return corpo + d;
  }
}
