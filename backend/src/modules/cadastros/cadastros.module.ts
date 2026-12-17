import { Module } from '@nestjs/common';
import { ExcluirCadastro } from './application/casos-de-uso/excluir-cadastro';
import { GravadorDeCadastro } from './application/casos-de-uso/gravar-cadastro';
import { LerMeta } from './application/casos-de-uso/ler-meta';
import { SalvarEspecialidade } from './application/casos-de-uso/salvar-especialidade';
import { SalvarPrestador } from './application/casos-de-uso/salvar-prestador';
import { SalvarRegiao } from './application/casos-de-uso/salvar-regiao';
import { SalvarUnidade } from './application/casos-de-uso/salvar-unidade';
import {
  ConsultaDeReferencias, RepositorioDeEspecialidades, RepositorioDePrestadores, RepositorioDeRegioes, RepositorioDeUnidades,
} from './application/portas/repositorios';
import { CadastrosController } from './infrastructure/http/cadastros.controller';
import {
  EspecialidadesDrizzle, PrestadoresDrizzle, RegioesDrizzle, UnidadesDrizzle,
} from './infrastructure/persistencia/cadastros.drizzle';
import { ReferenciasDrizzle } from './infrastructure/persistencia/referencias.drizzle';

/** Cadastros básicos: unidades, regiões, prestadores e especialidades (+ /meta com as listas de referência). */
@Module({
  controllers: [CadastrosController],
  providers: [
    LerMeta,
    GravadorDeCadastro,
    SalvarUnidade,
    SalvarRegiao,
    SalvarPrestador,
    SalvarEspecialidade,
    ExcluirCadastro,
    { provide: RepositorioDeUnidades, useClass: UnidadesDrizzle },
    { provide: RepositorioDeRegioes, useClass: RegioesDrizzle },
    { provide: RepositorioDePrestadores, useClass: PrestadoresDrizzle },
    { provide: RepositorioDeEspecialidades, useClass: EspecialidadesDrizzle },
    { provide: ConsultaDeReferencias, useClass: ReferenciasDrizzle },
  ],
})
export class CadastrosModule {}
