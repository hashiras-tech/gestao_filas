import { Captura } from '../../domain/captura';

export interface CapturaAberta {
  id: string;
  expiraEm: Date;
  maxArquivos: number;
}

/** Captura vista pelo dono (computador). */
export interface CapturaDoUsuario {
  id: string;
  guiaId: string | null;
  expiraEm: Date;
  encerradaEm: Date | null;
  maxArquivos: number;
}

export interface ArquivoDaCaptura {
  anexoId: string;
  mime: string;
  tamanho: number | null;
  nome: string | null;
  criadoEm: Date | null;
}

export interface FotoParaGuia {
  guiaId: string;
  anexoId: string;
  usuario: string;
}

/** Persistência das capturas e das fotos que chegam por elas. */
export abstract class RepositorioDeCapturas {
  abstract guiaExiste(guiaId: string): Promise<boolean>;
  /** Encerra as capturas abertas do usuário (uma aberta por usuário; logout derruba os QR codes). */
  abstract encerrarAbertasDoUsuario(usuarioId: number, agora: Date): Promise<void>;
  abstract inserir(c: { tokenHash: string; usuarioId: number; guiaId: string | null; expiraEm: Date }): Promise<CapturaAberta>;
  /** null se não existir ou for de outro usuário. */
  abstract doUsuario(id: string, usuarioId: number): Promise<CapturaDoUsuario | null>;
  abstract arquivos(capturaId: string): Promise<ArquivoDaCaptura[]>;
  /** Devolve true se encerrou (estava aberta e é do usuário). */
  abstract encerrar(id: string, usuarioId: number, agora: Date): Promise<boolean>;
  /** Pelo hash do token. `travar`: FOR UPDATE na linha da captura (serializa envios simultâneos). */
  abstract porTokenHash(hash: string, travar: boolean): Promise<Captura | null>;
  abstract contarArquivos(capturaId: string): Promise<number>;
  /** Guarda o IP do celular (o primeiro que enviou). */
  abstract registrarIpCelular(capturaId: string, ip: string | null): Promise<void>;
  /** Foto que chegou para uma guia existente vira imagem da guia (origem CELULAR). */
  abstract anexarFotoAGuia(f: FotoParaGuia): Promise<void>;
  /** Trava a captura do usuário que ainda não tem guia. false se não existir, for de outro ou já tiver guia. */
  abstract travarSemGuiaDoUsuario(capturaId: string, usuarioId: number): Promise<boolean>;
  /** Liga à guia as fotos da captura ainda sem guia e devolve quantas entraram. */
  abstract vincularFotos(capturaId: string, guiaId: string, usuario: string): Promise<number>;
  /** Marca a guia na captura e encerra (se ainda aberta). */
  abstract marcarGuiaEEncerrar(capturaId: string, guiaId: string, agora: Date): Promise<void>;
}

/** Token do QR: 32 bytes aleatórios em base64url; só o hash SHA-256 é gravado (adaptador com crypto do Node). */
export abstract class GeradorDeTokenDeCaptura {
  abstract novo(): { token: string; hash: string };
  abstract hash(token: string): string;
}
