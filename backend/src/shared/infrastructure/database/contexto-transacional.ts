import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { UnidadeDeTrabalho } from '../../application/portas/unidade-de-trabalho';
import { ConexaoBanco, Executor } from './conexao';

class Reverter extends Error {}

/**
 * Adaptador da UnidadeDeTrabalho com AsyncLocalStorage: os repositórios pedem `ctx.db` e recebem a transação
 * corrente (ou o pool, fora de transação). Casos de uso não passam `tx` de mão em mão.
 */
@Injectable()
export class ContextoTransacional extends UnidadeDeTrabalho {
  private readonly als = new AsyncLocalStorage<Executor>();

  constructor(private readonly conexao: ConexaoBanco) {
    super();
  }

  /** Executor corrente: a transação aberta neste fluxo assíncrono, ou o banco. */
  get db(): Executor {
    return this.als.getStore() ?? this.conexao.db;
  }

  get emTransacao(): boolean {
    return this.als.getStore() !== undefined;
  }

  executar<T>(fn: () => Promise<T>): Promise<T> {
    // Dentro de uma transação, `transaction` do Drizzle cria um SAVEPOINT.
    return this.db.transaction((tx) => this.als.run(tx, fn));
  }

  /** Para testes de integração: roda `fn` numa transação que é sempre desfeita no final. */
  async executarEReverter<T>(fn: () => Promise<T>): Promise<T> {
    let resultado!: T;
    try {
      await this.conexao.db.transaction(async (tx) => {
        resultado = await this.als.run(tx, fn);
        throw new Reverter();
      });
    } catch (e) {
      if (!(e instanceof Reverter)) throw e;
    }
    return resultado;
  }
}
