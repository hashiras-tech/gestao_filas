import { Injectable } from '@nestjs/common';
import { AnexoArmazenado, ArmazenamentoDeAnexos, AssinadorDeAnexos } from '../../../../shared/application/portas/anexos';
import { ErroNaoEncontrado, ErroSemPermissao } from '../../../../shared/domain/erros';

/** Serve o arquivo de uma guia por URL assinada (validade de 1 h). */
@Injectable()
export class LerAnexo {
  constructor(
    private readonly assinador: AssinadorDeAnexos,
    private readonly anexos: ArmazenamentoDeAnexos,
  ) {}

  async executar(assinatura: string, anexoId: string): Promise<AnexoArmazenado> {
    if (!this.assinador.conferir(assinatura, anexoId)) throw new ErroSemPermissao('Link expirado');
    const a = await this.anexos.ler(anexoId);
    if (!a) throw new ErroNaoEncontrado('Anexo não encontrado');
    return a;
  }
}
