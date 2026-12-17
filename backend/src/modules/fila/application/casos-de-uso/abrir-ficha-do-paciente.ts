import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid } from '../../../../shared/domain/valores/texto';
import { FiltrosDaFila } from '../../domain/filtros-da-fila';
import { ConsultaDaFila, ConsultaDePacientes, DadosDoPaciente, ResumoDaGuia } from '../portas/consultas';

/**
 * Ficha do paciente com as guias visíveis ao usuário.
 * Com escopo de unidade, paciente sem guia na unidade é "não encontrado". Todo acesso é auditado (LGPD).
 */
@Injectable()
export class AbrirFichaDoPaciente {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly pacientes: ConsultaDePacientes,
    private readonly fila: ConsultaDaFila,
    private readonly relogio: Relogio,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string): Promise<{ paciente: DadosDoPaciente; guias: ResumoDaGuia[] }> {
    u.exigir('paciente.ver');
    if (!ehUuid(id)) throw new ErroNaoEncontrado('Paciente não encontrado');

    return this.uow.executar(async () => {
      const paciente = await this.pacientes.porId(id);
      if (!paciente) throw new ErroNaoEncontrado('Paciente não encontrado');
      const guias = await this.fila.doPaciente(id, FiltrosDaFila.vazio().noEscopoDe(u), this.relogio.hoje());
      if (u.restritoAUnidade && !guias.length) throw new ErroNaoEncontrado('Paciente não encontrado');
      await this.auditoria.registrar({
        ator: u,
        acao: 'VISUALIZAR',
        entidade: 'paciente',
        entidadeId: id,
        resumo: `Abriu a ficha de ${paciente.nome}`,
      });
      return { paciente, guias };
    });
  }
}
