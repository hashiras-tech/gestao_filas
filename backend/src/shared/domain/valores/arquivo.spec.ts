import { tipoPeloConteudo } from './arquivo';

describe('tipoPeloConteudo', () => {
  const b = (...x: number[]) => new Uint8Array(x);
  it('reconhece PNG, JPEG, WEBP e PDF', () => {
    expect(tipoPeloConteudo(b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('image/png');
    expect(tipoPeloConteudo(b(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(tipoPeloConteudo(new Uint8Array([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')]))).toBe('image/webp');
    expect(tipoPeloConteudo(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
  });
  it('HTML/SVG disfarçado não passa', () => {
    expect(tipoPeloConteudo(Buffer.from('<html><script>alert(1)</script>'))).toBeNull();
    expect(tipoPeloConteudo(Buffer.from('<svg onload=alert(1)>'))).toBeNull();
    expect(tipoPeloConteudo(b())).toBeNull();
  });
});
