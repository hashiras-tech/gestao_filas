import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { EmissorDeToken, ProvedorDeSessao } from '../../../../shared/application/portas/sessao';
import { ErroLimiteDeTentativas, ErroNaoAutenticado } from '../../../../shared/domain/erros';
import { Autenticar } from './autenticar';

describe('Autenticar e sessão (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  it('login válido devolve token, sessão com permissões do papel e registra acesso', () =>
    amb.isolado(async () => {
      const u = await amb.fx.usuarioNoBanco({ papel: 'REGULADOR', login: 'dra.ana' });
      const r = await amb.get(Autenticar).executar({ login: ' Dra.Ana ', senha: 'senha-forte-123', ip: '10.0.0.1' });
      expect(await amb.get(EmissorDeToken).verificar(r.token)).toEqual({ usuarioId: u.id, sessaoId: expect.any(String) });
      expect(r.user).toMatchObject({ papel: 'REGULADOR', nome: u.nome });
      expect(r.user.permissoes).toContain('guia.regular');
      const [a] = await amb.fx.auditorias('sessao', String(u.id));
      expect(a).toMatchObject({ acao: 'LOGIN', ip: '10.0.0.1' });
    }));

  it.each([
    ['senha errada', 'dra.bia', 'errada', true],
    ['login inexistente', 'ninguem', 'senha-forte-123', true],
    ['usuário desativado', 'dra.cid', 'senha-forte-123', false],
  ])('%s: mesma mensagem e auditoria de falha', (_, login, senha, ativo) =>
    amb.isolado(async () => {
      await amb.fx.usuarioNoBanco({ login: login === 'ninguem' ? 'outro' : login, ativo });
      await expect(amb.get(Autenticar).executar({ login, senha, ip: null })).rejects.toThrow(new ErroNaoAutenticado('Credenciais inválidas'));
      const falhas = (await amb.fx.auditorias('sessao')).filter((x) => x.acao === 'LOGIN_FALHA');
      expect(falhas.at(-1)?.resumo).toBe(`Tentativa de login falhou (${login})`);
    }));

  it('aceita hash legado do pgcrypto (bcrypt $2a$)', () =>
    amb.isolado(async () => {
      const { sql } = await import('drizzle-orm');
      const u = await amb.fx.usuarioNoBanco({ login: 'legado' });
      await amb.ctx.db.execute(sql`UPDATE usuario SET senha_hash = crypt('senha-legada-1', gen_salt('bf', 4)) WHERE id = ${u.id}`);
      await expect(amb.get(Autenticar).executar({ login: 'legado', senha: 'senha-legada-1', ip: null })).resolves.toHaveProperty('token');
    }));

  it('sessão: usuário desativado perde acesso na hora', () =>
    amb.isolado(async () => {
      const { sql } = await import('drizzle-orm');
      const u = await amb.fx.usuarioNoBanco();
      await expect(amb.get(ProvedorDeSessao).carregar(u.id, null)).resolves.toMatchObject({ id: u.id });
      await amb.ctx.db.execute(sql`UPDATE usuario SET ativo = false WHERE id = ${u.id}`);
      await expect(amb.get(ProvedorDeSessao).carregar(u.id, null)).rejects.toBeInstanceOf(ErroNaoAutenticado);
    }));
});

describe('Autenticar — limite de tentativas (força bruta)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  it('5 falhas no mesmo login bloqueiam (429) até com a senha certa, sem gastar bcrypt nem auditar; outro login segue livre', () =>
    amb.isolado(async () => {
      await amb.fx.usuarioNoBanco({ login: 'alvo' });
      await amb.fx.usuarioNoBanco({ login: 'vizinho' });
      const login = amb.get(Autenticar);
      for (let i = 0; i < 5; i++) await expect(login.executar({ login: 'alvo', senha: 'chute', ip: '10.1.1.1' })).rejects.toThrow('Credenciais inválidas');
      const auditadas = (await amb.fx.auditorias('sessao')).length;
      await expect(login.executar({ login: 'alvo', senha: 'senha-forte-123', ip: '10.9.9.9' })).rejects.toThrow(
        new ErroLimiteDeTentativas('Muitas tentativas de login. Aguarde 15 minutos e tente de novo.'),
      );
      expect((await amb.fx.auditorias('sessao')).length).toBe(auditadas);
      await expect(login.executar({ login: 'vizinho', senha: 'senha-forte-123', ip: '10.9.9.9' })).resolves.toHaveProperty('token');
    }));

  it('a janela expira em 15 minutos', () =>
    amb.isolado(async () => {
      await amb.fx.usuarioNoBanco({ login: 'paciente.x' });
      const login = amb.get(Autenticar);
      for (let i = 0; i < 5; i++) await expect(login.executar({ login: 'paciente.x', senha: 'x', ip: '10.2.2.2' })).rejects.toThrow();
      const agora = amb.relogio.instante;
      amb.relogio.instante = new Date(agora.getTime() + 15 * 60 * 1000 + 1);
      try {
        await expect(login.executar({ login: 'paciente.x', senha: 'senha-forte-123', ip: '10.2.2.2' })).resolves.toHaveProperty('token');
      } finally {
        amb.relogio.instante = agora;
      }
    }));
});
