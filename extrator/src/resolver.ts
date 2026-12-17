import { cidCodigo, cnsValido, cpfValido, dataIso, hojeBrasil, normalizar, soDigitos } from '../../api/src/core/validacao';
import { CampoLido, LeituraGuia, Lido } from './prompt';

/**
 * Converte a leitura do modelo nos campos do formulário "Nova guia" (web/.../nova-guia.component.ts, tipo Campo),
 * validando documentos/datas e casando unidade e procedimento com o catálogo do sistema.
 * Campo que não passa na validação fica vazio (ou com confiança 0) e gera um aviso para o revisor.
 */

export type CampoForm =
  | 'cpf' | 'cns' | 'nome' | 'nascimento' | 'telefone' | 'nomeMae' | 'unidadeId' | 'especialidadeId' | 'procedimentoId'
  | 'cid' | 'dataSolicitacao' | 'medico';

export interface ValorCampo {
  valor: string;
  /** 0–1: certeza do modelo combinada com a validação. */
  confianca: number;
  /** Texto como lido na guia (para unidade/procedimento, que viram id). */
  lido?: string;
}

export interface Catalogo {
  unidades: { id: number; nome: string }[];
  /** Catálogo do município (o que o formulário deixa escolher). */
  procedimentos: { id: number; nome: string; sigtapCodigo: string; especialidadeId: number }[];
  cids: string[];
  /** Tabela SIGTAP inteira (código → nome): valida o código lido mesmo fora do catálogo do município. */
  sigtap?: Map<string, string>;
  /** Todos os CIDs do SIGTAP (categorias de 3 e subcategorias de 4). */
  cidsTodos?: Set<string>;
}

export interface Resultado {
  campos: Partial<Record<CampoForm, ValorCampo>>;
  avisos: string[];
  /** Dígitos como a página inteira leu (mesmo inválidos): âncora para escolher entre os recortes ampliados. */
  brutos: Partial<Record<'cns' | 'cpf' | 'telefone' | 'procedimento' | 'cid', string>>;
  /** Procedimento identificado na SIGTAP (pode não estar no catálogo do município). */
  procedimentoSigtap?: { codigo: string; nome: string; confianca: number; noCatalogo: boolean };
  /** Documentos de profissionais (médico, autorizador...): nunca podem ir para os campos do paciente. */
  excluir: string[];
  /** Campos que não passaram na validação: motivo para pedir leitura ao modelo reserva. */
  invalidos: CampoLido[];
}

const conf = (l: Lido | undefined) => Math.max(0, Math.min(1, Number(l?.confianca) || 0));
const texto = (l: Lido | undefined) => {
  const v = String(l?.valor ?? '').trim();
  return v && !/^(null|n\/?a|-+|_+)$/i.test(v) ? v : null;
};

/** Semelhança por palavras (sem acento, ignorando palavras curtas): 0–1. */
export function semelhanca(a: string, b: string): number {
  const SINON: Record<string, string> = { sta: 'santa', sto: 'santo', s: 'sao', hosp: 'hospital', cs: 'centro saude' };
  const pal = (s: string) => new Set(normalizar(s).split(' ').map((w) => SINON[w] ?? w).join(' ').split(' ').filter((w) => w.length > 2));
  const A = pal(a), B = pal(b);
  if (!A.size || !B.size) return 0;
  let comum = 0;
  for (const w of A) if (B.has(w)) comum++;
  return comum / Math.min(A.size, B.size) * (comum / Math.max(A.size, B.size)) ** 0.25;
}

/** a e b diferem por no máximo uma inserção, remoção ou troca de caractere (e não são iguais). */
export function distancia1(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, dif = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++dif > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else { i++; j++; }
  }
  return dif + (a.length - i) + (b.length - j) <= 1;
}

function melhor<T>(lista: T[], nome: (x: T) => string, alvo: string): { item: T; nota: number } | null {
  let top: { item: T; nota: number } | null = null;
  for (const item of lista) {
    const nota = semelhanca(alvo, nome(item));
    if (!top || nota > top.nota) top = { item, nota };
  }
  return top;
}

export function resolver(l: LeituraGuia, cat: Catalogo, hoje = hojeBrasil()): Resultado {
  const campos: Resultado['campos'] = {};
  const avisos: string[] = [];
  const invalidos: CampoLido[] = [];
  const excluir = String(l.documentos_profissionais?.valor ?? '').split(/[;,\n]+/).map(soDigitos).filter((d) => d.length >= 11);

  // ---- Paciente ----
  const nome = texto(l.paciente_nome);
  if (nome && !/\d/.test(nome)) campos.nome = { valor: nome.toUpperCase().replace(/\s+/g, ' '), confianca: conf(l.paciente_nome) };

  let cpf = soDigitos(texto(l.paciente_cpf));
  let cns = soDigitos(texto(l.paciente_cns));
  let cpfConf = conf(l.paciente_cpf), cnsConf = conf(l.paciente_cns);
  // Número no campo trocado: 15 dígitos é CNS, 11 é CPF.
  if (cpf.length === 15 && !cns) { [cns, cnsConf, cpf] = [cpf, cpfConf, '']; avisos.push('Número de 15 dígitos lido como CPF foi movido para CNS'); }
  if (cns.length === 11 && !cpf) { [cpf, cpfConf, cns] = [cns, cnsConf, '']; avisos.push('Número de 11 dígitos lido como CNS foi movido para CPF'); }
  if (/profission|m[eé]dic|solicitante|autoriz|crm/i.test(String(l.paciente_cpf?.rotulo ?? ''))) {
    if (cpf) avisos.push('CPF lido parecia ser do profissional e foi descartado');
    cpf = '';
  }
  if (cpf) {
    if (cpfValido(cpf)) campos.cpf = { valor: cpf, confianca: cpfConf };
    else {
      // Mantém os dígitos para o revisor corrigir (o cadastro recusa CPF inválido de qualquer forma).
      campos.cpf = { valor: cpf, confianca: 0 };
      avisos.push(`CPF lido (${cpf.length} dígitos) não confere no dígito verificador`);
      invalidos.push('paciente_cpf');
    }
  }
  if (cns) {
    if (cnsValido(cns)) campos.cns = { valor: cns, confianca: cnsConf };
    else {
      // CNS não tem dígito conferido no cadastro: valor errado não pode ir preenchido.
      avisos.push(`CNS lido não é válido (${cns}); confira na imagem`);
      invalidos.push('paciente_cns');
    }
  }

  const nasc = dataIso(texto(l.data_nascimento));
  if (nasc && nasc > '1900-01-01' && nasc <= hoje) campos.nascimento = { valor: nasc, confianca: conf(l.data_nascimento) };
  else if (texto(l.data_nascimento)) avisos.push(`Data de nascimento ilegível ou inválida ("${texto(l.data_nascimento)}")`);

  const tel = soDigitos(texto(l.paciente_telefone)).replace(/^0(?=\d{10,11}$)/, '');
  if (tel.length >= 8 && tel.length <= 11) {
    // Sem dígito verificador e escrito em caixinhas (divisória lida como "1", dois dígitos numa caixinha): nunca passa
    // de 70%, para o revisor sempre conferir. Formato fora do padrão brasileiro cai mais.
    const formatoOk = (tel.length === 11 && tel[2] === '9') || (tel.length === 10 && /[2-5]/.test(tel[2]));
    campos.telefone = { valor: tel, confianca: Math.min(0.7, conf(l.paciente_telefone)) * (formatoOk ? 1 : 0.5) };
    if (!formatoOk) avisos.push(`Telefone lido (${tel}) fora do formato DDD + 8 ou 9 dígitos: confira`);
  } else if (tel) avisos.push(`Telefone ilegível ("${tel}")`);

  const mae = texto(l.nome_mae);
  if (mae && !/\d/.test(mae)) campos.nomeMae = { valor: mae.toUpperCase().replace(/\s+/g, ' '), confianca: conf(l.nome_mae) };

  // ---- Unidade solicitante (catálogo não tem CNES: casa por nome) ----
  const unidLida = texto(l.unidade_solicitante);
  if (unidLida) {
    const m = melhor(cat.unidades, (u) => u.nome, unidLida);
    if (m && m.nota >= 0.5) campos.unidadeId = { valor: String(m.item.id), confianca: conf(l.unidade_solicitante) * m.nota, lido: unidLida };
    else avisos.push(`Unidade "${unidLida}" não encontrada no cadastro`);
  }

  // ---- Procedimento: código SIGTAP primeiro, depois descrição ----
  const cod = soDigitos(texto(l.procedimento_codigo));
  const descr = texto(l.procedimento_descricao);
  let proc = cod.length === 10 ? cat.procedimentos.find((p) => p.sigtapCodigo === cod) : undefined;
  let procConf = conf(l.procedimento_codigo);
  if (!proc && cod) {
    // Caixinhas: é comum o modelo ler um dígito a mais, a menos ou trocado. Um único código do catálogo a 1 edição → sugere.
    const perto = cat.procedimentos.filter((p) => distancia1(cod, p.sigtapCodigo));
    if (perto.length === 1) {
      proc = perto[0];
      procConf = Math.min(conf(l.procedimento_codigo), 0.5);
      avisos.push(`Código lido "${cod}"; o mais próximo no catálogo é ${proc.sigtapCodigo}: confira na guia`);
    } else {
      avisos.push(cod.length === 10 ? `Código SIGTAP ${cod} não está no catálogo do município` : `Código do procedimento ilegível ("${cod}")`);
      if (cod.length !== 10) invalidos.push('procedimento_codigo');
    }
  }
  // Código bateu mas a descrição escrita é de outra coisa: provável dígito trocado → confiança baixa para o revisor olhar.
  if (proc && descr && semelhanca(descr, proc.nome) < 0.3) {
    procConf = Math.min(procConf, 0.4);
    avisos.push(`Código ${proc.sigtapCodigo} é "${proc.nome}", mas a descrição na guia é "${descr}": confira`);
  }
  if (!proc && descr) {
    const m = melhor(cat.procedimentos, (p) => p.nome, descr);
    if (m && m.nota >= 0.5) { proc = m.item; procConf = conf(l.procedimento_descricao) * m.nota * 0.8; }
  }
  if (proc) {
    const lido = [cod, descr].filter(Boolean).join(' — ');
    campos.procedimentoId = { valor: String(proc.id), confianca: procConf, lido };
    campos.especialidadeId = { valor: String(proc.especialidadeId), confianca: procConf };
  }

  // ---- CID, data da solicitação, médico ----
  const cidLido = texto(l.cid_principal);
  if (cidLido) {
    const c = cidCodigo(cidLido);
    // Guia costuma trazer só a categoria ("H33") e o SIGTAP pode ter só subcategorias ("H330"...): aí o revisor escolhe.
    const subs = cat.cids.filter((x) => x !== c && x.startsWith(c));
    if (cat.cids.includes(c)) campos.cid = { valor: c, confianca: conf(l.cid_principal) };
    else if (c.length === 3 && subs.length) avisos.push(`CID "${cidLido}" incompleto: escolha a subcategoria (${subs.slice(0, 5).join(', ')}${subs.length > 5 ? '…' : ''})`);
    else avisos.push(`CID "${cidLido}" não encontrado`);
  }

  const sol = dataIso(texto(l.data_solicitacao));
  if (sol && sol <= hoje && sol >= '2000-01-01') campos.dataSolicitacao = { valor: sol, confianca: conf(l.data_solicitacao) };
  else if (texto(l.data_solicitacao)) avisos.push(`Data da solicitação ilegível ou inválida ("${texto(l.data_solicitacao)}")`);

  const med = texto(l.medico_solicitante);
  if (med && !/\d{4,}/.test(med)) campos.medico = { valor: med.toUpperCase().replace(/\s+/g, ' '), confianca: conf(l.medico_solicitante) };

  // Documento de profissional não é do paciente.
  if (campos.cpf && excluir.includes(campos.cpf.valor)) { delete campos.cpf; avisos.push('CPF lido era de um profissional e foi descartado'); }
  if (campos.cns && excluir.includes(campos.cns.valor)) { delete campos.cns; avisos.push('CNS lido era de um profissional e foi descartado'); }

  for (const c of Object.values(campos)) c.confianca = Math.round(c.confianca * 100) / 100;
  const brutos: Resultado['brutos'] = {};
  if (cns && !excluir.includes(cns)) brutos.cns = cns;
  if (cpf && !excluir.includes(cpf)) brutos.cpf = cpf;
  if (tel) brutos.telefone = tel;
  if (cod) brutos.procedimento = cod;
  if (cidLido) brutos.cid = cidLido;
  return { campos, avisos, invalidos, brutos, excluir };
}

/** CIDs candidatos a conferir no catálogo (código como lido, sem ponto). */
export const cidsCandidatos = (l: LeituraGuia) => {
  const c = cidCodigo(texto(l.cid_principal));
  return c ? [c] : [];
};

/** Junta duas leituras (páginas ou modelos): por campo, fica a que valida; empate → maior confiança. */
export function combinar(a: Resultado, b: Resultado): Resultado {
  const campos = { ...a.campos };
  for (const [k, v] of Object.entries(b.campos) as [CampoForm, ValorCampo][]) {
    const atual = campos[k];
    if (!atual || v.confianca > atual.confianca) campos[k] = v;
  }
  // procedimento e especialidade andam juntos
  if (campos.procedimentoId === b.campos.procedimentoId && b.campos.especialidadeId) campos.especialidadeId = b.campos.especialidadeId;
  const invalidos = a.invalidos.filter((c) => b.invalidos.includes(c));
  const brutos = { ...b.brutos, ...a.brutos };
  const procedimentoSigtap = a.procedimentoSigtap ?? b.procedimentoSigtap;
  const excluir = [...new Set([...a.excluir, ...b.excluir])];
  const avisos = [...new Set([...a.avisos, ...b.avisos])].filter((av) => {
    // aviso de um campo que a outra leitura resolveu não interessa
    if (/^CPF/.test(av) && campos.cpf?.confianca) return false;
    if (/^CNS/.test(av) && campos.cns) return false;
    if (/^Data de nascimento/.test(av) && campos.nascimento) return false;
    if (/^Data da solicitação/.test(av) && campos.dataSolicitacao) return false;
    if (/^Código (SIGTAP|do procedimento)/.test(av) && campos.procedimentoId) return false;
    if (/^Unidade/.test(av) && campos.unidadeId) return false;
    if (/^CID/.test(av) && campos.cid) return false;
    return true;
  });
  return { campos, avisos, invalidos, brutos, excluir, procedimentoSigtap };
}

// ---------- Votação da leitura ampliada (caixinhas) ----------

/** Números "de exemplo" que o modelo inventa quando não há nada para ler. */
const SUSPEITO = /(\d)\1{6,}|01234567|12345678|23456789|34567890|98765432|87654321|76543210/;
const DO_PROFISSIONAL = /profission|m[eé]dic|solicitante|autoriz|crm|coren|executante/i;

export interface CandidatoCaixinha { valor: string; rotulo: string | null }

/** Contagem de votos por valor, só com os candidatos aceitos. */
function contar(lista: string[]): [string, number][] {
  const m = new Map<string, number>();
  for (const v of lista) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

const telefoneOk = (t: string) =>
  /^[1-9][1-9]/.test(t) && ((t.length === 11 && t[2] === '9') || (t.length === 10 && /[2-5]/.test(t[2])));

/**
 * Decide CNS, CPF e telefone juntando a leitura da página inteira com os recortes ampliados.
 * - CNS/CPF: só contam números que passam no dígito verificador (número inventado quase nunca passa).
 * - Telefone (sem verificador): precisa ser lido IGUAL em pelo menos 2 leituras; senão fica com confiança baixa.
 * Números do profissional e sequências "de exemplo" são descartados.
 */
/**
 * Caixinhas com dígitos repetidos ("0|0|0|0") fazem o modelo ler um a mais ou a menos. Testa só esse erro:
 * remover um dígito que repete o vizinho, ou duplicar um dígito. Aceita se UM único resultado passar no verificador.
 */
export function repararRepeticao(v: string, tamanho: number, valido: (x: string) => boolean): string | null {
  const opcoes = new Set<string>();
  if (v.length === tamanho + 1) {
    for (let i = 0; i < v.length; i++) if (v[i] === v[i - 1] || v[i] === v[i + 1]) opcoes.add(v.slice(0, i) + v.slice(i + 1));
  } else if (v.length === tamanho - 1) {
    for (let i = 0; i < v.length; i++) opcoes.add(v.slice(0, i) + v[i] + v.slice(i));
  } else return null;
  const ok = [...opcoes].filter(valido);
  return ok.length === 1 ? ok[0] : null;
}

/** Distância de edição (inserções, remoções e trocas). */
export function distancia(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let ant = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, ant + (a[i - 1] === b[j - 1] ? 0 : 1));
      ant = tmp;
    }
  }
  return d[b.length];
}

/**
 * Escolhe um valor entre candidatos já filtrados.
 * - Um só valor: confiança pelos votos.
 * - Vários valores válidos e diferentes (ex.: CNS do paciente e do médico): vence o mais parecido com o que a página
 *   inteira leu (ela sabe QUAL é o campo do paciente, só erra dígitos); confiança baixa e aviso, sempre.
 */
function escolher(
  valores: string[], ancoraLida: string | undefined, tamanhos: number[], nome: string, altaUnanime: number, altaUmVoto: number, conflito: number,
  penalizarLonge = true,
) {
  const votos = contar(valores);
  if (!votos.length) return null;
  // Leitura da página com tamanho absurdo (ex.: 26 dígitos para um CNS) não serve de referência.
  const ancora = ancoraLida && tamanhos.some((t) => Math.abs(ancoraLida.length - t) <= 2) ? ancoraLida : undefined;
  const longeDaAncora = (v: string) => penalizarLonge && ancora !== undefined && distancia(v, ancora) > Math.max(4, Math.round(ancora.length * 0.4));
  if (votos.length === 1) {
    const [v, n] = votos[0];
    if (longeDaAncora(v)) return { valor: v, confianca: conflito, aviso: `${nome} da leitura ampliada (${v}) difere muito da leitura da página (${ancora}); confira` };
    return { valor: v, confianca: n >= 2 ? altaUnanime : altaUmVoto, aviso: null };
  }
  const ordenados = ancora
    ? [...votos].sort((a, b) => distancia(a[0], ancora) - distancia(b[0], ancora) || b[1] - a[1])
    : votos;
  const v = ordenados[0][0];
  return { valor: v, confianca: conflito, aviso: `${nome}: leituras diferentes (${votos.slice(0, 3).map(([x]) => x).join(' / ')}); confira na guia` };
}

export function votarCaixinhas(base: Resultado, cand: Record<'cns' | 'cpf' | 'telefone', CandidatoCaixinha[]>): Resultado {
  const campos = { ...base.campos };
  let avisos = [...base.avisos];
  const proibido = new Set(base.excluir);
  const aceito = (c: CandidatoCaixinha) => !SUSPEITO.test(c.valor) && !DO_PROFISSIONAL.test(c.rotulo ?? '') && !proibido.has(c.valor);
  const norm = (t: string) => t.replace(/^0(?=\d{10,11}$)/, '');

  // Só os recortes votam; a leitura da página inteira é a âncora (sabe qual campo é, mas erra dígitos).
  const lidosCns = cand.cns.filter(aceito).map((c) => c.valor);
  const validosCns = lidosCns.filter(cnsValido);
  const reparadosCns = lidosCns.filter((v) => !cnsValido(v)).map((v) => repararRepeticao(v, 15, cnsValido))
    .filter((v): v is string => !!v && !proibido.has(v));
  // 15 dígitos + dígito verificador válido + nenhum outro concorrente = confiável (o verificador é a prova).
  const cns = escolher([...validosCns, ...reparadosCns], base.brutos.cns ?? campos.cns?.valor, [15], 'CNS', 0.95, 0.9, 0.4);
  if (cns) { campos.cns = { valor: cns.valor, confianca: cns.confianca }; avisos = avisos.filter((a) => !/^CNS/.test(a)); if (cns.aviso) avisos.push(cns.aviso); }

  const lidosCpf = cand.cpf.filter(aceito).map((c) => c.valor);
  const validosCpf = lidosCpf.filter(cpfValido);
  const reparadosCpf = lidosCpf.filter((v) => !cpfValido(v)).map((v) => repararRepeticao(v, 11, cpfValido))
    .filter((v): v is string => !!v && !proibido.has(v));
  const cpf = escolher([...validosCpf, ...reparadosCpf], base.brutos.cpf ?? campos.cpf?.valor, [11], 'CPF', 0.95, 0.9, 0.4);
  if (cpf) { campos.cpf = { valor: cpf.valor, confianca: cpf.confianca }; avisos = avisos.filter((a) => !/^CPF/.test(a)); if (cpf.aviso) avisos.push(cpf.aviso); }

  const tels = cand.telefone.filter(aceito).map((c) => norm(c.valor)).filter(telefoneOk);
  const tel = escolher(tels, base.brutos.telefone ?? campos.telefone?.valor, [10, 11], 'Telefone', 0.7, 0.4, 0.4);
  if (tel) {
    campos.telefone = { valor: tel.valor, confianca: tel.confianca };
    avisos = avisos.filter((a) => !/^Telefone/.test(a));
    if (tel.aviso) avisos.push(tel.aviso);
    else if (tel.confianca < 0.7) avisos.push(`Telefone sem confirmação na leitura ampliada (${tel.valor}); confira`);
  }
  return { ...base, campos, avisos };
}

// ---------- Código do procedimento (SIGTAP) ----------

/**
 * A descrição escrita combina com o nome SIGTAP? Aceita abreviação médica por prefixo ("FACO" → FACOEMULSIFICAÇÃO,
 * "ARTROPLAST" → ARTROPLASTIA): basta uma palavra de 4+ letras da descrição ser início de uma palavra do nome.
 */
export function descricaoCombina(descricao: string, nome: string): boolean {
  if (semelhanca(descricao, nome) >= 0.2) return true;
  const pal = (x: string) => normalizar(x).split(' ').filter((w) => w.length >= 4);
  const doNome = pal(nome);
  return pal(descricao).some((d) => doNome.some((n) => n.startsWith(d) || d.startsWith(n)));
}

const fmtSigtap = (c: string) => `${c.slice(0, 2)}.${c.slice(2, 4)}.${c.slice(4, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;

/**
 * Decide o código do procedimento: votação dos recortes ampliados (sem recortes, vale a leitura da página).
 * "Dígito verificador" do código = existir na tabela SIGTAP; com 1 dígito errado, aceita o único código SIGTAP a 1
 * edição. Depois casa com o catálogo do município (procedimentoId) e confere com a descrição escrita na guia.
 */
export function votarProcedimento(base: Resultado, cand: CandidatoCaixinha[], cat: Catalogo, descricao?: string | null): Resultado {
  const sig = cat.sigtap;
  if (!sig?.size) return base;
  const lidos = (cand.length ? cand.map((c) => c.valor) : base.brutos.procedimento ? [base.brutos.procedimento] : [])
    .map((v) => v.replace(/\D/g, '')).filter((v) => v.length >= 9 && v.length <= 11);
  if (!lidos.length) return base;
  const validos = lidos.filter((v) => sig.has(v));
  const codigos = [...sig.keys()];
  const reparados = lidos.filter((v) => !sig.has(v)).map((v) => {
    const perto = codigos.filter((k) => distancia1(v, k));
    return perto.length === 1 ? perto[0] : null;
  }).filter((v): v is string => !!v);
  // Só há um campo de código na guia: a âncora (página inteira) só desempata; quem confere é a descrição escrita.
  const ch = escolher([...validos, ...reparados], base.brutos.procedimento, [10], 'Código do procedimento', 0.95, 0.9, 0.4, false);
  if (!ch) return base;

  const campos = { ...base.campos };
  let avisos = base.avisos.filter((a) => !/^Código/.test(a));
  if (ch.aviso) avisos.push(ch.aviso);
  const nome = sig.get(ch.valor)!;
  let confianca = ch.confianca;
  if (descricao && !descricaoCombina(descricao, nome)) {
    confianca = Math.min(confianca, 0.7);
    avisos.push(`Código ${fmtSigtap(ch.valor)} é "${nome}", mas a descrição na guia é "${descricao}": confira`);
  }
  const doMunicipio = cat.procedimentos.find((p) => p.sigtapCodigo === ch.valor);
  if (doMunicipio) {
    campos.procedimentoId = { valor: String(doMunicipio.id), confianca, lido: `${fmtSigtap(ch.valor)} — ${nome}` };
    campos.especialidadeId = { valor: String(doMunicipio.especialidadeId), confianca };
  } else {
    delete campos.procedimentoId;
    delete campos.especialidadeId;
    avisos.push(`Procedimento ${fmtSigtap(ch.valor)} — ${nome} (SIGTAP) não está no catálogo do município: cadastre-o para poder selecionar`);
  }
  return { ...base, campos, avisos, procedimentoSigtap: { codigo: ch.valor, nome, confianca, noCatalogo: !!doMunicipio } };
}

// ---------- CID mais próximo na tabela SIGTAP ----------

/** Algarismos que, à mão, parecem a letra do CID. */
const LETRA_PARECIDA: Record<string, string> = { '1': 'IHLTJ', '7': 'TZF', '0': 'OD', '5': 'S', '8': 'B', '2': 'Z', '6': 'G', '9': 'G', '4': 'A', '3': 'B' };
/** Letras que, à mão, parecem algarismo (na parte numérica do CID). */
const DIGITO_PARECIDO: Record<string, string> = { O: '0', D: '0', Q: '0', I: '1', L: '1', T: '7', Z: '2', S: '5', B: '8', G: '6', A: '4' };

/** Leituras possíveis de um CID manuscrito, com o "custo" de cada troca (0 = lido exatamente). */
export function interpretacoesCid(lido: string): { codigo: string; custo: number }[] {
  const s = lido.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const out = new Map<string, number>();
  const add = (c: string, custo: number) => { if (/^[A-Z]\d{2,3}$/.test(c) && (out.get(c) ?? 99) > custo) out.set(c, custo); };
  for (const k of [1, 2]) {
    const prefixo = s.slice(0, k);
    const restoLido = s.slice(k);
    let custoResto = 0;
    const resto = [...restoLido].map((ch) => (/\d/.test(ch) ? ch : (custoResto++, DIGITO_PARECIDO[ch] ?? '?'))).join('');
    if (resto.includes('?') || resto.length < 2 || resto.length > 3) continue;
    if (k === 1) {
      if (/[A-Z]/.test(prefixo)) add(prefixo + resto, custoResto);
      for (const l of LETRA_PARECIDA[prefixo] ?? '') add(l + resto, 1 + custoResto);
    } else if (/^[1I7TL|]{2}$/.test(prefixo)) {
      add('H' + resto, 1 + custoResto); // "H" manuscrito lido como dois traços: "17", "11", "II"...
    }
  }
  return [...out.entries()].map(([codigo, custo]) => ({ codigo, custo })).sort((a, b) => a.custo - b.custo);
}

/**
 * Decide o CID: junta a leitura da página e as dos recortes, gera as leituras possíveis (letra confundida com número),
 * fica só com as que existem na SIGTAP e prefere as COMPATÍVEIS com o procedimento (tabela sigtap_cid).
 */
export function decidirCid(base: Resultado, lidosRecortes: string[], cat: Catalogo, compativeis: Set<string>): Resultado {
  const existe = (c: string) => cat.cidsTodos?.has(c) || cat.cids.includes(c);
  const compativel = (c: string) => compativeis.has(c) || [...compativeis].some((x) => x.startsWith(c) || c.startsWith(x));
  const lidos = [base.brutos.cid, ...lidosRecortes].filter((x): x is string => !!x);
  if (!lidos.length || !(cat.cidsTodos?.size || cat.cids.length)) return base;

  const pontos = new Map<string, { votos: number; custo: number }>();
  for (const l of lidos) {
    for (const { codigo, custo } of interpretacoesCid(l)) {
      if (!existe(codigo)) continue;
      const p = pontos.get(codigo) ?? { votos: 0, custo };
      pontos.set(codigo, { votos: p.votos + 1, custo: Math.min(p.custo, custo) });
    }
  }
  const campos = { ...base.campos };
  let avisos = base.avisos.filter((a) => !/^CID/.test(a));
  if (!pontos.size) {
    delete campos.cid;
    avisos.push(`CID "${base.brutos.cid ?? lidos[0]}" não encontrado na SIGTAP: confira na guia`);
    return { ...base, campos, avisos };
  }
  const nota = (c: string, p: { votos: number; custo: number }) => p.votos - 1.5 * p.custo + (compativeis.size && compativel(c) ? 3 : 0);
  const ordem = [...pontos.entries()].sort((a, b) => nota(b[0], b[1]) - nota(a[0], a[1]));
  const [codigo, p] = ordem[0];
  const empate = ordem[1] && nota(ordem[1][0], ordem[1][1]) === nota(codigo, p);
  const ehCompat = compativeis.size > 0 && compativel(codigo);
  let confianca = p.custo === 0 ? (ehCompat ? 0.95 : 0.9) : ehCompat ? 0.85 : 0.6;
  if (empate) confianca = 0.4;
  campos.cid = { valor: codigo, confianca };
  const lidoComo = base.brutos.cid ?? lidos[0];
  if (empate) avisos.push(`CID: leituras possíveis ${ordem.slice(0, 3).map(([c]) => c).join(' / ')}; confira na guia`);
  else if (p.custo > 0 && !ehCompat) avisos.push(`CID lido "${lidoComo}" interpretado como ${codigo}: confira na guia`);
  if (compativeis.size && !ehCompat) avisos.push(`CID ${codigo} não consta como compatível com o procedimento na SIGTAP`);
  return { ...base, campos, avisos };
}
