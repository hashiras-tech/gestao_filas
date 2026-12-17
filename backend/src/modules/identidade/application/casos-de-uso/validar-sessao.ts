import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { FotosDaCaptura } from '../../../../shared/application/portas/captura-e-leitura';
import { LeitorDeParametros } from '../../../../shared/application/portas/parametros';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { AcessoDoToken, ProvedorDeSessao } from '../../../../shared/application/portas/sessao';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoAutenticado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { exigirSid, inatividadeMinDe, MENSAGENS_DE_SESSAO, precisaRenovar, RESUMO_INATIVIDADE, situacaoDaSessao } from '../../domain/sessao';
import { LeitorDeUsuarioAutenticado, RepositorioDeSessoes, SessaoGravada } from '../portas/sessoes.repositorio';

/**
 * Confere a sessão a cada requisição (implementa a porta ProvedorDeSessao usada pela guarda global).
 * Ativa: renova `ultimo_uso` (no máximo 1 escrita por minuto). Parada além do limite: encerra de vez por
 * INATIVIDADE, derruba os QR codes do usuário e audita. Encerrada ou vencida (8 h): 401.
 */
@Injectable()
export class ValidarSessao extends ProvedorDeSessao {
  constructor(
    private readonly sessoes: RepositorioDeSessoes,
    private readonly usuarios: LeitorDeUsuarioAutenticado,
    private readonly parametros: LeitorDeParametros,
    private readonly relogio: Relogio,
    private readonly uow: UnidadeDeTrabalho,
    private readonly auditoria: Auditoria,
    private readonly fotos: FotosDaCaptura,
  ) {
    super();
  }

  async validar(acesso: AcessoDoToken, ip: string | null): Promise<UsuarioAutenticado> {
    const sid = exigirSid(acesso.sessaoId);
    const s = await this.sessoes.buscar(sid, acesso.usuarioId);
    if (!s) throw new ErroNaoAutenticado(MENSAGENS_DE_SESSAO.ENCERRADA);
    const agora = this.relogio.agora();
    // Lido a cada requisição: mudar o parâmetro vale na hora.
    const inatividadeMin = inatividadeMinDe(await this.parametros.todos());
    const situacao = situacaoDaSessao(s, agora, inatividadeMin);
    if (situacao === 'INATIVA') {
      await this.encerrarPorInatividade(s, agora, ip);
      throw new ErroNaoAutenticado(MENSAGENS_DE_SESSAO.INATIVA);
    }
    if (situacao !== 'ATIVA') throw new ErroNaoAutenticado(MENSAGENS_DE_SESSAO[situacao]);
    if (precisaRenovar(s, agora)) await this.sessoes.renovar(sid, agora);
    return this.montar(acesso.usuarioId, ip, sid, inatividadeMin);
  }

  carregar(usuarioId: number, ip: string | null): Promise<UsuarioAutenticado> {
    return this.montar(usuarioId, ip, null, null);
  }

  private async montar(usuarioId: number, ip: string | null, sid: string | null, inatividadeMin: number | null) {
    const u = await this.usuarios.ativo(usuarioId);
    if (!u) throw new ErroNaoAutenticado('Sessão inválida ou usuário desativado');
    return new UsuarioAutenticado({ ...u, ip, sid, inatividadeMin });
  }

  /** Commit antes do 401: a queda fica gravada mesmo com a requisição recusada. */
  private encerrarPorInatividade(s: SessaoGravada, agora: Date, ip: string | null) {
    return this.uow.executar(async () => {
      if (!(await this.sessoes.encerrar(s.id, 'INATIVIDADE', agora))) return;
      await this.fotos.encerrarDoUsuario(s.usuarioId);
      await this.auditoria.registrar({
        ator: { id: s.usuarioId, nome: s.usuarioNome, ip },
        acao: 'LOGOUT',
        entidade: 'sessao',
        entidadeId: s.id,
        resumo: RESUMO_INATIVIDADE,
      });
    });
  }
}
