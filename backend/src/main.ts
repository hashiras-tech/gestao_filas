import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { Configuracao } from './shared/infrastructure/config/configuracao';
import { configurarSwagger } from './shared/infrastructure/http/swagger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  const cfg = app.get(Configuracao);
  app.setGlobalPrefix('api');
  // Atrás do ALB/ingress: confia no primeiro proxy para req.ip (auditoria registra o IP real).
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: '1mb' });
  app.enableCors({ origin: cfg.v.CORS_ORIGENS.split(',').map((o) => o.trim()), credentials: false });
  app.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  if (cfg.v.SWAGGER_HABILITADO ?? cfg.v.NODE_ENV !== 'production') configurarSwagger(app);
  app.enableShutdownHooks(); // SIGTERM do Kubernetes: fecha o pool com elegância
  await app.listen(cfg.v.PORT, '0.0.0.0');
  new Logger('Boot').log(`API em :${cfg.v.PORT}/api (docs em /api/docs fora de produção)`);
}

void bootstrap();
