import { Injectable } from '@nestjs/common';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { soDigitos } from '../../../../shared/domain/valores/texto';
import { divergenciasComOficial, SigtapLocal } from '../../domain/conferencia';
import { ehCodigoSigtap } from '../../domain/procedimento';
import { ProcedimentoOficial } from '../../domain/procedimento-oficial';
import { ConsultasDoSigtap } from '../portas/repositorios';
import { SigtapOficial } from '../portas/sigtap-oficial';

export interface ConferenciaSigtap {
  local: SigtapLocal | null;
  oficial: ProcedimentoOficial | null;
  divergencias: string[];
  consultadoEm: string;
}

/** Compara, ao vivo, o procedimento da base local (carga mensal) com o SIGTAP oficial. */
@Injectable()
export class ConferirSigtap {
  constructor(
    private readonly consultas: ConsultasDoSigtap,
    private readonly sigtap: SigtapOficial,
    private readonly relogio: Relogio,
  ) {}

  async executar(u: UsuarioAutenticado, codigo: string): Promise<ConferenciaSigtap> {
    u.exigir('sigtap.ver');
    const c = soDigitos(codigo);
    const local = c ? await this.consultas.local(c) : null;
    const oficial = ehCodigoSigtap(c) ? await this.sigtap.detalhar(c) : null;
    if (!oficial && !local) throw new ErroNaoEncontrado('Procedimento não existe no SIGTAP');
    return { local, oficial, divergencias: divergenciasComOficial(local, oficial), consultadoEm: this.relogio.agora().toISOString() };
  }
}
