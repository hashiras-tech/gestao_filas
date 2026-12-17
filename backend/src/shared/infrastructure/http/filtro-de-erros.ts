import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { ErroDeDominio, TipoDeErro } from '../../domain/erros';

const STATUS: Record<TipoDeErro, number> = {
  VALIDACAO: 400,
  NAO_AUTENTICADO: 401,
  SEM_PERMISSAO: 403,
  NAO_ENCONTRADO: 404,
  CONFLITO: 409,
  LIMITE: 429,
  INDISPONIVEL: 502,
};

/**
 * Traduz erros para o mesmo JSON do Worker: `{ statusCode, message }`.
 * Erro inesperado vira 500 genérico; o detalhe só vai para o log (nunca vaza SQL ou stack para o cliente).
 */
@Catch()
export class FiltroDeErros implements ExceptionFilter {
  private readonly log = new Logger('Erros');

  catch(e: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<{ method: string; url: string }>();
    if (e instanceof ErroDeDominio) {
      const statusCode = STATUS[e.tipo];
      return res.status(statusCode).json({ statusCode, message: e.message });
    }
    if (e instanceof HttpException) {
      const statusCode = e.getStatus();
      const corpo = e.getResponse();
      const message = typeof corpo === 'string' ? corpo : ((corpo as { message?: unknown }).message ?? e.message);
      return res.status(statusCode).json({ statusCode, message: Array.isArray(message) ? message.join('; ') : message });
    }
    // Erros do body-parser (antes da rota): são do cliente, não do servidor. Sem stack no log.
    const corpo = erroDoCorpo(e);
    if (corpo) return res.status(corpo.statusCode).json(corpo);
    // Só o caminho: a query pode ter CPF, nome ou assinatura de anexo (LGPD).
    this.log.error(`${req.method} ${req.url.split('?')[0]}: ${(e as Error)?.stack ?? String(e)}`);
    return res.status(500).json({ statusCode: 500, message: 'Erro interno' });
  }
}

/** body-parser marca os erros com `type` e `status` (4xx). */
function erroDoCorpo(e: unknown): { statusCode: number; message: string } | null {
  const x = e as { type?: unknown; status?: unknown } | null;
  if (!x || typeof x.type !== 'string' || typeof x.status !== 'number' || x.status < 400 || x.status > 499) return null;
  if (x.type === 'entity.too.large') return { statusCode: 413, message: 'Requisição grande demais' };
  if (x.type === 'entity.parse.failed') return { statusCode: 400, message: 'JSON inválido' };
  return { statusCode: x.status, message: 'Requisição inválida' };
}
