import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, SQL, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { gravarUnico } from '../../../../shared/infrastructure/database/erros-postgres';
import { guia, guiaAnexo, guiaHistorico, guiaLink, paciente } from '../../../../shared/infrastructure/database/schema';
import {
  DadosDoPaciente, GuiaParaInserir, ImagemParaAnexar, ImagemRemovida, LinkGravado, RepositorioDeGuias, RepositorioDePacientes,
} from '../../application/portas/repositorios';
import { EventoDaGuia, Guia } from '../../domain/guia';
import { LinkDeExame, PacienteCadastrado } from '../../domain/nova-guia';
import { STATUS_ABERTOS, StatusGuia } from '../../domain/status';

/** Corrida: outra pessoa gravou o mesmo CPF/CNS entre a busca e a gravação (índices únicos do paciente). */
const CADASTRO_SIMULTANEO = 'Paciente cadastrado ao mesmo tempo por outra pessoa; tente de novo';

@Injectable()
export class PacientesDrizzle extends RepositorioDePacientes {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async travarPorCpf(cpf: string): Promise<PacienteCadastrado | null> {
    return this.travarOnde(eq(paciente.cpf, cpf));
  }

  async travarPorCns(cns: string): Promise<PacienteCadastrado | null> {
    return this.travarOnde(eq(paciente.cns, cns));
  }

  async inserir(p: DadosDoPaciente): Promise<string> {
    return gravarUnico(this.ctx, CADASTRO_SIMULTANEO, async () => {
      const [r] = await this.ctx.db.insert(paciente).values(p).returning({ id: paciente.id });
      return r.id;
    });
  }

  async atualizar(id: string, p: DadosDoPaciente): Promise<void> {
    await gravarUnico(this.ctx, CADASTRO_SIMULTANEO, () =>
      this.ctx.db
        .update(paciente)
        .set({
          nome: p.nome,
          nascimento: p.nascimento,
          cpf: sql`COALESCE(${paciente.cpf}, ${p.cpf}::varchar)`,
          cns: sql`COALESCE(${p.cns}::varchar, ${paciente.cns})`,
          telefone: sql`COALESCE(${p.telefone}::varchar, ${paciente.telefone})`,
          nomeMae: sql`COALESCE(${p.nomeMae}::varchar, ${paciente.nomeMae})`,
        })
        .where(eq(paciente.id, id)),
    );
  }

  private async travarOnde(onde: SQL): Promise<PacienteCadastrado | null> {
    const [r] = await this.ctx.db
      .select({ id: paciente.id, cpf: paciente.cpf, cns: paciente.cns })
      .from(paciente)
      .where(onde)
      .for('update');
    return r ?? null;
  }
}

@Injectable()
export class GuiasDrizzle extends RepositorioDeGuias {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async travarAbertaMaisAntiga(pacienteId: string, procedimentoId: number) {
    const [r] = await this.ctx.db
      .select({ id: guia.id, dataEntrada: guia.dataEntrada })
      .from(guia)
      .where(and(eq(guia.pacienteId, pacienteId), eq(guia.procedimentoId, procedimentoId), inArray(guia.status, [...STATUS_ABERTOS])))
      .orderBy(asc(guia.dataEntrada), asc(guia.criadoEm))
      .limit(1)
      .for('update');
    return r ?? null;
  }

  async inserir(g: GuiaParaInserir) {
    const [r] = await this.ctx.db
      .insert(guia)
      .values({
        numero: sql`'G' || extract(year FROM CURRENT_DATE)::int || '-' || lpad(nextval('guia_numero_seq')::text, 6, '0')`,
        pacienteId: g.pacienteId,
        unidadeId: g.unidadeId,
        procedimentoId: g.procedimentoId,
        prestadorId: g.prestadorId,
        cid: g.cid,
        prioridade: null,
        dataSolicitacao: g.dataSolicitacao,
        dataEntrada: g.dataEntrada,
        status: 'AGUARDANDO_ANALISE',
        origem: g.origem,
        duplicadaDe: g.duplicadaDe,
        medico: g.medico,
        caixa: g.caixa,
        anexoUrl: g.anexoId ? `anexo:${g.anexoId}` : null,
      })
      .returning({ id: guia.id, numero: guia.numero, dataEntrada: guia.dataEntrada });
    return r;
  }

  async obterParaAlterar(id: string): Promise<Guia | null> {
    const [r] = await this.ctx.db
      .select({ id: guia.id, status: guia.status, prioridade: guia.prioridade })
      .from(guia)
      .where(eq(guia.id, id))
      .for('update');
    return r ? new Guia(r.id, r.status as StatusGuia, r.prioridade) : null;
  }

  async salvar(g: Guia): Promise<void> {
    if (!g.eventos.length) return;
    await this.ctx.db
      .update(guia)
      .set({
        status: g.status,
        prioridade: g.prioridade,
        ...(g.statusMudou ? { statusEm: sql`now()` } : {}),
        ...(g.regulador ? { regulador: g.regulador, reguladoEm: sql`now()` } : {}),
      })
      .where(eq(guia.id, g.id));
    for (const e of g.eventos) await this.registrarEvento(g.id, e);
  }

  async registrarEvento(guiaId: string, e: EventoDaGuia): Promise<void> {
    await this.ctx.db.insert(guiaHistorico).values({
      guiaId,
      tipo: e.tipo,
      status: e.status,
      prioridade: e.prioridade,
      usuario: e.usuario,
      observacao: e.observacao ?? null,
      justificativa: e.justificativa ?? null,
    });
  }

  async adicionarLink(guiaId: string, l: LinkDeExame): Promise<LinkGravado | null> {
    // INSERT ... SELECT: só grava se a guia existir (sem corrida entre checar e inserir).
    const r = await this.ctx.db.execute<LinkGravado & Record<string, unknown>>(sql`
      INSERT INTO ${guiaLink} (guia_id, url, descricao)
      SELECT ${guia.id}, ${l.url}, ${l.descricao} FROM ${guia} WHERE ${guia.id} = ${guiaId}
      RETURNING id, url, descricao, criado_em AS "criadoEm"`);
    return r.rows[0] ?? null;
  }

  async removerLink(guiaId: string, linkId: string): Promise<LinkGravado | null> {
    const [r] = await this.ctx.db
      .delete(guiaLink)
      .where(and(eq(guiaLink.id, linkId), eq(guiaLink.guiaId, guiaId)))
      .returning({ id: guiaLink.id, url: guiaLink.url, descricao: guiaLink.descricao, criadoEm: guiaLink.criadoEm });
    return r ?? null;
  }

  async numeroDaGuia(guiaId: string): Promise<string | null> {
    const [r] = await this.ctx.db.select({ numero: guia.numero }).from(guia).where(eq(guia.id, guiaId));
    return r?.numero ?? null;
  }

  async adicionarImagem(guiaId: string, i: ImagemParaAnexar): Promise<string> {
    // clock_timestamp(): várias imagens na mesma transação mantêm a ordem de inclusão (now() seria igual para todas).
    const [r] = await this.ctx.db
      .insert(guiaAnexo)
      .values({ guiaId, anexoId: i.anexoId, descricao: i.descricao, origem: i.origem, usuario: i.usuario, criadoEm: sql`clock_timestamp()` })
      .returning({ id: guiaAnexo.id });
    return r.id;
  }

  async removerImagem(guiaId: string, id: string): Promise<ImagemRemovida | null> {
    const [r] = await this.ctx.db
      .delete(guiaAnexo)
      .where(and(eq(guiaAnexo.id, id), eq(guiaAnexo.guiaId, guiaId)))
      .returning({ id: guiaAnexo.id, anexoId: guiaAnexo.anexoId, descricao: guiaAnexo.descricao, origem: guiaAnexo.origem });
    return r ?? null;
  }
}
