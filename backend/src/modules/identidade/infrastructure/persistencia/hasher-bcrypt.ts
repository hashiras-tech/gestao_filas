import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { HasherDeSenha } from '../../application/portas/hasher-de-senha';

/** bcrypt custo 10: compatível com os hashes já gravados pelo pgcrypto (`crypt(..., gen_salt('bf', 10))`, prefixo $2a$). */
@Injectable()
export class HasherBcrypt extends HasherDeSenha {
  gerar(senha: string): Promise<string> {
    return bcrypt.hash(senha, 10);
  }
  conferir(senha: string, hash: string): Promise<boolean> {
    return bcrypt.compare(senha, hash).catch(() => false);
  }
}
