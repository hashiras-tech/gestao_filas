import { CatalogoDeFerramentas } from './application/ferramentas';
import { fabricaHttp } from './infrastructure/api-http';
import { lerConfig } from './infrastructure/config';
import { criarApp } from './infrastructure/servidor';

const cfg = lerConfig();
const app = criarApp(new CatalogoDeFerramentas(cfg.MCP_PERFIL), fabricaHttp(cfg.BACKEND_URL, cfg.BACKEND_TIMEOUT_MS));
const http = app.listen(cfg.PORT, '0.0.0.0', () => {
  console.log(`[mcp] ouvindo em :${cfg.PORT}/mcp (perfil ${cfg.MCP_PERFIL}, backend ${cfg.BACKEND_URL})`);
});
// SIGTERM do Kubernetes: para de aceitar conexões e sai.
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => http.close(() => process.exit(0)));
