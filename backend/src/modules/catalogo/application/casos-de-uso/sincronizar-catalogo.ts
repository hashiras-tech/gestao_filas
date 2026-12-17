import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroServicoIndisponivel } from '../../../../shared/domain/erros';
import { ROTINA_DO_SISTEMA, UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { limiteDeSincronizacao, ResumoDaSincronizacao, ValorAlterado } from '../../domain/sincronizacao';
import { valorAposSincronizacao, valoresDiferem } from '../../domain/valor';
import { RepositorioDeProcedimentos, RepositorioDeSincronizacao } from '../portas/repositorios';
import { SigtapOficial } from '../portas/sigtap-oficial';

export interface EntradaSincronizarCatalogo {
  limite?: unknown;
}

/**
 * Atualiza o catálogo do município pelo SIGTAP oficial, começando pelos procedimentos conferidos há mais tempo.
 * Disparada por um usuário (exige catalogo.gerenciar) ou pela rotina do sistema (CronJob, `usuario` null).
 * Cada procedimento é gravado na sua própria transação: a chamada SOAP é lenta e não deve segurar locks,
 * e a falha de um não desfaz os demais. Serviço fora do ar interrompe a rodada (a próxima continua de onde parou).
 */
@Injectable()
export class SincronizarCatalogo {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly sigtap: SigtapOficial,
    private readonly fila: RepositorioDeSincronizacao,
    private readonly procedimentos: RepositorioDeProcedimentos,
    private readonly relogio: Relogio,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado | null, e: EntradaSincronizarCatalogo = {}): Promise<ResumoDaSincronizacao> {
    if (u) u.exigir('catalogo.gerenciar');
    const limite = limiteDeSincronizacao(e.limite);
    const procs = await this.fila.proximos(limite);
    const alterados: ValorAlterado[] = [];
    const naoEncontrados: string[] = [];
    const erros: string[] = [];

    for (const p of procs) {
      try {
        const of = await this.sigtap.detalhar(p.sigtapCodigo);
        const em = this.relogio.agora();
        if (!of) {
          naoEncontrados.push(`${p.sigtapCodigo} ${p.nome}`);
          await this.uow.executar(() => this.fila.marcarNaoEncontrado(p.id, em));
          continue;
        }
        const r = await this.uow.executar(async () => {
          await this.fila.gravarOficial(of);
          const atual = await this.procedimentos.obterParaAlterar(p.id);
          if (!atual) return null; // excluído durante a rodada
          const depois = valorAposSincronizacao({ valor: atual.valor, manual: atual.valorManual }, of.valor);
          await this.fila.marcarConferido(p.id, depois, em);
          return { antes: atual.valor, depois };
        });
        if (r && valoresDiferem(r.antes, r.depois)) alterados.push({ procedimento: p.nome, codigo: p.sigtapCodigo, ...r });
      } catch (erro) {
        erros.push(`${p.sigtapCodigo}: ${(erro as Error).message}`);
        if (erro instanceof ErroServicoIndisponivel) break;
      }
    }

    return this.uow.executar(async () => {
      const resumo: ResumoDaSincronizacao = {
        em: this.relogio.agora().toISOString(),
        origem: u ? `manual (${u.nome})` : 'rotina diária',
        verificados: procs.length - erros.length,
        totalCatalogo: await this.procedimentos.total(),
        alterados,
        naoEncontrados,
        erros,
      };
      await this.fila.gravarResumo(resumo);
      await this.auditoria.registrar({
        ator: u ?? ROTINA_DO_SISTEMA('Rotina SIGTAP'),
        acao: 'SINCRONIZAR',
        entidade: 'procedimento',
        entidadeId: null,
        resumo: `Sincronizou catálogo com SIGTAP: ${resumo.verificados} conferidos, ${alterados.length} valores alterados`,
        depois: { alterados, naoEncontrados, erros },
      });
      return resumo;
    });
  }
}
