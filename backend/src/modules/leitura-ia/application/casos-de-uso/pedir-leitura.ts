import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroConflito, ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { RepositorioDeLeituras } from '../portas/leituras';
import { DespacharLeitura } from './despachar-leitura';
import { SolicitarLeitura } from './solicitar-leitura';

/** Pede (de novo) a leitura de uma foto de captura do próprio usuário: botão "Ler com IA". Despacha depois do commit. */
@Injectable()
export class PedirLeitura {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly leituras: RepositorioDeLeituras,
    private readonly solicitar: SolicitarLeitura,
    private readonly despachar: DespacharLeitura,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, anexoId: string): Promise<{ id: string }> {
    // Mesmas permissões de quem abre a captura pelo celular.
    u.exigir('guia.cadastrar', 'guia.anexar');
    const id = await this.uow.executar(async () => {
      const a = anexoId ? await this.leituras.anexoDeCapturaDoUsuario(anexoId, u.id) : null;
      if (!a) throw new ErroNaoEncontrado('Imagem não encontrada');
      const novo = await this.solicitar.executar(anexoId, a.capturaId, u.id);
      if (!novo) throw new ErroConflito('Leitura por IA está desligada nos parâmetros');
      await this.auditoria.registrar({ ator: u, acao: 'CRIAR', entidade: 'extracao', entidadeId: novo, resumo: 'Pediu a leitura da foto da guia pela IA' });
      return novo;
    });
    this.despachar.emSegundoPlano(id);
    return { id };
  }
}
