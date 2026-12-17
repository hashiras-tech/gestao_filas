import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { UsoDeFerramentaIa } from '../../domain/uso-de-ferramenta-ia';

/**
 * O microsserviço MCP informa cada ferramenta chamada por um agente. O registro sai sempre em nome do usuário
 * do token (não dá para registrar por outra pessoa) e exige `mcp.usar`.
 */
@Injectable()
export class RegistrarUsoDeFerramentaIa {
  constructor(private readonly auditoria: Auditoria) {}

  async executar(u: UsuarioAutenticado, entrada: Record<string, unknown>): Promise<{ ok: true }> {
    u.exigir('mcp.usar');
    const uso = UsoDeFerramentaIa.criar(entrada);
    await this.auditoria.registrar({
      ator: u,
      acao: 'MCP',
      entidade: 'mcp',
      entidadeId: uso.ferramenta,
      resumo: uso.resumo,
      depois: { argumentos: uso.argumentos, perfil: uso.perfil, dadosPessoais: uso.dadosPessoais, sucesso: uso.sucesso },
    });
    return { ok: true };
  }
}
