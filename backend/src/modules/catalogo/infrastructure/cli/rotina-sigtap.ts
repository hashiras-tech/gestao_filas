import { INestApplicationContext } from '@nestjs/common';
import { SincronizarCatalogo } from '../../application/casos-de-uso/sincronizar-catalogo';
import { ResumoDaSincronizacao } from '../../domain/sincronizacao';

/** Sincronização do catálogo como rotina do sistema (sem usuário: ator "Rotina SIGTAP"). */
export function rodarRotinaSigtap(app: INestApplicationContext, limite?: number): Promise<ResumoDaSincronizacao> {
  return app.get(SincronizarCatalogo).executar(null, { limite });
}

/** `--limite=N`, `--limite N` ou a variável SIGTAP_LIMITE; ausente = padrão do caso de uso (40). */
export function limiteDaLinhaDeComando(argv: readonly string[], env: Record<string, string | undefined>): number | undefined {
  const i = argv.findIndex((a) => a === '--limite' || a.startsWith('--limite='));
  const bruto = i < 0 ? env.SIGTAP_LIMITE : argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1];
  return bruto === undefined || bruto === '' ? undefined : Number(bruto);
}
