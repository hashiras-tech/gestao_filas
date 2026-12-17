import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { dadosDePrestador, RECURSOS_DE_CADASTRO } from '../../domain/cadastros';
import { Prestador, RepositorioDePrestadores } from '../portas/repositorios';
import { EntradaDeCadastro, GravadorDeCadastro } from './gravar-cadastro';

/** Cria ou altera prestador. Regras: nome obrigatório; CNPJ opcional, válido e único. */
@Injectable()
export class SalvarPrestador {
  constructor(
    private readonly prestadores: RepositorioDePrestadores,
    private readonly gravador: GravadorDeCadastro,
  ) {}

  async executar(u: UsuarioAutenticado, e: EntradaDeCadastro): Promise<Prestador> {
    u.exigir('cadastro.gerenciar');
    return this.gravador.gravar(u, this.prestadores, RECURSOS_DE_CADASTRO.prestadores, e.id, dadosDePrestador(e.dados));
  }
}
