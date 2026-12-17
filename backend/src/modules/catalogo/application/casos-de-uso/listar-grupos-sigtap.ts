import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ConsultasDoSigtap, GrupoSigtap } from '../portas/repositorios';

/** Grupos do SIGTAP para o filtro da tela (sem 01 e 08, fora do escopo da regulação). Basta estar autenticado. */
@Injectable()
export class ListarGruposSigtap {
  constructor(private readonly consultas: ConsultasDoSigtap) {}

  executar(_u: UsuarioAutenticado): Promise<GrupoSigtap[]> {
    return this.consultas.grupos();
  }
}
