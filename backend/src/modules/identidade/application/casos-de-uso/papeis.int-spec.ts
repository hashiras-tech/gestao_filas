import { eq } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ProvedorDeSessao } from '../../../../shared/application/portas/sessao';
import { ErroConflito, ErroNaoEncontrado, ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { papel, papelPermissao } from '../../../../shared/infrastructure/database/schema';
import { ExcluirPapel } from './excluir-papel';
import { ListarPapeis } from './listar-papeis';
import { ListarPermissoes } from './listar-permissoes';
import { SalvarPapel } from './salvar-papel';

describe('Papéis e permissões (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  const salvar = () => amb.get(SalvarPapel);
  const gestor = async () => {
    const r = await amb.fx.usuarioNoBanco({ papel: 'GESTOR' });
    return amb.get(ProvedorDeSessao).carregar(r.id, '10.0.0.9');
  };
  const papelPorCodigo = async (codigo: string) => (await amb.ctx.db.select().from(papel).where(eq(papel.codigo, codigo)))[0];
  const CAMPOS = ['id', 'codigo', 'nome', 'descricao', 'sistema', 'permissoes', 'usuarios'].sort();

  describe('consultas', () => {
    it('permissões: catálogo com codigo/nome/grupo/descricao (papel.gerenciar OU usuario.gerenciar)', () =>
      amb.isolado(async () => {
        await expect(amb.get(ListarPermissoes).executar(amb.fx.usuario(['fila.ver']))).rejects.toBeInstanceOf(ErroSemPermissao);
        for (const perm of ['papel.gerenciar', 'usuario.gerenciar'] as const) {
          const l = await amb.get(ListarPermissoes).executar(amb.fx.usuario([perm]));
          expect(l.find((p) => p.codigo === 'guia.regular')).toEqual({
            codigo: 'guia.regular', nome: expect.any(String), grupo: expect.any(String), descricao: expect.anything(),
          });
          const chaves = l.map((p) => `${p.grupo}\u0000${p.nome}`);
          expect(l.length).toBeGreaterThanOrEqual(20);
          expect(new Set(chaves).size).toBe(chaves.length);
        }
      }));

    it('papéis: sistema primeiro, permissões ordenadas e contagem de usuários', () =>
      amb.isolado(async () => {
        await expect(amb.get(ListarPapeis).executar(amb.fx.usuario(['fila.ver']))).rejects.toBeInstanceOf(ErroSemPermissao);
        await amb.fx.usuarioNoBanco({ papel: 'UBS', unidadeId: (await amb.fx.unidade()).id });
        const criado = await salvar().executar(await gestor(), { nome: 'Aaa Personalizado', permissoes: ['fila.ver'] });
        const l = await amb.get(ListarPapeis).executar(amb.fx.usuario(['usuario.gerenciar']));
        expect(Object.keys(l[0]).sort()).toEqual(CAMPOS);
        const ubs = l.find((p) => p.codigo === 'UBS')!;
        expect(ubs.permissoes).toEqual(['escopo.unidade', 'fila.ver', 'paciente.ver', 'painel.ver']);
        expect(ubs.usuarios).toBeGreaterThanOrEqual(1);
        const iSistema = l.map((p) => p.sistema).lastIndexOf(true);
        expect(l.findIndex((p) => p.id === criado.id)).toBeGreaterThan(iSistema);
      }));
  });

  describe('salvar', () => {
    it('só papel.gerenciar cria/altera papel (usuario.gerenciar não basta)', () =>
      amb.isolado(async () => {
        await expect(salvar().executar(amb.fx.usuario(['usuario.gerenciar']), { nome: 'X' })).rejects.toBeInstanceOf(ErroSemPermissao);
      }));

    it('cria: código gerado do nome, permissões sem repetição, auditoria e retorno no formato da lista', () =>
      amb.isolado(async () => {
        const u = await gestor();
        const r = await salvar().executar(u, {
          nome: '  Técnico de Regulação ', descricao: 'Apoio', permissoes: ['painel.ver', 'fila.ver', 'fila.ver'],
        });
        expect(Object.keys(r).sort()).toEqual(CAMPOS);
        expect(r).toMatchObject({
          codigo: 'TECNICO_DE_REGULACAO', nome: 'Técnico de Regulação', descricao: 'Apoio', sistema: false,
          permissoes: ['fila.ver', 'painel.ver'], usuarios: 0,
        });
        const [a] = await amb.fx.auditorias('papel', String(r.id));
        expect(a).toMatchObject({ acao: 'CRIAR', resumo: 'Criou papel Técnico de Regulação', usuarioId: u.id, antes: null });
        expect(a.depois).toMatchObject({ codigo: 'TECNICO_DE_REGULACAO', permissoes: ['fila.ver', 'painel.ver'] });
      }));

    it.each([
      ['nome vazio', { nome: ' ' }, 'Nome obrigatório'],
      ['permissão inexistente', { nome: 'X', permissoes: ['fila.ver', 'voar'] }, 'Permissão inexistente: voar'],
    ])('%s: 400', (_, e, msg) =>
      amb.isolado(async () => {
        await expect(salvar().executar(await gestor(), e)).rejects.toThrow(new ErroValidacao(msg));
      }));

    it('código repetido: 409', () =>
      amb.isolado(async () => {
        const u = await gestor();
        await salvar().executar(u, { nome: 'Apoio Admin' });
        await expect(salvar().executar(u, { nome: 'Apoio-Admin' })).rejects.toThrow(new ErroConflito('Já existe papel com esse código'));
        await expect(salvar().executar(u, { nome: 'Outro', codigo: 'gestor' })).rejects.toThrow(ErroConflito);
      }));

    it('altera: nome, descrição e permissões (código não muda), auditoria com antes/depois; sessão reflete na hora', () =>
      amb.isolado(async () => {
        const u = await gestor();
        const p = await salvar().executar(u, { nome: 'Plantão', permissoes: ['fila.ver'] });
        const membro = await amb.fx.usuarioNoBanco({ papel: p.codigo });
        const r = await salvar().executar(u, { id: p.id, nome: 'Plantão Noturno', codigo: 'IGNORADO', descricao: 'Noite', permissoes: ['painel.ver', 'alertas.ver'] });
        expect(r).toMatchObject({ id: p.id, codigo: 'PLANTAO', nome: 'Plantão Noturno', descricao: 'Noite', permissoes: ['alertas.ver', 'painel.ver'], usuarios: 1 });
        const [, a] = await amb.fx.auditorias('papel', String(p.id));
        expect(a).toMatchObject({ acao: 'ALTERAR', resumo: 'Alterou papel Plantão Noturno' });
        expect(a.antes).toMatchObject({ nome: 'Plantão', permissoes: ['fila.ver'] });
        expect(a.depois).toMatchObject({ nome: 'Plantão Noturno', permissoes: ['alertas.ver', 'painel.ver'] });
        expect((await amb.get(ProvedorDeSessao).carregar(membro.id, null)).listaDePermissoes()).toEqual(['alertas.ver', 'painel.ver']);
      }));

    it('altera papel do sistema sem permissões: lista vazia', () =>
      amb.isolado(async () => {
        const ubs = await papelPorCodigo('UBS');
        const r = await salvar().executar(await gestor(), { id: ubs.id, nome: ubs.nome });
        expect(r.permissoes).toEqual([]);
        expect(await amb.ctx.db.select().from(papelPermissao).where(eq(papelPermissao.papelId, ubs.id))).toEqual([]);
      }));

    it('papel inexistente: 404', () =>
      amb.isolado(async () => {
        await expect(salvar().executar(await gestor(), { id: 999999, nome: 'X' })).rejects.toThrow(new ErroNaoEncontrado('Papel não encontrado'));
      }));

    it('autoproteção: o próprio papel não perde papel.gerenciar (409); mantendo, pode alterar', () =>
      amb.isolado(async () => {
        const u = await gestor();
        const g = await papelPorCodigo('GESTOR');
        await expect(salvar().executar(u, { id: g.id, nome: g.nome, permissoes: ['usuario.gerenciar'] })).rejects.toThrow(
          new ErroConflito('Seu próprio papel não pode perder a permissão de gerenciar papéis'),
        );
        await expect(salvar().executar(u, { id: g.id, nome: g.nome, permissoes: ['papel.gerenciar'] })).resolves.toMatchObject({
          permissoes: ['papel.gerenciar'],
        });
      }));
  });

  describe('excluir', () => {
    it('sem papel.gerenciar: 403', () =>
      amb.isolado(async () => {
        await expect(amb.get(ExcluirPapel).executar(amb.fx.usuario(['usuario.gerenciar']), 1)).rejects.toBeInstanceOf(ErroSemPermissao);
      }));

    it('papel do sistema: 409', () =>
      amb.isolado(async () => {
        await expect(amb.get(ExcluirPapel).executar(await gestor(), (await papelPorCodigo('DIGITADOR')).id)).rejects.toThrow(
          new ErroConflito('Papéis padrão do sistema não podem ser excluídos'),
        );
      }));

    it('papel em uso: 409 com a contagem', () =>
      amb.isolado(async () => {
        const u = await gestor();
        const p = await salvar().executar(u, { nome: 'Em Uso' });
        await amb.fx.usuarioNoBanco({ papel: p.codigo });
        await amb.fx.usuarioNoBanco({ papel: p.codigo });
        await expect(amb.get(ExcluirPapel).executar(u, p.id)).rejects.toThrow(
          new ErroConflito('Papel em uso por 2 usuário(s): troque o papel deles antes'),
        );
      }));

    it('exclui papel livre e audita o estado anterior', () =>
      amb.isolado(async () => {
        const u = await gestor();
        const p = await salvar().executar(u, { nome: 'Temporário', permissoes: ['fila.ver'] });
        await expect(amb.get(ExcluirPapel).executar(u, p.id)).resolves.toEqual({ ok: true });
        expect(await papelPorCodigo('TEMPORARIO')).toBeUndefined();
        const a = (await amb.fx.auditorias('papel', String(p.id))).at(-1)!;
        expect(a).toMatchObject({ acao: 'EXCLUIR', resumo: 'Excluiu papel Temporário', depois: null });
        expect(a.antes).toMatchObject({ codigo: 'TEMPORARIO', permissoes: ['fila.ver'], usuarios: 0 });
      }));

    it('inexistente: 404', () =>
      amb.isolado(async () => {
        await expect(amb.get(ExcluirPapel).executar(await gestor(), 999999)).rejects.toThrow(new ErroNaoEncontrado('Papel não encontrado'));
      }));
  });
});
