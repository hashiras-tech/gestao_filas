# Leitura de guias por IA (Gemma na DGX Spark)

Um digitador envia a foto ou o PDF de uma guia, sozinha ou em lote. O Gemma 4, rodando no servidor local da equipe (DGX Spark), lê os campos. Depois o digitador **confere tudo** antes de a guia entrar na fila. A IA nunca cadastra uma guia sozinha.

## Como funciona

```
Navegador ──/api/rascunhos──> Worker (Cloudflare) ──> Supabase: anexo + guia_rascunho (PENDENTE)
                                                            ▲   conexão de SAÍDA, consulta a cada 3 s
                              DGX: extrator (Docker) ───────┘──> Ollama gemma4:26b-a4b
                                                                (reserva opcional: vLLM qwen3-vl)
                              grava campos + confiança + avisos → EXTRAIDO   (ou FALHA → digitação manual)
Digitador confere a guia ao lado do formulário → "Conferi — cadastrar guia" → guia AGUARDANDO_ANALISE
```

- **Por que a DGX busca a fila no banco e o Worker não chama a DGX:** assim não abrimos porta nem túnel para dentro da rede. Se a DGX desligar, as guias ficam em `PENDENTE` e são lidas quando ela voltar. A tela mostra "Leitor de IA fora do ar", e o digitador pode digitar a guia na hora.
- **LGPD:** a imagem só passa pela infraestrutura que já usamos (Cloudflare e Supabase) e pelo servidor local. Nenhum serviço de IA externo recebe a imagem. Os logs do extrator não têm dados de paciente.
- **Privilégio mínimo:** a role `app_extrator` não acessa nenhuma tabela. Ela só pode executar `extrator_pegar`, `extrator_concluir`, `extrator_catalogo` e `extrator_batimento` (migration 008).

### Situações de uma guia lida pela IA (`guia_rascunho.status`)

| Status | Significado | O que o digitador faz |
|---|---|---|
| `PENDENTE` | Na fila de leitura | Aguarda (ou digita os dados direto) |
| `PROCESSANDO` | O Gemma está lendo | Aguarda (de 6 a 15 s por guia) |
| `EXTRAIDO` | Pronta para revisão | Confere os campos marcados com ✦ e confirma |
| `FALHA` | Não foi possível ler (arquivo ilegível, não é uma guia, ou 3 tentativas sem sucesso) | Digita os dados olhando a imagem, ou pede "Ler de novo" |
| `CONFIRMADO` | Virou guia (`guia_id`) | — |
| `DESCARTADO` | Foto repetida, não é guia etc. O arquivo fica guardado para auditoria | — |

### O que o extrator valida antes de mostrar um campo

- **CPF:** o dígito verificador tem que bater. Se não bater, o campo aparece com confiança 0% e um aviso.
- **CPF do médico:** o número do "documento do profissional solicitante" é ignorado, porque é do médico.
- **CNS:** o número tem que ser válido. Se não for, o campo fica vazio e um aviso mostra o número que foi lido.
- **Datas:** a data tem que existir de fato e não pode estar no futuro. O formato dia/mês/ano é convertido.
- **SIGTAP:**
  - O código é procurado no catálogo do município.
  - Se o código não estiver lá, mas houver **um único** código do catálogo a 1 dígito de distância, ele é sugerido com 50% de confiança.
  - O extrator também cruza o código com a descrição escrita na guia.
  - Sem código legível, tenta achar o procedimento pela descrição.
- **Unidade:** casa pelo nome (o cadastro não tem CNES).
- **CID:** tem que existir no SIGTAP. Se a guia trouxer só a categoria ("H33"), o aviso lista as subcategorias para o digitador escolher.
- Quando CPF, CNS ou código falham e o **modelo reserva** está ligado, a guia é relida com ele. Para cada campo, fica a leitura que passou na validação.

### Leitura ampliada das caixinhas (CNS, CPF, telefone)
Na foto inteira, cada caixinha tem poucos pixels. O Gemma confunde a divisória com o dígito "1" e perde dígitos espremidos. Num recorte ampliado ele lê certo, mas não sabe localizar o campo sozinho. Por isso o extrator (`extrator/src/ampliada.ts`) varre a 1ª página em **18 recortes sobrepostos**, ampliados, e cada campo aparece inteiro em mais de um deles. A decisão sai de uma votação (`votarCaixinhas` em `resolver.ts`):
- **CNS e CPF:** só contam números que passam no dígito verificador. Se o número veio com 1 dígito a mais ou a menos numa sequência repetida ("0|0|0"), ele é reparado, mas só se houver um único resultado válido. Nesse caso entra com confiança ≤ 60% e o aviso "corrigido automaticamente".
- **Telefone:** precisa ser lido igual em 2 recortes para chegar a 70%. Com uma única leitura, fica em 40% com aviso.
- **Documentos de profissionais:** a leitura da página inteira lista os do médico, do autorizador e do diretor clínico, e esses números ficam proibidos nos campos do paciente.
- **Âncora:** se houver números válidos diferentes (ex.: o CNS do paciente e o da médica), vence o mais parecido com a leitura da página inteira, que sabe qual é o campo. A confiança fica baixa e aparece o aviso.
- **Números inventados** (sequências, dígitos repetidos) são descartados.

A leitura ampliada leva a guia de ~7 s para ~35–45 s. Para desligar, use `LEITURA_AMPLIADA=0` no `.env`.

A tela marca cada campo preenchido pela IA com "✦ IA NN%". Abaixo de 80% de confiança, a marca fica laranja. Quando o digitador edita o campo, a marca sai. Se o CNS lido já pertence a um paciente cadastrado, o formulário completa com o cadastro (inclusive o CPF, que quase nunca vem na AIH).

## Colocar no ar

### 1. Banco (Supabase)
1. Aplique a migration: `cd api && DATABASE_URL=<pooler 5432> npm run db:sql -- ../db/migrations/008_extracao.sql`.
2. Defina a senha da role do extrator no SQL editor do Supabase:
   `ALTER ROLE app_extrator WITH PASSWORD '<senha forte>';`
3. O usuário de conexão no pooler fica `app_extrator.<project-ref>`.

### 2. Worker (Cloudflare)
Nenhum binding ou secret novo é necessário. Basta `cd worker && npm run deploy`.

### 3. Extrator (DGX Spark)
```bash
cd extrator
cp .env.example .env    # preencha DATABASE_URL (app_extrator, porta 6543) e, se quiser o reserva, RESERVA_API_KEY
docker compose up -d --build
docker compose logs -f  # deve mostrar "principal gemma4:26b-a4b → ok"
```
- O serviço usa `network_mode: host` para alcançar o Ollama (`127.0.0.1:11434`) e o vLLM (`127.0.0.1:8000`) que já rodam na DGX, os mesmos do projeto Malotes OCR.
- O Ollama é dividido com o Malotes OCR. Por isso `CONCORRENCIA=2` (padrão).
- Para desligar o reserva, deixe `RESERVA_MODELO` vazio.

## Medir a qualidade da leitura
O script de avaliação roda em uma pasta de fotos e PDFs, sem gravar nada:
```bash
docker run --rm --network host --env-file .env -v "$PWD/../images_ocr:/imagens:ro" \
  gestao-fila-extrator:local node dist/avaliar.js /imagens [gabarito.json]
```
- Com `DATABASE_URL`, o script casa unidade, procedimento e CID com o catálogo real.
- O `gabarito.json` (`{"arquivo.jpeg": {"nome": "...", "cns": "..."}}`) traz o acerto por campo. Ele tem dados de paciente e fica fora do git, assim como `images_ocr/`.

**Primeira medição (8 fotos de WhatsApp, só Gemma, sem catálogo, dez/2026):**
- Todas as 8 foram lidas, de 6 a 16 s por guia.
- Nome, data de nascimento, CID e data da solicitação vieram corretos na maioria.
- O **CNS em caixinhas** foi o ponto fraco: 4 de 8 com dígitos a mais ou a menos. Todos foram barrados pela validação e nenhum entrou preenchido.
- Ligar o reserva (`qwen3-vl`) e fotografar as guias de frente, com boa luz, devem melhorar esse campo.

## Desenvolvimento
- `extrator/`: `npm test` (resolvedor e validações), `npm run typecheck`, `npm run dev` (tsx).
- Regras no núcleo:
  - `api/src/core/rascunhos.ts` (envio, lista, revisão, descarte, releitura, status do leitor);
  - `criarGuia(..., { rascunhoId })` em `regras.ts`;
  - validações compartilhadas em `validacao.ts`.
- Telas: `web/src/app/pages/nova-guia.component.ts` (modo "Ler guia com IA" e revisão via `?rascunho=`) e `lote-guias.component.ts` (`/encaminhamentos/lote`).
