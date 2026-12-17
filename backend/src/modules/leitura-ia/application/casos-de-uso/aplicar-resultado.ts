import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { interpretarResultado } from '../../domain/leitura';
import { camposLidos } from '../../domain/normalizacao';
import { RepositorioDeLeituras } from '../portas/leituras';
import { NormalizarLeitura } from './normalizar-leitura';

/**
 * Grava o resultado da IA (callback ou resposta síncrona do push).
 * ERRO: grava o motivo. CONCLUIDA: guarda o bruto (`campos`) e a sugestão validada, e audita em nome de "IA local".
 * Nunca grava na guia. Os campos lidos (dados pessoais) não vão para log nem para a auditoria.
 */
@Injectable()
export class AplicarResultado {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly leituras: RepositorioDeLeituras,
    private readonly normalizar: NormalizarLeitura,
    private readonly auditoria: Auditoria,
    private readonly relogio: Relogio,
  ) {}

  async executar(id: string, corpo: unknown): Promise<void> {
    const r = interpretarResultado(corpo);
    const em = this.relogio.agora();
    await this.uow.executar(async () => {
      if (r.tipo === 'ERRO') {
        await this.leituras.registrarErro(id, { erro: r.erro, modelo: r.modelo, em });
        return;
      }
      const sugestao = await this.normalizar.executar(r.campos);
      await this.leituras.concluir(id, { campos: r.campos, sugestao, modelo: r.modelo, em });
      const dono = await this.leituras.dono(id);
      await this.auditoria.registrar({
        ator: { id: dono.usuarioId ?? 0, nome: 'IA local', ip: null },
        acao: 'CRIAR',
        entidade: 'extracao',
        entidadeId: id,
        resumo: `IA leu a guia (${camposLidos(sugestao)} campos${r.modelo ? `, modelo ${r.modelo}` : ''}) para ${dono.nome ?? 'usuário'}`,
      });
    });
  }
}
