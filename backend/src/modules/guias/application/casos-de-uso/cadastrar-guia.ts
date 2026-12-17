import { Injectable } from '@nestjs/common';
import { ArmazenamentoDeAnexos, ArquivoEnviado, MIMES_ACEITOS } from '../../../../shared/application/portas/anexos';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { FotosDaCaptura } from '../../../../shared/application/portas/captura-e-leitura';
import { LeitorDeParametros } from '../../../../shared/application/portas/parametros';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroValidacao } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { CORTE_ACERVO_PADRAO, dataDeEntradaNaFila, origemDaGuia, pacienteDaGuia, SolicitacaoDeGuia } from '../../domain/nova-guia';
import { DadosDoPaciente, ReferenciasDaGuia, RepositorioDeGuias, RepositorioDePacientes } from '../portas/repositorios';

export interface EntradaCadastrarGuia {
  campos: Record<string, unknown>;
  /** Foto/PDF enviado junto (digitação manual). */
  anexo?: ArquivoEnviado | null;
  /** Arquivo que já está guardado (guia lida pela IA): não duplica o binário. */
  anexoExistenteId?: string;
  /** Rascunho da IA de onde veio a guia (só para auditoria/histórico). */
  rascunhoId?: string;
  /** Captura pelo celular (QR code) aberta durante o cadastro: as fotos dela entram na guia nova. */
  capturaId?: string | null;
}

export interface GuiaCadastrada {
  id: string;
  duplicada: boolean;
  dataEntrada: string;
}

/**
 * Cadastra a guia na fila (AGUARDANDO_ANALISE).
 * Regras: CPF/CNS válidos; obrigatórios; CID existente; entrada não futura; links https;
 * paciente reaproveitado pelo CPF ou pelo CNS (basta um dos dois); duplicidade mantém a 1ª data de entrada; origem ACERVO/DIGITAL pelo corte.
 * O arquivo da guia vira a 1ª imagem (`guia_anexo`) e as fotos da captura pelo celular (`capturaId`) entram em seguida,
 * na mesma transação: captura inválida desfaz o cadastro.
 */
@Injectable()
export class CadastrarGuia {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly pacientes: RepositorioDePacientes,
    private readonly guias: RepositorioDeGuias,
    private readonly referencias: ReferenciasDaGuia,
    private readonly anexos: ArmazenamentoDeAnexos,
    private readonly parametros: LeitorDeParametros,
    private readonly relogio: Relogio,
    private readonly auditoria: Auditoria,
    private readonly fotos: FotosDaCaptura,
  ) {}

  async executar(u: UsuarioAutenticado, e: EntradaCadastrarGuia): Promise<GuiaCadastrada> {
    u.exigir('guia.cadastrar');
    const s = SolicitacaoDeGuia.criar(e.campos, this.relogio.hoje());
    if (e.anexo && !MIMES_ACEITOS[e.anexo.mime]) throw new ErroValidacao('Anexo deve ser PNG, JPG, WEBP ou PDF');
    if (s.cid && !(await this.referencias.cidExiste(s.cid))) throw new ErroValidacao('CID não encontrado no SIGTAP');
    if (!(await this.referencias.unidadeExiste(s.unidadeId))) throw new ErroValidacao('Unidade solicitante não encontrada');
    if (!(await this.referencias.procedimentoExiste(s.procedimentoId))) throw new ErroValidacao('Procedimento não está no catálogo');
    if (s.prestadorId && !(await this.referencias.prestadorExiste(s.prestadorId))) throw new ErroValidacao('Prestador não encontrado');
    const corte = (await this.parametros.todos()).corte_acervo ?? CORTE_ACERVO_PADRAO;
    const lidaPorIa = !!e.rascunhoId;

    return this.uow.executar(async () => {
      const pacienteId = await this.salvarPaciente(s.paciente);
      const original = await this.guias.travarAbertaMaisAntiga(pacienteId, s.procedimentoId);
      const dataEntrada = dataDeEntradaNaFila(s.dataEntradaInformada, original?.dataEntrada ?? null);
      const anexoId = e.anexoExistenteId ?? (e.anexo ? await this.anexos.salvar(e.anexo) : null);

      const g = await this.guias.inserir({
        pacienteId,
        unidadeId: s.unidadeId,
        procedimentoId: s.procedimentoId,
        prestadorId: s.prestadorId,
        cid: s.cid,
        dataSolicitacao: s.dataSolicitacao,
        dataEntrada,
        origem: origemDaGuia(dataEntrada, corte),
        duplicadaDe: original?.id ?? null,
        medico: s.medico,
        caixa: s.caixa,
        anexoId,
      });
      for (const l of s.links) await this.guias.adicionarLink(g.id, l);
      if (anexoId) {
        await this.guias.adicionarImagem(g.id, {
          anexoId,
          descricao: lidaPorIa ? 'Guia lida por IA' : 'Guia digitalizada',
          origem: 'UPLOAD',
          usuario: u.nome,
        });
      }
      // Fotos tiradas pelo celular (QR code) durante o cadastro entram na guia nova.
      const fotosCelular = e.capturaId ? await this.fotos.vincularAGuia(u, e.capturaId, g.id) : 0;

      const origemTxt = lidaPorIa ? 'Guia lida por IA e conferida' : 'Guia digitalizada';
      await this.guias.registrarEvento(g.id, {
        tipo: 'STATUS',
        status: 'AGUARDANDO_ANALISE',
        prioridade: null,
        usuario: u.nome,
        observacao: original ? `${origemTxt} (duplicidade: mantida a entrada de ${dataEntrada})` : origemTxt,
      });
      await this.auditoria.registrar({
        ator: u,
        acao: 'CRIAR',
        entidade: 'guia',
        entidadeId: g.id,
        resumo: `${lidaPorIa ? 'Conferiu e cadastrou' : 'Digitalizou'} guia de ${s.paciente.nome}${original ? ' (duplicidade)' : ''}`,
        depois: {
          pacienteId,
          procedimentoId: s.procedimentoId,
          unidadeId: s.unidadeId,
          cid: s.cid,
          dataEntrada,
          links: s.links.length,
          anexo: !!anexoId,
          rascunhoId: e.rascunhoId ?? null,
          fotosCelular,
        },
      });
      return { id: g.id, duplicada: !!original, dataEntrada: g.dataEntrada };
    });
  }

  /**
   * Acha o paciente pelo CPF e/ou pelo CNS (travados até o fim da transação) e atualiza; se não achar, insere.
   * CPF e CNS de pessoas diferentes, ou CNS já ligado a outro CPF, dão conflito (409).
   */
  private async salvarPaciente(p: DadosDoPaciente): Promise<string> {
    const porCpf = p.cpf ? await this.pacientes.travarPorCpf(p.cpf) : null;
    const porCns = p.cns ? await this.pacientes.travarPorCns(p.cns) : null;
    const id = pacienteDaGuia(p.cpf, porCpf, porCns);
    if (!id) return this.pacientes.inserir(p);
    await this.pacientes.atualizar(id, p);
    return id;
  }
}
