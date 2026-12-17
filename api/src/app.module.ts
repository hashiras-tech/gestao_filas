import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthController, AuthGuard, HttpErrFilter } from './auth';
import { CadastrosController, CapturaController, GuiasController, IaController, PacientesController, RascunhosController } from './controllers';
import { Database } from './database';
import { SigtapAgenda } from './sigtap-agenda';

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET ?? 'dev-only-troque-em-producao',
      signOptions: { expiresIn: '8h' },
    }),
  ],
  controllers: [AuthController, CadastrosController, PacientesController, GuiasController, RascunhosController, CapturaController, IaController],
  providers: [Database, SigtapAgenda,{ provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_FILTER, useClass: HttpErrFilter }],
})
export class AppModule {}
