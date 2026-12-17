import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { soDigitos } from '../../../../shared/domain/valores/texto';
import { ConsultaDePacientes, DadosDoPaciente } from '../portas/consultas';

/**
 * Autopreenchimento do cadastro de guia: paciente pelo documento digitado.
 * 15 dígitos = CNS; senão CPF. Menos de 11 dígitos ou não encontrado: null. Acesso auditado.
 */
@Injectable()
export class PacientePorDocumento {
  constructor(
    private readonly pacientes: ConsultaDePacientes,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, doc: unknown): Promise<DadosDoPaciente | null> {
    u.exigir('guia.cadastrar');
    const d = soDigitos(typeof doc === 'string' ? doc : '');
    if (d.length < 11) return null;
    const p = await this.pacientes.porDocumento(d.length === 15 ? 'cns' : 'cpf', d);
    // LGPD: consulta de dado pessoal por documento fica registrada (só quando achou alguém).
    if (p) await this.auditoria.registrar({ ator: u, acao: 'VISUALIZAR', entidade: 'paciente', entidadeId: p.id, resumo: 'Consultou paciente por documento (cadastro de guia)' });
    return p;
  }
}
