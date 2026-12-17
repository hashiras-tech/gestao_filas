import { apagarBancoDeTeste } from './banco-de-teste';

export default async function () {
  if (process.env.GESTAO_TESTE_BANCO && process.env.MANTER_BANCO_DE_TESTE !== '1') {
    await apagarBancoDeTeste(process.env.GESTAO_TESTE_BANCO);
  }
}
