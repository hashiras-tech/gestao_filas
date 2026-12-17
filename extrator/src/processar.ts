import { config, DestinoLlm } from './config';
import { paginas } from './imagem';
import { lerGuia } from './llm';
import { LeituraGuia } from './prompt';
import { lerAmpliado } from './ampliada';
import { Catalogo, cidsCandidatos, combinar, decidirCid, resolver, Resultado, votarCaixinhas, votarProcedimento } from './resolver';

/** De onde o extrator tira as referências do banco (funções extrator_* da migration 005/006). */
export interface Fontes {
  catalogo(cids: string[]): Promise<Catalogo>;
  /** Tabela SIGTAP e todos os CIDs (pode vir de cache). */
  referencias(): Promise<{ sigtap: Map<string, string>; cids: Set<string> }>;
  /** CIDs compatíveis com os procedimentos (sigtap_cid). */
  compat(procs: string[]): Promise<string[]>;
}

export interface Conclusao {
  status: 'EXTRAIDO' | 'FALHA';
  modelo: string;
  dados: {
    campos: Resultado['campos'];
    avisos: string[];
    tipoDocumento: string | null;
    paginas: number;
    usouReserva: boolean;
    /** Leitura ampliada das caixinhas: quantos números cada campo recebeu nos recortes. */
    ampliada?: { recortes: number; cns: number; cpf: number; telefone: number; procedimento: number; cid: number; erro?: string };
    /** Procedimento identificado na SIGTAP (mostrado na revisão mesmo se não estiver no catálogo do município). */
    procedimentoSigtap?: Resultado['procedimentoSigtap'];
    /** Leitura bruta de cada modelo/página (auditoria e calibração do prompt). */
    leituras: { modelo: string; pagina: number; leitura: LeituraGuia }[];
    duracaoMs: number;
  } | null;
  erro?: string;
}

/**
 * Lê uma guia (foto ou PDF): Gemma em cada página; se CPF/CNS/código não validarem, relê com o modelo reserva.
 * Erro de infraestrutura (modelo fora do ar, timeout) é lançado para o chamador tentar de novo mais tarde.
 */
export async function processar(
  mime: string, arquivo: Buffer, fontes: Fontes,
  principal: DestinoLlm = config.principal(), reserva: DestinoLlm | null = config.reserva(),
): Promise<Conclusao> {
  const inicio = Date.now();
  let imgs: Buffer[];
  try {
    imgs = await paginas(mime, arquivo, config.maxPaginas);
  } catch (e) {
    return { status: 'FALHA', modelo: principal.modelo, dados: null, erro: `Arquivo não pôde ser aberto: ${(e as Error).message}` };
  }

  const leituras: NonNullable<Conclusao['dados']>['leituras'] = [];
  for (const [i, img] of imgs.entries()) leituras.push({ modelo: principal.modelo, pagina: i + 1, leitura: await lerGuia(principal, img) });

  const cat = await fontes.catalogo([...new Set(leituras.flatMap((l) => cidsCandidatos(l.leitura)))]);
  let res = leituras.map((l) => resolver(l.leitura, cat)).reduce(combinar);

  let usouReserva = false;
  if (reserva && (res.invalidos.length || !res.campos.nome)) {
    try {
      const extras: typeof leituras = [];
      for (const [i, img] of imgs.entries()) extras.push({ modelo: reserva.modelo, pagina: i + 1, leitura: await lerGuia(reserva, img) });
      const cat2 = await fontes.catalogo([...new Set(extras.flatMap((l) => cidsCandidatos(l.leitura)))]);
      res = [res, ...extras.map((l) => resolver(l.leitura, { ...cat, cids: [...new Set([...cat.cids, ...cat2.cids])] }))].reduce(combinar);
      leituras.push(...extras);
      usouReserva = true;
    } catch (e) {
      // Reserva é opcional: segue com a leitura principal.
      console.warn(`reserva ${reserva.modelo} falhou: ${(e as Error).message}`);
    }
  }

  // Caixinhas (CNS, CPF, telefone): releitura em recortes ampliados + votação. Só na 1ª página (onde fica o paciente).
  let ampliada: NonNullable<Conclusao['dados']>['ampliada'];
  let cand: Awaited<ReturnType<typeof lerAmpliado>> = { cns: [], cpf: [], telefone: [], procedimento: [], cid: [], recortes: 0 };
  if (config.leituraAmpliada && (Object.keys(res.campos).length || leituras.some((l) => l.leitura.tipo_documento !== 'outro'))) {
    try {
      cand = await lerAmpliado(principal, imgs[0]);
      res = votarCaixinhas(res, cand);
      ampliada = { recortes: cand.recortes, cns: cand.cns.length, cpf: cand.cpf.length, telefone: cand.telefone.length,
        procedimento: cand.procedimento.length, cid: cand.cid.length };
    } catch (e) {
      ampliada = { recortes: 0, cns: 0, cpf: 0, telefone: 0, procedimento: 0, cid: 0, erro: (e as Error).message };
      console.warn(`leitura ampliada falhou: ${(e as Error).message}`);
    }
  }

  // Procedimento pela SIGTAP inteira e CID mais próximo (preferindo os compatíveis com o procedimento).
  try {
    const refs = await fontes.referencias();
    const catRef: Catalogo = { ...cat, sigtap: refs.sigtap, cidsTodos: refs.cids };
    const descricao = leituras.map((l) => l.leitura.procedimento_descricao?.valor).find((d) => !!d) ?? null;
    res = votarProcedimento(res, cand.procedimento, catRef, descricao);
    const compat = res.procedimentoSigtap ? new Set(await fontes.compat([res.procedimentoSigtap.codigo])) : new Set<string>();
    res = decidirCid(res, cand.cid.map((c) => c.valor), catRef, compat);
  } catch (e) {
    console.warn(`referências SIGTAP indisponíveis: ${(e as Error).message}`);
  }

  const tipo = leituras.map((l) => l.leitura.tipo_documento).find((t) => t && t !== 'outro') ?? leituras[0]?.leitura.tipo_documento ?? null;
  const dados = { campos: res.campos, avisos: res.avisos, tipoDocumento: tipo, paginas: imgs.length, usouReserva, ampliada,
    procedimentoSigtap: res.procedimentoSigtap, leituras,
    duracaoMs: Date.now() - inicio };
  const modelo = usouReserva ? `${principal.modelo}+${reserva!.modelo}` : principal.modelo;
  if (!Object.keys(res.campos).length) {
    return { status: 'FALHA', modelo, dados,
      erro: tipo === 'outro' ? 'O documento não parece ser uma guia de encaminhamento' : 'Nenhum dado legível na imagem' };
  }
  return { status: 'EXTRAIDO', modelo, dados };
}
