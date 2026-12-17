import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { map, tap } from 'rxjs';
import {
  Api, AuthService, Especialidade, Meta, Papel, Parametros, Permissao, Prestador, Regiao, TIPOS_UNIDADE, Unidade, Usuario, UsuarioBody,
  erroApi, fmt,
} from '../core/api';
import { ColunaCrud, CrudListaComponent } from '../ui/crud-lista.component';
import { CampoForm, FormDialogComponent, Valores, mascaraCnpj } from '../ui/form-dialog.component';

type Aba = 'unidades' | 'regioes' | 'prestadores' | 'especialidades' | 'usuarios' | 'parametros';
const ABAS: { id: Aba; nome: string; perm: Permissao }[] = [
  { id: 'unidades', nome: 'Unidades', perm: 'cadastro.gerenciar' },
  { id: 'regioes', nome: 'Regiões sanitárias', perm: 'cadastro.gerenciar' },
  { id: 'prestadores', nome: 'Prestadores', perm: 'cadastro.gerenciar' },
  { id: 'especialidades', nome: 'Especialidades', perm: 'cadastro.gerenciar' },
  { id: 'usuarios', nome: 'Usuários', perm: 'usuario.gerenciar' },
  { id: 'parametros', nome: 'Parâmetros', perm: 'parametro.gerenciar' },
];

@Component({
  selector: 'app-configuracoes',
  standalone: true,
  imports: [CrudListaComponent, FormDialogComponent],
  template: `
  <div class="page">
  <header class="page-head"><div><span class="eyebrow">Sistema</span><h1>Configurações</h1>
    <p>{{ auth.user()?.nome }} — papel {{ auth.user()?.papelNome || auth.user()?.papel }}</p></div></header>

  <div class="tabs" role="tablist" aria-label="Seções de configuração">
    @for (a of abas(); track a.id) {
      <button type="button" role="tab" [id]="'tab-' + a.id" [attr.aria-selected]="aba() === a.id" [attr.aria-controls]="'painel-' + a.id"
              [attr.tabindex]="aba() === a.id ? 0 : -1" (click)="trocar(a.id)" (keydown)="teclaAba($event)">{{ a.nome }}</button>
    }
  </div>

  <section class="card" role="tabpanel" [id]="'painel-' + aba()" [attr.aria-labelledby]="'tab-' + aba()">
    @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }

    @switch (aba()) {
      @case ('unidades') {
        <app-crud-lista titulo="Unidades de saúde" entidade="unidade" genero="a" [colunas]="colUn" [linhas]="meta()?.unidades ?? []" [carregando]="!meta()"
          [podeCriar]="true" [podeEditar]="true" [podeExcluir]="true" [excluir]="exUn"
          (novo)="fdUn.abrir()" (editar)="fdUn.abrir($any($event))" (excluido)="load()" />
        <app-form-dialog #fdUn entidade="unidade" genero="a" [campos]="campUn" [salvar]="salvarUn" (salvo)="load()" />
      }
      @case ('regioes') {
        <app-crud-lista titulo="Regiões sanitárias" entidade="região" genero="a" [colunas]="colRg" [linhas]="meta()?.regioes ?? []" [carregando]="!meta()"
          [podeCriar]="true" [podeEditar]="true" [podeExcluir]="true" [excluir]="exRg"
          (novo)="fdRg.abrir()" (editar)="fdRg.abrir($any($event))" (excluido)="load()" />
        <app-form-dialog #fdRg entidade="região" genero="a" [campos]="campRg" [salvar]="salvarRg" [colunas]="1" (salvo)="load()" />
      }
      @case ('prestadores') {
        <app-crud-lista titulo="Prestadores" entidade="prestador" [colunas]="colPr" [linhas]="meta()?.prestadores ?? []" [carregando]="!meta()"
          [podeCriar]="true" [podeEditar]="true" [podeExcluir]="true" [excluir]="exPr"
          (novo)="fdPr.abrir()" (editar)="fdPr.abrir($any($event))" (excluido)="load()" />
        <app-form-dialog #fdPr entidade="prestador" [campos]="campPr" [salvar]="salvarPr" (salvo)="load()" />
      }
      @case ('especialidades') {
        <app-crud-lista titulo="Especialidades" entidade="especialidade" genero="a" [colunas]="colEsp" [linhas]="meta()?.especialidades ?? []" [carregando]="!meta()"
          [podeCriar]="true" [podeEditar]="true" [podeExcluir]="true" [excluir]="exEsp"
          (novo)="fdEsp.abrir()" (editar)="fdEsp.abrir($any($event))" (excluido)="load()" />
        <app-form-dialog #fdEsp entidade="especialidade" genero="a" [campos]="campEsp" [salvar]="salvarEsp" [colunas]="1" (salvo)="load()" />
      }
      @case ('usuarios') {
        <app-crud-lista titulo="Usuários" entidade="usuário" [colunas]="colUs" [linhas]="usuarios()" [carregando]="carregandoUs()"
          [podeCriar]="true" [podeEditar]="true" [podeExcluir]="false"
          (novo)="fdUs.abrir()" (editar)="fdUs.abrir($any($event))" />
        <app-form-dialog #fdUs entidade="usuário" [campos]="campUs" [salvar]="salvarUs" (salvo)="carregarUsuarios()" />
      }
      @case ('parametros') {
        <h2 class="card-title">Parâmetros do sistema</h2>
        <p class="card-sub">Prazos dos alertas do painel, data de corte do acervo em papel, sessão e imagens.</p>
        @if (!par()) { <p class="muted" role="status">Carregando…</p> }
        <app-form-dialog #fdPar modo="inline" entidade="parâmetros" [campos]="campPar" [salvar]="salvarPar" rotuloSalvar="Salvar parâmetros" />
      }
    }
  </section>
  </div>`,
  styles: [`.tabs { margin-bottom: calc(-1 * var(--s3)); }`],
})
export class ConfiguracoesComponent {
  private api = inject(Api);
  auth = inject(AuthService);
  f = fmt;
  meta = signal<Meta | null>(null);
  usuarios = signal<Usuario[]>([]);
  carregandoUs = signal(false);
  papeis = signal<Papel[]>([]);
  par = signal<Parametros | null>(null);
  erro = signal('');
  abas = computed(() => ABAS.filter((a) => this.auth.pode(a.perm)));
  aba = signal<Aba>('unidades');
  private fdPar = viewChild<FormDialogComponent>('fdPar');

  constructor() {
    this.load();
    const primeira = this.abas()[0];
    if (primeira) this.trocar(primeira.id);
  }
  load() { this.api.meta().subscribe({ next: (m) => this.meta.set(m), error: (e) => this.erro.set(erroApi(e)) }); }

  trocar(a: Aba) {
    this.aba.set(a);
    this.erro.set('');
    if (a === 'usuarios' && !this.usuarios().length) this.carregarUsuarios();
    if (a === 'parametros') {
      this.api.parametros().subscribe({
        next: (p) => { this.par.set(p); setTimeout(() => this.fdPar()?.abrir({ sessao_inatividade_min: '15', captura_validade_min: '15', anexo_max_mb: '15', ...p })); },
        error: (e) => this.erro.set(erroApi(e)),
      });
    }
  }
  teclaAba(e: KeyboardEvent) {
    const l = this.abas();
    const i = l.findIndex((a) => a.id === this.aba());
    const n = e.key === 'ArrowRight' ? (i + 1) % l.length : e.key === 'ArrowLeft' ? (i - 1 + l.length) % l.length : -1;
    if (n < 0) return;
    e.preventDefault();
    this.trocar(l[n].id);
    queueMicrotask(() => document.getElementById('tab-' + l[n].id)?.focus());
  }

  regiao = (id: number | null) => this.meta()?.regioes.find((r) => r.id === id)?.nome ?? null;
  unidade = (id: number | null) => this.meta()?.unidades.find((u) => u.id === id)?.nome ?? null;
  private opUnidades = () => (this.meta()?.unidades ?? []).map((u) => ({ valor: u.id, rotulo: u.nome }));

  // ---- Unidades ----
  colUn: ColunaCrud<Unidade>[] = [
    { rotulo: 'Unidade', valor: (u) => u.nome },
    { rotulo: 'Tipo', valor: (u) => u.tipo },
    { rotulo: 'Região', valor: (u) => this.regiao(u.regiaoId) },
  ];
  campUn: CampoForm[] = [
    { nome: 'nome', rotulo: 'Nome da unidade', tipo: 'text', obrigatorio: true, maxLength: 120, placeholder: 'ex.: UBS Nova', larguraTotal: true },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', obrigatorio: true, opcoes: TIPOS_UNIDADE.map((t) => ({ valor: t, rotulo: t })) },
    { nome: 'regiaoId', rotulo: 'Região sanitária', tipo: 'select', opcaoVazia: 'Sem região',
      opcoes: () => this.api.meta().pipe(map((m) => m.regioes.map((r) => ({ valor: r.id, rotulo: r.nome })))) },
  ];
  salvarUn = (v: Valores, o: Valores | null) => {
    const body = { nome: v['nome'], tipo: v['tipo'], regiaoId: v['regiaoId'] ?? null };
    return o ? this.api.atualizarUnidade(o['id'], body) : this.api.criarUnidade(body);
  };
  exUn = (u: Unidade) => this.api.excluirCadastro('unidades', u.id);

  // ---- Regiões ----
  colRg: ColunaCrud<Regiao>[] = [
    { rotulo: 'Região', valor: (r) => r.nome },
    { rotulo: 'Unidades', valor: (r) => this.meta()?.unidades.filter((u) => u.regiaoId === r.id).length ?? 0, num: true },
  ];
  campRg: CampoForm[] = [{ nome: 'nome', rotulo: 'Nome da região', tipo: 'text', obrigatorio: true, maxLength: 120, placeholder: 'ex.: Região Norte' }];
  salvarRg = (v: Valores, o: Valores | null) => (o ? this.api.atualizarRegiao(o['id'], { nome: v['nome'] }) : this.api.criarRegiao({ nome: v['nome'] }));
  exRg = (r: Regiao) => this.api.excluirCadastro('regioes', r.id);

  // ---- Prestadores ----
  colPr: ColunaCrud<Prestador>[] = [
    { rotulo: 'Prestador', valor: (p) => p.nome },
    { rotulo: 'Razão social', valor: (p) => p.razaoSocial },
    { rotulo: 'CNPJ', valor: (p) => (p.cnpj ? mascaraCnpj(p.cnpj) : null) },
    { rotulo: 'Serviços', valor: (p) => p.servicos },
  ];
  campPr: CampoForm[] = [
    { nome: 'nome', rotulo: 'Nome fantasia', tipo: 'text', obrigatorio: true, maxLength: 120 },
    { nome: 'razaoSocial', rotulo: 'Razão social', tipo: 'text', maxLength: 160 },
    { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj', dica: '14 dígitos; os verificadores são conferidos.' },
    { nome: 'servicos', rotulo: 'Serviços prestados', tipo: 'textarea', maxLength: 500, placeholder: 'ex.: cirurgia de catarata, ressonância' },
  ];
  salvarPr = (v: Valores, o: Valores | null) => {
    const body = { nome: v['nome'], razaoSocial: v['razaoSocial'] || null, cnpj: v['cnpj'] || null, servicos: v['servicos'] || null };
    return o ? this.api.atualizarPrestador(o['id'], body) : this.api.criarPrestador(body);
  };
  exPr = (p: Prestador) => this.api.excluirCadastro('prestadores', p.id);

  // ---- Especialidades ----
  colEsp: ColunaCrud<Especialidade>[] = [
    { rotulo: 'Especialidade', valor: (e) => e.nome },
    { rotulo: 'Procedimentos', valor: (e) => this.meta()?.procedimentos.filter((p) => p.especialidadeId === e.id).length ?? 0, num: true },
  ];
  campEsp: CampoForm[] = [{ nome: 'nome', rotulo: 'Nome da especialidade', tipo: 'text', obrigatorio: true, maxLength: 120 }];
  salvarEsp = (v: Valores, o: Valores | null) =>
    (o ? this.api.atualizarEspecialidade(o['id'], { nome: v['nome'] }) : this.api.criarEspecialidade({ nome: v['nome'] }));
  exEsp = (e: Especialidade) => this.api.excluirCadastro('especialidades', e.id);

  // ---- Usuários ----
  carregarUsuarios() {
    this.carregandoUs.set(true);
    this.api.usuarios().subscribe({
      next: (u) => { this.usuarios.set(u); this.carregandoUs.set(false); },
      error: (e) => { this.erro.set(erroApi(e)); this.carregandoUs.set(false); },
    });
    if (!this.papeis().length) this.api.papeis().subscribe({ next: (p) => this.papeis.set(p), error: () => { /* lista segue sem nome do papel */ } });
  }
  private escopoUnidade = (papelId: unknown) => !!this.papeis().find((p) => p.id === papelId)?.permissoes.includes('escopo.unidade');
  colUs: ColunaCrud<Usuario>[] = [
    { rotulo: 'Nome', valor: (u) => u.nome },
    { rotulo: 'Login', valor: (u) => u.login },
    { rotulo: 'Papel', valor: (u) => u.papelNome || this.papeis().find((p) => p.id === u.papelId)?.nome || u.papel },
    { rotulo: 'Unidade', valor: (u) => this.unidade(u.unidadeId) },
    { rotulo: 'Situação', valor: (u) => (u.ativo ? 'Ativo' : 'Inativo'), badge: (u) => (u.ativo ? 'st-ENCERRADO' : 'st-INDEFERIDO') },
    { rotulo: 'Último acesso', valor: (u) => (u.ultimoAcesso ? fmt.dataHora(u.ultimoAcesso) : 'Nunca') },
  ];
  campUs: CampoForm[] = [
    { nome: 'login', rotulo: 'Login', tipo: 'text', obrigatorio: true, pattern: /^[a-z0-9._-]{3,40}$/, autocomplete: 'off',
      mensagemPattern: 'Use de 3 a 40 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado.',
      dica: 'Não pode ser alterado depois.', visivelQuando: (_v, editando) => !editando },
    { nome: 'nome', rotulo: 'Nome completo', tipo: 'text', obrigatorio: true, maxLength: 120 },
    { nome: 'papelId', rotulo: 'Papel', tipo: 'select', obrigatorio: true,
      opcoes: () => this.api.papeis().pipe(tap((l) => this.papeis.set(l)), map((l) => l.map((p) => ({ valor: p.id, rotulo: p.nome })))) },
    { nome: 'unidadeId', rotulo: 'Unidade', tipo: 'select', dica: 'O papel escolhido restringe o acesso a esta unidade.',
      opcoes: () => this.api.meta().pipe(map((m) => m.unidades.map((u) => ({ valor: u.id, rotulo: u.nome })))),
      visivelQuando: (v) => this.escopoUnidade(v['papelId']), obrigatorioQuando: (v) => this.escopoUnidade(v['papelId']) },
    { nome: 'senha', rotulo: 'Senha', tipo: 'password', minLength: 8, dica: 'Mínimo de 8 caracteres.',
      dicaEdicao: 'Deixe em branco para manter a senha atual. Mínimo de 8 caracteres.', obrigatorioQuando: (_v, editando) => !editando },
    { nome: 'ativo', rotulo: 'Usuário ativo', tipo: 'switch', dica: 'Inativo não consegue entrar no sistema.' },
  ];
  salvarUs = (v: Valores, o: Valores | null) => {
    const body: UsuarioBody = {
      nome: v['nome'], papelId: v['papelId'], ativo: !!v['ativo'],
      unidadeId: this.escopoUnidade(v['papelId']) ? v['unidadeId'] : null,
    };
    if (v['senha']) body.senha = v['senha'];
    if (o) return this.api.atualizarUsuario(o['id'], body);
    return this.api.criarUsuario({ ...body, login: v['login'] });
  };

  // ---- Parâmetros ----
  campPar: CampoForm[] = [
    { nome: 'alerta_analise_dias', rotulo: 'Alerta de análise parada (dias)', tipo: 'number', obrigatorio: true, min: 1, max: 365 },
    { nome: 'alerta_pendencia_dias', rotulo: 'Alerta de pendência parada (dias)', tipo: 'number', obrigatorio: true, min: 1, max: 365 },
    { nome: 'alerta_regulador_dias', rotulo: 'Alerta de regulador sem acesso (dias)', tipo: 'number', obrigatorio: true, min: 1, max: 365 },
    { nome: 'corte_acervo', rotulo: 'Data de corte do acervo', tipo: 'date', obrigatorio: true,
      dica: 'Guias com entrada antes desta data são tratadas como acervo em papel.' },
    { nome: 'sessao_inatividade_min', rotulo: 'Encerrar sessão após N minutos sem uso', tipo: 'number', obrigatorio: true, min: 5, max: 240,
      dica: 'De 5 a 240 minutos. Vale a partir do próximo login.' },
    { nome: 'captura_validade_min', rotulo: 'Validade do QR code de foto (min)', tipo: 'number', obrigatorio: true, min: 5, max: 60,
      dica: 'De 5 a 60 minutos.' },
    { nome: 'anexo_max_mb', rotulo: 'Tamanho máximo por imagem (MB)', tipo: 'number', obrigatorio: true, min: 1, max: 25,
      dica: 'De 1 a 25 MB.' },
  ];
  salvarPar = (v: Valores) => {
    const body: Parametros = {
      alerta_analise_dias: String(v['alerta_analise_dias']), alerta_pendencia_dias: String(v['alerta_pendencia_dias']),
      alerta_regulador_dias: String(v['alerta_regulador_dias']), corte_acervo: v['corte_acervo'],
      sessao_inatividade_min: String(v['sessao_inatividade_min']), captura_validade_min: String(v['captura_validade_min']),
      anexo_max_mb: String(v['anexo_max_mb']),
    };
    return this.api.salvarParametros(body).pipe(tap((p) => this.par.set(p)));
  };
}
