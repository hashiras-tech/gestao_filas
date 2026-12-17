import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { VerificadorDeTokenDeIntegracao } from '../../../../shared/application/portas/sessao';
import { ErroConflito, ErroNaoEncontrado, ErroSemPermissao } from '../../../../shared/domain/erros';
import { CriarTokenDeIntegracao, ListarTokensDeIntegracao, RevogarTokenDeIntegracao } from './tokens-de-integracao';

describe('Tokens de integração (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  /** Gestor gravado no banco (token_integracao.criado_por é FK de usuario). */
  const gestor = async () => amb.fx.usuario(['usuario.gerenciar'], { id: (await amb.fx.usuarioNoBanco({ papel: 'GESTOR' })).id, nome: 'Gestora' });
  const verificar = (t: string) => amb.get(VerificadorDeTokenDeIntegracao).verificar(t);

  it('gestor cria token para o usuário "Assistente IA": segredo devolvido uma vez, só o hash no banco, auditado sem o segredo', () =>
    amb.isolado(async () => {
      const assistente = await amb.fx.usuarioNoBanco({ papel: 'REGULADOR', login: 'assistente.ia' });
      const r = await amb.get(CriarTokenDeIntegracao).executar(await gestor(), { usuarioId: assistente.id, nome: 'Open WebUI da DGX', validadeDias: 30 });
      expect(r.token).toMatch(/^gf_[A-Za-z0-9_-]{43}$/);
      expect(r).toMatchObject({ usuarioId: assistente.id, nome: 'Open WebUI da DGX', prefixo: r.token.slice(0, 10), situacao: 'ATIVO' });
      expect(r.expiraEm.toISOString().slice(0, 10)).toBe('2027-01-13');
      const banco = (await amb.ctx.db.execute(sql`SELECT * FROM token_integracao WHERE id = ${r.id}`)).rows[0];
      expect(JSON.stringify(banco)).not.toContain(r.token);
      expect(await verificar(r.token)).toBe(assistente.id);
      const [a] = await amb.fx.auditorias('token_integracao', r.id);
      expect(a.resumo).toContain('Open WebUI da DGX');
      expect(JSON.stringify(a)).not.toContain(r.token);
      const lista = await amb.get(ListarTokensDeIntegracao).executar(await gestor(), { usuarioId: String(assistente.id) });
      expect(lista).toHaveLength(1);
      expect(JSON.stringify(lista)).not.toContain(r.token);
    }));

  it('revogado, expirado, de usuário desativado ou adulterado: não vale', () =>
    amb.isolado(async () => {
      const dono = await amb.fx.usuarioNoBanco();
      const g = await gestor();
      const criar = (nome: string) => amb.get(CriarTokenDeIntegracao).executar(g, { usuarioId: dono.id, nome });
      const [r1, r2, r3] = [await criar('a'), await criar('b'), await criar('c')];
      await amb.get(RevogarTokenDeIntegracao).executar(await gestor(), r1.id);
      expect(await verificar(r1.token)).toBeNull();
      await expect(amb.get(RevogarTokenDeIntegracao).executar(await gestor(), r1.id)).rejects.toBeInstanceOf(ErroConflito);
      // expira 1 s antes do "agora" do relógio fixo dos testes
      await amb.ctx.db.execute(sql`UPDATE token_integracao SET expira_em = ${new Date(amb.relogio.instante.getTime() - 1000)} WHERE id = ${r2.id}`);
      expect(await verificar(r2.token)).toBeNull();
      expect(await verificar(r3.token.slice(0, -1) + (r3.token.endsWith('A') ? 'B' : 'A'))).toBeNull();
      expect(await verificar(r3.token)).toBe(dono.id);
      await amb.ctx.db.execute(sql`UPDATE usuario SET ativo = false WHERE id = ${dono.id}`);
      expect(await verificar(r3.token)).toBeNull();
    }));

  it('permissões: para si exige mcp.usar; para outro, usuario.gerenciar; usuário inexistente é 404', () =>
    amb.isolado(async () => {
      const eu = await amb.fx.usuarioNoBanco({ papel: 'REGULADOR' });
      const comMcp = amb.fx.usuario(['mcp.usar'], { id: eu.id });
      await expect(amb.get(CriarTokenDeIntegracao).executar(comMcp, { nome: 'meu' })).resolves.toHaveProperty('token');
      await expect(amb.get(CriarTokenDeIntegracao).executar(amb.fx.usuario(['fila.ver'], { id: eu.id }), { nome: 'x' })).rejects.toBeInstanceOf(ErroSemPermissao);
      const outro = await amb.fx.usuarioNoBanco();
      await expect(amb.get(CriarTokenDeIntegracao).executar(comMcp, { usuarioId: outro.id, nome: 'x' })).rejects.toBeInstanceOf(ErroSemPermissao);
      await expect(amb.get(ListarTokensDeIntegracao).executar(comMcp, { usuarioId: String(outro.id) })).rejects.toBeInstanceOf(ErroSemPermissao);
      await expect(amb.get(CriarTokenDeIntegracao).executar(await gestor(), { usuarioId: 99999999, nome: 'x' })).rejects.toBeInstanceOf(ErroNaoEncontrado);
    }));
});
