import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { idDoRascunho, Rascunho } from '../../domain/rascunho';
import { RepositorioDeRascunhos } from '../portas/rascunhos';

/** Carrega travado, aplica a regra do agregado e salva, tudo na transação corrente. */
async function alterar(repo: RepositorioDeRascunhos, id: string, fn: (r: Rascunho) => void): Promise<Rascunho> {
  const r = await repo.travar(idDoRascunho(id));
  if (!r) throw new ErroNaoEncontrado('Rascunho não encontrado');
  fn(r);
  await repo.salvar(r);
  return r;
}

/** Descarta (ex.: foto repetida, documento que não é guia). O arquivo fica guardado para auditoria. */
@Injectable()
export class DescartarRascunho {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly rascunhos: RepositorioDeRascunhos,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string, b: { motivo?: unknown }): Promise<{ ok: true }> {
    u.exigir('guia.cadastrar');
    idDoRascunho(id);
    return this.uow.executar(async () => {
      const r = await alterar(this.rascunhos, id, (x) => x.descartar(b.motivo));
      const motivo = r.mudanca?.tipo === 'DESCARTAR' ? r.mudanca.motivo : null;
      await this.auditoria.registrar({
        ator: u,
        acao: 'EXCLUIR',
        entidade: 'guia_rascunho',
        entidadeId: r.id,
        resumo: `Descartou guia lida por IA${r.nomeArquivo ? ` (${r.nomeArquivo})` : ''}`,
        depois: { motivo },
      });
      return { ok: true as const };
    });
  }
}

/** Manda ler de novo (ex.: depois de trocar o modelo ou quando a leitura falhou por instabilidade). */
@Injectable()
export class ReprocessarRascunho {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly rascunhos: RepositorioDeRascunhos,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string): Promise<{ ok: true }> {
    u.exigir('guia.cadastrar');
    idDoRascunho(id);
    return this.uow.executar(async () => {
      const r = await alterar(this.rascunhos, id, (x) => x.reprocessar());
      await this.auditoria.registrar({ ator: u, acao: 'ALTERAR', entidade: 'guia_rascunho', entidadeId: r.id, resumo: 'Pediu nova leitura por IA' });
      return { ok: true as const };
    });
  }
}
