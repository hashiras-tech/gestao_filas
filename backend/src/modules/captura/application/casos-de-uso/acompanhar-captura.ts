import { Injectable } from '@nestjs/common';
import { AssinadorDeAnexos } from '../../../../shared/application/portas/anexos';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { LeituraDeFotos, LeituraIaResumo } from '../../../../shared/application/portas/captura-e-leitura';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid } from '../../../../shared/domain/valores/texto';
import { estaAtiva } from '../../domain/captura';
import { ArquivoDaCaptura, CapturaDoUsuario, RepositorioDeCapturas } from '../portas/capturas';

export interface SituacaoDaCaptura extends CapturaDoUsuario {
  ativa: boolean;
  arquivos: (ArquivoDaCaptura & { url: string; leituraIa: LeituraIaResumo | null })[];
}

const naoEncontrada = () => new ErroNaoEncontrado('Captura não encontrada');

/**
 * Situação da captura para o computador (o front consulta a cada 2 s): validade e fotos já recebidas, com URL
 * assinada e a leitura pela IA de cada uma. Só o dono vê (de outro usuário = não encontrada).
 */
@Injectable()
export class ConsultarCaptura {
  constructor(
    private readonly capturas: RepositorioDeCapturas,
    private readonly assinador: AssinadorDeAnexos,
    private readonly leituras: LeituraDeFotos,
    private readonly relogio: Relogio,
  ) {}

  async executar(u: UsuarioAutenticado, id: string): Promise<SituacaoDaCaptura> {
    if (!ehUuid(id)) throw naoEncontrada();
    const c = await this.capturas.doUsuario(id, u.id);
    if (!c) throw naoEncontrada();
    const arquivos = await this.capturas.arquivos(id);
    const leituras = arquivos.length ? await this.leituras.situacaoPorAnexo(arquivos.map((a) => a.anexoId)) : new Map<string, LeituraIaResumo>();
    return {
      ...c,
      ativa: estaAtiva(c.expiraEm, c.encerradaEm, this.relogio.agora()),
      arquivos: arquivos.map((a) => ({ ...a, url: this.assinador.assinar(a.anexoId), leituraIa: leituras.get(a.anexoId) ?? null })),
    };
  }
}

/** Encerra a captura (o link do QR deixa de valer na hora). Idempotente. */
@Injectable()
export class EncerrarCaptura {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly capturas: RepositorioDeCapturas,
    private readonly relogio: Relogio,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string): Promise<{ ok: true }> {
    if (!ehUuid(id)) throw naoEncontrada();
    return this.uow.executar(async () => {
      if (await this.capturas.encerrar(id, u.id, this.relogio.agora())) {
        await this.auditoria.registrar({ ator: u, acao: 'ALTERAR', entidade: 'captura', entidadeId: id, resumo: 'Encerrou captura de foto pelo celular' });
      }
      return { ok: true as const };
    });
  }
}
