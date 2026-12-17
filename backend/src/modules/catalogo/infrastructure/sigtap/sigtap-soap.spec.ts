import { ErroServicoIndisponivel } from '../../../../shared/domain/erros';
import { Configuracao } from '../../../../shared/infrastructure/config/configuracao';
import { envelopeSoap, SIGTAP_SOAP_URL, SigtapSoap } from './sigtap-soap';

const RESPOSTA = `<?xml version="1.0"?>
<S:Envelope xmlns:S="http://www.w3.org/2003/05/soap-envelope"><S:Body>
<ns2:responseDetalharProcedimento xmlns:ns2="x" xmlns:ns5="y">
<ns5:Procedimento>
  <ns5:codigo>0405050372</ns5:codigo>
  <ns5:nome>FACOEMULSIFICA&#199;&#195;O C/ IMPLANTE DE LENTE &amp; DOBR&#193;VEL</ns5:nome>
  <ns5:FormaOrganizacao><ns6:codigo>040505</ns6:codigo><ns6:nome>Cristalino</ns6:nome>
    <ns6:Subgrupo><ns7:codigo>0405</ns7:codigo><ns7:nome>Cirurgia do aparelho da vis&#227;o</ns7:nome>
      <ns7:Grupo><ns8:codigo>04</ns8:codigo><ns8:nome>Procedimentos cir&#250;rgicos</ns8:nome></ns7:Grupo>
    </ns6:Subgrupo>
  </ns5:FormaOrganizacao>
  <ns5:competenciaInicial>200801</ns5:competenciaInicial>
  <ns5:complexidade>MEDIA</ns5:complexidade>
  <ns5:TipoFinanciamento><ns9:codigo>06</ns9:codigo><ns9:nome>MAC</ns9:nome></ns5:TipoFinanciamento>
  <ns5:valorSH>0</ns5:valorSH><ns5:valorSA>771.60</ns5:valorSA><ns5:valorSP>0</ns5:valorSP>
  <ns5:InstrumentosRegistro>
    <ns10:InstrumentoRegistro><ns10:codigo>01</ns10:codigo><ns10:nome>BPA (Consolidado)</ns10:nome></ns10:InstrumentoRegistro>
    <ns10:InstrumentoRegistro><ns10:codigo>02</ns10:codigo><ns10:nome>BPA (Individualizado)</ns10:nome></ns10:InstrumentoRegistro>
    <ns10:InstrumentoRegistro><ns10:codigo>06</ns10:codigo><ns10:nome>APAC</ns10:nome></ns10:InstrumentoRegistro>
  </ns5:InstrumentosRegistro>
  <ns5:CIDsVinculados>
    <ns11:CIDVinculado><ns11:codigo>H250</ns11:codigo><ns11:nome>Catarata senil incipiente</ns11:nome></ns11:CIDVinculado>
    <ns11:CIDVinculado><ns11:codigo>H251</ns11:codigo><ns11:nome>Catarata senil nuclear</ns11:nome></ns11:CIDVinculado>
  </ns5:CIDsVinculados>
</ns5:Procedimento>
</ns2:responseDetalharProcedimento></S:Body></S:Envelope>`;

const cfg = (v: Partial<Configuracao['v']> = {}) => ({ v }) as Configuracao;
const resposta = (corpo: string, status = 200) => new Response(corpo, { status });

describe('SigtapSoap (cliente do web service oficial, sem rede)', () => {
  let fetchMock: jest.SpyInstance;
  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });
  afterEach(() => fetchMock.mockRestore());

  it('monta o envelope com credenciais públicas por padrão, timeout, e lê o procedimento', async () => {
    fetchMock.mockResolvedValue(resposta(RESPOSTA));
    const p = await new SigtapSoap(cfg()).detalhar('0405050372');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SIGTAP_SOAP_URL);
    expect(init.method).toBe('POST');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(String(init.body)).toContain('<wsse:Username>SIGTAP.PUBLICO</wsse:Username>');
    expect(String(init.body)).toContain('<pro:codigoProcedimento>0405050372</pro:codigoProcedimento>');
    expect(p).toEqual({
      codigo: '0405050372',
      nome: 'FACOEMULSIFICAÇÃO C/ IMPLANTE DE LENTE & DOBRÁVEL',
      grupo: { codigo: '04', nome: 'Procedimentos cirúrgicos' },
      subgrupo: { codigo: '0405', nome: 'Cirurgia do aparelho da visão' },
      forma: expect.objectContaining({ codigo: '040505' }),
      competenciaInicial: '200801',
      complexidade: 'MEDIA',
      financiamento: 'MAC',
      instrumentos: ['BPA', 'APAC'],
      valorSH: 0,
      valorSA: 771.6,
      valorSP: 0,
      valorAmbulatorial: 771.6,
      valorHospitalar: 0,
      valor: 771.6,
      cids: [
        { codigo: 'H250', nome: 'Catarata senil incipiente' },
        { codigo: 'H251', nome: 'Catarata senil nuclear' },
      ],
    });
  });

  it('usa as credenciais configuradas', async () => {
    fetchMock.mockResolvedValue(resposta(RESPOSTA));
    await new SigtapSoap(cfg({ SIGTAP_USUARIO: 'municipio', SIGTAP_SENHA: 's3nha' })).detalhar('0405050372');
    const body = String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body);
    expect(body).toContain('<wsse:Username>municipio</wsse:Username>');
    expect(body).toContain('>s3nha</wsse:Password>');
  });

  it('escapa valores no envelope XML', () => {
    const xml = envelopeSoap('0405050372', 'a<b>&"\'', 'x</wsse:Password><y>');
    expect(xml).toContain('<wsse:Username>a&#60;b&#62;&#38;&#34;&#39;</wsse:Username>');
    expect(xml).not.toContain('<y>');
  });

  it('código que não tem 10 dígitos nem chega a chamar o serviço', async () => {
    expect(await new SigtapSoap(cfg()).detalhar('04050503<x>')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falha de negócio (SIGTAP_043 / inválido) = inexistente', async () => {
    fetchMock.mockResolvedValue(resposta('<a:MSFalha><a:Mensagem><a:codigo>SIGTAP_043</a:codigo><a:descricao>Código</a:descricao></a:Mensagem></a:MSFalha>', 500));
    expect(await new SigtapSoap(cfg()).detalhar('0405050372')).toBeNull();
    fetchMock.mockResolvedValue(resposta('<descricao>Procedimento não encontrado</descricao>', 500));
    expect(await new SigtapSoap(cfg()).detalhar('0405050372')).toBeNull();
  });

  it('resposta sem <Procedimento> = inexistente', async () => {
    fetchMock.mockResolvedValue(resposta('<S:Envelope><S:Body/></S:Envelope>'));
    expect(await new SigtapSoap(cfg()).detalhar('0405050372')).toBeNull();
  });

  it('erro técnico e rede fora: ErroServicoIndisponivel', async () => {
    fetchMock.mockResolvedValue(resposta('<S:Reason><S:Text>Internal error</S:Text></S:Reason>', 500));
    await expect(new SigtapSoap(cfg()).detalhar('0405050372')).rejects.toThrow(new ErroServicoIndisponivel('SIGTAP respondeu erro: Internal error'));
    fetchMock.mockRejectedValue(new Error('The operation was aborted due to timeout'));
    await expect(new SigtapSoap(cfg()).detalhar('0405050372')).rejects.toThrow('SIGTAP fora do ar: The operation was aborted due to timeout');
  });
});
