import { Injectable } from '@nestjs/common';
import { LeitorDeParametros } from '../../../../shared/application/portas/parametros';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { diasDeAlerta, DiasDeAlerta } from '../../domain/parametros';
import { ConsultaDeAlertas, ContagensDeAlerta, ReguladorInativo } from '../portas/repositorios';

export interface Alertas extends ContagensDeAlerta {
  reguladoresInativos: ReguladorInativo[];
  dias: DiasDeAlerta;
}

/** Alertas da gerência: análises e pendências paradas, reguladores sem acessar o sistema. */
@Injectable()
export class ConsultarAlertas {
  constructor(
    private readonly parametros: LeitorDeParametros,
    private readonly consulta: ConsultaDeAlertas,
    private readonly relogio: Relogio,
  ) {}

  async executar(u: UsuarioAutenticado): Promise<Alertas> {
    u.exigir('alertas.ver');
    const dias = diasDeAlerta(await this.parametros.todos());
    const agora = this.relogio.agora();
    const contagens = await this.consulta.contagens(agora, dias.analise, dias.pendencia);
    const reguladoresInativos = await this.consulta.reguladoresInativos(agora, dias.regulador);
    return { ...contagens, reguladoresInativos, dias };
  }
}
