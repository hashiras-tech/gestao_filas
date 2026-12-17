import { ErroValidacao } from '../erros';
import { soDigitos } from './texto';

/** CPF: 11 dígitos, não repetidos, dois dígitos verificadores módulo 11. */
export function cpfValido(c: string): boolean {
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

/**
 * Cartão Nacional de Saúde: 15 dígitos começando por 1, 2, 7, 8 ou 9; soma ponderada (pesos 15..1) múltipla de 11.
 * Vale para os definitivos (1/2) e provisórios (7/8/9).
 */
export function cnsValido(c: string): boolean {
  if (!/^[12789]\d{14}$/.test(c)) return false;
  let s = 0;
  for (let i = 0; i < 15; i++) s += Number(c[i]) * (15 - i);
  return s % 11 === 0;
}

export function cnpjValido(c: string): boolean {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = pesos.reduce((a, p, i) => a + p * Number(c[i]), 0) % 11;
    return s < 2 ? 0 : 11 - s;
  };
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13]);
}

/** Value object: CPF já normalizado e validado. */
export class Cpf {
  private constructor(readonly valor: string) {}
  static criar(entrada: unknown): Cpf {
    const c = soDigitos(entrada);
    if (!cpfValido(c)) throw new ErroValidacao('CPF inválido');
    return new Cpf(c);
  }
  /** CPF opcional (null quando não informado); se informado, precisa ser válido. */
  static criarOpcional(entrada: unknown): Cpf | null {
    return soDigitos(entrada) ? Cpf.criar(entrada) : null;
  }
}

/** Value object: CNS opcional (null quando não informado). */
export class Cns {
  private constructor(readonly valor: string) {}
  static criarOpcional(entrada: unknown): Cns | null {
    const c = soDigitos(entrada);
    if (!c) return null;
    if (c.length !== 15) throw new ErroValidacao('CNS deve ter 15 dígitos');
    if (!cnsValido(c)) throw new ErroValidacao('CNS inválido (dígito verificador não confere)');
    return new Cns(c);
  }
}

/** CNPJ opcional. */
export class Cnpj {
  private constructor(readonly valor: string) {}
  static criarOpcional(entrada: unknown): Cnpj | null {
    const c = soDigitos(entrada);
    if (!c) return null;
    if (!cnpjValido(c)) throw new ErroValidacao('CNPJ inválido');
    return new Cnpj(c);
  }
}

/** CID-10 como gravado no SIGTAP: sem ponto, maiúsculo, até 4 caracteres ("H25.9" -> "H259"). */
export const codigoCid = (v: unknown): string =>
  String(v ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
