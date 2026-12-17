import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ArmazenamentoDeAnexos, AssinadorDeAnexos } from '../../../../shared/application/portas/anexos';
import { LerAnexo } from './ler-anexo';

describe('LerAnexo por URL assinada (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  it('serve com assinatura válida; recusa adulterada, de outro arquivo ou expirada', () =>
    amb.isolado(async () => {
      const id = await amb.get(ArmazenamentoDeAnexos).salvar({ mime: 'application/pdf', bytes: new Uint8Array([37, 80, 68, 70]) });
      const url = amb.get(AssinadorDeAnexos).assinar(id);
      const [, , , assinatura] = url.split('/');
      const ler = amb.get(LerAnexo);
      expect(await ler.executar(assinatura, id)).toEqual({ mime: 'application/pdf', bytes: Buffer.from([37, 80, 68, 70]) });
      await expect(ler.executar(assinatura.replace(/.$/, (c) => (c === '0' ? '1' : '0')), id)).rejects.toThrow('Link expirado');
      await expect(ler.executar(assinatura, 'outro.pdf')).rejects.toThrow('Link expirado');
      const agora = amb.relogio.instante;
      amb.relogio.instante = new Date(agora.getTime() + 3601_000);
      try {
        await expect(ler.executar(assinatura, id)).rejects.toThrow('Link expirado');
      } finally {
        amb.relogio.instante = agora;
      }
    }));
});
