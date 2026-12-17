import { auditar, Db, HttpErr, json, Row, Usuario } from './db';
import { cpfValido, urlAssinada } from './regras';

/**
 * Leitura automática da guia por IA, com o servidor de IA local da equipe.
 * Contrato completo em docs/ia-contrato.md. Resumo:
 *  - foto chega do celular → cria uma `extracao` (PENDENTE);
 *  - PUSH (se IA_URL configurado): o sistema envia {extracaoId, imagem.url assinada, callback} para a IA;
 *    a IA responde 200 com o resultado (síncrono) ou 202 e depois chama o callback;
 *  - PULL (sempre disponível): a IA pede a próxima extração pendente e devolve o resultado no callback;
 *  - o sistema valida/normaliza o resultado (CPF, CNS, datas, CID, procedimento, unidade) e o front
 *    preenche o formulário marcando "preenchido pela IA — confira". Nada é gravado na guia sem revisão humana.
 */

export interface ConfigIa {
  url?: string;        // endpoint da IA (modo push); ausente = só pull
  token?: string;      // segredo compartilhado: o sistema envia na chamada push e exige no pull
  baseUrl: string;     // URL pública do sistema (para montar links da imagem e do callback)
  segredo: string;     // assina os links de imagem
}

/** Campos que a IA deve tentar ler da guia de encaminhamento. */
export const CAMPOS_GUIA = [
  'pacienteNome', 'cpf', 'cns', 'nascimento', 'nomeMae', 'telefone',
  'unidadeSolicitante', 'procedimento', 'codigoSigtap', 'cid', 'dataSolicitacao', 'medico', 'crm', 'observacoes',
] as const;

const MAX_TENTATIVAS = 3;

async function sha256(txt: string) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function token() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** Comparação em tempo constante (não vaza o segredo por tempo de resposta). */
function iguais(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function leituraAtiva(db: Db) {
  const [p] = await db.query<{ valor: string }>(`SELECT valor FROM parametro WHERE chave = 'ia_leitura_ativa'`);
  return (p?.valor ?? '1') === '1';
}

/** Cria a extração para um anexo recebido. Devolve o id (ou null se a leitura por IA estiver desligada). */
export async function criarExtracao(db: Db, anexoId: string, capturaId: string | null, usuarioId: number | null) {
  if (!(await leituraAtiva(db))) return null;
  const [e] = await db.query<{ id: string }>(
    `INSERT INTO extracao (anexo_id, captura_id, usuario_id) VALUES ($1, $2, $3) RETURNING id`, [anexoId, capturaId, usuarioId]);
  return e.id;
}

/** Monta o pedido para a IA e gera um token de retorno novo (só o hash fica no banco). */
async function pedido(db: Db, ext: Row, cfg: ConfigIa) {
  const tk = token();
  await db.query(`UPDATE extracao SET callback_hash = $2 WHERE id = $1`, [ext.id, await sha256(tk)]);
  const [a] = await db.query(`SELECT mime, tamanho FROM anexo WHERE id = $1`, [ext.anexo_id]);
  return {
    extracaoId: ext.id,
    tipoDocumento: 'GUIA_ENCAMINHAMENTO_SUS',
    imagem: {
      url: cfg.baseUrl + (await urlAssinada(cfg.segredo, ext.anexo_id)),
      mime: a?.mime, tamanho: a?.tamanho, validaPorSegundos: 3600,
    },
    camposEsperados: CAMPOS_GUIA,
    callback: { url: `${cfg.baseUrl}/api/ia/extracoes/${ext.id}/resultado`, token: tk },
  };
}

/** PUSH: envia a extração para a IA. Usa uma tentativa; em falha volta para PENDENTE (ou ERRO após 3). */
export async function despachar(db: Db, cfg: ConfigIa, id: string) {
  if (!cfg.url) return; // sem IA_URL: a IA busca por pull
  const [ext] = await db.query(
    `UPDATE extracao SET status = 'ENVIADA', tentativas = tentativas + 1, enviada_em = now()
     WHERE id = $1 AND status = 'PENDENTE' RETURNING id, anexo_id, tentativas`, [id]);
  if (!ext) return;
  try {
    const corpo = await pedido(db, ext, cfg);
    const r = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {}) },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) throw new Error(`IA respondeu HTTP ${r.status}`);
    // 200 com resultado = modo síncrono; 202 (ou 200 sem campos) = a IA chamará o callback.
    const txt = await r.text();
    const json = txt ? (JSON.parse(txt) as Row) : null;
    if (json && (json.campos || json.status === 'ERRO')) await aplicarResultado(db, id, json);
  } catch (e) {
    const fim = ext.tentativas >= MAX_TENTATIVAS;
    await db.query(`UPDATE extracao SET status = $2, erro = $3 WHERE id = $1 AND status = 'ENVIADA'`,
      [id, fim ? 'ERRO' : 'PENDENTE', String((e as Error).message).slice(0, 300)]);
  }
}

/** Rotina (cron): reenvia pendentes e recupera as que ficaram presas com a IA (sem retorno em 10 min). */
export async function retentar(db: Db, cfg: ConfigIa) {
  await db.query(`UPDATE extracao SET status = CASE WHEN tentativas >= $1 THEN 'ERRO' ELSE 'PENDENTE' END,
      erro = COALESCE(erro, 'Sem retorno da IA em 10 minutos')
    WHERE status = 'ENVIADA' AND enviada_em < now() - interval '10 minutes'`, [MAX_TENTATIVAS]);
  if (!cfg.url) return 0;
  const pend = await db.query<{ id: string }>(
    `SELECT id FROM extracao WHERE status = 'PENDENTE' AND criada_em < now() - interval '30 seconds' ORDER BY criada_em LIMIT 20`);
  for (const p of pend) await despachar(db, cfg, p.id);
  return pend.length;
}

/** Autentica o servidor de IA (modo pull) pelo segredo compartilhado. */
export function autenticarIa(cfg: ConfigIa, authorization: string | undefined) {
  const [tipo, t] = (authorization ?? '').split(' ');
  if (!cfg.token || tipo !== 'Bearer' || !t || !iguais(t, cfg.token)) throw new HttpErr(401, 'Token da IA inválido');
}

/** PULL: a IA pega a próxima extração pendente (ou 204/null se não houver). */
export async function proximaParaIa(db: Db, cfg: ConfigIa) {
  return db.tx(async (tx) => {
    const [ext] = await tx.query(
      `SELECT id, anexo_id, tentativas FROM extracao WHERE status = 'PENDENTE' ORDER BY criada_em LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (!ext) return null;
    await tx.query(`UPDATE extracao SET status = 'ENVIADA', tentativas = tentativas + 1, enviada_em = now() WHERE id = $1`, [ext.id]);
    return pedido(tx, ext, cfg);
  });
}

/** Callback da IA (push assíncrono ou pull): valida o token de retorno do pedido e aplica o resultado. */
export async function receberResultado(db: Db, id: string, authorization: string | undefined, corpo: Row) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpErr(404, 'Extração não encontrada');
  const [tipo, t] = (authorization ?? '').split(' ');
  const [ext] = await db.query<{ callback_hash: string | null; status: string }>(
    `SELECT callback_hash, status FROM extracao WHERE id = $1`, [id]);
  if (!ext) throw new HttpErr(404, 'Extração não encontrada');
  if (tipo !== 'Bearer' || !t || !ext.callback_hash || !iguais(await sha256(t), ext.callback_hash)) {
    throw new HttpErr(401, 'Token de retorno inválido');
  }
  if (ext.status === 'CONCLUIDA') return { ok: true, jaConcluida: true };
  await aplicarResultado(db, id, corpo);
  return { ok: true };
}

async function aplicarResultado(db: Db, id: string, corpo: Row) {
  if (corpo.status === 'ERRO') {
    await db.query(`UPDATE extracao SET status = 'ERRO', erro = $2, modelo = $3, concluida_em = now() WHERE id = $1`,
      [id, String(corpo.erro ?? 'A IA não conseguiu ler a imagem').slice(0, 300), corpo.modelo ?? null]);
    return;
  }
  if (!corpo.campos || typeof corpo.campos !== 'object') throw new HttpErr(400, 'Resultado sem "campos"');
  const sugestao = await normalizar(db, corpo.campos as Row);
  await db.query(
    `UPDATE extracao SET status = 'CONCLUIDA', campos = $2::jsonb, sugestao = $3::jsonb, modelo = $4, erro = NULL, concluida_em = now()
     WHERE id = $1`, [id, JSON.stringify(corpo.campos), JSON.stringify(sugestao), String(corpo.modelo ?? '').slice(0, 100) || null]);
  const [e] = await db.query<{ usuario_id: number | null; nome: string | null }>(
    `SELECT e.usuario_id, u.nome FROM extracao e LEFT JOIN usuario u ON u.id = e.usuario_id WHERE e.id = $1`, [id]);
  const lidos = Object.values(sugestao).filter((c) => (c as Row)?.valor).length;
  await auditar(db, { sub: e?.usuario_id ?? 0, nome: 'IA local', ip: null }, 'CRIAR', 'extracao', id,
    `IA leu a guia (${lidos} campos${corpo.modelo ? `, modelo ${corpo.modelo}` : ''}) para ${e?.nome ?? 'usuário'}`);
}

// ---------- Validação e normalização do que a IA leu ----------
type Campo = { valor: unknown; confianca?: number | null };
const val = (c: unknown): Campo => (c && typeof c === 'object' && 'valor' in (c as Row) ? (c as Campo) : { valor: c ?? null });
const conf = (c: Campo) => (typeof c.confianca === 'number' && c.confianca >= 0 && c.confianca <= 1 ? c.confianca : null);
const texto = (v: unknown) => { const s = String(v ?? '').trim(); return s || null; };
const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/** Aceita AAAA-MM-DD, DD/MM/AAAA, DD-MM-AAAA e DD/MM/AA. */
function data(v: unknown): string | null {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let iso = m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  if (!iso && (m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    const ano = m[3].length === 2 ? (Number(m[3]) > 30 ? `19${m[3]}` : `20${m[3]}`) : m[3];
    iso = `${ano}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  if (!iso) return null;
  const d = new Date(iso + 'T12:00:00Z');
  return isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

/**
 * Converte o resultado bruto em sugestões para o formulário: cada campo vira
 * {valor, confianca, valido, motivo?, id?} — `id` quando casou com cadastro (unidade, procedimento, paciente).
 */
export async function normalizar(db: Db, bruto: Row) {
  const s: Row = {};
  const put = (k: string, c: Campo, valor: unknown, valido: boolean, extra: Row = {}) => {
    s[k] = { valor: valor ?? null, confianca: conf(c), valido: valor !== null && valor !== undefined && valido, ...extra };
  };

  for (const k of ['pacienteNome', 'nomeMae', 'medico', 'crm', 'observacoes']) {
    const c = val(bruto[k]); const t = texto(c.valor);
    put(k, c, t ? t.replace(/\s+/g, ' ') : null, !!t);
  }
  { const c = val(bruto.telefone); const d = digitos(c.valor); put('telefone', c, d || null, d.length >= 10 && d.length <= 11); }
  { // CPF: confere dígitos verificadores e se o paciente já existe.
    const c = val(bruto.cpf); const d = digitos(c.valor); const ok = d.length === 11 && cpfValido(d);
    const [p] = ok ? await db.query<{ id: string; nome: string }>(`SELECT id, nome FROM paciente WHERE cpf = $1`, [d]) : [];
    put('cpf', c, d || null, ok, ok ? {} : { motivo: 'CPF inválido ou ilegível' });
    if (p) s.pacienteExistente = { id: p.id, nome: p.nome };
  }
  { const c = val(bruto.cns); const d = digitos(c.valor); put('cns', c, d || null, d.length === 15, d && d.length !== 15 ? { motivo: 'CNS deve ter 15 dígitos' } : {});
    // Sem CPF válido, o paciente também é reconhecido pelo Cartão SUS (basta um dos dois).
    if (!s.pacienteExistente && d.length === 15) {
      const [p] = await db.query<{ id: string; nome: string }>(`SELECT id, nome FROM paciente WHERE cns = $1`, [d]);
      if (p) s.pacienteExistente = { id: p.id, nome: p.nome };
    }
  }
  for (const k of ['nascimento', 'dataSolicitacao']) {
    const c = val(bruto[k]); const d = data(c.valor);
    put(k, c, d, !!d && d <= new Date().toISOString().slice(0, 10), c.valor && !d ? { motivo: `Data ilegível: ${c.valor}` } : {});
  }
  { // CID: confere na tabela oficial (SIGTAP).
    const c = val(bruto.cid); const cod = String(c.valor ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    const [x] = cod ? await db.query<{ codigo: string; nome: string }>(`SELECT codigo, nome FROM cid WHERE codigo = $1`, [cod]) : [];
    put('cid', c, cod || null, !!x, x ? { nome: x.nome } : cod ? { motivo: 'CID não encontrado no SIGTAP' } : {});
  }
  { // Procedimento: primeiro pelo código SIGTAP; senão pelo nome, no catálogo do município.
    const cc = val(bruto.codigoSigtap); const cod = digitos(cc.valor);
    const cp = val(bruto.procedimento); const nome = texto(cp.valor);
    let [p] = cod.length === 10 ? await db.query<{ id: number; nome: string }>(`SELECT id, nome FROM procedimento WHERE sigtap_codigo = $1`, [cod]) : [];
    if (!p && nome) {
      [p] = await db.query<{ id: number; nome: string }>(
        `SELECT pr.id, pr.nome FROM procedimento pr LEFT JOIN sigtap s ON s.codigo = pr.sigtap_codigo
         WHERE unaccent(pr.nome) ILIKE '%' || unaccent($1) || '%' OR unaccent($1) ILIKE '%' || unaccent(pr.nome) || '%'
            OR unaccent(s.nome) ILIKE '%' || unaccent($1) || '%'
         ORDER BY length(pr.nome) LIMIT 1`, [nome]);
    }
    put('codigoSigtap', cc, cod || null, cod.length === 10);
    put('procedimento', cp.valor ? cp : cc, p?.nome ?? nome, !!p, p ? { id: p.id } : { motivo: 'Procedimento fora do catálogo: escolha manualmente' });
  }
  { // Unidade solicitante: casa pelo nome (ignora prefixos UBS/PSF/ESF).
    const c = val(bruto.unidadeSolicitante); const nome = texto(c.valor);
    const limpo = nome?.replace(/^(UBS|PSF|ESF|USF|UPA|CS)\s+/i, '') ?? null;
    const [u] = limpo ? await db.query<{ id: number; nome: string }>(
      `SELECT id, nome FROM unidade_saude WHERE unaccent(nome) ILIKE '%' || unaccent($1) || '%' ORDER BY length(nome) LIMIT 1`, [limpo]) : [];
    put('unidadeSolicitante', c, u?.nome ?? nome, !!u, u ? { id: u.id } : nome ? { motivo: 'Unidade não cadastrada: escolha manualmente' } : {});
  }
  return s;
}

/** Situação das leituras por anexo (para o front acompanhar e preencher o formulário). */
export async function extracoesDosAnexos(db: Db, anexoIds: string[]) {
  if (!anexoIds.length) return new Map<string, Row>();
  const rows = await db.query(
    `SELECT DISTINCT ON (anexo_id) id, anexo_id AS "anexoId", status, sugestao, erro, modelo, concluida_em AS "concluidaEm"
     FROM extracao WHERE anexo_id = ANY(string_to_array($1, ',')) ORDER BY anexo_id, criada_em DESC`, [anexoIds.join(',')]);
  for (const r of rows) r.sugestao = json(r.sugestao);
  return new Map(rows.map((r) => [r.anexoId as string, r]));
}

/** Pede (de novo) a leitura de um anexo da captura do próprio usuário — botão "Ler com IA". */
export async function pedirLeitura(db: Db, u: Usuario, anexoId: string) {
  const [a] = await db.query<{ captura_id: string | null }>(
    `SELECT a.captura_id FROM anexo a JOIN captura c ON c.id = a.captura_id WHERE a.id = $1 AND c.usuario_id = $2`, [anexoId, u.sub]);
  if (!a) throw new HttpErr(404, 'Imagem não encontrada');
  const id = await criarExtracao(db, anexoId, a.captura_id, u.sub);
  if (!id) throw new HttpErr(409, 'Leitura por IA está desligada nos parâmetros');
  return { id };
}
