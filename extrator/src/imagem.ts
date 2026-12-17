import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const exec = promisify(execFile);
/** Lado maior da imagem enviada ao modelo: legibilidade do manuscrito × tokens/latência. */
const LADO_MAX = 1600;

/** Foto (corrige rotação EXIF do celular) ou PDF (primeiras páginas) → JPEGs prontos para o modelo. */
export async function paginas(mime: string, dados: Buffer, maxPaginas: number): Promise<Buffer[]> {
  if (mime === 'application/pdf') return Promise.all((await pdfParaPng(dados, maxPaginas)).map(preparar));
  return [await preparar(dados)];
}

function preparar(img: Buffer): Promise<Buffer> {
  return sharp(img, { failOn: 'error' })
    .rotate()
    .resize({ width: LADO_MAX, height: LADO_MAX, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 90 })
    .toBuffer();
}

async function pdfParaPng(pdf: Buffer, maxPaginas: number): Promise<Buffer[]> {
  const dir = await mkdtemp(join(tmpdir(), 'guia-'));
  try {
    await writeFile(join(dir, 'in.pdf'), pdf);
    await exec('pdftoppm', ['-r', '200', '-png', '-f', '1', '-l', String(maxPaginas), join(dir, 'in.pdf'), join(dir, 'p')],
      { timeout: 60_000 });
    const arquivos = (await readdir(dir)).filter((f) => f.startsWith('p') && f.endsWith('.png')).sort();
    if (!arquivos.length) throw new Error('PDF sem páginas legíveis');
    return Promise.all(arquivos.map((f) => readFile(join(dir, f))));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
