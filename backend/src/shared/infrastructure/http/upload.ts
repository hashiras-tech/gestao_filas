import { CallHandler, Injectable, NestInterceptor, PayloadTooLargeException } from '@nestjs/common';
import { catchError, Observable, throwError } from 'rxjs';
import { ArquivoEnviado } from '../../application/portas/anexos';
import { ErroValidacao } from '../../domain/erros';
import { tipoPeloConteudo } from '../../domain/valores/arquivo';

/**
 * Teto do multipart por arquivo (25 MB, o máximo do parâmetro `anexo_max_mb`). O limite efetivo é o parâmetro,
 * conferido ao gravar (ArmazenamentoDeAnexos): fotos de celular em alta qualidade passam de 10 MB.
 */
export const LIMITE_UPLOAD = 25 * 1024 * 1024;

/** Limites do multipart: além do arquivo, poucos campos e pequenos (evita estourar memória com campos gigantes). */
export const LIMITES_MULTIPART = { fileSize: LIMITE_UPLOAD, files: 1, fields: 40, fieldSize: 64 * 1024, parts: 42 };

/**
 * Converte o arquivo do multer para o tipo da aplicação (os casos de uso não conhecem Express).
 * O MIME vem do conteúdo, não do navegador: tipo desconhecido vira application/octet-stream e é recusado pelo caso de uso.
 */
export const arquivoDe = (f?: Express.Multer.File): ArquivoEnviado | null => {
  if (!f || f.size <= 0) return null;
  const bytes = new Uint8Array(f.buffer);
  return { mime: tipoPeloConteudo(bytes) ?? 'application/octet-stream', bytes, nome: f.originalname };
};

/** Contrato do Worker: arquivo acima do teto é 400 (o multer responderia 413). */
@Injectable()
export class ArquivoGrandeVira400 implements NestInterceptor {
  intercept(_: unknown, next: CallHandler): Observable<unknown> {
    return next
      .handle()
      .pipe(catchError((e) => throwError(() => (e instanceof PayloadTooLargeException ? new ErroValidacao('Arquivo maior que 25 MB') : e))));
  }
}
