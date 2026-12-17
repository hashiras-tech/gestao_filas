// Agente de demonstração: o Gemma LOCAL (Ollama na DGX) responde perguntas usando as ferramentas MCP do sistema.
// Nada sai da rede: modelo (Ollama), microsserviço MCP, backend e banco estão na mesma máquina.
//
//   cd mcp && ./run.sh \
//     node scripts/agente-local.mjs "Quantas cirurgias estão na fila e qual o código SIGTAP da vitrectomia?"
//
// Variáveis: API (backend, http://localhost:3100/api), MCP (microsserviço, http://localhost:3200/mcp), LOGIN/SENHA (regulador/senha123), OLLAMA (http://localhost:11434), MODELO (gemma4:26b-a4b)
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const API = process.env.API ?? 'http://localhost:3100/api';
const MCP = process.env.MCP ?? 'http://localhost:3200/mcp';
const OLLAMA = process.env.OLLAMA ?? 'http://localhost:11434';
const MODELO = process.env.MODELO ?? 'gemma4:26b-a4b';
const pergunta = process.argv.slice(2).join(' ') || 'Quantas guias estão na fila e quantas são cirurgias? Qual o código SIGTAP da vitrectomia?';

// 1) Login normal: o agente age com as permissões DESTE usuário (RBAC e auditoria valem igual).
const login = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ login: process.env.LOGIN ?? 'regulador', senha: process.env.SENHA ?? 'senha123' }),
});
if (!login.ok) throw new Error(`login falhou: ${login.status}`);
const { token } = await login.json();

// 2) Conecta no servidor MCP e descobre as ferramentas disponíveis para este usuário.
const mcp = new Client({ name: 'agente-local-gemma', version: '1.0.0' });
await mcp.connect(new StreamableHTTPClientTransport(new URL(MCP), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
const { tools } = await mcp.listTools();
console.log(`ferramentas: ${tools.map((t) => t.name).join(', ')}\n`);

// 3) Loop de agente: o modelo pede ferramentas (tool calls), executamos via MCP e devolvemos o resultado.
const ferramentas = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
const mensagens = [
  {
    role: 'system',
    content:
      'Você é um assistente da Regulação do SUS de Ribeirão das Neves. Use as ferramentas para responder com dados reais do sistema. ' +
      'Responda em português, curto e objetivo. Nunca invente números: se não houver ferramenta para algo, diga isso.',
  },
  { role: 'user', content: pergunta },
];

for (let passo = 0; passo < 6; passo++) {
  const r = await fetch(`${OLLAMA}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODELO, messages: mensagens, tools: ferramentas, temperature: 0, reasoning_effort: 'none' }),
  });
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${await r.text()}`);
  const msg = (await r.json()).choices[0].message;
  mensagens.push(msg);
  if (!msg.tool_calls?.length) {
    console.log(`resposta:\n${msg.content}`);
    break;
  }
  for (const c of msg.tool_calls) {
    const args = JSON.parse(c.function.arguments || '{}');
    console.log(`→ ${c.function.name}(${JSON.stringify(args)})`);
    const res = await mcp.callTool({ name: c.function.name, arguments: args });
    const texto = res.content.map((x) => x.text ?? '').join('\n');
    mensagens.push({ role: 'tool', tool_call_id: c.id, content: texto.slice(0, 12000) });
  }
}
await mcp.close();
