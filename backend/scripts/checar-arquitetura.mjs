// Teste de arquitetura (fitness function): falha o CI se uma camada importar o que não deve.
//   domain         -> só shared/domain (TypeScript puro: sem Nest, Drizzle, pg, Express, Node I/O)
//   application    -> domain + shared/application (+ @nestjs/common para @Injectable); nunca infrastructure/drizzle/pg
//   módulo A       -> não importa domain/application/infrastructure de outro módulo, salvo casos de uso exportados
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..', 'src');
const arquivos = [];
const andar = (d) => readdirSync(d).forEach((f) => {
  const p = join(d, f);
  if (statSync(p).isDirectory()) andar(p);
  else if (p.endsWith('.ts') && !/\.(int-)?spec\.ts$/.test(p)) arquivos.push(p);
});
andar(raiz);

const camada = (p) => {
  const r = relative(raiz, p).split(sep);
  const i = r.findIndex((x) => ['domain', 'application', 'infrastructure'].includes(x));
  return { camada: i >= 0 ? r[i] : 'raiz', modulo: r[0] === 'modules' ? r[1] : r[0] };
};

const PROIBIDO = {
  domain: [/^@nestjs\//, /^drizzle-orm/, /^pg$/, /^express/, /^node:(fs|http|net|child_process)/, /\/infrastructure\//, /\/application\//],
  application: [/^drizzle-orm/, /^pg$/, /^express/, /^@nestjs\/(?!common$)/, /\/infrastructure\//],
};

const erros = [];
for (const f of arquivos) {
  const { camada: c, modulo } = camada(f);
  const imports = [...readFileSync(f, 'utf8').matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
  for (const imp of imports) {
    for (const re of PROIBIDO[c] ?? []) if (re.test(imp)) erros.push(`${relative(raiz, f)} (${c}) importa ${imp}`);
    if (imp.startsWith('.')) {
      const alvo = relative(raiz, resolve(dirname(f), imp)).split(sep);
      if (alvo[0] === 'modules' && modulo !== alvo[1] && relative(raiz, f).startsWith('modules')) {
        // Permitido: casos de uso de outro módulo (o módulo dono os exporta) e o *.module.ts.
        const ok = alvo.includes('casos-de-uso') || alvo.at(-1)?.endsWith('.module');
        if (!ok) erros.push(`${relative(raiz, f)} acessa internals do módulo ${alvo[1]}: ${imp}`);
      }
    }
  }
}

if (erros.length) {
  console.error(`Violações de arquitetura (${erros.length}):\n  ` + erros.join('\n  '));
  process.exit(1);
}
console.log(`arquitetura ok (${arquivos.length} arquivos)`);
