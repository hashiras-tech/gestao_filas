import sharp from 'sharp';
import { DestinoLlm, config } from './config';

/**
 * Leitura ampliada dos campos de caixinhas (CNS, CPF, telefone).
 *
 * Na página inteira (foto de WhatsApp ~960 px) cada caixinha tem poucos pixels: o Gemma confunde a divisória com "1"
 * e perde dígitos espremidos. Num recorte ampliado ele lê certo — mas não sabe dizer ONDE está o campo (as caixas
 * que devolve caem em lugar errado). Então a página é varrida em recortes sobrepostos: cada campo aparece inteiro em
 * mais de um recorte, e cada recorte é lido separadamente. Quem decide é a votação (ver resolver.votar*).
 */

export type CampoCaixinha = 'cns' | 'cpf' | 'telefone' | 'procedimento' | 'cid';
export interface Candidato { valor: string; rotulo: string | null; recorte: number }

/** Recortes: 60% da largura × 20% da altura, passo de 40% × 10% (cada ponto da página cai em 2 a 4 recortes). */
const LARG = 0.6, ALT = 0.2, PASSO_X = 0.4, PASSO_Y = 0.1;
/** Lado maior do recorte enviado ao modelo. */
const LADO_RECORTE = 1600;
/** Leituras simultâneas no Ollama (dividido com o Malotes OCR). */
const PARALELO = 4;

const PROMPT = `Recorte AMPLIADO de uma guia do SUS. Procure SOMENTE estes campos do PACIENTE, preenchidos em caixinhas:
- "cns": Cartão Nacional de Saúde (CNS / Cartão SUS), 15 dígitos;
- "cpf": CPF do paciente, 11 dígitos;
- "telefone": Telefone de contato do paciente, com DDD (o DDD fica numa caixinha separada, à esquerda);
- "procedimento": "Código do procedimento" (SIGTAP), 10 dígitos, em caixinhas ou impresso; pode vir tabulado
  ("04.05.03.016-9", "04 05 03 016 9"): devolva só os dígitos juntos;
- "cid": "CID 10 principal", como escrito: UMA LETRA seguida de 2 ou 3 dígitos (ex.: "H33", "M16.9"). À mão, a letra
  costuma parecer número (H parece "17" ou "11", I parece "1", O parece "0", S parece "5", Z parece "2", B parece "8"):
  a primeira posição do CID é SEMPRE letra.

Regras:
- Só responda um campo se o RÓTULO impresso dele estiver visível neste recorte e TODAS as caixinhas dele aparecerem
  inteiras. Campo cortado na borda, sem rótulo, em branco ou de outra pessoa (profissional, médico, autorizador,
  "Nº documento do profissional"): valor null.
- As linhas verticais impressas entre as caixinhas NÃO são o dígito 1. "1" é um traço escrito à mão dentro da caixinha.
- Uma caixinha pode ter DOIS dígitos espremidos (normalmente a última): transcreva os dois.
- O CNS pode vir TABULADO: em grupos (ex.: "700 0018 2964 4704"), separados por espaço, tab, ponto ou traço, ou numa
  tabela com um dígito por célula e o rótulo no cabeçalho. Junte todos os grupos num número só; nunca devolva só um
  grupo. Se parte dos grupos estiver fora do recorte, o campo está cortado: valor null.
- Leia caixinha por caixinha, da esquerda para a direita. Devolva só os dígitos escritos à mão, sem inventar nem
  completar. "rotulo": copie o rótulo impresso do campo.`;

const item = {
  type: 'object',
  properties: { valor: { type: ['string', 'null'] }, rotulo: { type: ['string', 'null'] } },
  required: ['valor', 'rotulo'],
};
const SCHEMA = {
  type: 'object',
  properties: { cns: item, cpf: item, telefone: item, procedimento: item, cid: item },
  required: ['cns', 'cpf', 'telefone', 'procedimento', 'cid'],
};

/** Lê os recortes de uma página e devolve todos os números candidatos por campo (sem decidir nada). */
export async function lerAmpliado(destino: DestinoLlm, pagina: Buffer): Promise<Record<CampoCaixinha, Candidato[]> & { recortes: number }> {
  const { width: W = 0, height: H = 0 } = await sharp(pagina).metadata();
  const recortes: { left: number; top: number; width: number; height: number }[] = [];
  for (let y = 0; y + ALT <= 1.0001; y += PASSO_Y) {
    for (let x = 0; x + LARG <= 1.0001; x += PASSO_X) {
      recortes.push({ left: Math.round(x * W), top: Math.round(y * H), width: Math.round(LARG * W), height: Math.round(ALT * H) });
    }
  }
  const saida: Record<CampoCaixinha, Candidato[]> = { cns: [], cpf: [], telefone: [], procedimento: [], cid: [] };
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < recortes.length) {
      const i = proximo++;
      const r = recortes[i];
      const img = await sharp(pagina)
        .extract({ left: r.left, top: r.top, width: Math.min(r.width, W - r.left), height: Math.min(r.height, H - r.top) })
        .resize({ width: LADO_RECORTE, height: LADO_RECORTE, fit: 'inside', kernel: 'lanczos3' })
        .sharpen()
        .jpeg({ quality: 92 })
        .toBuffer();
      const lido = await chamar(destino, img);
      for (const c of ['cns', 'cpf', 'telefone', 'procedimento', 'cid'] as const) {
        // CID guarda letras e dígitos (a letra é o que mais se confunde); os demais, só dígitos.
        const bruto = String(lido?.[c]?.valor ?? '');
        const v = c === 'cid' ? bruto.toUpperCase().replace(/[^A-Z0-9]/g, '') : bruto.replace(/\D/g, '');
        if (v) saida[c].push({ valor: v, rotulo: lido[c]?.rotulo ?? null, recorte: i });
      }
    }
  };
  await Promise.all(Array.from({ length: PARALELO }, trabalhador));
  return { ...saida, recortes: recortes.length };
}

async function chamar(destino: DestinoLlm, img: Buffer): Promise<Record<CampoCaixinha, { valor: string | null; rotulo: string | null }>> {
  const r = await fetch(`${destino.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(destino.apiKey ? { Authorization: `Bearer ${destino.apiKey}` } : {}) },
    signal: AbortSignal.timeout(config.timeoutMs),
    body: JSON.stringify({
      model: destino.modelo, temperature: 0, ...destino.extra,
      messages: [{ role: 'user', content: [
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${img.toString('base64')}` } },
        { type: 'text', text: PROMPT },
      ] }],
      response_format: { type: 'json_schema', json_schema: { name: 'caixinhas', schema: SCHEMA, strict: true } },
    }),
  });
  if (!r.ok) throw new Error(`${destino.modelo} (leitura ampliada) HTTP ${r.status}`);
  const txt = ((await r.json()) as { choices: { message: { content: string } }[] }).choices?.[0]?.message?.content ?? '{}';
  try { return JSON.parse(txt.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return {} as never; }
}
