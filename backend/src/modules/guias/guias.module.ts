import { Module } from '@nestjs/common';
import { CadastrarGuia } from './application/casos-de-uso/cadastrar-guia';
import { AdicionarImagemDaGuia, RemoverImagemDaGuia } from './application/casos-de-uso/imagens-da-guia';
import { LerAnexo } from './application/casos-de-uso/ler-anexo';
import { AdicionarLinkDeExame, RemoverLinkDeExame } from './application/casos-de-uso/links-de-exame';
import { MudarStatusGuia } from './application/casos-de-uso/mudar-status-guia';
import { RegularGuia } from './application/casos-de-uso/regular-guia';
import { ReferenciasDaGuia, RepositorioDeGuias, RepositorioDePacientes } from './application/portas/repositorios';
import { AnexosController, GuiasController } from './infrastructure/http/guias.controller';
import { GuiasDrizzle, PacientesDrizzle } from './infrastructure/persistencia/guias.drizzle';
import { ReferenciasDrizzle } from './infrastructure/persistencia/referencias.drizzle';

/** Ciclo de vida da guia: cadastro, regulação, mudanças de situação, links de exame e imagens (várias por guia). */
@Module({
  controllers: [GuiasController, AnexosController],
  providers: [
    CadastrarGuia,
    RegularGuia,
    MudarStatusGuia,
    AdicionarLinkDeExame,
    RemoverLinkDeExame,
    LerAnexo,
    AdicionarImagemDaGuia,
    RemoverImagemDaGuia,
    { provide: RepositorioDeGuias, useClass: GuiasDrizzle },
    { provide: RepositorioDePacientes, useClass: PacientesDrizzle },
    { provide: ReferenciasDaGuia, useClass: ReferenciasDrizzle },
  ],
  // O módulo de extração (revisão de guias lidas pela IA) confirma usando o mesmo caso de uso.
  exports: [CadastrarGuia],
})
export class GuiasModule {}
