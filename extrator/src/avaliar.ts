import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import postgres from 'postgres';
import { config } from './config';
import { processar } from './processar';
import { fontesDoBanco, fontesVazias } from './fontes';
import { CampoForm } from './resolver';

/**
 * Avalia a leitura em uma pasta de fotos/PDFs, sem gravar nada:
 *   npm run avaliar -- ../images_ocr [gabarito.json]
 * Com DATABASE_URL usa o catálogo real (unidades/procedimentos/CID); sem, só os campos do paciente são resolvidos.
 * gabarito.json (fora do git, tem PII): { "arquivo.jpeg": { "nome": "...", "cns": "...", "procedimentoId": "12" } }
 * Saída no terminal tem dados de paciente: rode só na máquina local.
 */
const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf' };

async function main() {
  const [pasta, gabaritoArq] = process.argv.slice(2);
  if (!pasta) throw new Error('uso: npm run avaliar -- <pasta> [gabarito.json]');
  const gabarito: Record<string, Partial<Record<CampoForm, string>>> = gabaritoArq ? JSON.parse(await readFile(gabaritoArq, 'utf8')) : {};
  const sql = process.env.DATABASE_URL ? postgres(process.env.DATABASE_URL, { prepare: false, max: 1 }) : null;
  const fontes = sql ? fontesDoBanco(sql) : fontesVazias;

  const acertos: Record<string, [number, number]> = {};
  const arquivos = (await readdir(pasta)).filter((f) => MIME[extname(f).toLowerCase()]).sort();
  for (const f of arquivos) {
    const t0 = Date.now();
    try {
      const r = await processar(MIME[extname(f).toLowerCase()], await readFile(join(pasta, f)), fontes, config.principal(), config.reserva());
      console.log(`\n=== ${f}: ${r.status} em ${((Date.now() - t0) / 1000).toFixed(1)} s ${r.dados?.usouReserva ? '(usou reserva)' : ''}`);
      if (r.erro) console.log(`  erro: ${r.erro}`);
      if (r.dados?.ampliada) console.log(`  ampliada: ${JSON.stringify(r.dados.ampliada)}`);
      for (const [k, v] of Object.entries(r.dados?.campos ?? {})) {
        const esperado = gabarito[f]?.[k as CampoForm];
        let marca = '';
        if (esperado !== undefined) {
          const ok = String(esperado) === v.valor;
          acertos[k] = [(acertos[k]?.[0] ?? 0) + (ok ? 1 : 0), (acertos[k]?.[1] ?? 0) + 1];
          marca = ok ? ' ✓' : ` ✗ (esperado ${esperado})`;
        }
        console.log(`  ${k.padEnd(16)} ${String(v.valor).padEnd(36)} ${(v.confianca * 100).toFixed(0).padStart(3)}%${v.lido ? `  lido: ${v.lido}` : ''}${marca}`);
      }
      for (const [k, esperado] of Object.entries(gabarito[f] ?? {})) {
        if (!r.dados?.campos[k as CampoForm]) {
          acertos[k] = [acertos[k]?.[0] ?? 0, (acertos[k]?.[1] ?? 0) + 1];
          console.log(`  ${k.padEnd(16)} (vazio) ✗ (esperado ${esperado})`);
        }
      }
      if (r.dados?.procedimentoSigtap) { const p = r.dados.procedimentoSigtap; console.log(`  procedimento     ${p.codigo} ${p.nome.slice(0, 40)} ${Math.round(p.confianca * 100)}%${p.noCatalogo ? '' : ' (fora do catálogo)'}`); }
      for (const a of r.dados?.avisos ?? []) console.log(`  ! ${a}`);
    } catch (e) {
      console.log(`\n=== ${f}: ERRO ${(e as Error).message}`);
    }
  }
  if (Object.keys(acertos).length) {
    console.log('\nAcerto por campo (contra o gabarito):');
    for (const [k, [ok, n]] of Object.entries(acertos)) console.log(`  ${k.padEnd(16)} ${ok}/${n}  ${((ok / n) * 100).toFixed(0)}%`);
  }
  await sql?.end();
}

main().catch((e) => { console.error(e.message); process.exit(1); });
