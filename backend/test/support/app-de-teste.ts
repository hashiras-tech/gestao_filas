import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { Relogio } from '../../src/shared/application/portas/relogio';
import { ContextoTransacional } from '../../src/shared/infrastructure/database/contexto-transacional';
import { Fixtures } from './fixtures';
import { RelogioFixo } from './relogio-fixo';

export interface AmbienteDeTeste {
  app: INestApplication;
  ctx: ContextoTransacional;
  relogio: RelogioFixo;
  fx: Fixtures;
  get<T>(tipo: Type<T> | (abstract new (...a: never[]) => T)): T;
  /** Roda o teste numa transação desfeita no fim: cada caso começa com o banco limpo (só os dados das migrations). */
  isolado<T>(fn: () => Promise<T>): Promise<T>;
  fechar(): Promise<void>;
}

/** Troca de adaptador para o teste (ex.: gateway externo falso). `porta` é a classe abstrata registrada no módulo. */
export interface Substituicao {
  porta: unknown;
  por: unknown;
}

/**
 * Sobe a aplicação inteira (adaptadores reais, Postgres real) com o relógio fixo.
 * Use um por arquivo de teste (beforeAll/afterAll). Serviços externos (SIGTAP SOAP etc.) devem ser substituídos.
 */
export async function criarAmbiente(substituicoes: Substituicao[] = []): Promise<AmbienteDeTeste> {
  const relogio = new RelogioFixo();
  let b = Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Relogio).useValue(relogio);
  for (const s of substituicoes) b = b.overrideProvider(s.porta).useValue(s.por);
  const mod = await b.compile();
  const app = mod.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  await app.init();
  const ctx = app.get(ContextoTransacional);
  return {
    app,
    ctx,
    relogio,
    fx: new Fixtures(ctx),
    get: (t) => app.get(t as Type<unknown>) as never,
    isolado: (fn) => ctx.executarEReverter(fn),
    fechar: () => app.close(),
  };
}
