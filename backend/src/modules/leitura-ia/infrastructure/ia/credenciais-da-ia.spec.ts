import { createHash } from 'node:crypto';
import { Configuracao } from '../../../../shared/infrastructure/config/configuracao';
import { CredenciaisDaIaConfig } from './credenciais-da-ia';

const cred = (v: Partial<Configuracao['v']>) => new CredenciaisDaIaConfig({ v: { PORT: 3000, ...v } } as Configuracao);

describe('CredenciaisDaIaConfig', () => {
  it('URL pública: PUBLIC_URL sem barra no fim, ou http://localhost:PORT', () => {
    expect(cred({ PUBLIC_URL: 'https://gestao.exemplo/' }).urlPublica).toBe('https://gestao.exemplo');
    expect(cred({ PORT: 3100 }).urlPublica).toBe('http://localhost:3100');
  });

  it('IA_TOKEN: confere só o exato; sem IA_TOKEN configurado, nada confere', () => {
    const c = cred({ IA_TOKEN: 'segredo-da-ia-1234567' });
    expect(c.tokenDaIaConfere('segredo-da-ia-1234567')).toBe(true);
    for (const t of ['segredo-da-ia-123456', 'segredo-da-ia-12345678', '', null]) expect(c.tokenDaIaConfere(t)).toBe(false);
    expect(cred({}).tokenDaIaConfere('')).toBe(false);
    expect(cred({}).tokenDaIaConfere('qualquer')).toBe(false);
  });

  it('token de retorno: aleatório, só o hash sha256 (hex) sai para o banco', () => {
    const c = cred({});
    const a = c.novoTokenDeRetorno();
    const b = c.novoTokenDeRetorno();
    expect(a.token).not.toBe(b.token);
    expect(a.token).toMatch(/^[\w-]{43}$/);
    expect(a.hash).toBe(createHash('sha256').update(a.token).digest('hex'));
    expect(c.tokenDeRetornoConfere(a.token, a.hash)).toBe(true);
    expect(c.tokenDeRetornoConfere(b.token, a.hash)).toBe(false);
    expect(c.tokenDeRetornoConfere(a.token, null)).toBe(false);
    expect(c.tokenDeRetornoConfere(null, a.hash)).toBe(false);
    expect(c.tokenDeRetornoConfere(a.token, 'nao-hex')).toBe(false);
  });
});
