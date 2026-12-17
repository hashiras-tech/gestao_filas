import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ProvedorDeSessao } from '../../../../shared/application/portas/sessao';
import { ErroConflito, ErroNaoEncontrado, ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { papel, usuario } from '../../../../shared/infrastructure/database/schema';
import { Autenticar } from './autenticar';
import { ListarUsuarios } from './listar-usuarios';
import { SalvarUsuario } from './salvar-usuario';

describe('Usuários (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  const salvar = () => amb.get(SalvarUsuario);
  /** Gestor gravado no banco, com a sessão carregada como numa requisição real. */
  const gestor = async () => {
    const r = await amb.fx.usuarioNoBanco({ papel: 'GESTOR' });
    return amb.get(ProvedorDeSessao).carregar(r.id, '10.0.0.9');
  };
  const papelId = async (codigo: string) => (await amb.ctx.db.select().from(papel).where(eq(papel.codigo, codigo)))[0].id;
  const linha = async (id: number) => (await amb.ctx.db.select().from(usuario).where(eq(usuario.id, id)))[0];
  const CAMPOS = ['id', 'login', 'nome', 'papel', 'papelId', 'papelNome', 'unidadeId', 'ativo', 'ultimoAcesso'].sort();
  /** Nada de senha nem hash em nenhum lugar do registro de auditoria. */
  const semSegredo = (a: unknown, ...segredos: string[]) => {
    const json = JSON.stringify(a);
    expect(json).not.toMatch(/senha_?[hH]ash|"senha"|\$2[aby]\$/);
    for (const s of segredos) expect(json).not.toContain(s);
  };

  it('sem usuario.gerenciar: 403 para listar e salvar', () =>
    amb.isolado(async () => {
      const u = amb.fx.usuario(['papel.gerenciar', 'auditoria.ver']);
      await expect(amb.get(ListarUsuarios).executar(u)).rejects.toBeInstanceOf(ErroSemPermissao);
      await expect(salvar().executar(u, { login: 'x.y', nome: 'X', perfil: 'DIGITADOR', senha: '12345678' })).rejects.toBeInstanceOf(
        ErroSemPermissao,
      );
    }));

  it('lista com os campos do contrato, ordenado por nome, sem senha', () =>
    amb.isolado(async () => {
      const u = await gestor();
      const a = await amb.fx.usuarioNoBanco({ papel: 'REGULADOR', login: 'zz.lista' });
      const lista = await amb.get(ListarUsuarios).executar(u);
      const item = lista.find((x) => x.id === a.id)!;
      expect(Object.keys(item).sort()).toEqual(CAMPOS);
      expect(item).toMatchObject({ login: 'zz.lista', papel: 'REGULADOR', papelNome: 'Regulador', ativo: true, unidadeId: null });
      const b = await amb.fx.usuarioNoBanco();
      await amb.ctx.db.update(usuario).set({ nome: 'Zeta Ordem' }).where(eq(usuario.id, a.id));
      await amb.ctx.db.update(usuario).set({ nome: 'Alfa Ordem' }).where(eq(usuario.id, b.id));
      const ids = (await amb.get(ListarUsuarios).executar(u)).map((x) => x.id);
      expect(ids.indexOf(b.id)).toBeLessThan(ids.indexOf(a.id));
    }));

  it('cria: login normalizado, bcrypt pela porta, perfil = código do papel, 201-body e auditoria sem senha', () =>
    amb.isolado(async () => {
      const u = await gestor();
      const r = await salvar().executar(u, { login: '  Nova.Digitadora ', nome: ' Nova ', papelId: await papelId('DIGITADOR'), senha: 'senha-nova-123' });
      expect(Object.keys(r).sort()).toEqual(CAMPOS);
      expect(r).toMatchObject({ login: 'nova.digitadora', nome: 'Nova', papel: 'DIGITADOR', papelNome: 'Digitador', ativo: true, ultimoAcesso: null });
      const l = await linha(r.id);
      expect(l.perfil).toBe('DIGITADOR');
      expect(l.senhaHash).toMatch(/^\$2[aby]\$10\$/);
      expect(await bcrypt.compare('senha-nova-123', l.senhaHash)).toBe(true);
      const [a] = await amb.fx.auditorias('usuario', String(r.id));
      expect(a).toMatchObject({ acao: 'CRIAR', resumo: 'Criou usuário nova.digitadora', usuarioId: u.id, ip: '10.0.0.9', antes: null });
      expect(a.depois).toMatchObject({ login: 'nova.digitadora', papel: 'DIGITADOR' });
      semSegredo(a, 'senha-nova-123', l.senhaHash);
      await expect(amb.get(Autenticar).executar({ login: 'nova.digitadora', senha: 'senha-nova-123', ip: null })).resolves.toHaveProperty('token');
    }));

  it('compatibilidade: papel pelo código em `perfil` ou `papel`', () =>
    amb.isolado(async () => {
      const u = await gestor();
      expect((await salvar().executar(u, { login: 'compat.a', nome: 'A', perfil: 'REGULADOR', senha: '12345678' })).papel).toBe('REGULADOR');
      expect((await salvar().executar(u, { login: 'compat.b', nome: 'B', papel: 'DIGITADOR', senha: '12345678' })).papel).toBe('DIGITADOR');
      // papelId inexistente com código válido: vale o código (como no legado)
      expect((await salvar().executar(u, { login: 'compat.c', nome: 'C', papelId: 999999, perfil: 'UBS', unidadeId: (await amb.fx.unidade()).id, senha: '12345678' })).papel).toBe('UBS');
      // os dois válidos e diferentes: o id manda
      expect((await salvar().executar(u, { login: 'compat.d', nome: 'D', papelId: await papelId('REGULADOR'), perfil: 'DIGITADOR', senha: '12345678' })).papel).toBe('REGULADOR');
    }));

  it.each([
    ['papel inexistente', { papelId: 999999, perfil: undefined }, 'Papel inválido'],
    ['papelId manda sobre o código', { papelId: 999999, perfil: 'NAO_EXISTE' }, 'Papel inválido'],
    ['sem papel', { papelId: undefined, perfil: undefined }, 'Papel inválido'],
    ['nome vazio', { nome: '  ' }, 'Nome obrigatório'],
    ['senha curta', { senha: '1234567' }, 'Senha com no mínimo 8 caracteres'],
    ['sem senha', { senha: undefined }, 'Senha com no mínimo 8 caracteres'],
    ['login curto', { login: 'ab' }, 'Login inválido (3 a 40 caracteres: letras, números, ponto, hífen)'],
    ['login com espaço', { login: 'a b c' }, 'Login inválido (3 a 40 caracteres: letras, números, ponto, hífen)'],
    ['papel UBS sem unidade', { perfil: 'UBS' }, 'Esse papel é restrito à unidade: informe a unidade do usuário'],
    ['unidade inexistente', { unidadeId: 999999 }, 'Unidade não encontrada'],
  ])('criação inválida (%s): 400 "%s"', (_, extra, msg) =>
    amb.isolado(async () => {
      const u = await gestor();
      const base = { login: 'valido.x', nome: 'Válido', perfil: 'DIGITADOR', senha: '12345678' };
      await expect(salvar().executar(u, { ...base, ...extra })).rejects.toThrow(new ErroValidacao(msg));
      expect((await amb.ctx.db.select().from(usuario).where(eq(usuario.login, 'valido.x'))).length).toBe(0);
    }));

  it('papel restrito à unidade com a unidade informada: cria', () =>
    amb.isolado(async () => {
      const u = await gestor();
      const ubs = await amb.fx.unidade();
      const r = await salvar().executar(u, { login: 'ubs.user', nome: 'UBS', perfil: 'UBS', unidadeId: String(ubs.id), senha: '12345678' });
      expect(r).toMatchObject({ papel: 'UBS', unidadeId: ubs.id });
    }));

  it('login duplicado (sem diferenciar maiúsculas): 409 "Login já existe"', () =>
    amb.isolado(async () => {
      const u = await gestor();
      await amb.fx.usuarioNoBanco({ login: 'dup.user' });
      await expect(salvar().executar(u, { login: 'Dup.User', nome: 'Dup', perfil: 'DIGITADOR', senha: '12345678' })).rejects.toThrow(
        new ErroConflito('Login já existe'),
      );
    }));

  it('altera: troca papel (perfil acompanha), mantém a senha se vazia, audita antes/depois', () =>
    amb.isolado(async () => {
      const u = await gestor();
      const alvo = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR', login: 'alvo.a' });
      const r = await salvar().executar(u, { id: alvo.id, nome: 'Novo Nome', papelId: await papelId('REGULADOR'), senha: '', login: 'ignorado' });
      expect(r).toMatchObject({ id: alvo.id, login: 'alvo.a', nome: 'Novo Nome', papel: 'REGULADOR' });
      const l = await linha(alvo.id);
      expect(l.perfil).toBe('REGULADOR');
      expect(l.senhaHash).toBe(alvo.senhaHash);
      const [a] = await amb.fx.auditorias('usuario', String(alvo.id));
      expect(a).toMatchObject({ acao: 'ALTERAR', resumo: 'Alterou usuário alvo.a' });
      expect(a.antes).toMatchObject({ nome: alvo.nome, papel: 'DIGITADOR' });
      expect(a.depois).toMatchObject({ nome: 'Novo Nome', papel: 'REGULADOR' });
      semSegredo(a, alvo.senhaHash);
    }));

  it('altera com senha: redefine (bcrypt), resumo com " (senha redefinida)" e o login passa a usar a nova', () =>
    amb.isolado(async () => {
      const u = await gestor();
      const alvo = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR', login: 'alvo.b' });
      await salvar().executar(u, { id: alvo.id, nome: alvo.nome, perfil: 'DIGITADOR', senha: 'outra-senha-9' });
      const [a] = await amb.fx.auditorias('usuario', String(alvo.id));
      expect(a.resumo).toBe('Alterou usuário alvo.b (senha redefinida)');
      semSegredo(a, 'outra-senha-9', (await linha(alvo.id)).senhaHash);
      await expect(amb.get(Autenticar).executar({ login: 'alvo.b', senha: 'outra-senha-9', ip: null })).resolves.toHaveProperty('token');
      await expect(amb.get(Autenticar).executar({ login: 'alvo.b', senha: 'senha-forte-123', ip: null })).rejects.toThrow('Credenciais inválidas');
    }));

  it('altera com senha curta: 400', () =>
    amb.isolado(async () => {
      const u = await gestor();
      const alvo = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
      await expect(salvar().executar(u, { id: alvo.id, nome: 'X', perfil: 'DIGITADOR', senha: 'curta' })).rejects.toThrow(
        new ErroValidacao('Senha com no mínimo 8 caracteres'),
      );
    }));

  it('desativar outro usuário: ele perde a sessão', () =>
    amb.isolado(async () => {
      const u = await gestor();
      const alvo = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
      expect((await salvar().executar(u, { id: alvo.id, nome: alvo.nome, perfil: 'DIGITADOR', ativo: false })).ativo).toBe(false);
      await expect(amb.get(ProvedorDeSessao).carregar(alvo.id, null)).rejects.toThrow('Sessão inválida ou usuário desativado');
    }));

  it('autoproteção: não pode se desativar nem trocar o próprio papel (409); outros dados pode', () =>
    amb.isolado(async () => {
      const u = await gestor();
      const msg = new ErroConflito('Você não pode desativar nem trocar o próprio papel');
      await expect(salvar().executar(u, { id: u.id, nome: u.nome, perfil: 'GESTOR', ativo: false })).rejects.toThrow(msg);
      await expect(salvar().executar(u, { id: u.id, nome: u.nome, perfil: 'REGULADOR' })).rejects.toThrow(msg);
      expect(await linha(u.id)).toMatchObject({ ativo: true, perfil: 'GESTOR' });
      await expect(salvar().executar(u, { id: u.id, nome: 'Meu Novo Nome', perfil: 'GESTOR' })).resolves.toMatchObject({ nome: 'Meu Novo Nome' });
    }));

  it('alterar usuário inexistente: 404', () =>
    amb.isolado(async () => {
      const u = await gestor();
      await expect(salvar().executar(u, { id: 999999, nome: 'X', perfil: 'DIGITADOR' })).rejects.toThrow(
        new ErroNaoEncontrado('Usuário não encontrado'),
      );
    }));
});
