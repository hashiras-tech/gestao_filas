import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { Configuracao } from '../../../../shared/infrastructure/config/configuracao';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { papel, usuario } from '../../../../shared/infrastructure/database/schema';
import { HasherDeSenha } from '../../application/portas/hasher-de-senha';

/** Banco sem usuários: cria o gestor inicial com GESTOR_SENHA (obrigatória em produção, mínimo 8 caracteres). */
@Injectable()
export class GestorInicial implements OnApplicationBootstrap {
  private readonly log = new Logger('Identidade');
  constructor(
    private readonly ctx: ContextoTransacional,
    private readonly hasher: HasherDeSenha,
    private readonly cfg: Configuracao,
  ) {}

  async onApplicationBootstrap() {
    const [{ n }] = await this.ctx.db.select({ n: sql<number>`count(*)::int` }).from(usuario);
    if (n > 0) return;
    const senha = this.cfg.v.GESTOR_SENHA ?? (this.cfg.v.NODE_ENV === 'production' ? '' : 'gestor123');
    if (senha.length < 8) throw new Error('Defina GESTOR_SENHA (mínimo 8 caracteres) para criar o primeiro usuário');
    const [p] = await this.ctx.db.select({ id: papel.id }).from(papel).where(eq(papel.codigo, 'GESTOR'));
    if (!p) throw new Error('Papel GESTOR não existe (migration 004 não aplicada?)');
    await this.ctx.db.insert(usuario).values({
      login: 'gestor',
      nome: 'Gerência de Regulação',
      perfil: 'GESTOR',
      papelId: p.id,
      senhaHash: await this.hasher.gerar(senha),
    });
    this.log.warn('usuário inicial "gestor" criado');
  }
}
