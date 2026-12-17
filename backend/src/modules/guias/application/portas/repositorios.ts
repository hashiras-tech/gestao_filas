import { EventoDaGuia, Guia } from '../../domain/guia';
import { LinkDeExame, PacienteCadastrado } from '../../domain/nova-guia';

/** O paciente é identificado pelo CPF OU pelo CNS (pelo menos um dos dois vem preenchido). */
export interface DadosDoPaciente {
  nome: string;
  cpf: string | null;
  cns: string | null;
  nascimento: string;
  telefone: string | null;
  nomeMae: string | null;
}

export interface GuiaParaInserir {
  pacienteId: string;
  unidadeId: number;
  procedimentoId: number;
  prestadorId: number | null;
  cid: string | null;
  dataSolicitacao: string;
  dataEntrada: string;
  origem: 'ACERVO' | 'DIGITAL';
  duplicadaDe: string | null;
  medico: string | null;
  caixa: string | null;
  anexoId: string | null;
}

export interface LinkGravado extends LinkDeExame {
  id: string;
  criadoEm: Date;
}

/** Imagem da guia (`guia_anexo`): UPLOAD (computador) ou CELULAR (captura por QR). */
export interface ImagemParaAnexar {
  anexoId: string;
  descricao: string | null;
  origem: 'UPLOAD' | 'CELULAR';
  usuario: string;
}

export interface ImagemRemovida {
  id: string;
  anexoId: string;
  descricao: string | null;
  origem: string;
}

export abstract class RepositorioDePacientes {
  /** Paciente com este CPF, travado (FOR UPDATE) até o fim da transação. */
  abstract travarPorCpf(cpf: string): Promise<PacienteCadastrado | null>;
  /** Paciente com este CNS, travado (FOR UPDATE) até o fim da transação. */
  abstract travarPorCns(cns: string): Promise<PacienteCadastrado | null>;
  /** Paciente novo. Devolve o id. Cadastro simultâneo do mesmo CPF/CNS vira conflito (409). */
  abstract inserir(p: DadosDoPaciente): Promise<string>;
  /**
   * Atualiza nome e nascimento; completa o CPF só de quem estava sem; CNS, telefone e mãe só são
   * sobrescritos quando informados. Cadastro simultâneo do mesmo CPF/CNS vira conflito (409).
   */
  abstract atualizar(id: string, p: DadosDoPaciente): Promise<void>;
}

export abstract class RepositorioDeGuias {
  /** Guia aberta mais antiga do paciente no procedimento, travada (FOR UPDATE) para evitar corrida de duplicidade. */
  abstract travarAbertaMaisAntiga(pacienteId: string, procedimentoId: number): Promise<{ id: string; dataEntrada: string } | null>;
  /** Insere com número sequencial (G<ano>-NNNNNN) e status AGUARDANDO_ANALISE. */
  abstract inserir(g: GuiaParaInserir): Promise<{ id: string; numero: string; dataEntrada: string }>;
  /** Carrega para alteração, com lock da linha. */
  abstract obterParaAlterar(id: string): Promise<Guia | null>;
  /** Persiste status/prioridade/regulador e grava os eventos pendentes no histórico. */
  abstract salvar(g: Guia): Promise<void>;
  abstract registrarEvento(guiaId: string, e: EventoDaGuia): Promise<void>;
  abstract adicionarLink(guiaId: string, l: LinkDeExame): Promise<LinkGravado | null>;
  abstract removerLink(guiaId: string, linkId: string): Promise<LinkGravado | null>;
  /** Número da guia (G<ano>-NNNNNN), ou null se não existir. */
  abstract numeroDaGuia(guiaId: string): Promise<string | null>;
  /** Mais uma imagem na guia. Devolve o id da linha em `guia_anexo`. */
  abstract adicionarImagem(guiaId: string, i: ImagemParaAnexar): Promise<string>;
  /** Tira a imagem da guia (o arquivo continua guardado). null se a linha não existir nesta guia. */
  abstract removerImagem(guiaId: string, id: string): Promise<ImagemRemovida | null>;
}

/** Existência das referências de uma guia (evita erro 500 de chave estrangeira e dá mensagem clara). */
export abstract class ReferenciasDaGuia {
  abstract unidadeExiste(id: number): Promise<boolean>;
  abstract procedimentoExiste(id: number): Promise<boolean>;
  abstract prestadorExiste(id: number): Promise<boolean>;
  abstract cidExiste(codigo: string): Promise<boolean>;
}
