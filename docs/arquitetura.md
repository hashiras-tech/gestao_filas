# Arquitetura e ajustes pós-reunião (28/11/2026)

## Visão geral
O sistema faz a gestão da fila e da regulação da Atenção Especializada de Ribeirão das Neves:
- fila por procedimento;
- regulação com classificação de risco;
- custo pela tabela SIGTAP oficial;
- indicadores por região sanitária e CID.

O acesso é só da Secretaria Municipal de Saúde. A UBS tem um perfil de consulta.

| Camada | Tecnologia | Onde roda hoje | Onde roda em produção (AWS) |
|---|---|---|---|
| Front | Angular 18 (standalone, signals) | Cloudflare Workers (static assets) | S3 + CloudFront |
| API | Hono + postgres.js (`worker/`) e NestJS 10 + pg (`api/`) | Worker Cloudflare (plano free) | NestJS em ECS Fargate |
| Regras de negócio | `api/src/core/` (TypeScript puro) | as duas APIs usam o mesmo código | idem |
| Banco | PostgreSQL | Supabase (São Paulo, free) | RDS PostgreSQL |
| Esquema | SQL versionado em `db/migrations/` | aplicado por script | aplicado no boot do NestJS |
| SIGTAP | `api/scripts/sigtap-import.js` | carga por competência (DATASUS) | idem |
| IA (leitura das guias) | `extrator/` + Gemma 4 (Ollama) na DGX Spark | busca a fila no Supabase (conexão de saída); ver `docs/leitura-ia.md` | idem |

## Como as peças se ligam
- O navegador acessa o front e chama `/api/*` com um token JWT. O token vale 8 horas e carrega o perfil e a unidade.
- O Worker e a API NestJS só tratam HTTP, token e conexão. Toda regra (perfis, status, fila, regulação, duplicidade) está em `api/src/core/regras.ts`.
- A senha é conferida dentro do Postgres (pgcrypto/bcrypt). Isso evita gastar CPU no Worker gratuito.
- Os anexos de guia ficam no banco e são servidos por um link assinado que vale 1 hora. Os exames complementares entram como links externos (drive).

## Integração SIGTAP
- **Origem:** Tabela Unificada do FTP do DATASUS (ftp2.datasus.gov.br/pub/sistemas/tup/downloads). A competência carregada é a 11/2026.
- **Tabelas carregadas:** grupos (9), subgrupos (71), procedimentos (5.068), CIDs (14.246) e compatibilidade procedimento × CID (82.494).
- **Valores:**
  - ambulatorial = SA;
  - hospitalar = SH + SP;
  - referência = ambulatorial quando existir, senão hospitalar.
- **Instrumento de registro** guardado por procedimento: BPA, APAC ou AIH.
- **Fora da seleção:** exames laboratoriais (subgrupo 02.02), por decisão da reunião.
- **Catálogo do município:** é montado a partir do SIGTAP (Tabela SIGTAP → Adicionar ao catálogo).
- **Atualização mensal:** `npm run sigtap:import -- AAAAMM`.

## Modelo de dados (principais tabelas)
| Tabela | Conteúdo |
|---|---|
| paciente | nome, CPF, CNS, nascimento, telefone, nome da mãe |
| guia | número, paciente, unidade solicitante, procedimento, prestador, CID, prioridade, datas, status, origem (ACERVO/DIGITAL), duplicada_de, regulador |
| guia_historico | mudanças de status e de prioridade, com usuário, observação e justificativa |
| guia_link | links externos de exames |
| anexo | arquivo digitalizado da guia |
| procedimento | catálogo do município, ligado ao código SIGTAP |
| sigtap, sigtap_grupo, sigtap_subgrupo, cid, sigtap_cid | tabela oficial |
| unidade_saude, regiao_sanitaria, prestador, especialidade | cadastros |
| usuario | login, perfil, unidade (UBS), último acesso |
| parametro | prazos de alerta e data de corte do acervo |
| orcamento | teto MAC, atenção especializada, FAEC, comprometido |

## Ajustes feitos a partir da reunião
| Pedido na reunião | Como ficou |
|---|---|
| Integração SIGTAP | Importador da tabela oficial do DATASUS, com grupo, subgrupo, valores, instrumento e compatibilidade de CID |
| CID buscado no SIGTAP e filtro por CID | Busca de CID no cadastro da guia, com os compatíveis com o procedimento primeiro; filtro na fila e "top CIDs" no painel |
| Classificação de risco | Tela Regulação. O regulador define a prioridade, aprova, devolve ou indefere. Reclassificar exige justificativa, e o nome do regulador fica no histórico. O digitador não define prioridade |
| Status | Aguardando análise → Aguardando vaga → Agendado → Encerrado; também Devolvido e Indeferido |
| Devolvido não perde o lugar | Tela Pendências; a guia é reenviada para análise depois de anexar o que faltava |
| Duplicidade | A guia nova do mesmo paciente e procedimento herda a data da primeira entrada |
| Anexos de exames | Upload da guia mantido, mais vários links externos |
| Prestadores e regiões sanitárias | Cadastros novos, filtros na fila e gráfico por região no painel |
| Perfis | Digitador, Regulador, Gerência (gestor) e UBS (consulta só a própria unidade) |
| Alertas | Análise parada, pendência antiga e regulador sem acessar; prazos de 15/15/7 dias, configuráveis |
| Papel antes de dezembro vs. digital | A guia guarda a data de entrada original e é marcada ACERVO ou DIGITAL pela data de corte, 01/12/2026 |
| Escopo | Acesso só da Secretaria; agendamento, unidade executante e vagas ficaram fora |

## Regras da fila
- A fila é por procedimento, ordenada por prioridade (1 = maior risco; sem classificação por último) e depois pela primeira data de entrada.
- Contam posição as guias em: Aguardando análise, Aguardando vaga e Devolvido.
- Toda classificação fica registrada com o nome do regulador, a data e a justificativa.

## Verificação
- 26 cenários de teste da API passaram no Worker em produção, no Worker local e na API NestJS. Os cenários cobrem:
  - perfis e permissões;
  - duplicidade;
  - regulação;
  - devolução mantendo a posição;
  - visão da UBS;
  - alertas, painel, financeiro e exportação.
- O build do front passa. As telas ainda precisam de uma revisão manual no navegador.

## Observações operacionais
- Os dados fictícios foram apagados. Unidades, especialidades e o catálogo de procedimentos precisam ser cadastrados de novo.
- Foram criados os usuários iniciais gestor, regulador e digitador. As senhas foram entregues em separado e devem ser trocadas.
- A exportação é em CSV, que abre direto no Excel. Gerar .xlsx excede o limite do plano gratuito do Cloudflare.

## Pontas soltas
- A tela de Pendências faz uma chamada por guia para mostrar o motivo da devolução; dá para trazer o motivo junto na lista.
- Não há como excluir unidades, regiões, prestadores, especialidades ou usuários, só criar e editar.
- O painel procura a região pelo nome, o que falha se houver duas com o mesmo nome.

## Pendências externas
- Documento da Alexsandra: escala de prioridade definitiva e revisão dos status. Hoje seguem as 4 cores, centralizadas para trocar fácil.
- Município: lista das 5 regiões sanitárias e de quais UBS ficam em cada uma; lista de prestadores (nome, razão social, CNPJ, serviços).
- Dani: proposta de aluguel de scanners.
