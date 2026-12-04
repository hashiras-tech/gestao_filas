# Fluxos — Gestão SUS | Ibirité

> Abra no preview Markdown do VS Code (com suporte Mermaid) ou cole em https://mermaid.live.

## 1. Fluxo operacional AS-IS (hoje)

```mermaid
flowchart LR
    A[Dani é atendida<br/>UBS / UPA / Hospital] --> B[Médico emite<br/>guia em papel]
    B --> C[Guia vai por malote<br/>para a Regulação]
    C --> D[Guia guardada em<br/>caixa organizadora]
    D --> E{Vaga surgiu?}
    E -- sim --> F[Busca manual<br/>caixa por caixa]
    F --> G{Achou a guia?}
    G -- não --> H[Atraso / guia perdida<br/>Dani sem resposta]
    G -- sim --> I[Agenda procedimento<br/>e liga para Dani]
    E -- não --> D
    style H fill:#fdd,stroke:#c33
    style D fill:#ffe9b3,stroke:#d90
```

Dores: sem posição de fila, sem prazo, sem visão de demanda, sem custo estimado, risco de perda.

## 2. Fluxo operacional TO-BE (com o sistema)

```mermaid
flowchart LR
    A[Dani é atendida<br/>UBS / UPA / Hospital] --> B[Guia em papel]
    B --> C[Regulação recebe]
    C --> D[Digitador cadastra guia<br/>+ foto/PDF + nº caixa]
    D --> E[(Fila digital<br/>prioridade + data)]
    E --> F[Regulador pesquisa<br/>'Dani' / CPF / CNS]
    F --> G[Ficha: posição, data entrada,<br/>dias esperando, status]
    G --> H[Agenda e muda status<br/>Aguardando → Agendado → Realizado]
    H --> E
    E --> I[Dashboard / Relatórios /<br/>Financeiro SIGTAP]
    I --> J[Gestor decide:<br/>mutirão, recurso, contratação]
    style E fill:#dbeafe,stroke:#1e4fa0
    style I fill:#dcfce7,stroke:#2e9e5b
```

## 3. Ciclo de vida da guia (estados)

```mermaid
stateDiagram-v2
    [*] --> Aguardando: cadastro
    Aguardando --> Agendado: vaga marcada
    Aguardando --> Devolvido: guia incompleta
    Devolvido --> Aguardando: corrigida
    Agendado --> Realizado: procedimento feito
    Agendado --> Aguardando: falta / remarcar
    Aguardando --> Cancelado: desistência / óbito
    Realizado --> [*]
    Cancelado --> [*]
```

## 4. Arquitetura técnica

```mermaid
flowchart TB
    subgraph Cliente
      U[Navegador<br/>Digitador / Regulador / Gestor]
    end
    subgraph Front[Angular SPA - TypeScript]
      L[Shell: header SUS + sidebar]
      P1[Dashboard] --- P2[Fila de Espera] --- P3[Encaminhamentos]
      P4[Gestão Financeira] --- P5[Relatórios] --- P6[Tabela SIGTAP] --- P7[Configurações]
      S[Busca global de paciente]
    end
    subgraph API[NestJS REST - TypeScript]
      M1[auth JWT] --- M2[pacientes] --- M3[guias] --- M4[fila]
      M5[dashboard] --- M6[relatorios] --- M7[sigtap] --- M8[financeiro]
    end
    DB[(PostgreSQL<br/>full-text search)]
    FS[(Storage de anexos<br/>guias escaneadas)]
    U -->|HTTPS| Front
    Front -->|JSON /api| API
    API --> DB
    API --> FS
    subgraph Infra
      DK[Docker Compose] --- CI[GitHub Actions: lint, teste, build]
    end
```

Monorepo Nx: `apps/web` (Angular), `apps/api` (NestJS), `libs/shared` (DTOs/tipos compartilhados).

## 5. Sequência — "Achar a Dani"

```mermaid
sequenceDiagram
    actor R as Regulador
    participant W as Angular
    participant A as NestJS
    participant D as PostgreSQL
    R->>W: digita "Dani" no campo de pesquisa
    W->>A: GET /api/pacientes/search?q=dani
    A->>D: full-text nome / CPF / CNS / nº guia
    D-->>A: pacientes encontrados
    A-->>W: lista (nome, nascimento, CPF mascarado)
    R->>W: clica em Daniela
    W->>A: GET /api/pacientes/{id}/guias
    A->>D: guias + ROW_NUMBER() OVER (PARTITION BY procedimento ORDER BY prioridade, data_entrada)
    D-->>A: posição, data entrada, status, histórico
    A-->>W: ficha completa
    W-->>R: "Posição 37 de 1.240 em Cirurgia de catarata · 142 dias · Aguardando"
```

## 6. Modelo de dados

```mermaid
erDiagram
    PACIENTE ||--o{ GUIA : possui
    UNIDADE_SAUDE ||--o{ GUIA : origina
    PROCEDIMENTO ||--o{ GUIA : solicita
    ESPECIALIDADE ||--o{ PROCEDIMENTO : agrupa
    GUIA ||--o{ GUIA_HISTORICO : registra
    USUARIO ||--o{ GUIA_HISTORICO : executa
    PACIENTE { uuid id string nome string cpf string cns date nascimento string telefone }
    UNIDADE_SAUDE { int id string nome enum tipo }
    PROCEDIMENTO { int id string nome enum tipo string sigtap_codigo decimal valor }
    GUIA { uuid id string numero string cid enum prioridade date data_solicitacao date data_entrada_fila enum status string caixa_fisica string anexo_url }
    GUIA_HISTORICO { uuid id enum status timestamp data string observacao }
    USUARIO { uuid id string nome enum perfil }
    ORCAMENTO { string competencia decimal teto_mac decimal aes decimal faec decimal comprometido }
```

## 7. Mindset — como o time trabalha

```mermaid
flowchart LR
    P[Problema real<br/>'achar a guia da Dani'] --> H[Hipótese +<br/>história de usuário]
    H --> B[Construir o mínimo<br/>na sprint]
    B --> D[Demo para Felipe<br/>e Regulação]
    D --> F[Feedback do<br/>servidor público]
    F --> P
```

Princípios:
1. **Problema antes de tela** — cada história responde: que dor da Regulação isso resolve?
2. **A Dani é a persona** — toda decisão testada com "isso ajuda a Dani a ser atendida mais rápido?".
3. **Gargalo primeiro** — digitalizar e buscar vem antes de gráfico bonito.
4. **Usuário é servidor público** — telas simples, poucos cliques, linguagem do SUS, funciona em PC modesto.
5. **Entrega visível a cada sprint** — sempre algo demonstrável na review.
6. **Dado simulado ≠ dado real** — demo nunca usa paciente real; LGPD desde o desenho.
7. **Transparência** — fila é critério público: prioridade clínica + ordem de chegada, auditável.
8. **YAGNI** — integração SISREG/SUSfácil e app mobile só quando o básico estiver em uso.

## 8. Ciclo Scrum (sprint de 2 semanas)

```mermaid
flowchart LR
    BL[Product Backlog<br/>Felipe prioriza] --> SP[Sprint Planning<br/>2h, seg D1]
    SP --> SB[Sprint Backlog]
    SB --> DY[Daily 15min<br/>bloqueios]
    DY --> DEV[Dev + PR + teste]
    DEV --> DY
    DEV --> RV[Review / Demo<br/>sex D10]
    RV --> RT[Retro 1h]
    RT --> BL
```
