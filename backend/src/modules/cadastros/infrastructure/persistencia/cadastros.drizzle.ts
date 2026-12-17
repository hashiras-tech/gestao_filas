import { Injectable } from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { especialidade, prestador, regiaoSanitaria, unidadeSaude } from '../../../../shared/infrastructure/database/schema';
import {
  Especialidade, Prestador, Regiao, RepositorioDeEspecialidades, RepositorioDePrestadores, RepositorioDeRegioes,
  RepositorioDeUnidades, Unidade,
} from '../../application/portas/repositorios';
import { DadosDeEspecialidade, DadosDePrestador, DadosDeRegiao, DadosDeUnidade } from '../../domain/cadastros';
import { excluirSeLivre, gravarUnico } from '../../../../shared/infrastructure/database/erros-postgres';

/** Colunas devolvidas ao front (mesmos nomes camelCase do legado). */
const UNIDADE = { id: unidadeSaude.id, nome: unidadeSaude.nome, tipo: unidadeSaude.tipo, regiaoId: unidadeSaude.regiaoId };
const REGIAO = { id: regiaoSanitaria.id, nome: regiaoSanitaria.nome };
const PRESTADOR = {
  id: prestador.id, nome: prestador.nome, razaoSocial: prestador.razaoSocial, cnpj: prestador.cnpj, servicos: prestador.servicos,
};
const ESPECIALIDADE = { id: especialidade.id, nome: especialidade.nome };

@Injectable()
export class UnidadesDrizzle extends RepositorioDeUnidades {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async obterParaAlterar(id: number): Promise<Unidade | null> {
    const [r] = await this.ctx.db.select(UNIDADE).from(unidadeSaude).where(eq(unidadeSaude.id, id)).for('update');
    return r ?? null;
  }
  async inserir(d: DadosDeUnidade): Promise<Unidade> {
    const [r] = await this.ctx.db.insert(unidadeSaude).values(d).returning(UNIDADE);
    return r;
  }
  async atualizar(id: number, d: DadosDeUnidade): Promise<Unidade> {
    const [r] = await this.ctx.db.update(unidadeSaude).set(d).where(eq(unidadeSaude.id, id)).returning(UNIDADE);
    return r;
  }
  excluir(id: number): Promise<boolean> {
    return excluirSeLivre(this.ctx, () => this.ctx.db.delete(unidadeSaude).where(eq(unidadeSaude.id, id)));
  }
  async regiaoExiste(id: number): Promise<boolean> {
    const [r] = await this.ctx.db.select({ um: sql<number>`1` }).from(regiaoSanitaria).where(eq(regiaoSanitaria.id, id)).limit(1);
    return !!r;
  }
}

@Injectable()
export class RegioesDrizzle extends RepositorioDeRegioes {
  private static readonly DUPLICADA = 'Já existe região com esse nome';
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async obterParaAlterar(id: number): Promise<Regiao | null> {
    const [r] = await this.ctx.db.select(REGIAO).from(regiaoSanitaria).where(eq(regiaoSanitaria.id, id)).for('update');
    return r ?? null;
  }
  inserir(d: DadosDeRegiao): Promise<Regiao> {
    return gravarUnico(this.ctx, RegioesDrizzle.DUPLICADA, async () => {
      const [r] = await this.ctx.db.insert(regiaoSanitaria).values(d).returning(REGIAO);
      return r;
    });
  }
  atualizar(id: number, d: DadosDeRegiao): Promise<Regiao> {
    return gravarUnico(this.ctx, RegioesDrizzle.DUPLICADA, async () => {
      const [r] = await this.ctx.db.update(regiaoSanitaria).set(d).where(eq(regiaoSanitaria.id, id)).returning(REGIAO);
      return r;
    });
  }
  excluir(id: number): Promise<boolean> {
    return excluirSeLivre(this.ctx, () => this.ctx.db.delete(regiaoSanitaria).where(eq(regiaoSanitaria.id, id)));
  }
}

@Injectable()
export class PrestadoresDrizzle extends RepositorioDePrestadores {
  private static readonly DUPLICADO = 'Já existe prestador com esse CNPJ';
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async obterParaAlterar(id: number): Promise<Prestador | null> {
    const [r] = await this.ctx.db.select(PRESTADOR).from(prestador).where(eq(prestador.id, id)).for('update');
    return r ?? null;
  }
  inserir(d: DadosDePrestador): Promise<Prestador> {
    return gravarUnico(this.ctx, PrestadoresDrizzle.DUPLICADO, async () => {
      const [r] = await this.ctx.db.insert(prestador).values(d).returning(PRESTADOR);
      return r;
    });
  }
  atualizar(id: number, d: DadosDePrestador): Promise<Prestador> {
    return gravarUnico(this.ctx, PrestadoresDrizzle.DUPLICADO, async () => {
      const [r] = await this.ctx.db.update(prestador).set(d).where(eq(prestador.id, id)).returning(PRESTADOR);
      return r;
    });
  }
  excluir(id: number): Promise<boolean> {
    return excluirSeLivre(this.ctx, () => this.ctx.db.delete(prestador).where(eq(prestador.id, id)));
  }
}

@Injectable()
export class EspecialidadesDrizzle extends RepositorioDeEspecialidades {
  private static readonly DUPLICADA = 'Já existe especialidade com esse nome';
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async obterParaAlterar(id: number): Promise<Especialidade | null> {
    const [r] = await this.ctx.db.select(ESPECIALIDADE).from(especialidade).where(eq(especialidade.id, id)).for('update');
    return r ?? null;
  }
  inserir(d: DadosDeEspecialidade): Promise<Especialidade> {
    return gravarUnico(this.ctx, EspecialidadesDrizzle.DUPLICADA, async () => {
      const [r] = await this.ctx.db.insert(especialidade).values(d).returning(ESPECIALIDADE);
      return r;
    });
  }
  atualizar(id: number, d: DadosDeEspecialidade): Promise<Especialidade> {
    return gravarUnico(this.ctx, EspecialidadesDrizzle.DUPLICADA, async () => {
      const [r] = await this.ctx.db.update(especialidade).set(d).where(eq(especialidade.id, id)).returning(ESPECIALIDADE);
      return r;
    });
  }
  excluir(id: number): Promise<boolean> {
    return excluirSeLivre(this.ctx, () => this.ctx.db.delete(especialidade).where(eq(especialidade.id, id)));
  }
  async mesmoNome(nome: string, excetoId: number | null): Promise<Especialidade | null> {
    const [r] = await this.ctx.db
      .select(ESPECIALIDADE)
      .from(especialidade)
      .where(and(sql`lower(${especialidade.nome}) = lower(${nome})`, ne(especialidade.id, excetoId ?? 0)))
      .limit(1);
    return r ?? null;
  }
}
