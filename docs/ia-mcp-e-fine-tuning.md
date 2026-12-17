# IA local: MCP e fine-tuning do leitor de guias

O leitor de guias usa o Gemma 4 (`gemma4:26b-a4b`, via Ollama) na DGX Spark: GB10, com 121 GB de memória unificada. Hoje ~64 GB estão ocupados pelo vLLM e pelo Ollama.

Este documento responde duas perguntas:
- Vale criar um servidor MCP?
- Como fazer a IA aprender com o uso, sem que dados de pacientes saiam da rede?

---

## 1. MCP: dá para fazer, e encaixa na arquitetura

> **Implementado** como microsserviço separado (`mcp/`). Ferramentas, perfis, segurança e como conectar estão em [mcp.md](mcp.md).

O MCP (Model Context Protocol) é a forma padrão de um modelo de linguagem chamar ferramentas. Na arquitetura hexagonal, um servidor MCP é **mais um adaptador de entrada**, assim como o controller HTTP. Ele chama os **mesmos casos de uso**, então herda a permissão (`usuario.exigir`), a auditoria e as validações. Nenhuma regra é duplicada.

```
            ┌─ HTTP (Angular) ──────┐
 usuário ──>│                       ├──> casos de uso ──> portas ──> Postgres / S3 / SIGTAP
 agente  ──>└─ MCP (ferramentas) ───┘        (RBAC + auditoria valem para os dois)
```

### Ferramentas que fazem sentido

| Ferramenta MCP | Caso de uso | Dado pessoal? |
|---|---|---|
| `buscar_procedimento_sigtap(texto)` | `BuscarSigtap` | Não |
| `buscar_cid(texto, procedimento?)` | `BuscarCids` | Não |
| `validar_documento(cpf\|cns)` | value objects `Cpf` e `Cns` | Não (validação local) |
| `resumo_da_fila(filtros)` | `Dashboard` (só agregados) | Não |
| `status_do_leitor_ia()` | `StatusDoExtrator` | Não |
| `enviar_guia_para_leitura(arquivo)` | `EnviarParaExtracao` | **Sim** |
| `consultar_guia(id)` / `posicao_na_fila(cpf)` | `DetalharGuia` / `ListarFila` | **Sim** |

### Onde está o risco (LGPD)

O MCP em si não vaza nada. O risco depende de **qual modelo** chama a ferramenta: o resultado da ferramenta entra no contexto do modelo.

- **Modelo local** (Gemma pelo Open WebUI, que já roda na DGX, ou um agente próprio): pode usar todas as ferramentas, com o login do usuário. Os dados não saem da rede.
- **Modelo em nuvem** (Claude, ChatGPT etc.): só as ferramentas **sem dado pessoal** da tabela acima.
  - O servidor MCP precisa de um "perfil" que desligue as ferramentas com PII.
  - Precisa também de uma auditoria `MCP_CHAMADA`, com o nome do cliente.

### Requisitos para fazer direito

- **Autenticação.** Use o mesmo JWT do sistema (OAuth 2.1 no transporte HTTP do MCP). Não use chave compartilhada: a permissão é por usuário.
- **Transporte.** Use *streamable HTTP* no mesmo pod do backend (rota `/mcp`) ou num Deployment separado no EKS, com a mesma imagem.
- **Escrita sempre com revisão humana.** O MCP pode *enviar* uma guia para leitura, mas confirmar continua sendo uma ação humana na tela. É a mesma regra de hoje.
- **Implementação.** SDK oficial `@modelcontextprotocol/sdk`, num módulo `src/modules/mcp`, só com adaptadores que chamam casos de uso existentes.

**Recomendação:** sim, mas depois que o backend novo estiver no ar. Comece pelas ferramentas sem dado pessoal (SIGTAP, CID, agregados, status). Elas já são úteis para um assistente de regulação ("qual o código SIGTAP de facectomia com LIO?", "quantas cirurgias de catarata estão na fila?").

---

## 2. Fine-tuning: como a IA "aprende sozinha" com segurança

### O que existe hoje, sem treinar nada

O pipeline atual já corrige muito sem mexer no modelo:
- recortes ampliados com votação;
- validação por dígito verificador;
- SIGTAP com reparo de 1 dígito;
- CID mais próximo, compatível com o procedimento.

O modelo base continua o mesmo.

### O ciclo de aprendizado proposto

"Aprender sozinha" aqui quer dizer que **cada revisão humana vira um exemplo de treino**. A revisão já é obrigatória, então os rótulos saem de graça. Um modelo treinado com erros não supervisionados pioraria, por isso o humano continua sendo a fonte da verdade.

```
 guia lida (dados da IA) ──> digitador corrige/confirma ──> par (imagem, JSON correto)
        │                                                          │
        │                       ┌──────── conjunto de treino ◄─────┘   (só confirmadas)
        ▼                       ▼
  modelo em produção    treino LoRA na DGX (janela noturna)
        ▲                       │
        │                       ▼
        └── promove só se ── avaliação no conjunto de teste fixo (gabarito)
            ganhar do atual     acerto por campo: CNS, CPF, procedimento, CID, datas
```

### Passo a passo

1. **Coletar o rótulo** (migration nova, pequena). Na confirmação, gravar em `guia_rascunho.dados_confirmados` (jsonb) os valores finais que o digitador salvou.
   - Junto com `dados`, o que a IA leu, isso dá o **diff**: quais campos a IA errou e qual era o valor certo.
   - Hoje dá para reconstruir pela guia criada, mas o paciente pode ser editado depois. Por isso é melhor congelar no momento da confirmação.
2. **Medir antes de treinar.**
   - Um relatório semanal de acerto por campo e por modelo, a partir do diff.
   - Mostra onde a IA erra (ex.: CNS manuscrito) e qual é a linha de base.
3. **Melhorias baratas primeiro.**
   - *Few-shot* com exemplos parecidos já corrigidos: buscar 2 ou 3 guias do mesmo modelo de formulário e pôr no prompt.
   - Ajuste de prompt por tipo de formulário (AIH, APAC, TFD).
4. **Treinar o LoRA** quando houver volume: ~500 a 1.000 guias confirmadas, com variedade de formulários.
   - **Como:** LoRA ou QLoRA sobre o Gemma 4 (pesos base congelados, adaptador de algumas centenas de MB), com Unsloth ou Hugging Face TRL/PEFT, em container NVIDIA na própria DGX.
   - **Memória:** o modelo de 26B com MoE em bf16 ocupa ~52 GB. Com QLoRA (4 bits) cabe com folga, mas o vLLM do projeto OCR precisa ser **pausado na janela de treino**, porque hoje ele ocupa memória.
   - **Dados de treino:** imagem (página inteira e recortes) mais o JSON correto. Use só as guias **confirmadas**: as descartadas e com falha ficam fora.
   - **Separação:** 80% treino, 10% validação e 10% teste. O teste é **fixo**: são sempre as mesmas guias, para comparar versões.
5. **Portão de qualidade (sem ele não há "sozinha").**
   - O adaptador novo só é promovido se ganhar do atual no conjunto de teste, sem piorar CPF e CNS.
   - O `avaliar.ts` do extrator já faz essa medição e entra como etapa do pipeline.
6. **Servir.** Funda o adaptador e exporte para GGUF (Ollama) com nome versionado (`gemma4-guias:v3`).
   - O extrator troca o modelo pela variável `LLM_MODELO`. O `guia_rascunho.modelo` já registra qual versão leu cada guia, o que garante rastreabilidade.
   - Rollback é trocar a variável.
7. **Automatizar.** Um job semanal faz: exportar dataset → treinar → avaliar → promover ou descartar → relatório. Promover pode exigir um "ok" humano no começo.

### LGPD: pontos obrigatórios

- **Dados de saúde são sensíveis** (art. 11). A base legal é a execução de política pública / tutela da saúde (art. 11, II, b e f). Isso precisa constar no **RIPD** (relatório de impacto) do município.
- **Treino só na DGX.** O dataset e os adaptadores nunca vão para serviço externo, nem para "fine-tuning na nuvem".
- **O modelo treinado memoriza dados.** Um modelo ajustado com guias pode reproduzir nomes e CPFs. Por isso, ele:
  - fica restrito à rede interna;
  - **não** pode ser exposto a usuários externos nem por MCP para modelos em nuvem;
  - é tratado como dado pessoal no inventário.
- **Retenção.** O dataset tem prazo. Ao apagar dados de um paciente (pedido do titular), as guias dele saem do próximo treino.
- **Acesso.** Use uma role de banco só-leitura para exportar o dataset, que já é o padrão do `app_extrator`, e mantenha a trilha de auditoria da exportação.

### Ordem sugerida

1. Coluna `dados_confirmados` e relatório de acerto por campo (1 dia).
2. Few-shot com exemplos corrigidos (2 a 3 dias). Medir o ganho.
3. Pipeline de LoRA com portão de avaliação, quando houver volume.
4. MCP com as ferramentas sem PII, depois do backend novo no ar.
