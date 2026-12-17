import { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { ErroValidacao } from '../../domain/erros';

/**
 * Valida/coage o corpo ou a query na borda HTTP. As regras de negócio continuam no domínio; aqui só formato.
 * Uso: `@Body(new ValidacaoZod(EsquemaX)) corpo: z.infer<typeof EsquemaX>`
 */
export class ValidacaoZod<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(readonly esquema: S) {}
  transform(valor: unknown): z.infer<S> {
    const r = this.esquema.safeParse(valor ?? {});
    if (r.success) return r.data;
    const i = r.error.issues[0];
    throw new ErroValidacao(i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message);
  }
}

/** Campo de formulário opcional: '' vira undefined. */
export const opcional = <T extends z.ZodType>(t: T) => z.preprocess((v) => (v === '' || v === null ? undefined : v), t.optional());
