import { INestApplication, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { ModulesContainer } from '@nestjs/core';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { z } from 'zod';
import { ROTA_PUBLICA } from './decoradores';
import { ValidacaoZod } from './validacao-zod';

type Json = Record<string, unknown>;

/** JSON Schema (OpenAPI 3) a partir do esquema zod que valida a rota: documentação e validação nunca divergem. */
function esquemaJson(s: z.ZodType): Json {
  const j = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any', target: 'openapi-3.0' }) as Json;
  delete j.$schema;
  return j;
}

const caminhoOpenApi = (...partes: string[]) =>
  ('/' + partes.flatMap((p) => p.split('/')).filter(Boolean).join('/')).replace(/:(\w+)/g, '{$1}');

/**
 * Completa o documento gerado pelo @nestjs/swagger lendo os metadados das rotas:
 * - corpo e query a partir dos `ValidacaoZod` usados em @Body/@Query;
 * - tag = módulo de origem (Guias, Fila, Catalogo...);
 * - rotas @Publica() sem cadeado; as demais exigem Bearer.
 */
function enriquecer(app: INestApplication, doc: OpenAPIObject, prefixo: string) {
  const modulos = app.get(ModulesContainer);
  for (const modulo of modulos.values()) {
    const tag = modulo.metatype.name.replace(/Module$/, '');
    for (const { metatype } of modulo.controllers.values()) {
      if (!metatype) continue;
      const base = String(Reflect.getMetadata(PATH_METADATA, metatype) ?? '');
      const proto = metatype.prototype as Record<string, unknown>;
      for (const nome of Object.getOwnPropertyNames(proto)) {
        const handler = proto[nome];
        if (nome === 'constructor' || typeof handler !== 'function') continue;
        const caminho = Reflect.getMetadata(PATH_METADATA, handler);
        if (caminho === undefined) continue;
        const verbo = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number]?.toLowerCase();
        const op = (doc.paths[caminhoOpenApi(prefixo, base, String(caminho))] as Json | undefined)?.[verbo] as Json | undefined;
        if (!op) continue;
        op.tags = [tag];
        const publica = Reflect.getMetadata(ROTA_PUBLICA, handler) || Reflect.getMetadata(ROTA_PUBLICA, metatype);
        op.security = publica ? [] : [{ bearer: [] }];

        const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, metatype, nome) ?? {}) as Record<string, { pipes?: unknown[] }>;
        for (const [chave, arg] of Object.entries(args)) {
          const zod = arg.pipes?.find((p): p is ValidacaoZod<z.ZodType> => p instanceof ValidacaoZod);
          if (!zod) continue;
          const tipo = Number(chave.split(':')[0]);
          const schema = esquemaJson(zod.esquema);
          if (tipo === RouteParamtypes.BODY && !op.requestBody) {
            op.requestBody = { required: true, content: { 'application/json': { schema } } };
          } else if (tipo === RouteParamtypes.QUERY) {
            const props = (schema.properties ?? {}) as Record<string, Json>;
            const existentes = ((op.parameters as Json[]) ?? []).filter((p) => p.in !== 'query');
            op.parameters = [...existentes, ...Object.entries(props).map(([name, s]) => ({ name, in: 'query', required: false, schema: s }))];
          }
        }
      }
    }
  }
}

/** Swagger UI em /api/docs e o JSON em /api/docs-json. Desligado em produção, salvo SWAGGER_HABILITADO=true. */
export function configurarSwagger(app: INestApplication, prefixo = 'api') {
  const cfg = new DocumentBuilder()
    .setTitle('Gestão de Fila e Regulação — API')
    .setDescription(
      'Backend hexagonal (NestJS + Drizzle). Faça POST /api/auth/login, copie o `token` e clique em **Authorize**. ' +
        'Erros seguem `{ statusCode, message }`. Permissões (RBAC) são conferidas em cada caso de uso.',
    )
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
    .build();
  const doc = SwaggerModule.createDocument(app, cfg);
  enriquecer(app, doc, prefixo);
  doc.tags = [...new Set(Object.values(doc.paths).flatMap((p) => Object.values(p as Json).flatMap((o) => ((o as Json).tags as string[]) ?? [])))]
    .sort()
    .map((name) => ({ name }));
  SwaggerModule.setup(`${prefixo}/docs`, app, doc, {
    swaggerOptions: { persistAuthorization: true, docExpansion: 'none', tagsSorter: 'alpha', operationsSorter: 'alpha' },
    customSiteTitle: 'Gestão de Fila — API',
  });
  return doc;
}
