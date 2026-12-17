import { Global, Module } from '@nestjs/common';
import { FotosDaCaptura } from '../../shared/application/portas/captura-e-leitura';
import { AbrirCaptura } from './application/casos-de-uso/abrir-captura';
import { ConsultarCaptura, EncerrarCaptura } from './application/casos-de-uso/acompanhar-captura';
import { InformarCapturaAoCelular, ReceberFotoDoCelular } from './application/casos-de-uso/celular';
import { FotosDaCapturaServico } from './application/casos-de-uso/fotos-da-captura';
import { GeradorDeTokenDeCaptura, RepositorioDeCapturas } from './application/portas/capturas';
import { CapturaController } from './infrastructure/http/captura.controller';
import { CapturasDrizzle, GeradorDeTokenSha256 } from './infrastructure/persistencia/capturas.drizzle';

/**
 * Foto pelo celular via QR code. Global porque exporta a porta FotosDaCaptura,
 * usada por guias, extracao (cadastro com `capturaId`) e identidade (logout encerra os QR codes).
 */
@Global()
@Module({
  controllers: [CapturaController],
  providers: [
    AbrirCaptura,
    ConsultarCaptura,
    EncerrarCaptura,
    InformarCapturaAoCelular,
    ReceberFotoDoCelular,
    { provide: FotosDaCaptura, useClass: FotosDaCapturaServico },
    { provide: RepositorioDeCapturas, useClass: CapturasDrizzle },
    { provide: GeradorDeTokenDeCaptura, useClass: GeradorDeTokenSha256 },
  ],
  exports: [FotosDaCaptura],
})
export class CapturaModule {}
