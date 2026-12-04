# Plano de Produto — Gestão SUS | Ibirité
Painel de Regulação da Atenção Especializada · PO: Felipe · Versão 1.0 · 20/11/2026

## 1. Problema
Ibirité/MG tem **28 UBS, 1 UPA e 1 Hospital Geral com Maternidade**. Quando a Dani é atendida e encaminhada para exame, consulta especializada ou cirurgia, a guia em **papel** vai para a Regulação municipal e é guardada em **caixa organizadora**. Na hora de marcar o procedimento, alguém precisa achar a guia à mão.

Resultado: demora, guias perdidas, nenhuma posição de fila para informar à paciente, e o gestor não sabe o tamanho nem o custo da demanda.

## 2. Objetivo em duas fases
| Fase | Meta | Resultado esperado |
|---|---|---|
| **0 — Protótipo demo** (agora, ~11 semanas) | Digitalizar guia + buscar paciente + dashboard igual às telas | Apresentação à Prefeitura com dados simulados |
| **1 — MVP real** (depois) | Uso diário na Regulação, LGPD completa | Caixas digitalizadas, fila oficial |

Ordem: **primeiro digitalizar e buscar** (o gargalo); **depois** gestão de fila, relatórios e financeiro.

## 3. Personas
- **Dani (paciente)**: espera um procedimento; quer saber "quando vou ser chamada?".
- **Marcos (digitador da Regulação)**: recebe malote; precisa cadastrar rápido, sem digitar duas vezes.
- **Ana (reguladora)**: quando surge vaga, procura o próximo da fila e a guia certa; atende ligação da Dani.
- **Secretário(a) de Saúde / gestor**: quer o tamanho da fila, o tempo médio, o custo SIGTAP e se o orçamento cobre.

## 4. Escopo por épico
| Épico | Prioridade | Conteúdo | Tela ref. |
|---|---|---|---|
| E1 Fundação | Must | Monorepo Nx, Docker, CI, Postgres, login JWT (Digitador/Gestor), shell visual (header SUS + Prefeitura, sidebar azul) | 17.44.48 |
| E2 Digitalização de guias | Must | Cadastro de paciente e guia, upload de foto/PDF, nº da caixa física, validação CPF/CNS, alerta de duplicidade | — |
| E3 Busca de paciente | Must | Campo de pesquisa global (nome/CPF/CNS/nº guia), ficha com posição na fila, data de entrada, dias esperando, status, histórico | — |
| E4 Fila de espera | Must | Lista por procedimento, ordenação prioridade + data, mudança de status com histórico | — |
| E5 Dashboard | Must | **Réplica exata** da tela: filtros, 4 KPIs, barras por procedimento, donut por tipo, limpar filtros | 17.44.48 / 17.27.40 |
| E6 Relatórios | Must | Os mesmos filtros + unidade, prioridade, status, faixa etária; tabela; exportar XLSX/PDF | — |
| E7 Tabela SIGTAP | Should | Importar, consultar código/valor, vincular procedimento | 17.32.40 |
| E8 Gestão financeira | Should | Simulador de impacto, orçamento municipal (Teto MAC, AE, FAEC), consolidação e déficit, tabela por procedimento | 17.28.42 / 17.31.07 / 17.31.38 / 17.32.40 |
| E9 Configurações | Could | Unidades, usuários, especialidades | — |
| E10 MVP real | Later | LGPD, auditoria, backup, treinamento, mutirão de digitação das caixas | — |

**Fora do escopo agora:** integração SISREG/SUSfácil MG/e-SUS, prontuário, agendamento com prestador, app mobile, dados reais.

## 5. Roadmap de sprints (2 semanas, time de 4)
| Sprint | Meta | Marco |
|---|---|---|
| S0 (1 sem) | Setup, design tokens, modelo de dados, seed com 5.504 solicitações fake | Ambiente rodando |
| S1 | Login, shell, cadastro de guia | Primeira guia digital |
| S2 | Busca + ficha do paciente + fila | **Demo 1: "achar a Dani"** |
| S3 | Dashboard idêntico à tela | Demo 2: visão gerencial |
| S4 | Relatórios + SIGTAP | Exportação |
| S5 | Financeiro + configurações + polimento | **Demo final à Prefeitura** |

## 6. Regras de negócio
- **Posição na fila** = ordem dentro do mesmo procedimento, apenas guias *Aguardando*, por prioridade (Vermelho > Amarelo > Verde > Azul) e depois por data de entrada.
- **Espera média** = média de (hoje − data de entrada) das guias aguardando, respeitando os filtros.
- **Custo SIGTAP estimado** = Σ (quantidade na fila × valor SIGTAP do procedimento).
- **Simulador** = quantidade × valor unitário × meta %.
- **Saldo projetado** = (recursos informados − comprometido) − demanda estimada; **cobertura** = saldo não comprometido ÷ demanda.
- Toda mudança de status gera registro de histórico (quem, quando, de/para).
- Toda tela do demo mostra: "Dados simulados — sem vínculo com a fila real de Ibirité."

## 7. Requisitos não funcionais
| Item | Meta |
|---|---|
| Desempenho | Busca < 1 s; dashboard < 2 s com 100 mil guias |
| Escala | < 50 usuários simultâneos |
| Segurança | HTTPS, senha com hash, perfis de acesso, CPF mascarado na listagem |
| LGPD (Fase 1) | Log de acesso a dados do paciente, criptografia de CPF/CNS, política de retenção, encarregado (DPO) definido |
| Disponibilidade | Horário comercial; backup diário (Fase 1) |
| Usabilidade | Funciona em PC modesto e tela 1366×768; linguagem do SUS |

## 8. Definition of Ready / Done
**Ready:** história no formato "Como… quero… para…", critérios de aceite escritos, estimada, sem dependência bloqueante.
**Done:** código revisado em PR, testes unitários passando, critérios de aceite validados pelo PO, visual igual à tela de referência (quando houver), deploy no ambiente de demo.

## 9. Riscos
Ver aba **Riscos** em `backlog-scrum.xlsx`.

## 10. Decision Log
| # | Decisão | Alternativas | Motivo |
|---|---|---|---|
| D1 | Demo antes de MVP real | MVP direto | Validar com a Prefeitura sem risco LGPD |
| D2 | Angular + NestJS + PostgreSQL | Next+Supabase, low-code | Escolha do time; TypeScript ponta a ponta; busca full-text nativa |
| D3 | Digitalização e busca nas Sprints 1–2 | Dashboard primeiro | Gargalo apontado pelo PO |
| D4 | Controle em Excel (.xlsx) | Google Sheets, Jira | Pedido do time |
| D5 | Monorepo Nx | Repositórios separados | Time pequeno, tipos compartilhados |

## Artefatos
- [fluxos.md](fluxos.md) — fluxos técnico, operacional (antes/depois), sequência "achar a Dani", estados da guia, dados, mindset e Scrum.
- [backlog-scrum.xlsx](backlog-scrum.xlsx) — backlog completo, sprints, time, riscos, burndown, DoD.
