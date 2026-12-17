/**
 * Tipo real do arquivo pelos primeiros bytes ("magic numbers"). O MIME enviado pelo navegador é só uma declaração
 * do cliente: um HTML renomeado para .png não pode ser guardado e servido como imagem.
 */
export function tipoPeloConteudo(b: Uint8Array): string | null {
  const comeca = (...sig: number[]) => sig.every((x, i) => b[i] === x);
  if (comeca(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (comeca(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (comeca(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (comeca(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf'; // %PDF-
  return null;
}
