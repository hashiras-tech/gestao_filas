import postgres from 'postgres';
import { Fontes } from './processar';
import { Catalogo } from './resolver';

/** Horas que a tabela SIGTAP/CID fica em cache (muda uma vez por competência). */
const CACHE_MS = 6 * 3600 * 1000;

/** Fontes de referência pelo banco (role app_extrator: só as funções extrator_*). */
export function fontesDoBanco(sql: postgres.Sql): Fontes {
  let cache: { em: number; v: { sigtap: Map<string, string>; cids: Set<string> } } | null = null;
  return {
    async catalogo(cids) {
      const [r] = await sql`SELECT extrator_catalogo(${cids}::text[]) AS c`;
      return r.c as Catalogo;
    },
    async referencias() {
      if (cache && Date.now() - cache.em < CACHE_MS) return cache.v;
      const [r] = await sql`SELECT extrator_referencias() AS r`;
      const j = r.r as { sigtap: [string, string][]; cids: string[] };
      cache = { em: Date.now(), v: { sigtap: new Map(j.sigtap), cids: new Set(j.cids) } };
      return cache.v;
    },
    async compat(procs) {
      const [r] = await sql`SELECT extrator_compat(${procs}::text[]) AS c`;
      return r.c as string[];
    },
  };
}

/** Sem banco (avaliação offline): sem catálogo, só o que a leitura trouxer. */
export const fontesVazias: Fontes = {
  catalogo: async (cids) => ({ unidades: [], procedimentos: [], cids }),
  referencias: async () => ({ sigtap: new Map(), cids: new Set() }),
  compat: async () => [],
};
