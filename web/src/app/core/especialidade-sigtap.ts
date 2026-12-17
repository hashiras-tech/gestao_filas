import type { Tipo } from './api';

/**
 * Sugestões a partir da estrutura do código SIGTAP (GG.SS.FF.PPP-D): grupo (GG), subgrupo (GGSS) e
 * forma de organização (GGSSFF). É só uma SUGESTÃO para o cadastro do catálogo: quem cadastra confere.
 */

/** Tipo pelo grupo: 04 = cirurgia, 02 = exame (diagnóstico), 0301 = consulta. */
export function tipoPeloSigtap(codigo: string): Tipo {
  if (codigo.startsWith('04')) return 'CIRURGIA';
  if (codigo.startsWith('02')) return 'EXAME';
  if (codigo.startsWith('0301')) return 'CONSULTA';
  return 'OUTRO';
}

/** Forma de organização (6 dígitos) quando o subgrupo mistura especialidades. */
const POR_FORMA: Record<string, string> = {
  '040906': 'Ginecologia', '040907': 'Ginecologia', '040908': 'Ginecologia',
  '021102': 'Cardiologia', '021105': 'Neurologia', '021106': 'Oftalmologia', '021107': 'Otorrinolaringologia',
  '021108': 'Pneumologia', '021109': 'Urologia', '021104': 'Ginecologia',
};

/** Subgrupo (4 dígitos) → especialidade médica. Subgrupos genéricos (ex.: 0301 consultas) ficam sem sugestão. */
const POR_SUBGRUPO: Record<string, string> = {
  '0401': 'Cirurgia Geral',
  '0402': 'Cirurgia de Cabeça e Pescoço',
  '0403': 'Neurocirurgia',
  '0404': 'Otorrinolaringologia',
  '0405': 'Oftalmologia',
  '0406': 'Cirurgia Cardiovascular',
  '0407': 'Cirurgia Geral',
  '0408': 'Ortopedia',
  '0409': 'Urologia',
  '0410': 'Mastologia',
  '0411': 'Obstetrícia',
  '0412': 'Cirurgia Torácica',
  '0413': 'Cirurgia Plástica',
  '0414': 'Cirurgia Bucomaxilofacial',
  '0415': 'Cirurgia Geral',
  '0416': 'Oncologia',
  '0418': 'Nefrologia',
  '0204': 'Radiologia',
  '0205': 'Radiologia',
  '0206': 'Radiologia',
  '0207': 'Radiologia',
  '0208': 'Medicina Nuclear',
  '0209': 'Endoscopia',
  '0210': 'Radiologia Intervencionista',
  '0302': 'Fisioterapia',
  '0304': 'Oncologia',
  '0305': 'Nefrologia',
  '0505': 'Transplante',
};

export function especialidadePeloSigtap(codigo: string): string | null {
  const c = (codigo || '').replace(/\D/g, '');
  return POR_FORMA[c.slice(0, 6)] ?? POR_SUBGRUPO[c.slice(0, 4)] ?? null;
}

const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** A especialidade sugerida já cadastrada (mesmo nome, sem acento/caixa), se houver. */
export function especialidadeCadastrada<T extends { id: number; nome: string }>(lista: T[] | undefined, nome: string | null): T | null {
  if (!nome || !lista) return null;
  return lista.find((e) => normal(e.nome) === normal(nome)) ?? null;
}
