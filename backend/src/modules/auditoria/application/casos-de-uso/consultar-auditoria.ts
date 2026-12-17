import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { FiltroDeAuditoria, ParametrosDeAuditoria } from '../../domain/filtro-de-auditoria';
import { ConsultaDeAuditoria, RegistroConsultado } from '../portas/consulta-de-auditoria';

export interface PaginaDeAuditoria {
  items: RegistroConsultado[];
  total: number;
  page: number;
  size: number;
}

/** Trilha de auditoria (LGPD) com filtros e paginação. Só quem tem `auditoria.ver`. */
@Injectable()
export class ConsultarAuditoria {
  constructor(private readonly consulta: ConsultaDeAuditoria) {}

  async executar(u: UsuarioAutenticado, p: ParametrosDeAuditoria): Promise<PaginaDeAuditoria> {
    u.exigir('auditoria.ver');
    const f = FiltroDeAuditoria.criar(p);
    const { items, total } = await this.consulta.consultar(f);
    return { items, total, page: f.page, size: f.size };
  }
}
