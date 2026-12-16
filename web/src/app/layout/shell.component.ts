import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, filter, of, switchMap } from 'rxjs';
import { Api, AuthService, GuiaResumo, PERMS_CONFIG, Permissao, STATUS_LABEL, fmt } from '../core/api';
import { IconComponent } from '../core/icon.component';
import { A11yPrefs } from '../core/prefs';
import { InatividadeService } from '../core/inatividade.service';
import { AvisoInatividadeComponent } from '../ui/aviso-inatividade.component';

interface ItemMenu { nome: string; link: string; icon: string; perms?: Permissao[]; }
/** Seções do menu; `perms` ausente = todos; com `perms` basta uma. Mantenha alinhado aos guards de app.routes.ts. */
const MENU: { secao: string | null; itens: ItemMenu[] }[] = [
  { secao: null, itens: [
    { nome: 'Início', link: '/dashboard', icon: 'home' },
    { nome: 'Regulação', link: '/regulacao', icon: 'clipboard', perms: ['guia.regular'] },
    { nome: 'Fila de Espera', link: '/fila', icon: 'list', perms: ['fila.ver'] },
    { nome: 'Pendências', link: '/pendencias', icon: 'clock', perms: ['fila.ver'] },
    { nome: 'Encaminhamentos', link: '/encaminhamentos', icon: 'send', perms: ['fila.ver'] },
    { nome: 'Gestão Financeira', link: '/financeiro', icon: 'money', perms: ['financeiro.ver'] },
    { nome: 'Relatórios', link: '/relatorios', icon: 'chart', perms: ['fila.ver'] },
    { nome: 'Tabela SIGTAP', link: '/sigtap', icon: 'table', perms: ['sigtap.ver'] },
    { nome: 'Configurações', link: '/configuracoes', icon: 'gear', perms: PERMS_CONFIG },
  ] },
  { secao: 'Acesso', itens: [
    { nome: 'Papéis e permissões', link: '/acesso/papeis', icon: 'shield', perms: ['papel.gerenciar'] },
    { nome: 'Auditoria', link: '/acesso/auditoria', icon: 'history', perms: ['auditoria.ver'] },
  ] },
];

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, FormsModule, AvisoInatividadeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <app-aviso-inatividade />
  <a class="skip-link" href="#conteudo" (click)="pular($event)">Pular para o conteúdo</a>

  <header class="top">
    <button class="icon-btn menu-btn" type="button" (click)="menuAberto.set(true)" aria-label="Abrir menu"
            [attr.aria-expanded]="menuAberto()" aria-controls="menu-principal">
      <app-icon name="list" />
    </button>

    <a routerLink="/dashboard" class="marca" aria-label="Gestão SUS Ribeirão das Neves — início">
      <span class="logo" aria-hidden="true"><i></i><i></i></span>
      <span class="nome"><b>Gestão SUS</b><span>Ribeirão das Neves · Regulação</span></span>
    </a>

    <div class="busca" role="search">
      <label for="busca-global" class="sr-only">Buscar paciente por nome, CPF, Cartão SUS ou número da guia</label>
      <app-icon name="search" [size]="18" aria-hidden="true" />
      <input id="busca-global" type="search" autocomplete="off" placeholder="Buscar paciente, CPF, CNS ou guia"
             role="combobox" aria-autocomplete="list" aria-controls="busca-lista"
             [attr.aria-expanded]="mostrarLista()" [attr.aria-activedescendant]="ativo() >= 0 ? 'busca-op-' + ativo() : null"
             [(ngModel)]="q" (ngModelChange)="q$.next($event)" (keydown)="teclaBusca($event)"
             (focus)="aberto.set(true)" (blur)="fechar()" />
      @if (mostrarLista()) {
        <ul class="drop" id="busca-lista" role="listbox" aria-label="Pacientes encontrados">
          @for (r of resultados(); track r.id; let i = $index) {
            <li role="option" [id]="'busca-op-' + i" [attr.aria-selected]="i === ativo()" [class.on]="i === ativo()" (mousedown)="abrir(r)">
              <b>{{ r.pacienteNome }}</b>
              <span>{{ r.procedimento }} · {{ statusLabel[r.status] }}@if (r.posicao) { · {{ r.posicao }}º de {{ f.int(r.totalFila!) }} }</span>
            </li>
          } @empty { <li class="vazio" role="option" aria-disabled="true">Nenhum paciente encontrado</li> }
        </ul>
      }
      <p class="sr-only" aria-live="polite">{{ aberto() && q.length >= 2 ? resultados().length + ' resultados' : '' }}</p>
    </div>

    <div class="tools">
      <button class="icon-btn" type="button" (click)="prefs.textoGrande.set(!prefs.textoGrande())"
              [attr.aria-pressed]="prefs.textoGrande()" title="Aumentar texto" aria-label="Aumentar texto">
        <span class="aa" aria-hidden="true">A<sup>+</sup></span>
      </button>
      <button class="icon-btn" type="button" (click)="prefs.contraste.set(!prefs.contraste())"
              [attr.aria-pressed]="prefs.contraste()" title="Alto contraste" aria-label="Alto contraste">
        <span class="ct" aria-hidden="true"></span>
      </button>
      @if (podeCriar()) { <a class="btn nova" routerLink="/encaminhamentos/nova"><app-icon name="plus" [size]="18" /><span>Nova guia</span></a> }
    </div>
  </header>

  <div class="layout">
    @if (menuAberto()) { <div class="backdrop" (click)="menuAberto.set(false)" aria-hidden="true"></div> }
    <nav id="menu-principal" class="side" [class.open]="menuAberto()" aria-label="Menu principal">
      <div class="side-in">
      <button class="icon-btn fechar" type="button" (click)="menuAberto.set(false)" aria-label="Fechar menu">✕</button>
      @for (s of menu(); track s.secao) {
        @if (s.secao) { <h2 class="secao" [id]="'menu-' + s.secao">{{ s.secao }}</h2> }
        <ul [attr.aria-labelledby]="s.secao ? 'menu-' + s.secao : null">
          @for (m of s.itens; track m.link) {
            <li><a [routerLink]="m.link" routerLinkActive="ativo" ariaCurrentWhenActive="page" (click)="menuAberto.set(false)">
              <app-icon [name]="m.icon" [size]="20" /><span>{{ m.nome }}</span></a></li>
          }
        </ul>
      }
      <div class="user">
        <span class="avatar" aria-hidden="true">{{ iniciais() }}</span>
        <span class="who"><b>{{ auth.user()?.nome }}</b><small>{{ auth.user()?.papelNome || auth.user()?.papel }}</small></span>
        <button class="icon-btn sair" type="button" (click)="sair()" aria-label="Sair do sistema" title="Sair"><app-icon name="logout" [size]="18" /></button>
      </div>
      </div>
    </nav>
    <main id="conteudo" tabindex="-1" #conteudo><router-outlet /></main>
  </div>
  `,
  styles: [`
  :host { display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; background: var(--bg); }
  .top {
    position: sticky; top: 0; z-index: 40; height: 68px; display: flex; align-items: center; gap: var(--s4);
    padding: 0 var(--s5); background: var(--brand-950); color: #fff;
  }
  /* Assinatura: hairline turquesa como "linha de fila" */
  .top::after {
    content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 2px;
    background: linear-gradient(90deg, transparent, var(--accent) 20%, var(--accent) 60%, transparent);
    opacity: .8;
  }
  .marca { display: flex; align-items: center; gap: var(--s3); color: #fff; text-decoration: none; flex: none; border-radius: var(--r-sm); }
  .logo { position: relative; width: 30px; height: 30px; }
  .logo i { position: absolute; background: var(--accent); border-radius: 2px; }
  .logo i:first-child { left: 10px; top: 0; width: 10px; height: 30px; }
  .logo i:last-child { top: 10px; left: 0; width: 30px; height: 10px; }
  .nome { display: flex; flex-direction: column; line-height: 1.15; }
  .nome b { font-family: var(--font-display); font-size: 1.1rem; font-weight: 600; }
  .nome span { font-size: .78rem; color: #b9c8db; }

  .busca { position: relative; flex: 1; max-width: 560px; margin-left: auto; display: flex; align-items: center; gap: var(--s2);
    background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.18); border-radius: 999px; padding: 0 var(--s4); color: #c9d6e6; }
  .busca:focus-within { background: #fff; color: var(--ink-2); border-color: #fff; box-shadow: 0 0 0 3px var(--accent); }
  .busca input { border: 0; background: transparent; color: inherit; min-height: 42px; padding: 0; box-shadow: none !important; }
  .busca:focus-within input { color: var(--ink); }
  .busca input::placeholder { color: #b9c8db; }
  .busca:focus-within input::placeholder { color: var(--ink-3); }
  .drop { position: absolute; top: calc(100% + 8px); left: 0; right: 0; margin: 0; padding: var(--s2); list-style: none;
    background: var(--surface); color: var(--ink); border: 1px solid var(--line); border-radius: var(--r); box-shadow: 0 20px 40px -12px rgba(8,26,51,.35);
    max-height: 60vh; overflow: auto; }
  .drop li { display: flex; flex-direction: column; gap: 2px; padding: 10px var(--s3); border-radius: var(--r-sm); cursor: pointer; }
  .drop li.on, .drop li:hover { background: var(--accent-soft); }
  .drop li span { font-size: .85rem; color: var(--ink-2); }
  .drop .vazio { color: var(--ink-2); cursor: default; }

  .tools { display: flex; align-items: center; gap: var(--s2); flex: none; }
  .icon-btn { all: unset; box-sizing: border-box; width: 44px; height: 44px; display: grid; place-items: center; border-radius: 12px; cursor: pointer; color: inherit; }
  .icon-btn:hover { background: rgba(255,255,255,.1); }
  .icon-btn:focus-visible { box-shadow: 0 0 0 3px var(--accent); }
  .icon-btn[aria-pressed='true'] { background: var(--accent); color: var(--brand-950); }
  .aa { font-family: var(--font-display); font-weight: 700; font-size: 1.05rem; }
  .aa sup { font-size: .65em; }
  .ct { width: 18px; height: 18px; border-radius: 50%; border: 2px solid currentColor; background: linear-gradient(90deg, currentColor 50%, transparent 50%); }
  .nova { background: var(--accent); border-color: var(--accent); color: var(--brand-950); }
  .nova:hover { background: #3cc0cc; }
  .menu-btn { display: none; }

  /* A coluna escura acompanha a altura da página inteira; só o conteúdo do menu fica fixo (sticky) na tela. */
  .layout { display: flex; align-items: stretch; flex: 1; min-height: calc(100dvh - 68px); }
  .side { width: 248px; flex: none; align-self: stretch; background: var(--brand-900); color: #dfe8f3; }
  .side-in { position: sticky; top: 68px; height: calc(100vh - 68px); height: calc(100dvh - 68px); overflow-y: auto;
    padding: var(--s5) var(--s3); display: flex; flex-direction: column; gap: var(--s4); box-sizing: border-box; }
  .side ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .side a { display: flex; align-items: center; gap: var(--s3); min-height: 46px; padding: 0 var(--s3); border-radius: 12px;
    color: inherit; text-decoration: none; font-weight: 700; position: relative; transition: background .15s var(--ease); }
  .side a:hover { background: rgba(255,255,255,.07); }
  .side a:focus-visible { box-shadow: 0 0 0 3px var(--accent); }
  .side a.ativo { background: rgba(25,167,181,.16); color: #fff; }
  .side a.ativo::before { content: ''; position: absolute; left: -12px; top: 10px; bottom: 10px; width: 4px; border-radius: 0 4px 4px 0; background: var(--accent); }
  .side a.ativo app-icon { color: var(--accent); }
  .secao { margin: var(--s2) var(--s3) calc(-1 * var(--s2)); font-family: var(--font-body); font-size: .72rem; font-weight: 700;
    text-transform: uppercase; letter-spacing: .08em; color: #a9bad0; }
  .user { margin-top: auto; display: flex; align-items: center; gap: var(--s3); padding: var(--s3); border-radius: var(--r); background: rgba(255,255,255,.05); }
  .avatar { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; background: var(--accent); color: var(--brand-950);
    font-family: var(--font-display); font-weight: 700; font-size: .85rem; flex: none; }
  .who { display: flex; flex-direction: column; min-width: 0; flex: 1; }
  .who b { font-size: .88rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .who small { color: #a9bad0; }
  .fechar { display: none; align-self: flex-end; font-size: 1.1rem; }
  main { flex: 1; min-width: 0; padding: var(--s6) clamp(var(--s4), 3vw, var(--s7)) var(--s7); }
  /* Foco programático ao navegar (leitor de tela) sem desenhar contorno em volta da página. */
  main:focus, main:focus-visible { outline: none; box-shadow: none; }
  .backdrop { display: none; }

  @media (max-width: 1024px) {
    .menu-btn, .fechar { display: grid; }
    .side { position: fixed; top: 0; left: 0; bottom: 0; height: 100vh; z-index: 60; width: min(86vw, 300px);
      transform: translateX(-105%); transition: transform .25s var(--ease); box-shadow: 0 0 40px rgba(0,0,0,.4); }
    .side.open { transform: none; }
    .side-in { position: static; height: 100%; }
    .backdrop { display: block; position: fixed; inset: 0; background: rgba(8,26,51,.5); z-index: 55; }
  }
  @media (max-width: 760px) {
    .top { height: auto; flex-wrap: wrap; padding: var(--s2) var(--s3) var(--s3); gap: var(--s2); }
    .nome span { display: none; }
    .busca { order: 3; flex-basis: 100%; max-width: none; margin: 0; }
    .tools { margin-left: auto; }
    .nova span { display: none; }
    .nova { width: 44px; padding: 0; }
    main { padding: var(--s4) var(--s3) var(--s6); }
  }
  `],
})
export class ShellComponent implements OnDestroy {
  private api = inject(Api);
  auth = inject(AuthService);
  prefs = inject(A11yPrefs);
  private inatividade = inject(InatividadeService);
  private router = inject(Router);
  private conteudo = viewChild.required<ElementRef<HTMLElement>>('conteudo');
  f = fmt;
  statusLabel = STATUS_LABEL;
  q = '';
  q$ = new Subject<string>();
  aberto = signal(false);
  menuAberto = signal(false);
  ativo = signal(-1);
  resultados = signal<GuiaResumo[]>([]);
  podeCriar = () => this.auth.pode('guia.cadastrar');
  menu = computed(() => MENU
    .map((s) => ({ secao: s.secao, itens: s.itens.filter((m) => !m.perms || this.auth.podeAlgum(...m.perms)) }))
    .filter((s) => s.itens.length));

  constructor() {
    // Ao abrir o app com token salvo, atualiza papel e permissões no servidor.
    this.auth.atualizar();
    this.inatividade.iniciar();
    this.q$.pipe(debounceTime(250), distinctUntilChanged(),
      switchMap((q) => (q.trim().length >= 2 ? this.api.buscarPacientes(q) : of([]))), takeUntilDestroyed(),
    ).subscribe((r) => { this.resultados.set(r.slice(0, 8)); this.ativo.set(-1); });
    // Ao navegar, leva o foco ao conteúdo (leitores de tela anunciam a nova página).
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => queueMicrotask(() => this.conteudo().nativeElement.focus({ preventScroll: true })));
  }

  mostrarLista() { return this.aberto() && this.q.trim().length >= 2; }
  iniciais() { return (this.auth.user()?.nome ?? '?').split(' ').map((p) => p[0]).slice(0, 2).join(''); }
  fechar() { setTimeout(() => this.aberto.set(false), 150); }
  pular(e: Event) { e.preventDefault(); this.conteudo().nativeElement.focus(); }

  teclaBusca(e: KeyboardEvent) {
    const n = this.resultados().length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); this.aberto.set(true); this.ativo.set((this.ativo() + 1) % n); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); this.ativo.set((this.ativo() - 1 + n) % n); }
    else if (e.key === 'Escape') { this.aberto.set(false); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const r = this.resultados()[this.ativo()];
      r ? this.abrir(r) : this.verTodos();
    }
  }
  abrir(r: GuiaResumo) {
    this.aberto.set(false);
    this.router.navigate(['/pacientes', r.pacienteId], { queryParams: { guia: r.id } });
  }
  verTodos() {
    if (this.q.trim().length < 2) return;
    this.aberto.set(false);
    this.router.navigate(['/busca'], { queryParams: { q: this.q.trim() } });
  }
  @HostListener('document:keydown.escape') esc() { this.menuAberto.set(false); }
  sair() { this.inatividade.sairAgora(); }
  ngOnDestroy() { this.inatividade.parar(); }
}
