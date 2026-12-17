import { criarBancoDeTeste } from './banco-de-teste';

export default async function () {
  const { url, nome } = await criarBancoDeTeste();
  process.env.DATABASE_URL = url;
  process.env.GESTAO_TESTE_BANCO = nome;
}
