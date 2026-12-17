import { Injectable } from '@nestjs/common';
import { AssinadorDeAnexos } from '../../../../shared/application/portas/anexos';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid } from '../../../../shared/domain/valores/texto';
import { FiltrosDaFila } from '../../domain/filtros-da-fila';
import { ConsultaDaFila, DetalheDaGuia } from '../portas/consultas';

const PREFIXO_ANEXO = 'anexo:';

/**
 * Detalhe da guia: dados, posição, histórico, links e imagens. Cada arquivo guardado vira URL assinada (1 h).
 * Fora do escopo do usuário = não encontrada. Todo acesso é auditado (LGPD).
 */
@Injectable()
export class AbrirGuia {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly fila: ConsultaDaFila,
    private readonly assinador: AssinadorDeAnexos,
    private readonly relogio: Relogio,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string): Promise<DetalheDaGuia> {
    u.exigir('paciente.ver', 'guia.regular');
    if (!ehUuid(id)) throw new ErroNaoEncontrado('Guia não encontrada');

    return this.uow.executar(async () => {
      const g = await this.fila.detalhe(id, FiltrosDaFila.vazio().noEscopoDe(u), this.relogio.hoje());
      if (!g) throw new ErroNaoEncontrado('Guia não encontrada');
      if (g.anexoUrl?.startsWith(PREFIXO_ANEXO)) g.anexoUrl = this.assinador.assinar(g.anexoUrl.slice(PREFIXO_ANEXO.length));
      g.anexos = g.anexos.map((a) => ({ ...a, url: this.assinador.assinar(a.anexoId) }));
      await this.auditoria.registrar({
        ator: u,
        acao: 'VISUALIZAR',
        entidade: 'guia',
        entidadeId: id,
        resumo: `Abriu a guia ${g.numero} (${g.pacienteNome})`,
      });
      return g;
    });
  }
}
