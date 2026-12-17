import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { FotosDaCaptura } from '../../../../shared/application/portas/captura-e-leitura';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroConflito, ErroNaoEncontrado, ErroValidacao } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { inteiro } from '../../../../shared/domain/valores/texto';
import { EntradaFichaDeUsuario, exigirQueNaoSeBloqueie, FichaDeUsuario, loginDeNovoUsuario } from '../../domain/usuario';
import { HasherDeSenha } from '../portas/hasher-de-senha';
import { RepositorioDeSessoes } from '../portas/sessoes.repositorio';
import { RepositorioDeUsuarios, UsuarioListado } from '../portas/usuarios.repositorio';

export interface EntradaSalvarUsuario extends EntradaFichaDeUsuario {
  /** Ausente = criar. */
  id?: number;
  /** Só na criação (o login não muda). */
  login?: unknown;
  papelId?: unknown;
  /** Compatibilidade: código do papel em `perfil` (front antigo) ou `papel`. */
  perfil?: unknown;
  papel?: unknown;
}

/**
 * Cria ou altera usuário. Regras: papel válido (por id ou código); nome obrigatório; papel restrito à unidade exige
 * a unidade; senha mínima na criação (na edição, vazia mantém); login único; ninguém se desativa nem troca o próprio
 * papel. A senha vira hash bcrypt pela porta e nunca é devolvida nem auditada.
 * Senha redefinida ou usuário desativado: as sessões abertas dele caem na hora (motivo REVOGADA) e os QR codes de
 * foto pelo celular deixam de valer — quem estava com o token antigo precisa entrar de novo.
 */
@Injectable()
export class SalvarUsuario {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly usuarios: RepositorioDeUsuarios,
    private readonly hasher: HasherDeSenha,
    private readonly auditoria: Auditoria,
    private readonly sessoes: RepositorioDeSessoes,
    private readonly capturas: FotosDaCaptura,
    private readonly relogio: Relogio,
  ) {}

  async executar(u: UsuarioAutenticado, e: EntradaSalvarUsuario): Promise<UsuarioListado> {
    u.exigir('usuario.gerenciar');
    const id = e.id;
    const papel = await this.usuarios.papelPorIdOuCodigo(inteiro(e.papelId) ?? null, String(e.perfil ?? e.papel ?? '') || null);
    if (!papel) throw new ErroValidacao('Papel inválido');
    const ficha = FichaDeUsuario.criar(e, { restritoAUnidade: papel.restritoAUnidade, criando: !id });
    const login = id ? null : loginDeNovoUsuario(e.login);
    if (ficha.unidadeId && !(await this.usuarios.unidadeExiste(ficha.unidadeId))) throw new ErroValidacao('Unidade não encontrada');
    const senhaHash = ficha.senha ? await this.hasher.gerar(ficha.senha) : null;
    const dados = { nome: ficha.nome, papelId: papel.id, perfil: papel.codigo, unidadeId: ficha.unidadeId, ativo: ficha.ativo };

    return this.uow.executar(async () => {
      let antes: UsuarioListado | undefined;
      let rid: number;
      if (id) {
        const atual = await this.usuarios.travar(id);
        if (!atual) throw new ErroNaoEncontrado('Usuário não encontrado');
        antes = atual;
        exigirQueNaoSeBloqueie({ proprio: id === u.id, ativo: ficha.ativo, papelAtualId: atual.papelId, papelNovoId: papel.id });
        await this.usuarios.atualizar(id, { ...dados, senhaHash });
        if (ficha.senha || (atual.ativo && !ficha.ativo)) {
          await this.sessoes.encerrarDoUsuario(id, 'REVOGADA', this.relogio.agora());
          await this.capturas.encerrarDoUsuario(id);
        }
        rid = id;
      } else {
        const novo = await this.usuarios.inserir({ ...dados, login: login!, senhaHash: senhaHash! });
        if (novo === null) throw new ErroConflito('Login já existe');
        rid = novo;
      }
      const depois = (await this.usuarios.obter(rid))!;
      await this.auditoria.registrar({
        ator: u,
        acao: id ? 'ALTERAR' : 'CRIAR',
        entidade: 'usuario',
        entidadeId: rid,
        resumo: `${id ? 'Alterou' : 'Criou'} usuário ${depois.login}${id && ficha.senha ? ' (senha redefinida)' : ''}`,
        antes,
        depois,
      });
      return depois;
    });
  }
}
