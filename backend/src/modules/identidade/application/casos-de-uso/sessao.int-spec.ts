import { eq } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { payloadDoJwt } from '../../../../../test/support/sessao';
import { FotosDaCaptura } from '../../../../shared/application/portas/captura-e-leitura';
import { EmissorDeToken, ProvedorDeSessao } from '../../../../shared/application/portas/sessao';
import { ErroNaoAutenticado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import * as t from '../../../../shared/infrastructure/database/schema';
import { Autenticar } from './autenticar';
import { Sair } from './sair';
import { SalvarUsuario } from './salvar-usuario';

/** QR codes encerrados: guarda os usuários para conferir que logout e inatividade chamam a porta. */
class FotosFalsas extends FotosDaCaptura {
  encerrados: number[] = [];
  vincularAGuia(_u: UsuarioAutenticado, _c: string, _g: string): Promise<number> {
    return Promise.resolve(0);
  }
  encerrarDoUsuario(usuarioId: number): Promise<void> {
    this.encerrados.push(usuarioId);
    return Promise.resolve();
  }
}

describe('Sessão no servidor: inatividade, logout e limite de 8 h (integração)', () => {
  let amb: AmbienteDeTeste;
  const fotos = new FotosFalsas();
  let inicio: Date;
  beforeAll(async () => {
    amb = await criarAmbiente([{ porta: FotosDaCaptura, por: fotos }]);
    inicio = amb.relogio.instante;
  });
  afterEach(() => {
    amb.relogio.instante = inicio;
    fotos.encerrados = [];
  });
  afterAll(() => amb.fechar());

  const avancar = (min: number, seg = 0) => (amb.relogio.instante = new Date(inicio.getTime() + min * 60_000 + seg * 1000));
  const linha = async (sid: string) => (await amb.ctx.db.select().from(t.sessao).where(eq(t.sessao.id, sid)))[0];
  const naoAutenticado = (m: string) => new ErroNaoAutenticado(m);

  /** Login de verdade (caso de uso) e o acesso que a guarda tiraria do JWT. */
  async function entrar(agente: string | null = 'Mozilla/5.0') {
    const u = await amb.fx.usuarioNoBanco({ papel: 'REGULADOR' });
    const r = await amb.get(Autenticar).executar({ login: u.login, senha: 'senha-forte-123', ip: '10.0.0.7', agente });
    const acesso = (await amb.get(EmissorDeToken).verificar(r.token))!;
    return { u, r, acesso, sid: acesso.sessaoId! };
  }
  const validar = (acesso: { usuarioId: number; sessaoId: string | null }) => amb.get(ProvedorDeSessao).validar(acesso, '10.0.0.8');

  it('login abre a sessão (8 h, ip, agente até 300) e o JWT carrega sub e sid; a resposta traz inatividadeMin', () =>
    amb.isolado(async () => {
      const { u, r, sid } = await entrar('A'.repeat(400));
      expect(payloadDoJwt(r.token)).toMatchObject({ sub: u.id, sid });
      expect(sid).toMatch(/^[0-9a-f-]{36}$/);
      expect(r.user).toMatchObject({ nome: u.nome, inatividadeMin: 15 });
      const s = await linha(sid);
      expect(s).toMatchObject({ usuarioId: u.id, ip: '10.0.0.7', encerradaEm: null, motivo: null, criadaEm: inicio, ultimoUso: inicio });
      expect(s.expiraEm.toISOString()).toBe('2026-12-14T23:00:00.000Z');
      expect(s.agente).toBe('A'.repeat(300));
    }));

  it('sessão ativa: o usuário vem com sid e inatividadeMin; ultimo_uso renovado no máximo 1 vez por minuto', () =>
    amb.isolado(async () => {
      const { acesso, sid, u } = await entrar();
      avancar(0, 30);
      const usuario = await validar(acesso);
      expect(usuario).toMatchObject({ id: u.id, sid, inatividadeMin: 15, ip: '10.0.0.8' });
      expect((await linha(sid)).ultimoUso).toEqual(inicio);
      avancar(1, 0);
      await validar(acesso);
      expect((await linha(sid)).ultimoUso).toEqual(inicio);
      avancar(1, 1);
      await validar(acesso);
      expect((await linha(sid)).ultimoUso).toEqual(amb.relogio.instante);
      // A renovação conta: 15 min depois do login, mas só 14 depois do último uso.
      avancar(15, 1);
      await expect(validar(acesso)).resolves.toMatchObject({ sid });
    }));

  it('parada além do limite: 401 por inatividade, encerra (INATIVIDADE), derruba os QR codes e audita; depois, encerrada', () =>
    amb.isolado(async () => {
      const { acesso, sid, u } = await entrar();
      avancar(14, 59);
      await expect(validar(acesso)).resolves.toMatchObject({ sid });
      avancar(29, 59);
      await expect(validar(acesso)).rejects.toThrow(naoAutenticado('Sessão expirada por inatividade'));
      expect(await linha(sid)).toMatchObject({ motivo: 'INATIVIDADE', encerradaEm: amb.relogio.instante });
      expect(fotos.encerrados).toEqual([u.id]);
      const [a] = await amb.fx.auditorias('sessao', sid);
      expect(a).toMatchObject({ acao: 'LOGOUT', usuarioId: u.id, usuarioNome: u.nome, resumo: 'Sessão encerrada por inatividade', ip: '10.0.0.8' });
      await expect(validar(acesso)).rejects.toThrow(naoAutenticado('Sessão encerrada: entre novamente'));
      expect(fotos.encerrados).toEqual([u.id]);
      expect(await amb.fx.auditorias('sessao', sid)).toHaveLength(1);
    }));

  it('parâmetro sessao_inatividade_min alterado vale na hora', () =>
    amb.isolado(async () => {
      const { acesso } = await entrar();
      await amb.fx.parametro('sessao_inatividade_min', '30');
      avancar(20);
      await expect(validar(acesso)).resolves.toMatchObject({ inatividadeMin: 30 });
      await amb.fx.parametro('sessao_inatividade_min', '5');
      avancar(25, 1);
      await expect(validar(acesso)).rejects.toThrow(naoAutenticado('Sessão expirada por inatividade'));
    }));

  it('limite absoluto: vencida em 8 h, mesmo com limite de inatividade maior', () =>
    amb.isolado(async () => {
      const { acesso, sid } = await entrar();
      await amb.fx.parametro('sessao_inatividade_min', String(24 * 60));
      avancar(8 * 60 - 1);
      await expect(validar(acesso)).resolves.toMatchObject({ sid });
      avancar(8 * 60);
      await expect(validar(acesso)).rejects.toThrow(naoAutenticado('Sessão expirada: entre novamente'));
      expect(await linha(sid)).toMatchObject({ encerradaEm: null, motivo: null });
      expect(fotos.encerrados).toEqual([]);
    }));

  it('logout: encerra (LOGOUT), derruba os QR codes, audita e o token deixa de valer na hora', () =>
    amb.isolado(async () => {
      const { acesso, sid, u } = await entrar();
      const usuario = await validar(acesso);
      await expect(amb.get(Sair).executar(usuario)).resolves.toEqual({ ok: true });
      expect(await linha(sid)).toMatchObject({ motivo: 'LOGOUT', encerradaEm: inicio });
      expect(fotos.encerrados).toEqual([u.id]);
      const [a] = await amb.fx.auditorias('sessao', sid);
      expect(a).toMatchObject({ acao: 'LOGOUT', usuarioId: u.id, resumo: 'Saiu do sistema', ip: '10.0.0.8' });
      await expect(validar(acesso)).rejects.toThrow(naoAutenticado('Sessão encerrada: entre novamente'));
    }));

  it('sem sid, sid que não é uuid ou sessão de outro usuário: 401', () =>
    amb.isolado(async () => {
      const { acesso } = await entrar();
      await expect(validar({ ...acesso, sessaoId: null })).rejects.toThrow(naoAutenticado('Sessão inválida: entre novamente'));
      await expect(validar({ ...acesso, sessaoId: 'abc' })).rejects.toThrow(naoAutenticado('Sessão inválida: entre novamente'));
      const outro = await amb.fx.usuarioNoBanco();
      await expect(validar({ ...acesso, usuarioId: outro.id })).rejects.toThrow(naoAutenticado('Sessão encerrada: entre novamente'));
    }));

  it('usuário desativado com sessão aberta perde o acesso na hora', () =>
    amb.isolado(async () => {
      const { acesso, u } = await entrar();
      await amb.ctx.db.update(t.usuario).set({ ativo: false }).where(eq(t.usuario.id, u.id));
      await expect(validar(acesso)).rejects.toThrow(naoAutenticado('Sessão inválida ou usuário desativado'));
    }));

  it('senha redefinida ou usuário desativado: sessões abertas caem na hora (REVOGADA) e os QR codes também', () =>
    amb.isolado(async () => {
      const gestor = amb.fx.usuario(['usuario.gerenciar']);
      const a = await entrar();
      const b = await entrar();
      const salvar = amb.get(SalvarUsuario);
      const ficha = (id: number, extra: Record<string, unknown>) => ({ id, nome: 'Fulano', papel: 'REGULADOR', ativo: true, ...extra });

      // Alterar só o nome não derruba ninguém.
      await salvar.executar(gestor, ficha(a.u.id, {}));
      expect((await linha(a.sid)).encerradaEm).toBeNull();

      await salvar.executar(gestor, ficha(a.u.id, { senha: 'outra-senha-forte' }));
      expect(await linha(a.sid)).toMatchObject({ motivo: 'REVOGADA', encerradaEm: inicio });
      await expect(validar(a.acesso)).rejects.toEqual(naoAutenticado('Sessão encerrada: entre novamente'));

      await salvar.executar(gestor, ficha(b.u.id, { ativo: false }));
      expect((await linha(b.sid)).motivo).toBe('REVOGADA');
      expect(fotos.encerrados).toEqual([a.u.id, b.u.id]);
    }));
});
