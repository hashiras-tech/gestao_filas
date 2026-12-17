import { DestinoLlm, config } from './config';
import { LeituraGuia, SCHEMA_GUIA, SYSTEM_PROMPT, USER_PROMPT } from './prompt';

/** Cliente OpenAI-compatível: o mesmo serve ao Ollama (Gemma) e ao vLLM (Qwen3-VL). */
export async function lerGuia(destino: DestinoLlm, imagemJpeg: Buffer): Promise<LeituraGuia> {
  const resposta = await fetch(`${destino.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(destino.apiKey ? { Authorization: `Bearer ${destino.apiKey}` } : {}) },
    signal: AbortSignal.timeout(config.timeoutMs),
    body: JSON.stringify({
      model: destino.modelo,
      temperature: 0,
      ...destino.extra,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imagemJpeg.toString('base64')}` } },
            { type: 'text', text: USER_PROMPT },
          ],
        },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'guia', schema: SCHEMA_GUIA, strict: true } },
    }),
  });
  // Nunca incluir o corpo da requisição (imagem do paciente) em erro ou log.
  if (!resposta.ok) throw new Error(`${destino.modelo} respondeu HTTP ${resposta.status}: ${(await resposta.text()).slice(0, 200)}`);
  const corpo = (await resposta.json()) as { choices: { message: { content: string } }[] };
  const txt = corpo.choices?.[0]?.message?.content ?? '';
  try {
    return JSON.parse(txt.replace(/^```(?:json)?\s*|\s*```$/g, '')) as LeituraGuia;
  } catch {
    throw new Error(`${destino.modelo} não devolveu JSON válido`);
  }
}

/** O modelo responde? (para o log de partida) */
export async function verificar(destino: DestinoLlm): Promise<string> {
  try {
    const r = await fetch(`${destino.baseUrl}/models`, {
      headers: destino.apiKey ? { Authorization: `Bearer ${destino.apiKey}` } : {}, signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return `HTTP ${r.status}`;
    const ids = ((await r.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? [];
    return ids.includes(destino.modelo) ? 'ok' : `modelo não encontrado (disponíveis: ${ids.join(', ')})`;
  } catch (e) {
    return `inacessível (${(e as Error).message})`;
  }
}
