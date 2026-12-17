import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroConflito, ErroNaoEncontrado, ErroValidacao } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid, inteiro } from '../../../../shared/domain/valores/texto';
import { PedidoDeToken } from '../../domain/token-de-integracao';
import { GeradorDeSegredo, RepositorioDeTokens, TokenGravado } from '../portas/tokens.repositorio';

/** Para o próprio usuário: precisa de `mcp.usar`. Para outro (ex.: usuário "Assistente IA"): `usuario.gerenciar`. */
function exigirGestaoDe(u: UsuarioAutenticado, dono: number) {
  if (dono === u.id) u.exigir('mcp.usar', 'usuario.gerenciar');
  else u.exigir('usuario.gerenciar');
}

const publico = (t: TokenGravado) => ({
  id: t.id, usuarioId: t.usuarioId, nome: t.nome, prefixo: t.prefixo, criadoEm: t.criadoEm, expiraEm: t.expiraEm,
  ultimoUsoEm: t.ultimoUsoEm, revogadoEm: t.revogadoEm,
  situacao: t.revogadoEm ? 'REVOGADO' : 'ATIVO',
});

@Injectable()
export class CriarTokenDeIntegracao {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly tokens: RepositorioDeTokens,
    private readonly segredos: GeradorDeSegredo,
    private readonly relogio: Relogio,
    private readonly auditoria: Auditoria,
  ) {}

  /** Devolve o token UMA vez; depois só o prefixo fica visível. */
  async executar(u: UsuarioAutenticado, e: { usuarioId?: unknown; nome?: unknown; validadeDias?: unknown }) {
    const dono = e.usuarioId === undefined || e.usuarioId === null || e.usuarioId === '' ? u.id : inteiro(e.usuarioId);
    if (!dono || dono < 1) throw new ErroValidacao('Usuário inválido');
    exigirGestaoDe(u, dono);
    const pedido = PedidoDeToken.criar(e);
    return this.uow.executar(async () => {
      const alvo = await this.tokens.usuarioAtivo(dono);
      if (!alvo) throw new ErroNaoEncontrado('Usuário não encontrado ou inativo');
      const s = this.segredos.novo();
      const t = await this.tokens.inserir({ usuarioId: dono, nome: pedido.nome, prefixo: s.prefixo, hash: s.hash, expiraEm: pedido.expiraEm(this.relogio.agora()), criadoPor: u.id });
      await this.auditoria.registrar({
        ator: u, acao: 'CRIAR', entidade: 'token_integracao', entidadeId: t.id,
        resumo: `Criou token de integração "${t.nome}" (${t.prefixo}…) para ${alvo.nome}`,
        depois: { usuarioId: dono, nome: t.nome, prefixo: t.prefixo, expiraEm: t.expiraEm },
      });
      return { ...publico(t), token: s.token };
    });
  }
}

@Injectable()
export class ListarTokensDeIntegracao {
  constructor(private readonly tokens: RepositorioDeTokens) {}

  async executar(u: UsuarioAutenticado, e: { usuarioId?: unknown }) {
    const dono = e.usuarioId === undefined || e.usuarioId === '' ? u.id : inteiro(e.usuarioId);
    if (!dono || dono < 1) throw new ErroValidacao('Usuário inválido');
    exigirGestaoDe(u, dono);
    return (await this.tokens.listar(dono)).map(publico);
  }
}

@Injectable()
export class RevogarTokenDeIntegracao {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly tokens: RepositorioDeTokens,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string) {
    if (!ehUuid(id)) throw new ErroNaoEncontrado('Token não encontrado');
    return this.uow.executar(async () => {
      const t = await this.tokens.obter(id);
      if (!t) throw new ErroNaoEncontrado('Token não encontrado');
      exigirGestaoDe(u, t.usuarioId);
      if (t.revogadoEm) throw new ErroConflito('Token já revogado');
      await this.tokens.revogar(id);
      await this.auditoria.registrar({
        ator: u, acao: 'EXCLUIR', entidade: 'token_integracao', entidadeId: id,
        resumo: `Revogou token de integração "${t.nome}" (${t.prefixo}…)`, antes: publico(t),
      });
      return { ok: true };
    });
  }
}
