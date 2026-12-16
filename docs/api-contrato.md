# Contrato da API (Worker e NestJS iguais)

Regras em `api/src/core/regras.ts`. Prefixo `/api`. Auth: `Authorization: Bearer <token>`. Erro: `{ statusCode, message }`.

## Perfis
| Perfil | Pode |
|---|---|
| DIGITADOR | cadastrar guia, links, reenviar DEVOLVIDO → AGUARDANDO_ANALISE, ver fila/painel/financeiro |
| REGULADOR | módulo de regulação (prioridade, aprovar, devolver, indeferir), agendar/remarcar/encerrar, alertas |
| GESTOR | tudo de cadastro (unidades, regiões, prestadores, especialidades, catálogo, usuários, parâmetros, orçamento), agendar/encerrar, alertas. **Não** regula. |
| UBS | só leitura das guias da própria unidade (`unidadeId` no token): busca, fila, ficha, painel |

## RBAC (controle de acesso por funcionalidade)
- **Papel** reúne **permissões**. Cada usuário tem um papel.
- O token só identifica o usuário. Papel e permissões são lidos do banco **a cada requisição**, então trocar o papel ou desativar o usuário vale na hora.
- **Papéis padrão** (não podem ser excluídos): DIGITADOR, REGULADOR, GESTOR, UBS. Papéis novos são criados em Acesso → Papéis.
- **Permissões** (tabela `permissao`): `painel.ver`, `alertas.ver`, `fila.ver`, `paciente.ver`, `guia.cadastrar`, `guia.anexar`, `guia.reenviar`, `guia.regular`, `guia.agendar`, `relatorio.exportar`, `financeiro.ver`, `financeiro.editar`, `sigtap.ver`, `catalogo.gerenciar`, `cadastro.gerenciar`, `parametro.gerenciar`, `usuario.gerenciar`, `papel.gerenciar`, `auditoria.ver`, `escopo.unidade`.
- `escopo.unidade` restringe o usuário à própria unidade (é o caso da UBS).
- Proteções:
  - ninguém desativa nem troca o próprio papel;
  - o próprio papel não pode perder `papel.gerenciar`;
  - papel em uso não pode ser excluído.

| Método | Rota | Corpo / query | Resposta |
|---|---|---|---|
| POST | /auth/login | `{login, senha}` | `{token, user:{nome, papel, papelNome, perfil(=papel), permissoes[], unidadeId}}` |
| GET | /auth/eu | | sessão atual (mesmo formato de `user`) |
| GET | /permissoes | | `[{codigo, nome, grupo, descricao}]` |
| GET | /papeis | | `[{id, codigo, nome, descricao, sistema, permissoes[], usuarios}]` |
| POST/PUT | /papeis[/:id] | `{nome, descricao?, codigo? (só POST), permissoes[]}` | papel |
| DELETE | /papeis/:id | | `{ok}` (409 se for papel do sistema ou estiver em uso) |
| POST/PUT | /usuarios[/:id] | `{login (POST), nome, papelId, unidadeId (obrigatória se o papel tiver escopo.unidade), senha, ativo}` | `{id, login, nome, papel, papelId, papelNome, unidadeId, ativo, ultimoAcesso}` |
| DELETE | /unidades\|regioes\|prestadores\|especialidades/:id | | `{ok}` (409 se estiver em uso) |
| PUT | /especialidades/:id | `{nome}` | especialidade |

## Sessão e inatividade
- O login abre uma **sessão no servidor** (tabela `sessao`). O token carrega `sub` e `sid`.
- A sessão é validada a cada requisição. Ela cai com:
  - **inatividade:** parâmetro `sessao_inatividade_min`, padrão 15 min;
  - **logout;**
  - **limite absoluto de 8 h.**
- Resposta 401 com `message`:
  - `Sessão expirada por inatividade`;
  - `Sessão encerrada: entre novamente`;
  - `Sessão expirada: entre novamente`.
- Logout e queda por inatividade também encerram os QR codes de foto abertos pelo usuário. Tudo é auditado (ação `LOGOUT`).

| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| POST | /auth/login | `{login, senha}` | `{token, user:{..., inatividadeMin}}` |
| GET | /auth/eu | | sessão atual. **Também renova a atividade** (use como "continuar conectado" / keep-alive) |
| POST | /auth/logout | | `{ok}` (o token deixa de valer na hora) |

## Imagens da guia e foto pelo celular
- Cada guia tem várias imagens (`guia_anexo`). `GuiaDetalhe.anexos[]` traz `{id, anexoId, descricao, origem: UPLOAD|CELULAR, usuario, criadoEm, mime, tamanho, nome, url (assinada 1h)}`.
- O arquivo é guardado **original, sem recompressão**:
  - formatos: JPG, PNG, WEBP ou PDF;
  - tamanho máximo pelo parâmetro `anexo_max_mb` (padrão 15).
- **Captura pelo celular:**
  1. O computador abre uma captura e mostra um QR code com `location.origin + caminho`.
  2. O celular abre a página pública `/captura/:token` e envia as fotos.
  3. O computador consulta a captura a cada 2 s e mostra as fotos que chegam.
- Regras da captura:
  - o token tem 256 bits; só o hash fica guardado;
  - vale pelo parâmetro `captura_validade_min` (padrão 15);
  - aceita até 10 arquivos;
  - fica aberta uma por usuário.
- Captura com `guiaId`: as fotos entram direto na guia.
- Captura sem `guiaId` (guia em cadastro): mande `capturaId` no `POST /guias` e as fotos entram na guia nova.

| Método | Rota | Corpo / form | Resposta |
|---|---|---|---|
| POST | /capturas | `{guiaId?}` (`guia.cadastrar` ou `guia.anexar`) | `{id, token, caminho, expiraEm, maxArquivos}` |
| GET | /capturas/:id | | `{id, guiaId, expiraEm, encerradaEm, ativa, maxArquivos, arquivos[{anexoId, mime, tamanho, nome, criadoEm, url}]}` |
| DELETE | /capturas/:id | | `{ok}` |
| GET | /captura/:token | **público** | `{ativa, expiraEm, enviadoPor, guiaNumero, recebidos, restantes, maxMb}` |
| POST | /captura/:token/arquivo | **público**, multipart `arquivo` | `{ok, recebidos, restantes}` (409 se expirou/encerrou/limite) |
| POST | /guias/:id/anexos | multipart `arquivo`, `descricao?` (`guia.anexar`/`guia.cadastrar`) | `{id, anexoId}` |
| DELETE | /guias/:id/anexos/:anexoId | (`guia.anexar`) | `{ok}` |
| POST | /guias | + campo `capturaId?` | (como antes) |

Parâmetros novos em `/parametros`:
- `sessao_inatividade_min`: de 5 a 240;
- `captura_validade_min`: de 5 a 60;
- `anexo_max_mb`: de 1 a 25.

## Auditoria
A tabela `auditoria` só aceita inserção: um trigger bloqueia UPDATE, DELETE e TRUNCATE. Registra:
- toda criação, alteração e exclusão, com o estado **antes e depois**;
- login e tentativa de login falha;
- regulação e mudança de situação;
- exportação de relatório;
- **acesso à ficha do paciente e à guia** (LGPD);
- sincronização do SIGTAP.

Senhas e conteúdo de arquivos nunca entram na auditoria. Também ficam gravados o usuário, o IP e a data e hora.

| Método | Rota | Query | Resposta |
|---|---|---|---|
| GET | /auditoria | `usuarioId, acao, entidade, entidadeId, de, ate, q, page, size(≤200)` | `{items[{id, em, usuarioId, usuarioNome, acao, entidade, entidadeId, resumo, antes, depois, ip}], total, page, size}` |

Ações: `CRIAR`, `ALTERAR`, `EXCLUIR`, `LOGIN`, `LOGIN_FALHA`, `VISUALIZAR`, `EXPORTAR`, `REGULAR`, `STATUS`, `SINCRONIZAR`.

## Status
`AGUARDANDO_ANALISE` → (regulador aprova) `AGUARDANDO_VAGA` → `AGENDADO` → `ENCERRADO`.
`DEVOLVIDO` (pendência; **mantém o lugar na fila**) e `INDEFERIDO`.
Abertos (contam posição): AGUARDANDO_ANALISE, AGUARDANDO_VAGA, DEVOLVIDO. Filtro `status=ABERTOS` aceita o grupo; também aceita lista `A,B`.
Ordem da fila por procedimento: prioridade (1 = maior risco; vazia por último), depois data de entrada.

## Prioridade
1..`prioridadeMax` (hoje 4: Vermelho, Amarelo, Verde, Azul). `null` = sem classificação (digitador não define).

## Endpoints
| Método | Rota | Corpo / query | Resposta |
|---|---|---|---|
| POST | /auth/login | `{login, senha}` | `{token, user:{nome, perfil, unidadeId}}` |
| GET | /meta | | `{unidades[{id,nome,tipo,regiaoId}], especialidades, procedimentos[{id,nome,tipo,especialidadeId,sigtapCodigo,valor}], regioes[{id,nome}], prestadores[{id,nome,razaoSocial,cnpj,servicos}], prioridadeMax}` |
| POST/PUT | /unidades[/:id] | `{nome, tipo: UBS\|PSF\|UPA\|HOSPITAL, regiaoId?}` | unidade |
| POST/PUT | /regioes[/:id] | `{nome}` | região |
| POST/PUT | /prestadores[/:id] | `{nome, razaoSocial?, cnpj?(14), servicos?}` | prestador |
| POST | /especialidades | `{nome}` | especialidade |
| GET | /usuarios | | `[{id,login,nome,perfil,unidadeId,ativo,ultimoAcesso}]` |
| POST/PUT | /usuarios[/:id] | `{login (só POST), nome, perfil, unidadeId (UBS), senha (≥8; opcional no PUT), ativo}` | usuário |
| GET/PUT | /parametros | `{alerta_analise_dias, alerta_pendencia_dias, alerta_regulador_dias, corte_acervo:'YYYY-MM-DD'}` | mesmo objeto (strings) |
| GET | /sigtap | `q` (texto ou código), `grupo`, `instrumento` (BPA\|APAC\|AIH) | `[{codigo,nome,valor,valorAmbulatorial,valorHospitalar,instrumentos[],competencia,grupo,subgrupo,noCatalogo}]` (sem laboratório 02.02, máx 100) |
| GET | /sigtap/grupos | | `[{codigo,nome}]` |
| GET | /sigtap/:codigo/oficial | | consulta ao vivo o **web service SOAP do SIGTAP**: `{local, oficial{codigo,nome,grupo,subgrupo,competenciaInicial,complexidade,financiamento,instrumentos,valorSH,valorSA,valorSP,valorAmbulatorial,valorHospitalar,valor,cids(≤20)}, divergencias[], consultadoEm}`; 502 se o SIGTAP estiver fora |
| POST | /sigtap/sincronizar | (GESTOR) | atualiza o catálogo pelo SOAP: `{em, origem, verificados, totalCatalogo, alterados[{procedimento,codigo,antes,depois}], naoEncontrados[], erros[]}` |
| GET | /sigtap/sincronizacao | | resumo da última sincronização |
| GET | /cid | `q`, `procedimentoId` | `[{codigo (sem ponto, ex. H259), nome, compativel}]` compatíveis primeiro, máx 30 |
| POST | /procedimentos | `{sigtapCodigo, especialidadeId, tipo?, nome?}` | procedimento (adiciona ao catálogo) |
| PATCH | /procedimentos/:id | `{nome?, especialidadeId?, tipo?, valor? (vira valor próprio), valorManual:false (volta ao valor SIGTAP)}` | procedimento (`valorManual, sigtapSyncEm, sigtapStatus`) |
| GET | /dashboard | `especialidadeId, tipo, regiaoId, dias` | `{total, cirurgias, semClassificacao, esperaMedia, custo, porProcedimento[], porTipo[], porStatus[{status,qtd}], porRegiao[{regiao,qtd}], topCid[{codigo,nome,qtd}], serie[{mes,entradas,saidas}]}` |
| GET | /alertas | | `{analise, pendencias, emAnalise, devolvidas, reguladoresInativos[{id,nome,ultimoAcesso}], dias:{analise,pendencia,regulador}}` |
| GET/PUT | /financeiro | PUT `{tetoMac, atencaoEspecializada, faec, comprometido}` | `{orcamento, linhas[{procedimentoId,procedimento,sigtapCodigo,pacientes,valor,demanda}]}` |
| GET | /pacientes/search | `q` | GuiaResumo[] |
| GET | /pacientes/by-doc | `doc` | Paciente \| null |
| GET | /pacientes/:id | | `{paciente, guias: GuiaResumo[]}` |
| GET | /guias | filtros abaixo + `ordem: fila\|recentes\|situacao`, `page`, `size` | `{items: GuiaResumo[], total, page, size}` |
| GET | /guias/export | mesmos filtros | CSV |
| GET | /guias/:id | | GuiaDetalhe |
| POST | /guias | multipart: `nome, cpf, cns?, nascimento, telefone?, nomeMae?, unidadeId, procedimentoId, prestadorId?, cid?, dataSolicitacao, dataEntrada? (acervo: data original; padrão hoje), medico?, caixa?, links? (JSON [{url,descricao}] https), anexo? (png/jpg/webp/pdf ≤10MB)` | `{id, duplicada, dataEntrada}` |
| POST | /guias/:id/regulacao | `{acao: APROVAR\|DEVOLVER\|INDEFERIR\|PRIORIDADE, prioridade?, justificativa?}` | `{ok, status, prioridade}` |
| PATCH | /guias/:id/status | `{status, observacao?}` (só transições manuais) | `{ok}` |
| POST | /guias/:id/links | `{url, descricao?}` | link |
| DELETE | /guias/:id/links/:linkId | | `{ok}` |

Regras da regulação: APROVAR exige prioridade definida (pode vir no mesmo pedido) e status AGUARDANDO_ANALISE. DEVOLVER/INDEFERIR exigem `justificativa` (motivo). Alterar uma prioridade já definida exige `justificativa`.
Transições manuais: DEVOLVIDO→AGUARDANDO_ANALISE (DIGITADOR, GESTOR); AGUARDANDO_VAGA→AGENDADO, AGENDADO→AGUARDANDO_VAGA, AGENDADO→ENCERRADO (REGULADOR, GESTOR).

Filtros de guias: `q, procedimentoId, especialidadeId, tipo, unidadeId, regiaoId, prestadorId, prioridade (1..4 ou 'sem'), cid, instrumento, origem (ACERVO|DIGITAL), status, dias, de, ate, caixa, idadeMin, idadeMax, esperaMin`.

**GuiaResumo**: `id, numero, pacienteId, pacienteNome, cpf, nascimento, procedimento, tipo, sigtapCodigo, unidade, regiao, prestador, prioridade (null), status, cid, origem, regulador, duplicada, dataEntrada, dias, diasSituacao, posicao, totalFila, caixa`.
**GuiaDetalhe** = GuiaResumo + `medico, anexoUrl (assinada 1h), duplicadaDe, dataSolicitacao, especialidade, cidNome, reguladoEm, prestadorId, historico[{tipo: STATUS|PRIORIDADE, status, prioridade, data, usuario, observacao, justificativa}], links[{id,url,descricao,criadoEm}]`.
