import { Module } from '@nestjs/common';
import { AuditoriaModule } from './modules/auditoria/auditoria.module';
import { CadastrosModule } from './modules/cadastros/cadastros.module';
import { CapturaModule } from './modules/captura/captura.module';
import { CatalogoModule } from './modules/catalogo/catalogo.module';
import { ExtracaoModule } from './modules/extracao/extracao.module';
import { FilaModule } from './modules/fila/fila.module';
import { GestaoModule } from './modules/gestao/gestao.module';
import { GuiasModule } from './modules/guias/guias.module';
import { IdentidadeModule } from './modules/identidade/identidade.module';
import { LeituraIaModule } from './modules/leitura-ia/leitura-ia.module';
import { SharedModule } from './shared/infrastructure/shared.module';

/**
 * Raiz da composição. Cada módulo é um contexto delimitado com domain/application/infrastructure:
 * o domínio não importa Nest nem Drizzle; os adaptadores ficam em infrastructure (checado por `npm run lint:arch`).
 */
@Module({
  imports: [
    SharedModule,
    IdentidadeModule,
    AuditoriaModule,
    CadastrosModule,
    GestaoModule,
    CatalogoModule,
    GuiasModule,
    FilaModule,
    ExtracaoModule,
    CapturaModule,
    LeituraIaModule,
  ],
})
export class AppModule {}
