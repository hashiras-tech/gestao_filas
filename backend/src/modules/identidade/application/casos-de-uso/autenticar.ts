import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { EmissorDeToken, ProvedorDeSessao } from '../../../../shared/application/portas/sessao';
import { ErroLimiteDeTentativas, ErroNaoAutenticado } from '../../../../shared/domain/erros';
import { LimitadorDeTentativas } from '../portas/limitador-de-tentativas';
import { HasherDeSenha } from '../portas/hasher-de-senha';
import { RepositorioDeCredenciais } from '../portas/credenciais.repositorio';
import { RepositorioDeSessoes } from '../portas/sessoes.repositorio';
import { agenteDe, expiraEm } from '../../domain/sessao';

export interface EntradaLogin {
  login: string;
  senha: string;
  ip: string | null;
  /** User-Agent do navegador (guardado na sessão, até 300 caracteres). */
  agente?: string | null;
}

/** Falhas toleradas em 15 min por login e por IP (um IP pode ser a rede inteira de uma UBS, por isso é maior). */
const FALHAS_POR_LOGIN = 5;
const FALHAS_POR_IP = 30;

/**
 * Login: confere a senha, registra o acesso, abre a sessão no servidor (8 h no máximo) e devolve o token
 * (`sub` + `sid`) + dados da sessão.
 * Falha sempre com a mesma mensagem (não revela se o login existe) e fica na auditoria.
 */
@Injectable()
export class Autenticar {
  /** Hash de uma senha aleatória: conferir contra ele quando o login não existe iguala o tempo de resposta (sem enumeração). */
  private hashFicticio?: Promise<string>;

  constructor(
    private readonly credenciais: RepositorioDeCredenciais,
    private readonly hasher: HasherDeSenha,
    private readonly tokens: EmissorDeToken,
    private readonly sessoes: ProvedorDeSessao,
    private readonly auditoria: Auditoria,
    private readonly limitador: LimitadorDeTentativas,
    private readonly sessoesNoServidor: RepositorioDeSessoes,
    private readonly relogio: Relogio,
  ) {}

  async executar(e: EntradaLogin) {
    const login = String(e.login ?? '').trim().toLowerCase();
    const chaves = [`login:${login}`, `ip:${e.ip ?? '?'}`];
    // Antes do bcrypt: bloqueado não gasta CPU nem enche a auditoria (só-inserção).
    if (this.limitador.bloqueado(chaves[0], FALHAS_POR_LOGIN) || this.limitador.bloqueado(chaves[1], FALHAS_POR_IP)) {
      throw new ErroLimiteDeTentativas('Muitas tentativas de login. Aguarde 15 minutos e tente de novo.');
    }
    const u = login ? await this.credenciais.porLogin(login) : null;
    this.hashFicticio ??= this.hasher.gerar(randomUUID());
    const confere = await this.hasher.conferir(String(e.senha ?? ''), u?.senhaHash ?? (await this.hashFicticio));
    if (!u || !u.ativo || !confere) {
      chaves.forEach((c) => this.limitador.registrarFalha(c));
      await this.auditoria.registrar({
        ator: { id: 0, nome: login.slice(0, 40), ip: e.ip },
        acao: 'LOGIN_FALHA',
        entidade: 'sessao',
        entidadeId: null,
        resumo: `Tentativa de login falhou (${login.slice(0, 40)})`,
      });
      throw new ErroNaoAutenticado('Credenciais inválidas');
    }
    this.limitador.limpar(chaves[0]);
    await this.credenciais.registrarAcesso(u.id);
    await this.auditoria.registrar({
      ator: { id: u.id, nome: u.nome, ip: e.ip },
      acao: 'LOGIN',
      entidade: 'sessao',
      entidadeId: u.id,
      resumo: 'Entrou no sistema',
    });
    const agora = this.relogio.agora();
    const sessaoId = await this.sessoesNoServidor.abrir({ usuarioId: u.id, agora, expiraEm: expiraEm(agora), ip: e.ip, agente: agenteDe(e.agente) });
    const usuario = await this.sessoes.validar({ usuarioId: u.id, sessaoId }, e.ip);
    return { token: await this.tokens.emitir({ usuarioId: u.id, sessaoId }), user: usuario.sessao() };
  }
}
