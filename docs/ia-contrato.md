# Contrato: leitura da guia pelo servidor de IA local

Quando a foto da guia chega pelo celular (QR code no cadastro de guia), o sistema cria uma **extração** e a IA local lê a imagem. O formulário do digitador é preenchido com o que a IA leu, marcado como "preenchido pela IA — confira".

O sistema **nunca grava** a leitura direto na guia: uma pessoa revisa e salva. Toda leitura fica na auditoria.

O servidor de IA pode se integrar de **dois modos**. Os dois podem ficar ligados ao mesmo tempo.

## Credenciais
| Variável no sistema | Para quê |
|---|---|
| `IA_TOKEN` | Segredo compartilhado entre o sistema e a IA. O sistema o envia na chamada push (`Authorization: Bearer <IA_TOKEN>`) e o exige no pull. |
| `IA_URL` | (Opcional) Endpoint da IA para o modo push. Sem ela, só o modo pull funciona. |
| `PUBLIC_URL` | URL pública do sistema, usada para montar os links da imagem e do retorno. |

No Worker: `npx wrangler secret put IA_TOKEN` e `npx wrangler secret put IA_URL`. No NestJS: variáveis de ambiente.

## O pedido de leitura (igual nos dois modos)
```json
{
  "extracaoId": "8b1c…-uuid",
  "tipoDocumento": "GUIA_ENCAMINHAMENTO_SUS",
  "imagem": {
    "url": "https://<sistema>/api/anexos/<assinatura>/<id>.jpg",
    "mime": "image/jpeg",
    "tamanho": 8167736,
    "validaPorSegundos": 3600
  },
  "camposEsperados": ["pacienteNome","cpf","cns","nascimento","nomeMae","telefone",
    "unidadeSolicitante","procedimento","codigoSigtap","cid","dataSolicitacao","medico","crm","observacoes"],
  "callback": {
    "url": "https://<sistema>/api/ia/extracoes/<extracaoId>/resultado",
    "token": "<token de retorno, uso único deste pedido>"
  }
}
```

**Imagem:**
- Baixe com `GET imagem.url`, sem autenticação: o link é assinado e vale 1 hora.
- É o arquivo **original** do celular, sem compressão (JPG, PNG ou WEBP, até 15 MB).
- Atenção à orientação EXIF: fotos de celular podem vir com rotação no metadado.

## Modo PUSH: o sistema chama a IA
O sistema faz `POST <IA_URL>` com o pedido acima e o header `Authorization: Bearer <IA_TOKEN>`. O timeout é de 25 s.

A IA responde de um destes jeitos:
- **`202 Accepted`** (recomendado para leituras demoradas): processa em segundo plano e depois chama o **callback**.
- **`200 OK`** com o **resultado** no corpo (formato abaixo): leitura síncrona, sem callback.
- Qualquer outro código ou timeout conta como falha. O sistema tenta de novo a cada 5 minutos, até 3 vezes.

## Modo PULL: a IA busca o trabalho
Útil quando a IA está numa rede que só faz conexões de saída.
```
GET https://<sistema>/api/ia/extracoes/proxima
Authorization: Bearer <IA_TOKEN>
```
- `200`: o pedido acima. A extração fica reservada para quem pediu.
- `204`: nada pendente. Consulte de novo em 2 a 5 s.
- `401`: token inválido.

## O retorno (callback)
```
POST <callback.url>
Authorization: Bearer <callback.token>
Content-Type: application/json
```
```json
{
  "status": "CONCLUIDA",
  "modelo": "nome-do-modelo:versao",
  "campos": {
    "pacienteNome":       { "valor": "Maria da Silva",        "confianca": 0.97 },
    "cpf":                { "valor": "529.982.247-25",        "confianca": 0.88 },
    "cns":                { "valor": "700000000000005",       "confianca": 0.61 },
    "nascimento":         { "valor": "14/03/1961",            "confianca": 0.90 },
    "nomeMae":            { "valor": "Maria das Graças Souza","confianca": 0.80 },
    "telefone":           { "valor": "(31) 98888-1234",       "confianca": 0.75 },
    "unidadeSolicitante": { "valor": "UBS Maria Helena",      "confianca": 0.85 },
    "procedimento":       { "valor": "Cirurgia de catarata",  "confianca": 0.92 },
    "codigoSigtap":       { "valor": "04.05.05.037-2",        "confianca": 0.70 },
    "cid":                { "valor": "H25.9",                 "confianca": 0.83 },
    "dataSolicitacao":    { "valor": "2026-12-01",            "confianca": 0.95 },
    "medico":             { "valor": "Dra. Cláudia Rezende",  "confianca": 0.66 },
    "crm":                { "valor": "CRM-MG 12345",          "confianca": 0.50 },
    "observacoes":        { "valor": "Paciente com ECG alterado", "confianca": 0.60 }
  }
}
```

**Campos:**
- Todos são **opcionais**. Mande só o que conseguiu ler, ou `{"valor": null}`.
- `confianca` vai de 0 a 1 e é opcional. O front destaca os campos com confiança abaixo de 0,7.
- Também é aceito o valor direto, sem objeto: `"cpf": "52998224725"`.
- Datas: `AAAA-MM-DD` ou `DD/MM/AAAA`. CPF, CNS, telefone e código SIGTAP podem vir com pontuação.

**Se não der para ler a imagem:**
```json
{ "status": "ERRO", "erro": "Imagem desfocada", "modelo": "…" }
```

**Respostas do sistema:**
- `200 {"ok": true}`;
- `401`: token de retorno errado;
- `404`: extração inexistente.

O token de retorno é de uso único por pedido. Um novo pedido para a mesma extração gera outro token.

## O que o sistema faz com o resultado
Antes de mostrar o resultado, o sistema valida e cruza cada campo com o cadastro:

| Campo | Validação |
|---|---|
| `cpf` | dígitos verificadores; se o paciente já existe, o front avisa e usa o cadastro |
| `cns` | 15 dígitos |
| `nascimento`, `dataSolicitacao` | data real, não futura |
| `cid` | existe na tabela CID do SIGTAP |
| `codigoSigtap` / `procedimento` | casa com o catálogo do município, primeiro pelo código e depois pelo nome |
| `unidadeSolicitante` | casa com as unidades cadastradas (ignora os prefixos UBS/PSF/ESF) |

O que não passa aparece com aviso ("CPF inválido ou ilegível", "Procedimento fora do catálogo: escolha manualmente").

## Testar sem a IA real
O simulador `tools/ia-simulador.mjs` faz o papel da IA, nos dois modos, e devolve campos de exemplo:
```bash
# modo pull (não precisa expor nada):
SISTEMA_URL=https://<sistema> IA_TOKEN=<token> node tools/ia-simulador.mjs pull
# modo push (sobe um servidor local na porta 8088; configure IA_URL no sistema apontando para ele):
IA_TOKEN=<token> node tools/ia-simulador.mjs push
```

## No backend novo (`backend/`, módulo `leitura-ia`)
O contrato é o mesmo. As diferenças para quem integra:
- **`POST /api/leituras`:**
  - exige `guia.cadastrar` ou `guia.anexar`;
  - só vale para uma foto de captura do próprio usuário;
  - é auditado.
- **Retorno (`/resultado`):**
  - responde **200**;
  - um JSON acima de 64 KB recebe `400 Resultado grande demais`;
  - `modelo` é cortado em 100 caracteres e `erro` em 300.
- **Push:**
  - só **200** (resultado síncrono) ou **202** (vai chamar o retorno) contam como sucesso;
  - redirecionamentos são recusados, para o `IA_TOKEN` não ir para outro host.
- **Pull:** responde com `Cache-Control: no-store`. As rotas `/api/ia/*` aceitam **só** o `IA_TOKEN`: um JWT de usuário ou um token `gf_` recebe 401.
- **Rotina de 5 min:** é um CronJob (`retentar-leituras.cli.js`), não um timer dentro da API.
- **Leitura em lote:** a de lote (`/encaminhamentos/lote`) é outro fluxo. O extrator da DGX lê direto do banco (`guia_rascunho`, ver [leitura-ia.md](leitura-ia.md)). Os dois convivem.
