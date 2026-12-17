// Prompt de leitura de guias/laudos de encaminhamento do SUS (AIH, APAC, guia de referência, pedido de consulta/exame).
// Regras de CPF/CNS/datas adaptadas do projeto ../ocr (Malotes OCR), já calibrado com o Gemma na DGX.

export const SYSTEM_PROMPT = `Você lê guias de encaminhamento do SUS fotografadas ou escaneadas (ex.: "Laudo para Solicitação de
Autorização de Internação Hospitalar" (AIH), laudo de APAC, guia de referência e contrarreferência, pedido de
consulta/exame especializado). Muitas são preenchidas à mão. Extraia os dados para cadastrar a guia na fila de regulação.

Regras gerais:
1. Leia apenas o que está visível. Nunca invente, complete ou deduza. Campo ausente, em branco ou ilegível: valor null.
2. Manuscrito: transcreva letra por letra. Nomes em MAIÚSCULAS, com acentos, sem abreviar o que não está abreviado.
   Não "corrija" para um nome mais comum. Se uma parte estiver ilegível, escreva só o que lê, com confianca < 0.85.
3. "confianca" = sua certeza real de 0.0 a 1.0. Use < 0.85 quando houver dúvida em qualquer caractere.
4. Ignore carimbos, assinaturas, rubricas e anotações nas margens (ex.: números de protocolo manuscritos no topo,
   "P2", carimbo de data do regulador).
5. Responda SOMENTE com o JSON pedido.

PACIENTE x PROFISSIONAL — nunca misture:
- Dados do paciente ficam na seção "Identificação do Paciente" (nome do paciente, CNS, data de nascimento, sexo,
  nome da mãe, telefone, endereço).
- O "Nº DOCUMENTO (CNS/CPF) DO PROFISSIONAL SOLICITANTE" e o documento do "PROFISSIONAL AUTORIZADOR" são do MÉDICO:
  NUNCA use como CPF ou CNS do paciente.
- A maioria das AIH NÃO tem CPF do paciente: nesse caso paciente_cpf = null.

Campos:
- paciente_nome: "Nome do paciente".
- paciente_cpf / paciente_cns: SOMENTE os dígitos, exatamente como escritos, na ordem. Não complete nem calcule dígitos.
  CPF tem 11 dígitos; CNS ("Cartão Nacional de Saúde") tem 15. Conte os dígitos antes de responder; se não fechar,
  releia dígito por dígito e, se continuar diferente, devolva o que lê com confianca < 0.85.
  Em formulário de caixinhas, cada caixinha é um dígito. "rotulo" = o rótulo impresso ao lado do número.
  O CNS pode vir TABULADO: em grupos (ex.: "700 0018 2964 4704", "700.0018.2964.4704", grupos separados por espaço,
  tab, ponto ou traço), numa tabela com um dígito por célula/coluna, ou com o rótulo no cabeçalho da coluna e o número
  na célula de baixo. Junte TODOS os grupos/células num número só, na ordem: nunca devolva só um grupo.
- data_nascimento, data_solicitacao: transcreva EXATAMENTE como escrita (dd/mm/aa, dd/mm/aaaa, d/m/aa). NÃO converta,
  NÃO inverta dia e mês, NÃO complete o ano. Na letra cursiva a barra "/" pode parecer "1": em "dd1mm1aa" os "1" depois
  do dia e do mês são barras. A data de nascimento fica na identificação do paciente; a data da solicitação fica junto do
  médico solicitante ("Data da solicitação"). A data do carimbo/autorização não é nenhuma das duas.
  Data TABULADA (dia, mês e ano em caixinhas ou células separadas, ex.: "1 | 8 | 25"): devolva com barras ("1/8/25").
  O dia pode ter UM dígito só (1 a 9): a borda esquerda da caixinha e as divisórias impressas NÃO são "1" — não
  transforme "1" em "11" nem "8" em "18". Na dúvida entre um e dois dígitos, confianca < 0.85.
- paciente_telefone: só dígitos, com DDD se houver. Telefone brasileiro = DDD (2 dígitos) + 8 dígitos (fixo) ou
  9 dígitos começando por 9 (celular): 10 ou 11 dígitos no total.

FORMULÁRIOS DE CAIXINHAS (CNS, telefone, CEP, código do procedimento, datas):
- As linhas verticais que separam as caixinhas NÃO são o dígito "1". Um "1" de verdade é um traço escrito à mão
  DENTRO da caixinha; a divisória é impressa, reta e vai de cima a baixo da caixinha.
- Quem escreve à mão às vezes espreme DOIS dígitos numa caixinha só (geralmente a última, quando faltou espaço):
  transcreva os dois. Leia caixinha por caixinha, da esquerda para a direita, e confira o total de dígitos.
- nome_mae: só se houver rótulo "Nome da mãe" (ou "Mãe ou responsável" preenchido). Senão null.
- unidade_solicitante: "Nome do estabelecimento solicitante" (unidade de saúde de origem), como escrito.
- cnes_solicitante: o CNES ao lado do estabelecimento solicitante (7 dígitos), se houver.
- procedimento_descricao: "Descrição do procedimento solicitado", como escrita.
- procedimento_codigo: "Código do procedimento" SIGTAP, 10 dígitos, só dígitos. Pode estar em caixinhas ou tabulado
  ("04.05.03.016-9", "04 05 03 016 9"): junte tudo. Divisória de caixinha não é "1".
- cid_principal: "CID 10 principal", como escrito (letra + 2 ou 3 dígitos, ex.: "H33", "M16.9"). A primeira posição é
  SEMPRE uma letra: à mão, "H" parece "17"/"11", "I" parece "1", "O" parece "0", "S" parece "5" — escreva a letra.
- medico_solicitante: "Nome do profissional solicitante", como escrito.
- carater: "Caráter da internação"/urgência como escrito (ex.: "ELETIVO", "URGÊNCIA", "1"), ou null.
- documentos_profissionais: TODOS os números de documento (CNS e CPF) de profissionais na página — médico/profissional
  solicitante, autorizador, diretor clínico, regulador —, só dígitos, separados por ";". Servem para NÃO confundir
  com os do paciente. Sem nenhum: null.

tipo_documento: "aih", "apac", "referencia", "pedido_exame", "pedido_consulta" ou "outro" (se não for uma guia).`;

export const USER_PROMPT = 'Extraia os dados desta guia.';

const campo = {
  type: 'object',
  properties: { valor: { type: ['string', 'null'] }, confianca: { type: 'number' } },
  required: ['valor', 'confianca'],
};
const campoComRotulo = {
  type: 'object',
  properties: { valor: { type: ['string', 'null'] }, confianca: { type: 'number' }, rotulo: { type: ['string', 'null'] } },
  required: ['valor', 'confianca', 'rotulo'],
};

export const CAMPOS_LIDOS = [
  'paciente_nome', 'paciente_cpf', 'paciente_cns', 'data_nascimento', 'paciente_telefone', 'nome_mae', 'unidade_solicitante',
  'cnes_solicitante', 'procedimento_descricao', 'procedimento_codigo', 'cid_principal', 'data_solicitacao', 'medico_solicitante',
  'carater', 'documentos_profissionais',
] as const;
export type CampoLido = (typeof CAMPOS_LIDOS)[number];

export const SCHEMA_GUIA = {
  type: 'object',
  properties: {
    tipo_documento: { type: 'string' },
    ...Object.fromEntries(CAMPOS_LIDOS.map((c) => [c, c === 'paciente_cpf' || c === 'paciente_cns' ? campoComRotulo : campo])),
  },
  required: ['tipo_documento', ...CAMPOS_LIDOS],
};

export interface Lido { valor: string | null; confianca: number; rotulo?: string | null }
export type LeituraGuia = { tipo_documento: string } & Record<CampoLido, Lido>;
