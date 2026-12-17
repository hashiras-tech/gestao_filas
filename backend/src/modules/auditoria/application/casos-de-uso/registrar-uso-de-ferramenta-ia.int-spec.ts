import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroSemPermissao } from '../../../../shared/domain/erros';
import { RegistrarUsoDeFerramentaIa } from './registrar-uso-de-ferramenta-ia';

describe('RegistrarUsoDeFerramentaIa (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  const uso = { ferramenta: 'buscar_cid', argumentos: ['texto'], perfil: 'SEM_PII', dadosPessoais: false, sucesso: true, cliente: 'node' };

  it('grava em nome do usuário do token, só com nomes de argumentos', () =>
    amb.isolado(async () => {
      const u = amb.fx.usuario(['mcp.usar'], { nome: 'Dra. Agente' });
      await amb.get(RegistrarUsoDeFerramentaIa).executar(u, { ...uso, usuarioId: 1, ator: 'outra pessoa' });
      const [a] = (await amb.fx.auditorias('mcp')).filter((x) => x.usuarioId === u.id);
      expect(a).toMatchObject({
        usuarioId: u.id, usuarioNome: 'Dra. Agente', acao: 'MCP', entidadeId: 'buscar_cid', ip: '127.0.0.1',
        resumo: 'Ferramenta buscar_cid via MCP (node)',
        depois: { argumentos: ['texto'], perfil: 'SEM_PII', dadosPessoais: false, sucesso: true },
      });
    }));

  it('exige mcp.usar e recusa valores no lugar de nomes', () =>
    amb.isolado(async () => {
      const antes = (await amb.fx.auditorias('mcp')).length;
      await expect(amb.get(RegistrarUsoDeFerramentaIa).executar(amb.fx.usuario(['fila.ver']), uso)).rejects.toBeInstanceOf(ErroSemPermissao);
      await expect(amb.get(RegistrarUsoDeFerramentaIa).executar(amb.fx.usuario(['mcp.usar']), { ...uso, argumentos: ['12345678909'] })).rejects.toThrow('sem valores');
      expect(await amb.fx.auditorias('mcp')).toHaveLength(antes);
    }));
});
