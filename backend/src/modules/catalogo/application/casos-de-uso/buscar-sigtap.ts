import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { textoOuNulo } from '../../../../shared/domain/valores/texto';
import { ConsultasDoSigtap, ItemSigtap } from '../portas/repositorios';

export interface EntradaBuscarSigtap {
  q?: unknown;
  grupo?: unknown;
  instrumento?: unknown;
}

/** Busca na tabela SIGTAP (por código ou nome, grupo e instrumento). Basta estar autenticado, como no Worker. */
@Injectable()
export class BuscarSigtap {
  constructor(private readonly consultas: ConsultasDoSigtap) {}

  executar(_u: UsuarioAutenticado, e: EntradaBuscarSigtap): Promise<ItemSigtap[]> {
    return this.consultas.buscar({
      texto: textoOuNulo(e.q) ?? '',
      grupo: textoOuNulo(e.grupo),
      instrumento: textoOuNulo(e.instrumento),
    });
  }
}
