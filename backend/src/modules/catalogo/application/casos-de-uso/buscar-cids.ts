import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { inteiro } from '../../../../shared/domain/valores/texto';
import { CidEncontrado, ConsultasDoSigtap } from '../portas/repositorios';

export interface EntradaBuscarCids {
  q?: unknown;
  procedimentoId?: unknown;
}

const INT_MAX = 2_147_483_647;

/** CIDs por código/nome; com `procedimentoId`, os compatíveis com o procedimento (SIGTAP) vêm primeiro. */
@Injectable()
export class BuscarCids {
  constructor(private readonly consultas: ConsultasDoSigtap) {}

  executar(_u: UsuarioAutenticado, e: EntradaBuscarCids): Promise<CidEncontrado[]> {
    const id = inteiro(e.procedimentoId);
    return this.consultas.cids(String(e.q ?? '').trim(), id && id > 0 && id <= INT_MAX ? id : null);
  }
}
