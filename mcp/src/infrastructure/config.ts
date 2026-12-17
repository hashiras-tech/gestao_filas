import { z } from 'zod';
import { PERFIS_DO_MCP } from '../domain/politica';

const Esquema = z.object({
  PORT: z.coerce.number().int().positive().default(3200),
  /** URL da API do backend, com o prefixo /api (ex.: http://backend:3000/api no compose/EKS). */
  BACKEND_URL: z.string().url().default('http://localhost:3100/api'),
  BACKEND_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  /** SEM_PII (padrão; seguro para modelos em nuvem) ou COMPLETO (inclui dados de pacientes; só modelo local). */
  MCP_PERFIL: z.enum(PERFIS_DO_MCP).default('SEM_PII'),
});

export type Config = z.infer<typeof Esquema>;

export function lerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = Esquema.safeParse(env);
  if (!r.success) throw new Error(`Configuração inválida: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return r.data;
}
