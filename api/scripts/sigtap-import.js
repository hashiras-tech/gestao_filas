/**
 * Importa a Tabela Unificada do SIGTAP (DATASUS) para o banco.
 *
 *   DATABASE_URL=... node scripts/sigtap-import.js 202611            # baixa do FTP do DATASUS
 *   DATABASE_URL=... node scripts/sigtap-import.js --file Tabela.zip # ZIP já baixado
 *
 * Carrega: sigtap_grupo, sigtap_subgrupo, sigtap (procedimentos + valor + instrumento de registro),
 * cid, sigtap_cid. Valor do procedimento = VL_SH + VL_SA + VL_SP (centavos no arquivo).
 * Os .txt são de largura fixa, latin1; as posições vêm dos *_layout.txt do próprio ZIP.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const { Client } = require('pg');

const FTP = 'ftp://ftp2.datasus.gov.br/pub/sistemas/tup/downloads/';
// Código do instrumento de registro (tb_registro) → rótulo usado nos filtros.
const INSTRUMENTO = { '01': 'BPA', '02': 'BPA', '03': 'AIH', '04': 'AIH', '05': 'AIH', '06': 'APAC', '07': 'APAC' };

function baixar(competencia) {
  const lista = execFileSync('curl', ['-s', '--max-time', '120', FTP]).toString();
  const nomes = [...lista.matchAll(new RegExp(`TabelaUnificada_${competencia}_v\\d+\\.zip`, 'g'))].map((m) => m[0]);
  if (!nomes.length) throw new Error(`competência ${competencia} não encontrada em ${FTP}`);
  const nome = nomes.sort().at(-1);
  const destino = path.join(os.tmpdir(), nome);
  console.log(`baixando ${nome}...`);
  execFileSync('curl', ['-s', '--max-time', '300', '-o', destino, FTP + nome]);
  return destino;
}

/** Lê <tabela>.txt usando <tabela>_layout.txt; devolve objetos { COLUNA: valor } (trim). */
function ler(zip, tabela) {
  const layout = zip.readAsText(`${tabela}_layout.txt`, 'latin1').trim().split(/\r?\n/).slice(1)
    .map((l) => { const [nome, , ini, fim] = l.split(','); return { nome, ini: +ini - 1, fim: +fim }; });
  const dados = zip.getEntry(`${tabela}.txt`).getData().toString('latin1');
  return dados.split(/\r?\n/).filter((l) => l.trim()).map((l) => {
    const o = {};
    for (const c of layout) o[c.nome] = l.slice(c.ini, c.fim).trim();
    return o;
  });
}

async function upsert(db, sql, colunas) {
  // Envia em lotes como arrays (unnest), muito mais rápido que linha a linha.
  const n = colunas[0].length;
  for (let i = 0; i < n; i += 5000) await db.query(sql, colunas.map((c) => c.slice(i, i + 5000)));
}

(async () => {
  const args = process.argv.slice(2);
  if (!process.env.DATABASE_URL) throw new Error('defina DATABASE_URL');
  const arquivo = args[0] === '--file' ? args[1] : baixar(args[0] ?? new Date().toISOString().slice(0, 7).replace('-', ''));
  const zip = new AdmZip(arquivo);

  const grupos = ler(zip, 'tb_grupo');
  const subgrupos = ler(zip, 'tb_sub_grupo');
  const procs = ler(zip, 'tb_procedimento');
  const cids = ler(zip, 'tb_cid');
  const procCid = ler(zip, 'rl_procedimento_cid');
  const registros = ler(zip, 'rl_procedimento_registro');
  const competencia = procs[0]?.DT_COMPETENCIA;

  const instr = new Map();
  for (const r of registros) {
    const rot = INSTRUMENTO[r.CO_REGISTRO];
    if (!rot) continue;
    const s = instr.get(r.CO_PROCEDIMENTO) ?? new Set();
    s.add(rot);
    instr.set(r.CO_PROCEDIMENTO, s);
  }

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query('BEGIN');
    await upsert(db, `INSERT INTO sigtap_grupo (codigo, nome) SELECT * FROM unnest($1::text[], $2::text[])
      ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome`, [grupos.map((g) => g.CO_GRUPO), grupos.map((g) => g.NO_GRUPO)]);
    await upsert(db, `INSERT INTO sigtap_subgrupo (codigo, grupo, nome) SELECT * FROM unnest($1::text[], $2::text[], $3::text[])
      ON CONFLICT (codigo) DO UPDATE SET grupo = EXCLUDED.grupo, nome = EXCLUDED.nome`,
    [subgrupos.map((s) => s.CO_GRUPO + s.CO_SUB_GRUPO), subgrupos.map((s) => s.CO_GRUPO), subgrupos.map((s) => s.NO_SUB_GRUPO)]);
    // Ambulatorial = SA; hospitalar = SH + SP. Valor de referência = ambulatorial quando houver, senão hospitalar.
    await upsert(db, `INSERT INTO sigtap (codigo, nome, valor, valor_ambulatorial, valor_hospitalar, grupo, subgrupo, forma, instrumentos, competencia)
      SELECT c, n, CASE WHEN a > 0 THEN a ELSE h END, a, h, substr(c, 1, 2), substr(c, 1, 4), substr(c, 1, 6),
        coalesce(string_to_array(nullif(i, ''), ','), '{}')::text[], k
      FROM unnest($1::text[], $2::text[], $3::numeric[], $4::numeric[], $5::text[], $6::text[]) AS t(c, n, a, h, i, k)
      ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome, valor = EXCLUDED.valor, valor_ambulatorial = EXCLUDED.valor_ambulatorial,
        valor_hospitalar = EXCLUDED.valor_hospitalar, grupo = EXCLUDED.grupo, subgrupo = EXCLUDED.subgrupo, forma = EXCLUDED.forma,
        instrumentos = EXCLUDED.instrumentos, competencia = EXCLUDED.competencia`,
    [
      procs.map((p) => p.CO_PROCEDIMENTO), procs.map((p) => p.NO_PROCEDIMENTO),
      procs.map((p) => Number(p.VL_SA) / 100),
      procs.map((p) => (Number(p.VL_SH) + Number(p.VL_SP)) / 100),
      procs.map((p) => [...(instr.get(p.CO_PROCEDIMENTO) ?? [])].join(',')),
      procs.map(() => competencia),
    ]);
    await upsert(db, `INSERT INTO cid (codigo, nome) SELECT * FROM unnest($1::text[], $2::text[])
      ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome`, [cids.map((c) => c.CO_CID), cids.map((c) => c.NO_CID)]);
    await db.query('DELETE FROM sigtap_cid');
    await upsert(db, `INSERT INTO sigtap_cid (procedimento, cid, principal) SELECT * FROM unnest($1::text[], $2::text[], $3::boolean[])
      ON CONFLICT DO NOTHING`,
    [procCid.map((r) => r.CO_PROCEDIMENTO), procCid.map((r) => r.CO_CID), procCid.map((r) => r.ST_PRINCIPAL === 'S')]);
    await db.query('COMMIT');
    console.log(`SIGTAP ${competencia}: ${grupos.length} grupos, ${subgrupos.length} subgrupos, ${procs.length} procedimentos, ` +
      `${cids.length} CIDs, ${procCid.length} vínculos procedimento×CID`);
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    await db.end();
  }
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
