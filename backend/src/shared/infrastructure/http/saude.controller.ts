import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { ConexaoBanco } from '../database/conexao';
import { Publica } from './decoradores';

/** Sondas do Kubernetes: liveness (processo vivo) e readiness (banco respondendo). */
@Controller('saude')
export class SaudeController {
  constructor(private readonly conexao: ConexaoBanco) {}

  @Publica()
  @Get()
  vivo() {
    return { ok: true };
  }

  @Publica()
  @Get('pronto')
  async pronto() {
    try {
      await this.conexao.db.execute(sql`SELECT 1`);
      return { ok: true };
    } catch {
      throw new ServiceUnavailableException('banco indisponível');
    }
  }
}
