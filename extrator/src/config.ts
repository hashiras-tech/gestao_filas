/** Configuração por variável de ambiente (.env ao lado do docker-compose.yml; nunca versionar). */
const env = (k: string, padrao?: string) => {
  const v = process.env[k] ?? padrao;
  if (v === undefined || v === '') throw new Error(`Variável de ambiente obrigatória: ${k}`);
  return v;
};
const json = (k: string, padrao: string) => {
  try { return JSON.parse(process.env[k] || padrao) as Record<string, unknown>; } catch { throw new Error(`${k} não é JSON válido`); }
};

export interface DestinoLlm { baseUrl: string; modelo: string; apiKey: string; extra: Record<string, unknown> }

export const config = {
  /** Supabase, role app_extrator (só EXECUTE nas funções extrator_*). Pooler em modo transação (6543) serve. */
  databaseUrl: () => env('DATABASE_URL'),
  principal: (): DestinoLlm => ({
    baseUrl: env('LLM_BASE_URL', 'http://127.0.0.1:11434/v1'),
    modelo: env('LLM_MODELO', 'gemma4:26b-a4b'),
    apiKey: process.env.LLM_API_KEY || 'ollama',
    extra: json('LLM_EXTRA_BODY', '{"reasoning_effort":"none","seed":42}'),
  }),
  /** Modelo reserva: relê a guia quando CPF/CNS/código não passam na validação. Vazio = desligado. */
  reserva: (): DestinoLlm | null => process.env.RESERVA_MODELO ? {
    baseUrl: env('RESERVA_BASE_URL', 'http://127.0.0.1:8000/v1'),
    modelo: env('RESERVA_MODELO'),
    apiKey: process.env.RESERVA_API_KEY || '',
    extra: json('RESERVA_EXTRA_BODY', '{"seed":42}'),
  } : null,
  concorrencia: Number(process.env.CONCORRENCIA || 2),
  intervaloMs: Number(process.env.INTERVALO_MS || 3000),
  timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 180000),
  maxTentativas: Number(process.env.MAX_TENTATIVAS || 3),
  maxPaginas: Number(process.env.MAX_PAGINAS || 2),
  /** Releitura das caixinhas (CNS/CPF/telefone) em recortes ampliados. LEITURA_AMPLIADA=0 desliga. */
  leituraAmpliada: process.env.LEITURA_AMPLIADA !== '0',
};
