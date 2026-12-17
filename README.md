# Gestão SUS | Ribeirão das Neves — Fila e Regulação

Painel da Regulação da Atenção Especializada: fila por procedimento, **regulação com classificação de risco**,
custo pela **tabela SIGTAP oficial** e indicadores por região sanitária e CID. Acesso só da Secretaria Municipal de Saúde
(a UBS tem perfil de consulta).

- `web/` — Angular 18 (standalone, SCSS)
- `api/` — NestJS 10 + `pg`. As regras ficam em `api/src/core/` e são **as mesmas** usadas pelo Worker.
- `worker/` — a mesma API no Cloudflare Workers (Hono + postgres.js), servindo também o front. Versão no ar.
- `db/migrations/` — esquema SQL versionado (a API NestJS aplica no boot; tabela `schema_migrations`).
- `docs/` — plano de produto, fluxos, backlog e [contrato da API](docs/api-contrato.md).

## Como rodar localmente
Pré-requisitos: Node 20+, Docker Desktop.

```bash
docker compose up -d                                  # Postgres na porta 5433
cd api && npm install && npm run start:dev            # aplica as migrations e cria o usuário "gestor"
DATABASE_URL=postgres://sus:sus@localhost:5433/gestao_fila npm run sigtap:import -- 202611   # carrega o SIGTAP
cd web && npm install && npx ng serve                 # http://localhost:4200
```

No primeiro boot sem usuários, a API cria `gestor`. A senha vem de `GESTOR_SENHA`; em dev, o padrão é `gestor123`.
Os demais usuários são criados em **Configurações → Usuários**.

## SIGTAP
`npm run sigtap:import -- <AAAAMM>` baixa a Tabela Unificada do FTP do DATASUS. Para usar um ZIP já baixado: `-- --file Tabela.zip`.
O script carrega grupos, subgrupos, procedimentos, CIDs e compatibilidade procedimento × CID.

Valores carregados:
- ambulatorial = SA;
- hospitalar = SH + SP;
- valor de referência = ambulatorial quando existir, senão hospitalar.

Rodar a cada competência nova. Exames laboratoriais (subgrupo 02.02) ficam fora da seleção.
O catálogo do município é montado em **Tabela SIGTAP → Adicionar ao catálogo**.

**Web service SOAP do SIGTAP** (`https://servicos.saude.gov.br/sigtap/ProcedimentoService/v1`, operação `detalharProcedimento`, código em `api/src/core/sigtap-soap.ts`):
- **Consulta ao vivo:** o botão **Conferir no SIGTAP** compara a base local com o oficial.
- **Sincronização diária às 06:00:** atualiza nome, valores e instrumentos dos procedimentos do catálogo. Valores marcados como "valor próprio" pelo gestor não são sobrescritos.
  - No Worker, roda pelo cron (`wrangler.jsonc`), no máximo 40 procedimentos por dia por causa do plano free.
  - No NestJS, roda pelo `SigtapAgenda`, com o catálogo inteiro; `SIGTAP_SYNC=off` desliga.
- **Credenciais:** o usuário público do DATASUS é o padrão. Para trocar, use os segredos `SIGTAP_USUARIO` e `SIGTAP_SENHA`.
- **Base completa:** a tabela inteira e a compatibilidade com CIDs continuam vindo do arquivo mensal (`sigtap:import`). O SOAP traz no máximo 20 CIDs por chamada.

## Acesso (RBAC) e auditoria
O acesso é controlado por **papéis com permissões por funcionalidade**:
- **Onde fica:** tabelas `papel`, `permissao` e `papel_permissao`; o usuário aponta para um papel.
- **Onde se gerencia:** Acesso → Papéis, que cria papéis novos e marca as permissões.
- **Efeito imediato:** o token só identifica o usuário, e o papel e as permissões são relidos do banco a cada requisição. Trocar o papel ou desativar um usuário vale na hora.
- **Checagem:** as permissões são conferidas no núcleo (`api/src/core/regras.ts`), igual nas duas APIs.

Toda movimentação vai para a tabela `auditoria`, que só aceita inserção (um trigger bloqueia alteração e exclusão):
- criação, alteração e exclusão, com o estado antes e depois;
- login e falha de login;
- regulação, mudança de situação e exportação;
- acesso à ficha do paciente e à guia (LGPD).

Consulta em Acesso → Auditoria.

Papéis padrão:

| Papel | Faz |
|---|---|
| DIGITADOR | digitaliza guias (upload + links de exames), reenvia pendências |
| REGULADOR | classifica risco, aprova, devolve, indefere; agenda e encerra |
| GESTOR | gerência: cadastros, catálogo, usuários, papéis, auditoria, orçamento, alertas; agenda e encerra |
| UBS | consulta posição e situação das guias da própria unidade (`escopo.unidade`) |

O fluxo de status é Aguardando análise → Aguardando vaga → Agendado → Encerrado. Há também Devolvido (pendência) e Indeferido.

Regras da fila:
- A fila é por procedimento, ordenada por **prioridade** (1 = maior risco) e depois pela **1ª data de entrada**.
- Uma guia devolvida **não perde o lugar**.
- Em duplicidade (mesmo paciente e procedimento), a guia nova herda a data da primeira entrada.
- Toda classificação fica no histórico com o nome do regulador e a justificativa.

## Leitura de guias por IA
Guias em foto/PDF (uma ou em lote, em `/encaminhamentos/lote`) são lidas pelo Gemma 4 no servidor local (DGX Spark) e
**sempre** conferidas por um digitador antes de entrar na fila. O serviço `extrator/` busca a fila no Supabase por conexão
de saída (sem túnel). Instalação, validações e avaliação: [docs/leitura-ia.md](docs/leitura-ia.md).

## Foto pelo celular e sessão
- **Foto pelo celular:**
  - Na guia, o botão "Tirar foto pelo celular" mostra um QR code. O celular abre `/captura/<token>`, fotografa com a câmera traseira e envia o arquivo original, sem recompressão. As fotos aparecem no computador em segundos.
  - O link é de uso único: expira em 15 min e só o hash do token é guardado.
  - Logout e inatividade encerram o QR.
- **Imagens:** ficam no banco em partes de 256 KB (tabela `anexo_parte`). Cada guia pode ter várias.
- **Sessão:** controlada no servidor (tabela `sessao`). Cai depois de N minutos sem uso (parâmetro, padrão 15) ou no logout. O front avisa 60 s antes e sincroniza entre abas.

## Banco no Supabase (versão no ar)
O Worker acessa o banco pelo **Hyperdrive**, o proxy de banco da Cloudflare, com cache desligado (binding `HYPERDRIVE` em `wrangler.jsonc`).
- **Por que o Hyperdrive:** pela conexão TLS direta do Worker com o pooler, a gravação de arquivos binários derrubava a conexão (`CONNECTION_CLOSED`).
- **Dev local:** usa `DATABASE_URL` do `.dev.vars`.
- **Se a senha do banco mudar:** atualize também o Hyperdrive, com `npx wrangler hyperdrive update <id> --connection-string=...`.

As migrations são aplicadas com `DATABASE_URL=... npm run db:sql -- ../db/migrations/<arquivo>.sql`.
Registre cada uma em `schema_migrations` para a API NestJS não reaplicar.
O Worker usa os segredos `DATABASE_URL` (pooler, porta 6543) e `JWT_SECRET`. Para publicar: `cd worker && npm run deploy`.

## Pendente
- Escala de prioridade definitiva e revisão dos status (documento da Regulação).
- Lista das 5 regiões sanitárias e das UBS; cadastro de prestadores.
- LGPD: log de acesso a dados do paciente, criptografia de CPF/CNS, retenção.
