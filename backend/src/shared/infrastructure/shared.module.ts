import { Global, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ArmazenamentoDeAnexos, AssinadorDeAnexos } from '../application/portas/anexos';
import { Auditoria } from '../application/portas/auditoria';
import { GeradorDeId } from '../application/portas/gerador-de-id';
import { LeitorDeParametros } from '../application/portas/parametros';
import { Relogio } from '../application/portas/relogio';
import { EmissorDeToken } from '../application/portas/sessao';
import { UnidadeDeTrabalho } from '../application/portas/unidade-de-trabalho';
import { AnexosPostgres } from './adaptadores/anexos.postgres';
import { AssinadorHmac } from './adaptadores/assinador-hmac';
import { AuditoriaDrizzle } from './adaptadores/auditoria.drizzle';
import { GeradorUuid } from './adaptadores/gerador-uuid';
import { ParametrosDrizzle } from './adaptadores/parametros.drizzle';
import { RelogioDoSistema } from './adaptadores/relogio-do-sistema';
import { TokenJwt } from './adaptadores/token.jwt';
import { Configuracao } from './config/configuracao';
import { ConexaoBanco } from './database/conexao';
import { ContextoTransacional } from './database/contexto-transacional';
import { InicializadorDoBanco } from './database/inicializador';
import { SaudeController } from './http/saude.controller';
import { FiltroDeErros } from './http/filtro-de-erros';

/**
 * Kernel compartilhado: liga cada porta transversal ao seu adaptador (inversão de dependência).
 * Trocar Postgres->S3 nos anexos, por exemplo, é mudar uma linha aqui.
 */
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      global: true,
      extraProviders: [Configuracao],
      inject: [Configuracao],
      useFactory: (cfg: Configuracao) => ({
        secret: cfg.v.JWT_SECRET,
        signOptions: { algorithm: 'HS256', expiresIn: cfg.v.JWT_EXPIRA_EM as `${number}h` },
      }),
    }),
  ],
  controllers: [SaudeController],
  providers: [
    Configuracao,
    InicializadorDoBanco,
    ConexaoBanco,
    ContextoTransacional,
    { provide: UnidadeDeTrabalho, useExisting: ContextoTransacional },
    { provide: Relogio, useClass: RelogioDoSistema },
    { provide: GeradorDeId, useClass: GeradorUuid },
    { provide: Auditoria, useClass: AuditoriaDrizzle },
    { provide: LeitorDeParametros, useClass: ParametrosDrizzle },
    { provide: ArmazenamentoDeAnexos, useClass: AnexosPostgres },
    { provide: AssinadorDeAnexos, useClass: AssinadorHmac },
    { provide: EmissorDeToken, useClass: TokenJwt },
    { provide: APP_FILTER, useClass: FiltroDeErros },
  ],
  exports: [
    Configuracao,
    ConexaoBanco,
    ContextoTransacional,
    UnidadeDeTrabalho,
    Relogio,
    GeradorDeId,
    Auditoria,
    LeitorDeParametros,
    ArmazenamentoDeAnexos,
    AssinadorDeAnexos,
    EmissorDeToken,
  ],
})
export class SharedModule {}
