/**
 * Erros de negócio. O domínio não conhece HTTP: o adaptador web traduz cada tipo para um status
 * (shared/infrastructure/http/filtro-de-erros.ts).
 */
export type TipoDeErro = 'VALIDACAO' | 'NAO_AUTENTICADO' | 'SEM_PERMISSAO' | 'NAO_ENCONTRADO' | 'CONFLITO' | 'LIMITE' | 'INDISPONIVEL';

export abstract class ErroDeDominio extends Error {
  abstract readonly tipo: TipoDeErro;
  constructor(mensagem: string) {
    super(mensagem);
    this.name = new.target.name;
  }
}

/** Dado de entrada inválido (400). */
export class ErroValidacao extends ErroDeDominio {
  readonly tipo = 'VALIDACAO' as const;
}
/** Sem sessão válida (401). */
export class ErroNaoAutenticado extends ErroDeDominio {
  readonly tipo = 'NAO_AUTENTICADO' as const;
}
/** Autenticado, mas o papel não tem a permissão (403). */
export class ErroSemPermissao extends ErroDeDominio {
  readonly tipo = 'SEM_PERMISSAO' as const;
  constructor(mensagem = 'Sem permissão para esta funcionalidade') {
    super(mensagem);
  }
}
/** Recurso inexistente ou fora do escopo do usuário (404). */
export class ErroNaoEncontrado extends ErroDeDominio {
  readonly tipo = 'NAO_ENCONTRADO' as const;
}
/** Regra de estado violada: transição proibida, duplicidade, recurso em uso (409). */
export class ErroConflito extends ErroDeDominio {
  readonly tipo = 'CONFLITO' as const;
}
/** Tentativas demais em pouco tempo (429), ex.: força bruta no login. */
export class ErroLimiteDeTentativas extends ErroDeDominio {
  readonly tipo = 'LIMITE' as const;
}
/** Serviço externo fora do ar (502). */
export class ErroServicoIndisponivel extends ErroDeDominio {
  readonly tipo = 'INDISPONIVEL' as const;
}
