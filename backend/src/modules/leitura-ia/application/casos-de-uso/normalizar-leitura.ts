import { Injectable } from '@nestjs/common';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { chavesDeBusca, montarSugestao, Sugestao } from '../../domain/normalizacao';
import { CadastrosParaConferencia } from '../portas/leituras';

/** Valida o que a IA leu e cruza com o cadastro (paciente, CID, procedimento, unidade). */
@Injectable()
export class NormalizarLeitura {
  constructor(
    private readonly cadastros: CadastrosParaConferencia,
    private readonly relogio: Relogio,
  ) {}

  async executar(bruto: Record<string, unknown>): Promise<Sugestao> {
    const k = chavesDeBusca(bruto);
    // Paciente: pelo CPF válido ou, sem ele, pelo CNS de 15 dígitos.
    const paciente = k.cpf
      ? await this.cadastros.pacientePorCpf(k.cpf)
      : k.cns
        ? await this.cadastros.pacientePorCns(k.cns)
        : null;
    const cid = k.cid ? await this.cadastros.cid(k.cid) : null;
    // Primeiro pelo código SIGTAP; senão pelo nome.
    let procedimento = k.codigoSigtap ? await this.cadastros.procedimentoPorCodigo(k.codigoSigtap) : null;
    if (!procedimento && k.procedimentoNome) procedimento = await this.cadastros.procedimentoPorNome(k.procedimentoNome);
    const unidade = k.unidadeNome ? await this.cadastros.unidadePorNome(k.unidadeNome) : null;
    return montarSugestao(bruto, this.relogio.hoje(), { paciente, cid, procedimento, unidade });
  }
}
