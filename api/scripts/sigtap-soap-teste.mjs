// Teste manual do cliente SOAP do SIGTAP: node scripts/sigtap-soap-teste.mjs 0405050372
import { detalharProcedimentoOficial } from '../src/core/sigtap-soap.ts';

for (const codigo of process.argv.slice(2).length ? process.argv.slice(2) : ['0405050372', '9999999999']) {
  try {
    const r = await detalharProcedimentoOficial(codigo);
    console.log(codigo, r ? JSON.stringify({ ...r, cids: r.cids.slice(0, 3), totalCids: r.cids.length }) : 'não encontrado');
  } catch (e) {
    console.log(codigo, 'ERRO', e.message);
  }
}
