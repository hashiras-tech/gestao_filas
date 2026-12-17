import { ErroConflito } from '../../../shared/domain/erros';
import { Captura, ehImagem, expiraEm, tokenTemFormato, validadeEmMinutos } from './captura';

describe('Captura (domínio)', () => {
  const agora = new Date('2026-12-14T15:00:00Z');
  const captura = (o: Partial<{ expira: Date; encerrada: Date | null; max: number }> = {}) =>
    new Captura('c1', 1, 'Ana', null, null, o.max ?? 10, o.expira ?? expiraEm(agora, 15), o.encerrada ?? null);

  it('token: só base64url de 40 a 60 caracteres', () => {
    expect(tokenTemFormato('a'.repeat(43))).toBe(true);
    expect(tokenTemFormato('A-_9'.repeat(11))).toBe(true);
    expect(tokenTemFormato('a'.repeat(39))).toBe(false);
    expect(tokenTemFormato('a'.repeat(61))).toBe(false);
    expect(tokenTemFormato(`${'a'.repeat(42)}/`)).toBe(false);
    expect(tokenTemFormato(`${'a'.repeat(42)}=`)).toBe(false);
  });

  it('validade pelo parâmetro, com padrão 15', () => {
    expect(validadeEmMinutos(undefined)).toBe(15);
    expect(validadeEmMinutos('')).toBe(15);
    expect(validadeEmMinutos('x')).toBe(15);
    expect(validadeEmMinutos('30')).toBe(30);
    expect(expiraEm(agora, 30).toISOString()).toBe('2026-12-14T15:30:00.000Z');
  });

  it('ativa até expirar e enquanto não for encerrada', () => {
    expect(captura().ativa(agora)).toBe(true);
    expect(captura().ativa(new Date('2026-12-14T15:15:00Z'))).toBe(false);
    expect(captura({ encerrada: agora }).ativa(agora)).toBe(false);
  });

  it('recusa envio expirado/encerrado e acima do limite', () => {
    expect(() => captura({ encerrada: agora }).garantirQueAceita(agora, 0)).toThrow(
      new ErroConflito('Este link expirou ou foi encerrado. Gere um novo QR code no computador.'),
    );
    expect(() => captura({ max: 2 }).garantirQueAceita(agora, 2)).toThrow(new ErroConflito('Limite de 2 arquivos por captura atingido'));
    expect(() => captura({ max: 2 }).garantirQueAceita(agora, 1)).not.toThrow();
    expect(captura({ max: 2 }).restantes(5)).toBe(0);
  });

  it('só imagem vai para a leitura da IA', () => {
    expect(ehImagem('image/jpeg')).toBe(true);
    expect(ehImagem('application/pdf')).toBe(false);
  });
});
