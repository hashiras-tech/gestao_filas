import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { FotosDaCaptura } from '../../../../shared/application/portas/captura-e-leitura';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { RESUMO_SAIU } from '../../domain/sessao';
import { RepositorioDeSessoes } from '../portas/sessoes.repositorio';

/** Logout: encerra a sessão no servidor (o token deixa de valer na hora) e os QR codes de foto abertos pelo usuário. */
@Injectable()
export class Sair {
  constructor(
    private readonly sessoes: RepositorioDeSessoes,
    private readonly relogio: Relogio,
    private readonly uow: UnidadeDeTrabalho,
    private readonly auditoria: Auditoria,
    private readonly fotos: FotosDaCaptura,
  ) {}

  async executar(usuario: UsuarioAutenticado): Promise<{ ok: true }> {
    // Sem sessão (token de integração): nada a encerrar.
    if (!usuario.sid) return { ok: true };
    const sid = usuario.sid;
    await this.uow.executar(async () => {
      await this.sessoes.encerrar(sid, 'LOGOUT', this.relogio.agora());
      await this.fotos.encerrarDoUsuario(usuario.id);
      await this.auditoria.registrar({ ator: usuario, acao: 'LOGOUT', entidade: 'sessao', entidadeId: sid, resumo: RESUMO_SAIU });
    });
    return { ok: true };
  }
}
