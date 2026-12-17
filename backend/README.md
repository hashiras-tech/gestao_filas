# Backend: NestJS + Drizzle, arquitetura hexagonal

API do sistema de gestão de fila e regulação (SUS Ribeirão das Neves). Este backend substitui o Worker Cloudflare (`worker/`) e a API antiga (`api/`). O destino é o **AWS EKS**, e ele roda localmente em Docker com a mesma topologia.

## Rodar

```bash
docker compose up -d db backend                    # API em http://localhost:3100/api (migra no boot, hot reload)
#   Swagger: http://localhost:3100/api/docs   (JSON: /api/docs-json; desligado em produção salvo SWAGGER_HABILITADO=true)
docker compose exec -T db psql -U sus -d gestao_fila < db/seeds/dev.sql   # dados de exemplo (rodar da raiz)
#   usuários: gestor/gestor123, regulador/senha123, digitador/senha123, ubs/senha123 (escopo: UBS Justinópolis)
#   MCP (agentes de IA): microsserviço separado em mcp/ (porta 3200) — ver docs/mcp.md
docker compose run --rm backend-test               # unidade + integração (banco descartável)
./run.sh npx tsc --noEmit -p tsconfig.json         # typecheck (Node dentro do container)
./run.sh npx jest --config jest.config.js --runInBand src/modules/guias
./run.sh node scripts/checar-arquitetura.mjs       # teste de arquitetura (camadas)
```

A máquina não precisa ter Node: o `run.sh` executa tudo em `node:22-alpine`.

## Camadas (portas e adaptadores)

```
src/
  shared/
    domain/           erros de negócio, RBAC (UsuarioAutenticado), value objects (Cpf, Cns, Cnpj, CID, datas)
    application/      PORTAS transversais (classes abstratas): UnidadeDeTrabalho, Relogio, Auditoria,
                      ArmazenamentoDeAnexos, AssinadorDeAnexos, LeitorDeParametros, EmissorDeToken, ProvedorDeSessao,
                      FotosDaCaptura e LeituraDeFotos (entre módulos: implementadas por captura e leitura-ia)
    infrastructure/   ADAPTADORES: Drizzle/pg, JWT, HMAC, bcrypt, filtro HTTP de erros, config validada (zod)
  modules/<contexto>/
    domain/           regras puras (agregados, políticas, value objects). Sem Nest, sem Drizzle, sem I/O.
    application/
      portas/         interfaces que o caso de uso precisa (repositórios, gateways) = classes abstratas
      casos-de-uso/   um caso de uso por classe, método `executar(usuario, entrada)`
    infrastructure/
      persistencia/   repositórios Drizzle que implementam as portas
      http/           controllers: só traduzem HTTP para o caso de uso (validação de forma com zod)
    <contexto>.module.ts   liga porta -> adaptador ({ provide: Porta, useClass: Adaptador })
```

Regras checadas por `scripts/checar-arquitetura.mjs`:

- O `domain` não importa `@nestjs/*`, `drizzle-orm`, `pg`, `express` nem nada de `infrastructure`/`application`.
- A `application` não importa `drizzle-orm`, `pg`, `express` nem `infrastructure`. Só pode usar `@nestjs/common`, para o `@Injectable`.
- Um módulo não acessa os internals de outro. O que é compartilhado entre módulos passa por **caso de uso exportado** (ex.: `ExtracaoModule` usa `CadastrarGuia` exportado pelo `GuiasModule`) ou por **porta em `shared/application`** implementada por um módulo `@Global` (ex.: `FotosDaCaptura`, usada por guias, extracao e identidade).

## Foto pelo celular, sessão e leitura por IA

| Módulo | O que faz | Rotas |
|---|---|---|
| `identidade` | **Sessão no servidor** (tabela `sessao`): o JWT carrega `sid`; cai por inatividade (parâmetro `sessao_inatividade_min`, padrão 15), no logout, em 8 h, ou quando a senha é redefinida / o usuário é desativado (REVOGADA). Logout e inatividade também encerram os QR codes do usuário. | `POST /auth/logout`, `GET /auth/eu` (renova) |
| `captura` | **Foto pelo celular via QR**: token de 256 bits (só o hash no banco), validade `captura_validade_min`, até 10 arquivos, uma captura aberta por usuário. Arquivo original, sem recompressão. | `POST/GET/DELETE /capturas[/:id]`, públicas `GET /captura/:token` e `POST /captura/:token/arquivo` |
| `guias` | **Várias imagens por guia** (`guia_anexo`, origem UPLOAD/CELULAR); `capturaId` no cadastro liga as fotos à guia nova. O detalhe traz `anexos[]`. | `POST/DELETE /guias/:id/anexos[/:anexoId]` |
| `leitura-ia` | **Leitura da foto pela IA local** pelo contrato HTTP push/pull com callback (`docs/ia-contrato.md`). Só sugere: o digitador confere e salva. | `POST /leituras`, públicas `GET /ia/extracoes/proxima` e `POST /ia/extracoes/:id/resultado` |
| `extracao` | Leitura **em lote** pelo extrator da DGX, direto no banco (`guia_rascunho`, funções `extrator_*`). Convive com a `leitura-ia`. | `/rascunhos`, `/extrator/status` |

**Anexos** ficam no Postgres em partes de 256 KB (`anexo_parte`); o limite de tamanho é o parâmetro `anexo_max_mb` (padrão 15, máximo 25).

**Variáveis da leitura por IA:** `IA_TOKEN` (segredo compartilhado, mínimo 16 caracteres; sem ele o pull responde 401), `IA_URL` (opcional, liga o modo push) e `PUBLIC_URL` (base dos links de imagem e de retorno enviados à IA).

**Rotina de 5 min** (reenvia pendentes e recupera leituras sem retorno): `node dist/modules/leitura-ia/infrastructure/cli/retentar-leituras.cli.js`. No EKS: CronJob `*/5 * * * *` com `concurrencyPolicy: Forbid`. Sem ela, uma leitura ENVIADA sem retorno fica presa.

## Princípios aplicados

- **SOLID.**
  - *SRP*: um caso de uso por classe.
  - *OCP/DIP*: o caso de uso depende de portas abstratas, e o adaptador é trocável. Anexos em Postgres viram S3 na AWS trocando uma linha no `SharedModule`.
  - *ISP*: as portas são pequenas e específicas.
  - *LSP*: os adaptadores respeitam o contrato da porta e os testes de integração verificam isso.
- **Clean core.**
  - Regras de estado (ex.: regulação) ficam no agregado (`modules/guias/domain/guia.ts`) e são testadas sem banco.
  - Regras que dependem de dados (duplicidade, CID existente) ficam no caso de uso, com teste de integração.
- **Permissão.**
  - Todo caso de uso começa por `usuario.exigir('permissao.x')`.
  - O controller nunca decide permissão.
  - A guarda global só autentica.
- **Transação.**
  - Use `UnidadeDeTrabalho.executar(fn)`. Os repositórios pegam a transação corrente via `ContextoTransacional.db` (AsyncLocalStorage).
  - Uma chamada aninhada vira savepoint.
  - Leia com `FOR UPDATE` o que vai alterar, para evitar corrida.
- **Auditoria (LGPD).**
  - Toda escrita e toda visualização de dado pessoal chama `Auditoria.registrar` *dentro* da transação.
  - O adaptador remove `senha`, `senhaHash` e `dados`.
- **Erros.**
  - Lance `ErroValidacao` (400), `ErroNaoAutenticado` (401), `ErroSemPermissao` (403), `ErroNaoEncontrado` (404), `ErroConflito` (409) ou `ErroServicoIndisponivel` (502).
  - O `FiltroDeErros` responde `{ statusCode, message }`, o mesmo contrato do Worker, que o front já usa.
  - Erro inesperado vira 500 "Erro interno", sem vazar detalhes.
- **Datas.**
  - "Hoje" vem de `Relogio.hoje()`, em America/Sao_Paulo.
  - Nunca use `new Date()` nas regras: o teste fixa o relógio.
- **SQL.**
  - Use Drizzle tipado sempre que der.
  - Para consultas analíticas (CTE, janela, agregações), use `sql\`...\`` do Drizzle com parâmetros interpolados. Nunca concatene entrada do usuário em string SQL.
  - Nome de tabela ou coluna vindo do usuário: nunca.

## TDD: como adicionar uma regra

1. Escreva o teste do comportamento:
   - regra pura: `domain/*.spec.ts`;
   - regra com banco: `application/casos-de-uso/*.int-spec.ts`.
2. Rode e veja o teste falhar.
3. Implemente o mínimo no domínio ou no caso de uso.
4. Se precisar de dados, crie ou estenda a **porta** em `application/portas` e implemente o adaptador em `infrastructure/persistencia`.
5. Ligue a porta ao adaptador no `*.module.ts`. Exponha a rota no controller.
6. Rode `tsc`, os testes e `checar-arquitetura`.

Os testes de integração usam `test/support/app-de-teste.ts`:

```ts
let amb: AmbienteDeTeste;
beforeAll(async () => (amb = await criarAmbiente()));   // app inteira, Postgres real, relógio fixo 2026-12-14
afterAll(() => amb.fechar());

it('regra X', () => amb.isolado(async () => {            // transação desfeita no fim: teste isolado
  const u = amb.fx.usuario(['guia.cadastrar']);           // usuário em memória com as permissões dadas
  const unidade = await amb.fx.unidade();                 // fixtures gravam na transação do teste
  await expect(amb.get(MeuCaso).executar(u, {...})).rejects.toThrow('mensagem exata');
}));
```

- **Banco de teste.** Cada execução cria `gestao_test_*` a partir de um template migrado (`gestao_tpl_<hash das migrations>`) e o apaga no fim. Execuções paralelas não se afetam.
- **Gatilhos da `auditoria`.** A tabela não aceita UPDATE, DELETE nem TRUNCATE. Por isso o isolamento é por transação revertida, e não por limpeza.
- **Testes HTTP (`test/e2e`).** Rodam fora da transação (o servidor HTTP tem outro contexto assíncrono). Use dados únicos.

## Migrations

O SQL versionado em `db/migrations` continua sendo a fonte da verdade, porque tem papéis, RLS, funções `SECURITY DEFINER` e gatilhos. O schema Drizzle (`shared/infrastructure/database/schema`) é o contrato tipado.

Para mudar o banco:

1. Altere o schema.
2. Rode `npx drizzle-kit generate`.
3. Revise o SQL gerado.
4. Mova para `db/migrations/NNN_nome.sql`, com o cabeçalho `SET ROLE` padrão.

**No EKS:** `MIGRAR_NO_BOOT=false` e um Job (hook do Helm) rodando `node dist/shared/infrastructure/database/migrar.cli.js`. Um advisory lock impede duas migrações simultâneas.

## Contrato HTTP

O prefixo é `/api` e as rotas, verbos, códigos e formatos são os mesmos do `worker/src/index.ts`, para o front Angular funcionar sem mudança. A rota de anexo (`/api/anexos/<exp>.<hmac>/<id>`) usa o mesmo HMAC, então os links continuam válidos durante a migração.

## Segurança (revisão de 14/12/2026)

**Já aplicado:**
- **Login:**
  - Limite de 5 falhas por login e 30 por IP em 15 minutos (429), checado antes do bcrypt e sem gravar auditoria.
  - Mesmo tempo de resposta e mesma mensagem para login inexistente.
  - Papéis e permissões recarregados do banco a cada requisição.
- **Uploads:**
  - O tipo é detectado pelo conteúdo (`shared/domain/valores/arquivo.ts`), não pelo MIME do navegador.
  - Limites no multipart: 25 MB (teto; o efetivo é `anexo_max_mb`), 1 arquivo, 40 campos de até 64 KB.
  - Corpo JSON acima do limite responde 413 no formato do contrato (antes virava 500).
  - O anexo é servido com `CSP: sandbox`, `nosniff` e `no-store`.
- **CSV:** células que começam com `= + - @` recebem um apóstrofo (contra injeção de fórmula no Excel).
- **Logs de erro:** sem query string, porque ela pode ter CPF, nome ou assinatura de anexo. O 500 chega ao cliente sempre genérico.
- **Auditoria:** busca de paciente por documento é auditada (VISUALIZAR).
- **Banco:** SQL sempre parametrizado e ORDER BY só a partir de uma lista fixa.
- **Imagem:** não-root e contexto de build restrito (`Dockerfile.dockerignore` e `.dockerignore` na raiz excluem `images_ocr/`).

**Para fazer no EKS:**
- **Limite de login compartilhado:** trocar `LimitadorEmMemoria` por Redis (ElastiCache). Hoje o limite vale por pod. Somar regras de rate limit do WAF no ALB.
- **Bloqueio de conta por terceiros:** o limite por login permite bloquear a conta de alguém por 15 minutos errando a senha dela de propósito. A mitigação é o limite por IP mais o WAF.
- **Migrations com outro papel de banco:** rodar como dono do schema num Job e dar ao app só DML, sem UPDATE/DELETE em `auditoria`. Hoje o papel que sobe a app é dono e poderia desligar o gatilho de imutabilidade.
- **Segredo dos anexos:** usar `ANEXO_HMAC_SECRET` separado do `JWT_SECRET`, vindos do Secrets Manager (External Secrets). Recusar os segredos de exemplo em produção.
- **Rotas públicas novas** (`/captura/:token/*`, `/ia/*`): limite de taxa por IP no WAF, allowlist de IP para `/ia/*` (servidor de IA) e mascarar `/captura/*` nos logs de acesso do ALB/ingress (o token do QR vai no caminho).
- **Retorno da IA:** hoje o token de retorno vale até sair um novo pedido e um retorno atrasado pode sobrescrever um ERRO. Endurecer (aceitar só em ENVIADA) exige acordo com a equipe da IA.
- **`IA_URL`:** exigir https ou rede interna (o `IA_TOKEN` vai nesse POST).
- **No ALB:** HSTS, e `trust proxy` = número de proxies entre o cliente e o pod.

**Decisões de negócio pendentes** (não alteradas, aguardando a Regulação):
1. **Escopo por unidade na escrita.** Hoje `escopo.unidade` só restringe as leituras. Um papel que junte `escopo.unidade` com `guia.regular` ou `guia.cadastrar` alteraria guias de outras unidades. É preciso escolher entre bloquear essa combinação de permissões ou checar a unidade da guia.
2. **Data de entrada retroativa.** Qualquer data passada é aceita, e isso adianta a posição na fila. Opções: exigir `dataEntrada >= dataSolicitacao`, ou aceitar datas antigas só antes do `corte_acervo` (ACERVO) ou com permissão própria.
3. **Nome e nascimento do paciente.** Toda guia nova sobrescreve esses dados, inclusive uma lida por IA. Uma leitura errada corrompe o cadastro sem deixar o "antes" na auditoria.
4. **Fotos em guia encerrada/indeferida.** Hoje ainda se pode anexar imagem (upload ou QR) a qualquer guia. Adicionar exige `guia.anexar` ou `guia.cadastrar`, remover só `guia.anexar`.

## Armadilha do Drizzle

Num `select` de uma tabela só, o Drizzle escreve as colunas sem o nome da tabela. Por isso, uma subconsulta correlacionada como `` sql`... WHERE ${papelPermissao.papelId} = ${papel.id}` `` pode ligar `"id"` à tabela errada **sem dar erro**. Use join (as colunas saem qualificadas) ou escreva o SQL qualificado à mão.
