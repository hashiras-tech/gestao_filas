import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { RepositorioDeSincronizacao } from '../portas/repositorios';

/** Resumo da última sincronização do catálogo com o SIGTAP oficial (`{}` se nunca rodou). */
@Injectable()
export class UltimaSincronizacao {
  constructor(private readonly fila: RepositorioDeSincronizacao) {}

  async executar(u: UsuarioAutenticado) {
    u.exigir('sigtap.ver');
    return this.fila.ultimoResumo();
  }
}
