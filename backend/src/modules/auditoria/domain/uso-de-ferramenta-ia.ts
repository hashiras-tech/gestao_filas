import { ErroValidacao } from '../../../shared/domain/erros';

const NOME = /^[a-z][a-z0-9_]{1,59}$/;
const ARGUMENTO = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/**
 * Registro de uso de ferramenta por um agente de IA (vindo do microsserviço MCP).
 * Só aceita NOMES (ferramenta, argumentos), nunca valores: o agente pode ter digitado CPF ou nome de paciente,
 * e a trilha de auditoria não pode virar depósito de dado pessoal. Validação estrita impede contrabandear valores.
 */
export class UsoDeFerramentaIa {
  private constructor(
    readonly ferramenta: string,
    readonly argumentos: string[],
    readonly perfil: 'SEM_PII' | 'COMPLETO',
    readonly dadosPessoais: boolean,
    readonly sucesso: boolean,
    readonly cliente: string | null,
  ) {}

  static criar(e: { ferramenta?: unknown; argumentos?: unknown; perfil?: unknown; dadosPessoais?: unknown; sucesso?: unknown; cliente?: unknown }) {
    const ferramenta = String(e.ferramenta ?? '');
    if (!NOME.test(ferramenta)) throw new ErroValidacao('Nome de ferramenta inválido');
    const args = Array.isArray(e.argumentos) ? e.argumentos : [];
    if (args.length > 30 || !args.every((a) => typeof a === 'string' && ARGUMENTO.test(a))) {
      throw new ErroValidacao('Argumentos devem ser só nomes (sem valores)');
    }
    if (e.perfil !== 'SEM_PII' && e.perfil !== 'COMPLETO') throw new ErroValidacao('Perfil inválido');
    // Cliente: só letras, dígitos e pontuação simples (user-agent resumido), sem espaço para texto livre longo.
    const cliente = String(e.cliente ?? '').replace(/[^\w.\-/ ()]/g, '').trim().slice(0, 60) || null;
    return new UsoDeFerramentaIa(ferramenta, [...new Set(args as string[])].sort(), e.perfil, e.dadosPessoais === true, e.sucesso !== false, cliente);
  }

  get resumo(): string {
    return `Ferramenta ${this.ferramenta} via MCP${this.cliente ? ` (${this.cliente})` : ''}${this.sucesso ? '' : ' — erro'}`;
  }
}
