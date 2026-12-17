import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { PRIORIDADE_MAX } from '../../domain/cadastros';
import { ConsultaDeReferencias, DadosDeReferencia } from '../portas/repositorios';

/**
 * Listas de referência que o front carrega ao abrir (unidades, especialidades, procedimentos, regiões, prestadores)
 * e a escala de prioridade. Sem permissão específica: qualquer usuário autenticado precisa delas para montar as telas.
 */
@Injectable()
export class LerMeta {
  constructor(private readonly consulta: ConsultaDeReferencias) {}

  async executar(_u: UsuarioAutenticado): Promise<DadosDeReferencia & { prioridadeMax: number }> {
    return { ...(await this.consulta.listar()), prioridadeMax: PRIORIDADE_MAX };
  }
}
