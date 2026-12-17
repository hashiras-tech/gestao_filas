# MCP: ferramentas do sistema para agentes de IA

O **MCP** (Model Context Protocol) é um **microsserviço próprio**, na pasta `mcp/`, separado do backend. Ele atende em `POST /mcp` (porta 3200), com transporte Streamable HTTP e sem sessão. Assim, um agente de IA consegue consultar o sistema **em nome de um usuário**, com as permissões dele.

```
Angular ───────── HTTP ──────────────┐
                                     ▼
Agente ── MCP ──> mcp/ (porta 3200) ── HTTP + token do usuário ──> backend/ (regras, RBAC, auditoria) ──> Postgres
```

- **O microsserviço não acessa o banco e não tem credencial própria.** Ele repassa o token do usuário para a API do backend. O backend continua sendo o único dono das regras, do escopo por unidade e da auditoria.
- **O papel do `mcp/`:**
  - escolher as ferramentas do usuário, consultando `GET /api/auth/eu`;
  - validar os argumentos;
  - minimizar os dados antes de devolvê-los ao modelo;
  - registrar o uso em `POST /api/auditoria/ferramentas-ia`.
- **Camadas:** `domain/` (política e minimização), `application/` (ferramentas e porta `ApiDoSistema`), `infrastructure/` (cliente HTTP do backend e servidor MCP).
- **Todas as ferramentas são somente leitura.** Cadastrar, regular e confirmar guias continuam sendo ações humanas na tela.

## Ferramentas

| Ferramenta | O que faz | Permissão | Dado pessoal |
|---|---|---|---|
| `buscar_procedimento_sigtap` | Código, nome, valor e instrumento; indica se está no catálogo | autenticado | não |
| `buscar_cid` | CID por código ou texto; compatíveis com o procedimento primeiro | autenticado | não |
| `validar_documento` | Dígito verificador de CPF, CNS ou CNPJ | autenticado | não |
| `catalogo_do_municipio` | Procedimentos, unidades, especialidades, regiões | autenticado | não |
| `resumo_da_fila` | Indicadores agregados e série de 12 meses | `painel.ver` | não |
| `status_do_leitor_ia` | Extrator online e fila de leitura/revisão | `guia.cadastrar` | não |
| `listar_fila` | Guias com posição na fila e nome do paciente | `fila.ver` ou `paciente.ver` | **sim** |
| `detalhe_da_guia` | Situação, CID, regulador e histórico | `paciente.ver` ou `guia.regular` | **sim** |

## Segurança

- **Permissão própria.** O acesso ao MCP exige `mcp.usar` (migration 011), que vem ligada para GESTOR e REGULADOR. Em Usuários > Papéis dá para liberar para outros papéis ou retirar.
- **O agente age como o usuário do token.** A lista de ferramentas já vem filtrada pelo papel. Quem tem `escopo.unidade` (UBS) só vê a própria unidade, também pelo MCP.
- **Perfil do servidor** (`MCP_PERFIL`):
  - `SEM_PII` (padrão): só as ferramentas sem dado pessoal. É o perfil para clientes ligados a **modelos em nuvem** (Claude, ChatGPT etc.).
  - `COMPLETO`: inclui `listar_fila` e `detalhe_da_guia`. Use **só com modelo local** (Gemma na DGX), porque o resultado da ferramenta entra no contexto do modelo.
- **Minimização.** Mesmo no perfil COMPLETO, o agente nunca recebe CPF, CNS, telefone, nome da mãe, a imagem da guia nem a URL de exames.
- **Auditoria.** Cada chamada gera um registro `MCP` com o usuário, a ferramenta, o cliente e os **nomes** dos argumentos (nunca os valores, que podem ser um CPF digitado). Ver uma guia também registra `VISUALIZAR`, como na tela.
  - O backend recusa valores disfarçados de nome de argumento.
  - O registro sai sempre em nome do dono do token.
  - **Se a auditoria falhar, o resultado não é entregue ao agente.**

## Conectar um cliente

> **O servidor MCP não usa modelo nenhum.** Ele só expõe ferramentas. Quem pensa é o **cliente**: o modelo dele decide quais ferramentas chamar. Para não ter custo nem mandar dados para fora, use um cliente com o **modelo local** (Gemma no Ollama da DGX).

O token é o do login do backend (`POST /api/auth/login`, porta 3100) e vale 8 horas.

```bash
TOKEN=$(curl -s -X POST http://localhost:3100/api/auth/login -H 'content-type: application/json' \
  -d '{"login":"regulador","senha":"senha123"}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])')
```

| Cliente | Modelo | Custo | Dados de pacientes |
|---|---|---|---|
| `mcp/scripts/agente-local.mjs` (abaixo) | Gemma local (Ollama) | nenhum | pode usar `MCP_PERFIL=COMPLETO` |
| Open WebUI da DGX (já roda aqui), em *Ferramentas* > *MCP (Streamable HTTP)*, URL `http://<host>:3200/mcp` + header Bearer | Gemma local | nenhum | pode usar `COMPLETO` |
| Claude Code / Claude Desktop (`claude mcp add --transport http gestao-fila http://localhost:3200/mcp --header "Authorization: Bearer $TOKEN"`) | Claude (nuvem) | **cobrado** pelo plano/API da Anthropic | **só `SEM_PII`** |

Qualquer outro cliente MCP funciona com transporte **Streamable HTTP**, URL `http://<host>:3200/mcp` e o header `Authorization: Bearer <token>`.

**Agente local de demonstração** (Gemma na DGX + MCP; nada sai da máquina):

```bash
docker compose up -d db backend mcp
cd mcp && ./run.sh node scripts/agente-local.mjs "Quantas cirurgias estão na fila? Qual o código SIGTAP da vitrectomia?"
```

Exemplo real:

```
→ resumo_da_fila({})
→ buscar_procedimento_sigtap({"texto":"vitrectomia"})
→ validar_documento({"numero":"12345678909","tipo":"cpf"})
resposta: 6 guias na fila, 5 cirurgias; vitrectomia = 0405030169, está no catálogo; CPF válido.
```

Para testar as ferramentas com dados de pacientes, suba com `MCP_PERFIL=COMPLETO docker compose up -d mcp`.

**Desenvolvimento:**
- `cd mcp && ./run.sh npx jest`: 22 testes, entre eles o protocolo de ponta a ponta com o cliente MCP oficial e o adaptador HTTP contra um servidor real.
- `./run.sh npx tsc --noEmit`: typecheck.

## Open WebUI da DGX (Gemma local)

A conexão do Open WebUI é **uma só para todos os usuários dele**. Por isso ela usa o usuário técnico **Assistente IA** (papel `ASSISTENTE_IA`, com `painel.ver`, `fila.ver`, `sigtap.ver` e `mcp.usar`) e o perfil `SEM_PII`. Assim, quem acessa o Open WebUI não enxerga dados de pacientes.

1. **Rede.** Suba o MCP na rede do Open WebUI, sem alterar o projeto OCR:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.openwebui.yml up -d mcp
   ```
2. **Token de integração** (feito uma vez, por um gestor):
   - `POST /api/tokens-integracao` com `{"usuarioId": <id do assistente.ia>, "nome": "Open WebUI da DGX", "validadeDias": 90}`;
   - o valor `gf_...` aparece **só nessa resposta**;
   - para revogar: `DELETE /api/tokens-integracao/<id>`.

   Regras do token de integração:
   - vale só para **consultas** (GET) e para o registro de auditoria do MCP;
   - qualquer escrita recebe 403;
   - no banco fica só o hash.
3. **No Open WebUI**, entrando como admin:
   - abra *Admin Panel → Settings → Tools* (Tool Servers) e clique em **+**;
   - preencha:
     - **Type:** MCP (Streamable HTTP);
     - **URL:** `http://gestao-fila-mcp:3200/mcp`;
     - **Auth:** Bearer, **Key** = o token `gf_...`;
     - **Nome/ID:** `gestao-fila`.
   - salve. A conexão deve listar as 5 ferramentas.
4. **No modelo** *gemma4:26b-a4b*:
   - em *Workspace → Models → editar → Advanced Params*, use **Function Calling = Native**;
   - em *Tools*, marque `gestao-fila`. Também dá para ligar a ferramenta no "+" de cada conversa.
5. **Teste:** pergunte "Quantas cirurgias estão na fila e qual o código SIGTAP da vitrectomia?".

## Para produção (EKS)

- **Tokens de longa duração.** Agentes de uso contínuo precisam de um usuário de serviço ou do fluxo OAuth 2.1 do MCP (recurso protegido com descoberta). Hoje o token de 8 horas é o do login humano.
- **Ingress.** Exponha `/api/mcp` só na rede interna, ou atrás de autenticação no ALB, e com rate limit no WAF.
- **Deploy independente.** O `mcp/` tem imagem própria (`mcp/Dockerfile`) e escala separado do backend. No EKS, ele fala com o backend pelo Service interno (`BACKEND_URL=http://backend:3000/api`). Uma NetworkPolicy deve permitir só `mcp → backend`.
- **Dois deployments do MCP.** Se houver clientes em nuvem e locais, rode duas réplicas com perfis diferentes: `SEM_PII`, com ingress externo, e `COMPLETO`, só na rede interna. É a mesma imagem.
