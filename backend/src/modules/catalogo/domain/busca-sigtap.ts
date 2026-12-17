/**
 * Texto da busca na tabela SIGTAP. Código vem de muitos jeitos (digitado, colado da guia ou lido pela IA):
 * "0408040076", "04.08.04.007-6", "04 08 04". Só dígitos e pontuação = busca pelo prefixo do código (só os dígitos);
 * qualquer letra = busca por nome.
 */
export function termoDaBuscaSigtap(texto: string): { codigo: string } | { nome: string } | null {
  const t = texto.trim();
  if (!t) return null;
  if (/^[\d.\-\s]+$/.test(t)) {
    const codigo = t.replace(/\D/g, '');
    return codigo ? { codigo } : null;
  }
  return { nome: t };
}
