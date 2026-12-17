import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ACAO_AUDITORIA_LABEL, ACOES_AUDITORIA, Api, AuthService, ENTIDADES_AUDITORIA, Page, RegistroAuditoria, Usuario, erroApi, fmt,
} from '../core/api';
import { DataBrDirective } from '../core/data-br.directive';
import { IconComponent } from '../core/icon.component';

const TAMANHO = 50;
const COR_ACAO: Record<string, string> = {
  CRIAR: 'st-ENCERRADO', ALTERAR: 'st-AGUARDANDO_VAGA', EXCLUIR: 'p1', LOGIN: 'p4', LOGIN_FALHA: 'st-AGUARDANDO_ANALISE',
  VISUALIZAR: 'p0', EXPORTAR: 'st-AGENDADO', REGULAR: 'st-AGUARDANDO_VAGA', STATUS: 'st-AGENDADO', SINCRONIZAR: 'p0',
};
const vazios = () => ({ usuarioId: null as number | null, usuarioTexto: '', acao: '', entidade: '', entidadeId: '', de: '', ate: '', q: '' });

@Component({
  selector: 'app-auditoria',
  standalone: true,
  imports: [FormsModule, DataBrDirective, IconComponent],
  template: `
  <div class="page">
    <header class="page-head"><div><span class="eyebrow">Acesso</span><h1>Auditoria</h1>
      <p>Registro permanente (só inclusão) de alterações, acessos, logins, regulações e exportações.</p></div></header>

    <section class="card" aria-labelledby="t-filtros">
      <h2 id="t-filtros" class="card-title"><app-icon name="filter" /> Filtros</h2>
      <form class="form-grid" (ngSubmit)="buscar(1)">
        @if (podeUsuarios) {
          <label class="field">Usuário
            <select name="usuarioId" [(ngModel)]="f.usuarioId"><option [ngValue]="null">Todos</option>
              @for (u of usuarios(); track u.id) { <option [ngValue]="u.id">{{ u.nome }} ({{ u.login }})</option> }</select></label>
        } @else {
          <label class="field">Usuário <input name="usuarioTexto" [(ngModel)]="f.usuarioTexto" placeholder="Nome ou login" /></label>
        }
        <label class="field">Ação
          <select name="acao" [(ngModel)]="f.acao"><option value="">Todas</option>
            @for (a of acoes; track a) { <option [value]="a">{{ acaoLabel[a] }}</option> }</select></label>
        <label class="field">Entidade
          <select name="entidade" [(ngModel)]="f.entidade" (ngModelChange)="f.entidadeId = ''"><option value="">Todas</option>
            @for (e of entidades; track e.v) { <option [value]="e.v">{{ e.nome }}</option> }</select></label>
        <label class="field">De <input dataBr name="de" [(ngModel)]="f.de" /></label>
        <label class="field">Até <input dataBr name="ate" [(ngModel)]="f.ate" [min]="f.de" /></label>
        <label class="field">Texto livre <input type="search" name="q" [(ngModel)]="f.q" placeholder="Resumo, IP…" /></label>
        <div class="bts">
          <button class="btn" type="submit"><app-icon name="search" [size]="18" /> Filtrar</button>
          <button class="btn outline" type="button" (click)="limpar()">Limpar</button>
        </div>
      </form>
      @if (f.entidadeId) {
        <p class="chip">Histórico de <b>{{ nomeEntidade(f.entidade) }} #{{ f.entidadeId }}</b>
          <button class="btn ghost" type="button" (click)="f.entidadeId = ''; buscar(1)" aria-label="Remover filtro do registro">✕ Remover</button></p>
      }
    </section>

    <section class="card" aria-labelledby="t-res">
      <div class="res-head"><h2 id="t-res" class="card-title">Registros</h2>
        <span class="muted" role="status">{{ carregando() ? 'Carregando…' : (page() ? fmtN(page()!.total) + ' registros' : '') }}</span></div>
      @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }
      @if (page(); as p) {
        <div class="table-wrap"><table class="grid stack">
          <caption class="sr-only">Registros de auditoria. Selecione uma linha para ver os detalhes.</caption>
          <thead><tr><th scope="col">Data e hora</th><th scope="col">Usuário</th><th scope="col">Ação</th><th scope="col">Entidade</th>
            <th scope="col">Resumo</th><th scope="col">IP</th><th scope="col"><span class="sr-only">Detalhes</span></th></tr></thead>
          <tbody>
            @for (r of p.items; track r.id) {
              <tr (click)="abrir(r)">
                <td data-label="Data e hora" class="tnum">{{ fm.dataHora(r.em) }}</td>
                <td data-label="Usuário">{{ r.usuarioNome || '—' }}</td>
                <td data-label="Ação"><span [class]="'badge ' + cor(r.acao)">{{ acaoLabel[r.acao] || r.acao }}</span></td>
                <td data-label="Entidade">{{ nomeEntidade(r.entidade) }}@if (r.entidadeId !== null && r.entidadeId !== undefined) { <small class="muted"> #{{ r.entidadeId }}</small> }</td>
                <td data-label="Resumo">{{ r.resumo || '—' }}</td>
                <td data-label="IP" class="tnum">{{ r.ip || '—' }}</td>
                <td><button class="btn ghost" type="button" (click)="$event.stopPropagation(); abrir(r)" aria-haspopup="dialog"
                  [attr.aria-label]="'Detalhes do registro de ' + fm.dataHora(r.em)">Detalhes</button></td>
              </tr>
            } @empty { <tr><td colspan="7" class="muted">Nenhum registro encontrado com esses filtros.</td></tr> }
          </tbody>
        </table></div>
        @if (paginas() > 1) {
          <nav class="pager" aria-label="Paginação">
            <span class="muted">Página {{ p.page }} de {{ paginas() }}</span>
            <button class="btn outline" type="button" [disabled]="p.page <= 1 || carregando()" (click)="buscar(p.page - 1)">Anterior</button>
            <button class="btn outline" type="button" [disabled]="p.page >= paginas() || carregando()" (click)="buscar(p.page + 1)">Próxima</button>
          </nav>
        }
      }
    </section>
  </div>

  <dialog #dlg class="dlg" aria-labelledby="t-det" (click)="fora($event)" (close)="sel.set(null)">
    @if (sel(); as r) {
      <div class="dlg-in">
        <header class="dlg-head"><h2 id="t-det" class="card-title">{{ acaoLabel[r.acao] || r.acao }} · {{ nomeEntidade(r.entidade) }}@if (r.entidadeId !== null) { #{{ r.entidadeId }} }</h2>
          <button class="icon-x" type="button" (click)="dlgEl().close()" aria-label="Fechar">✕</button></header>
        <dl class="meta">
          <div><dt>Data e hora</dt><dd class="tnum">{{ fm.dataHora(r.em) }}</dd></div>
          <div><dt>Usuário</dt><dd>{{ r.usuarioNome || '—' }}</dd></div>
          <div><dt>IP</dt><dd class="tnum">{{ r.ip || '—' }}</dd></div>
          <div class="full"><dt>Resumo</dt><dd>{{ r.resumo || '—' }}</dd></div>
        </dl>
        @if (diff().length) {
          <div class="table-wrap"><table class="grid diff">
            <caption class="sr-only">Comparativo antes e depois, campo a campo. Campos alterados estão destacados.</caption>
            <thead><tr><th scope="col">Campo</th>
              @if (r.antes) { <th scope="col">Antes</th> }
              @if (r.depois) { <th scope="col">Depois</th> }</tr></thead>
            <tbody>
              @for (d of diff(); track d.campo) {
                <tr [class.mudou]="d.mudou">
                  <th scope="row">{{ d.campo }}@if (d.mudou) { <span class="sr-only"> (alterado)</span> }</th>
                  @if (r.antes) { <td class="v antes">{{ d.antes }}</td> }
                  @if (r.depois) { <td class="v">{{ d.depois }}</td> }
                </tr>
              }
            </tbody>
          </table></div>
          @if (r.antes && r.depois) { <p class="muted leg"><span class="sw" aria-hidden="true"></span> {{ qtdMudou() }} campo(s) alterado(s)</p> }
        } @else { <p class="muted">Sem dados de antes e depois para este registro.</p> }
        <div class="acoes">
          @if (r.entidade && r.entidadeId !== null && r.entidadeId !== undefined) {
            <button class="btn" type="button" (click)="historico(r)"><app-icon name="history" [size]="18" /> Ver histórico deste registro</button>
          }
          <button class="btn outline" type="button" (click)="dlgEl().close()">Fechar</button>
        </div>
      </div>
    }
  </dialog>
  `,
  styles: [`
  /* IP (IPv6), ids e valores longos quebram linha em vez de vazar da caixa. */
  dialog dd, dialog td, dialog p, td { overflow-wrap: anywhere; }
  .bts { display: flex; gap: var(--s2); align-items: end; flex-wrap: wrap; }
  .chip { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; margin: var(--s3) 0 0; padding: var(--s2) var(--s3);
    background: var(--accent-soft); border-radius: var(--r-sm); }
  .res-head { display: flex; justify-content: space-between; align-items: center; gap: var(--s3); flex-wrap: wrap; margin-bottom: var(--s3); }
  tbody tr { cursor: pointer; }
  .dlg { border: 0; padding: 0; border-radius: var(--r); width: min(880px, calc(100vw - 32px)); max-height: calc(100dvh - 48px);
    background: var(--surface); color: var(--ink); box-shadow: 0 30px 60px -20px rgba(8,26,51,.5); }
  .dlg::backdrop { background: rgba(8,26,51,.55); }
  .dlg-in { padding: var(--s5); overflow: auto; max-height: calc(100dvh - 48px); box-sizing: border-box; }
  .dlg-head { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--s3); }
  .dlg-head h2 { margin: 0; }
  .icon-x { all: unset; cursor: pointer; width: 40px; height: 40px; display: grid; place-items: center; border-radius: 10px; flex: none; }
  .icon-x:hover { background: var(--brand-50); } .icon-x:focus-visible { box-shadow: var(--focus); }
  .meta { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr)); gap: var(--s3) var(--s4); margin: var(--s4) 0; }
  .meta .full { grid-column: 1 / -1; }
  .meta dt { font-size: .8rem; color: var(--ink-2); font-weight: 700; }
  .meta dd { margin: 2px 0 0; }
  .diff tbody tr { cursor: default; }
  .diff th[scope=row] { text-align: left; font-weight: 700; white-space: nowrap; }
  .diff .v { white-space: pre-wrap; word-break: break-word; font-variant-numeric: tabular-nums; }
  .diff tr.mudou td, .diff tr.mudou th { background: var(--warning-soft); }
  .diff tr.mudou td.antes { text-decoration: line-through; text-decoration-color: var(--danger); }
  .leg { display: flex; align-items: center; gap: var(--s2); font-size: .85rem; }
  .sw { width: 14px; height: 14px; border-radius: 3px; background: var(--warning-soft); border: 1px solid var(--warning); }
  .acoes { display: flex; gap: var(--s2); flex-wrap: wrap; margin-top: var(--s4); }
  `],
})
export class AuditoriaComponent {
  private api = inject(Api);
  private auth = inject(AuthService);
  fm = fmt;
  acoes = ACOES_AUDITORIA;
  acaoLabel = ACAO_AUDITORIA_LABEL;
  entidades = ENTIDADES_AUDITORIA;
  podeUsuarios = this.auth.pode('usuario.gerenciar');
  f = vazios();
  usuarios = signal<Usuario[]>([]);
  page = signal<Page<RegistroAuditoria> | null>(null);
  carregando = signal(false);
  erro = signal('');
  sel = signal<RegistroAuditoria | null>(null);
  paginas = computed(() => { const p = this.page(); return p ? Math.max(1, Math.ceil(p.total / (p.size || TAMANHO))) : 1; });
  private dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  dlgEl = () => this.dlg().nativeElement;

  /** Comparativo campo a campo (união das chaves de antes e depois). */
  diff = computed(() => {
    const r = this.sel();
    if (!r || (!r.antes && !r.depois)) return [];
    const a = r.antes ?? {}, d = r.depois ?? {};
    const chaves = [...new Set([...Object.keys(a), ...Object.keys(d)])];
    return chaves.map((campo) => {
      const va = this.valor(a[campo]), vd = this.valor(d[campo]);
      return { campo, antes: va, depois: vd, mudou: !!r.antes && !!r.depois && va !== vd };
    });
  });
  qtdMudou = computed(() => this.diff().filter((d) => d.mudou).length);

  constructor() {
    if (this.podeUsuarios) this.api.usuarios().subscribe({ next: (u) => this.usuarios.set(u), error: () => { /* filtro fica sem lista */ } });
    this.buscar(1);
  }

  fmtN(n: number) { return fmt.int(n); }
  cor(a: string) { return COR_ACAO[a] ?? 'p0'; }
  nomeEntidade(e: string | null) { return e ? ENTIDADES_AUDITORIA.find((x) => x.v === e)?.nome ?? e : '—'; }
  private valor(v: unknown): string {
    if (v === undefined) return '—';
    if (v === null || v === '') return '(vazio)';
    if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
    if (typeof v === 'object') return JSON.stringify(v, null, 1);
    return String(v);
  }

  buscar(page: number) {
    const f = this.f;
    // Sem acesso à lista de usuários, o nome digitado entra na busca textual (q).
    const q = [this.podeUsuarios ? '' : f.usuarioTexto.trim(), f.q.trim()].filter(Boolean).join(' ');
    this.carregando.set(true);
    this.erro.set('');
    this.api.auditoria({
      usuarioId: this.podeUsuarios ? f.usuarioId : null, acao: f.acao, entidade: f.entidade, entidadeId: f.entidadeId,
      de: f.de, ate: f.ate, q, page, size: TAMANHO,
    }).subscribe({
      next: (p) => { this.page.set(p); this.carregando.set(false); },
      error: (e) => { this.erro.set(erroApi(e)); this.carregando.set(false); },
    });
  }
  limpar() { this.f = vazios(); this.buscar(1); }
  abrir(r: RegistroAuditoria) { this.sel.set(r); this.dlgEl().showModal(); }
  historico(r: RegistroAuditoria) {
    this.f = { ...vazios(), entidade: r.entidade ?? '', entidadeId: String(r.entidadeId) };
    this.dlgEl().close();
    this.buscar(1);
  }
  /** Clique no fundo. Retorna void (um `false` faria o Angular cancelar o clique). */
  fora(e: MouseEvent): void { if (e.target === this.dlgEl()) this.dlgEl().close(); }
}
