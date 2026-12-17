import { Injectable } from '@nestjs/common';
import { z } from 'zod';

const booleano = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const Esquema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().url(),
    DATABASE_SSL: booleano.default(false),
    DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
    JWT_SECRET: z.string().min(16),
    JWT_EXPIRA_EM: z.string().default('8h'),
    MIGRATIONS_DIR: z.string().default('../db/migrations'),
    MIGRAR_NO_BOOT: booleano.default(true),
    GESTOR_SENHA: z.string().optional(),
    SIGTAP_USUARIO: z.string().optional(),
    SIGTAP_SENHA: z.string().optional(),
    CORS_ORIGENS: z.string().default('http://localhost:4200'),
    /** Swagger em /api/docs. Padrão: ligado fora de produção. */
    SWAGGER_HABILITADO: booleano.optional(),
    /** Leitura de foto pela IA (docs/ia-contrato.md). Endpoint do modo push; ausente = só modo pull. */
    IA_URL: z.string().url().optional(),
    /** Segredo compartilhado com o servidor de IA: enviado no push e exigido no pull. Sem ele, o pull fica fechado. */
    IA_TOKEN: z.string().min(16).optional(),
    /** URL pública do sistema, para montar os links da imagem e do retorno enviados à IA. */
    PUBLIC_URL: z.string().url().optional(),
  })
  .superRefine((c, ctx) => {
    if (c.NODE_ENV === 'production' && c.JWT_SECRET.length < 32) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'em produção use ao menos 32 caracteres' });
    }
  });

export type Variaveis = z.infer<typeof Esquema>;

/** Variáveis de ambiente validadas no boot (falha cedo, com mensagem clara, em vez de quebrar na 1ª requisição). */
@Injectable()
export class Configuracao {
  readonly v: Variaveis;
  constructor() {
    const r = Esquema.safeParse(process.env);
    if (!r.success) {
      const erros = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw new Error(`Configuração inválida: ${erros}`);
    }
    this.v = r.data;
  }
}
