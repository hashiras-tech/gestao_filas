import { Injectable } from '@nestjs/common';
import { ANEXO_MAX_MB_PADRAO, ArmazenamentoDeAnexos, ArquivoEnviado } from '../../../../shared/application/portas/anexos';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { LeituraDeFotos } from '../../../../shared/application/portas/captura-e-leitura';
import { LeitorDeParametros } from '../../../../shared/application/portas/parametros';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado, ErroValidacao } from '../../../../shared/domain/erros';
import { Captura, ehImagem, tokenTemFormato } from '../../domain/captura';
import { GeradorDeTokenDeCaptura, RepositorioDeCapturas } from '../portas/capturas';

export interface InfoParaOCelular {
  ativa: boolean;
  expiraEm: Date;
  enviadoPor: string;
  guiaNumero: string | null;
  recebidos: number;
  restantes: number;
  maxMb: number;
}

export interface FotoRecebida {
  ok: true;
  recebidos: number;
  restantes: number;
}

/** Busca a captura pelo token do QR. Formato inválido nem consulta o banco. */
async function capturaDoToken(capturas: RepositorioDeCapturas, tokens: GeradorDeTokenDeCaptura, token: string, travar: boolean): Promise<Captura> {
  if (!tokenTemFormato(token)) throw new ErroNaoEncontrado('Link inválido');
  const c = await capturas.porTokenHash(tokens.hash(token), travar);
  if (!c) throw new ErroNaoEncontrado('Link inválido');
  return c;
}

/** Página do celular (pública, só com o token): validade e quantas fotos ainda cabem. */
@Injectable()
export class InformarCapturaAoCelular {
  constructor(
    private readonly capturas: RepositorioDeCapturas,
    private readonly tokens: GeradorDeTokenDeCaptura,
    private readonly parametros: LeitorDeParametros,
    private readonly relogio: Relogio,
  ) {}

  async executar(token: string): Promise<InfoParaOCelular> {
    const c = await capturaDoToken(this.capturas, this.tokens, token, false);
    const recebidos = await this.capturas.contarArquivos(c.id);
    return {
      ativa: c.ativa(this.relogio.agora()),
      expiraEm: c.expiraEm,
      enviadoPor: c.usuarioNome,
      guiaNumero: c.guiaNumero,
      recebidos,
      restantes: c.restantes(recebidos),
      maxMb: Number((await this.parametros.todos()).anexo_max_mb) || ANEXO_MAX_MB_PADRAO,
    };
  }
}

/**
 * Recebe uma foto do celular (público, autenticado só pelo token do QR). A linha da captura fica travada durante o
 * envio: dois envios simultâneos não passam do limite, e o encerramento no computador não corre com o envio.
 * Captura com guia: a foto entra na guia. Sem guia (guia em cadastro): a imagem vai para a leitura pela IA, que é
 * despachada só depois do commit (a IA busca a foto no banco).
 */
@Injectable()
export class ReceberFotoDoCelular {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly capturas: RepositorioDeCapturas,
    private readonly tokens: GeradorDeTokenDeCaptura,
    private readonly anexos: ArmazenamentoDeAnexos,
    private readonly leituras: LeituraDeFotos,
    private readonly relogio: Relogio,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(token: string, arquivo: ArquivoEnviado | null, ip: string | null): Promise<FotoRecebida> {
    if (!arquivo) throw new ErroValidacao('Envie a foto no campo "arquivo"');
    const r = await this.uow.executar(async () => {
      const c = await capturaDoToken(this.capturas, this.tokens, token, true);
      const n = await this.capturas.contarArquivos(c.id);
      c.garantirQueAceita(this.relogio.agora(), n);
      const anexoId = await this.anexos.salvar(arquivo, { capturaId: c.id });
      await this.capturas.registrarIpCelular(c.id, ip);
      if (c.guiaId) await this.capturas.anexarFotoAGuia({ guiaId: c.guiaId, anexoId, usuario: c.usuarioNome });
      const tamanho = arquivo.bytes.byteLength;
      await this.auditoria.registrar({
        ator: { id: c.usuarioId, nome: c.usuarioNome, ip },
        acao: 'CRIAR',
        entidade: 'captura',
        entidadeId: c.id,
        resumo: `Foto recebida pelo celular (${Math.round(tamanho / 1024)} KB${c.guiaNumero ? `, guia ${c.guiaNumero}` : ''})`,
        depois: { anexoId, mime: arquivo.mime, tamanho },
      });
      const leituraId = !c.guiaId && ehImagem(arquivo.mime) ? await this.leituras.solicitar(anexoId, c.id, c.usuarioId) : null;
      return { recebidos: n + 1, restantes: c.restantes(n + 1), leituraId };
    });
    if (r.leituraId) this.leituras.despacharEmSegundoPlano(r.leituraId);
    return { ok: true, recebidos: r.recebidos, restantes: r.restantes };
  }
}
