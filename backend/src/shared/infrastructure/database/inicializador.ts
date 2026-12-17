import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { isAbsolute, resolve } from 'node:path';
import { Configuracao } from '../config/configuracao';
import { ConexaoBanco } from './conexao';
import { aplicarMigrations } from './migrador';

/**
 * Migra no boot quando MIGRAR_NO_BOOT=true (dev/compose). No EKS, deixar false e rodar
 * `node dist/shared/infrastructure/database/migrar.cli.js` num Job (Helm hook) antes do rollout.
 */
@Injectable()
export class InicializadorDoBanco implements OnModuleInit {
  private readonly log = new Logger('Banco');
  constructor(
    private readonly cfg: Configuracao,
    private readonly conexao: ConexaoBanco,
  ) {}

  async onModuleInit() {
    if (!this.cfg.v.MIGRAR_NO_BOOT) return;
    const dir = isAbsolute(this.cfg.v.MIGRATIONS_DIR) ? this.cfg.v.MIGRATIONS_DIR : resolve(process.cwd(), this.cfg.v.MIGRATIONS_DIR);
    const feitas = await aplicarMigrations(this.conexao.pool, dir, this.log);
    this.log.log(feitas.length ? `${feitas.length} migration(s) aplicada(s)` : 'banco em dia');
  }
}
