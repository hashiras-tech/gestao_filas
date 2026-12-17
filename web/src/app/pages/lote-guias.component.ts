import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, from, mergeMap, switchMap, timer } from 'rxjs';
import { Api, RASCUNHO_LABEL, Rascunho, StatusExtrator, erroApi, fmt } from '../core/api';
import { IconComponent } from '../core/icon.component';

interface Envio { nome: string; tamanho: number; estado: 'aguardando' | 'enviando' | 'enviado' | 'erro'; erro?: string }

/** Arquivos enviados ao mesmo tempo (1 por requisição: fica dentro do limite de CPU do Worker no plano free). */
const PARALELO = 3;
const TAM_MAX = 10 * 1024 * 1024;

/**
 * Leitura de guias em lote: envia várias fotos/PDFs, a IA local (extrator na DGX) lê cada uma e o digitador revisa
 * uma a uma. Nada entra na fila de regulação sem a revisão humana.
 */
@Component({
  selector: 'app-lote-guias',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="page">
    <header class="page-head">
      <div><span class="eyebrow">Digitalização</span><h1>Leitura de guias em lote</h1>
        <p>A IA lê cada guia e você confere antes de ela entrar na fila.</p></div>
      <div class="status-ia" role="status" aria-live="polite">
        @if (extrator(); as e) {
          <span class="badge" [class.on]="e.online" [class.off]="!e.online">Leitor de IA {{ e.online ? 'ativo' : 'fora do ar' }}</span>
          <small class="muted">{{ e.pendentes }} na fila · {{ e.lendo }} lendo · {{ e.aRevisar }} para revisar</small>
        }
      </div>
    </header>

    <section class="card" aria-labelledby="t-envio">
      <h2 id="t-envio" class="card-title">Enviar guias</h2>
      <div class="envio">
        <label class="drop" [class.over]="arrastando()" (dragover)="$event.preventDefault(); arrastando.set(true)"
               (dragleave)="arrastando.set(false)" (drop)="soltar($event)">
          <input type="file" multiple accept="image/*,application/pdf" class="sr-only" (change)="escolher($event)" [disabled]="enviando()" />
          <app-icon name="download" [size]="28" />
          <span><b>{{ arquivos.length ? arquivos.length + ' arquivo(s) selecionado(s)' : 'Arraste as guias aqui ou toque para escolher' }}</b>
            <small>Fotos ou PDFs, até 10 MB cada. Uma guia por arquivo.</small></span>
        </label>
        <div class="lado">
          <label class="field">Caixa física / lote <input [(ngModel)]="caixa" maxlength="30" placeholder="CX-012" [disabled]="enviando()" /></label>
          <button type="button" class="btn" (click)="enviar()" [disabled]="!arquivos.length || enviando()">
            {{ enviando() ? 'Enviando ' + enviados() + '/' + envios().length + '…' : 'Enviar ' + arquivos.length + ' guia(s) para leitura' }}</button>
          @if (extrator() && !extrator()!.online) {
            <p class="aviso-off">O leitor de IA está fora do ar: as guias ficam na fila e são lidas quando ele voltar.</p>
          }
        </div>
      </div>
      @if (envios().length) {
        <ul class="envios" aria-label="Arquivos sendo enviados">
          @for (e of envios(); track $index) {
            @if (e.estado !== 'enviado') {
              <li [class.erro]="e.estado === 'erro'">{{ e.nome }} — {{ e.estado === 'erro' ? e.erro : e.estado }}</li>
            }
          }
        </ul>
      }
      @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }
    </section>

    <section class="card" aria-labelledby="t-lista">
      <div class="lista-head">
        <h2 id="t-lista" class="card-title">{{ loteId() ? 'Guias deste lote' : 'Guias aguardando leitura ou revisão' }}</h2>
        <div class="acoes">
          @if (loteId()) { <button type="button" class="btn ghost" (click)="trocarLote(null)">Ver todas as pendentes</button> }
          <button type="button" class="btn" (click)="revisarProxima()" [disabled]="!aRevisar()">
            Revisar próxima ({{ aRevisar() }})</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="grid stack">
          <caption class="sr-only">Guias enviadas para leitura por IA</caption>
          <thead><tr><th scope="col">Arquivo</th><th scope="col">Paciente (lido)</th><th scope="col">Situação</th>
            <th scope="col">Enviada</th><th scope="col">Caixa</th><th scope="col"><span class="sr-only">Ações</span></th></tr></thead>
          <tbody>
            @for (r of itens(); track r.id) {
              <tr>
                <td data-label="Arquivo" class="arq">{{ r.nomeArquivo || '—' }}</td>
                <td data-label="Paciente">{{ r.pacienteNome || '—' }}</td>
                <td data-label="Situação"><span class="badge rs-{{ r.status }}">{{ rl[r.status] }}</span>
                  @if (r.erro && r.status === 'FALHA') { <small class="muted motivo">{{ r.erro }}</small> }</td>
                <td data-label="Enviada">{{ f.dataHora(r.criadoEm) }}<small class="muted"> · {{ r.criadoPor }}</small></td>
                <td data-label="Caixa">{{ r.caixa || '—' }}</td>
                <td class="acoes-linha">
                  @switch (r.status) {
                    @case ('EXTRAIDO') { <a class="btn peq" [routerLink]="['/encaminhamentos/nova']" [queryParams]="q(r)">Revisar</a> }
                    @case ('FALHA') { <a class="btn peq outline" [routerLink]="['/encaminhamentos/nova']" [queryParams]="q(r)">Digitar</a>
                      <button type="button" class="btn ghost peq" (click)="reler(r)">Ler de novo</button> }
                    @case ('CONFIRMADO') { <span class="muted">{{ r.guiaNumero }}</span> }
                  }
                  @if (r.status !== 'CONFIRMADO' && r.status !== 'DESCARTADO') {
                    <button type="button" class="btn ghost peq" (click)="descartar(r)" [attr.aria-label]="'Descartar ' + (r.nomeArquivo || 'guia')">Descartar</button>
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="muted vazio">Nenhuma guia {{ loteId() ? 'neste lote' : 'aguardando leitura ou revisão' }}.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  </div>`,
  styles: [`
  .status-ia { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  .badge.on { background: var(--success-soft); color: var(--success); }
  .badge.off { background: var(--warning-soft); color: var(--warning); }
  .envio { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: var(--s5); margin-top: var(--s3); }
  .drop { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--s3); text-align: center;
    min-height: 160px; padding: var(--s5); border: 2px dashed var(--line-strong); border-radius: var(--r-lg); cursor: pointer;
    background: var(--surface-2); color: var(--accent-ink); }
  .drop span { display: flex; flex-direction: column; gap: 2px; color: var(--ink); }
  .drop small { color: var(--ink-2); }
  .drop:hover, .drop.over { border-color: var(--accent); background: var(--accent-soft); }
  .drop:focus-within { box-shadow: var(--focus); }
  .lado { display: flex; flex-direction: column; gap: var(--s4); justify-content: center; }
  .aviso-off { margin: 0; color: var(--warning); font-weight: 700; font-size: .9rem; }
  .envios { margin: var(--s4) 0 0; padding-left: 1.2em; font-size: .9rem; color: var(--ink-2); }
  .envios li.erro { color: var(--danger); font-weight: 700; }
  .lista-head { display: flex; justify-content: space-between; align-items: center; gap: var(--s3); flex-wrap: wrap; margin-bottom: var(--s3); }
  .acoes, .acoes-linha { display: flex; gap: var(--s2); flex-wrap: wrap; align-items: center; justify-content: flex-end; }
  .arq { overflow-wrap: anywhere; max-width: 260px; }
  .motivo { display: block; margin-top: 2px; max-width: 280px; }
  .vazio { text-align: center; padding: var(--s5); }
  .btn.peq { min-height: 36px; padding: 0 var(--s3); font-size: .85rem; }
  @media (max-width: 860px) { .envio { grid-template-columns: 1fr; } }
  `],
})
export class LoteGuiasComponent {
  private api = inject(Api);
  private router = inject(Router);
  private destroy = inject(DestroyRef);
  f = fmt;
  rl = RASCUNHO_LABEL;
  caixa = '';
  arquivos: File[] = [];
  arrastando = signal(false);
  enviando = signal(false);
  envios = signal<Envio[]>([]);
  enviados = signal(0);
  erro = signal('');
  loteId = signal<string | null>(null);
  itens = signal<Rascunho[]>([]);
  aRevisar = signal(0);
  extrator = signal<StatusExtrator | null>(null);
  private atualizacao?: Subscription;

  constructor() {
    inject(ActivatedRoute).queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => {
      this.loteId.set(q.get('lote'));
      this.acompanhar();
    });
    // Saúde do leitor de IA (batimento do extrator na DGX).
    timer(0, 15000).pipe(switchMap(() => this.api.statusExtrator()), takeUntilDestroyed())
      .subscribe({ next: (e) => this.extrator.set(e), error: () => this.extrator.set(null) });
  }

  q(r: Rascunho) { return { rascunho: r.id, lote: r.loteId ?? undefined }; }

  escolher(ev: Event) { this.adicionar(Array.from((ev.target as HTMLInputElement).files ?? [])); }
  soltar(ev: DragEvent) {
    ev.preventDefault();
    this.arrastando.set(false);
    if (!this.enviando()) this.adicionar(Array.from(ev.dataTransfer?.files ?? []));
  }
  private adicionar(fs: File[]) {
    this.erro.set('');
    const ok = fs.filter((f) => /^(image\/|application\/pdf)/.test(f.type) && f.size <= TAM_MAX);
    if (ok.length < fs.length) this.erro.set(`${fs.length - ok.length} arquivo(s) ignorado(s): só imagem ou PDF até 10 MB.`);
    this.arquivos = ok;
  }

  enviar() {
    if (!this.arquivos.length || this.enviando()) return;
    const lote = crypto.randomUUID();
    const lista = this.arquivos;
    this.envios.set(lista.map((f) => ({ nome: f.name, tamanho: f.size, estado: 'aguardando' })));
    this.enviados.set(0);
    this.enviando.set(true);
    this.erro.set('');
    const marcar = (i: number, e: Partial<Envio>) => this.envios.update((l) => l.map((x, j) => (j === i ? { ...x, ...e } : x)));
    // Mostra o lote já durante o envio para acompanhar a leitura das primeiras guias.
    this.router.navigate([], { queryParams: { lote }, replaceUrl: true });
    from(lista.map((f, i) => ({ f, i }))).pipe(
      mergeMap(({ f, i }) => {
        marcar(i, { estado: 'enviando' });
        return new Promise<void>((ok) => this.api.enviarRascunho(f, { loteId: lote, caixa: this.caixa }).subscribe({
          next: () => { marcar(i, { estado: 'enviado' }); this.enviados.update((n) => n + 1); ok(); },
          error: (e) => { marcar(i, { estado: 'erro', erro: erroApi(e, 'falhou') }); ok(); },
        }));
      }, PARALELO),
      takeUntilDestroyed(this.destroy),
    ).subscribe({
      complete: () => {
        this.enviando.set(false);
        this.arquivos = [];
        const falhas = this.envios().filter((e) => e.estado === 'erro').length;
        if (falhas) this.erro.set(`${falhas} arquivo(s) não foram enviados. Tente de novo só com eles.`);
        this.carregar();
      },
    });
  }

  trocarLote(lote: string | null) { this.router.navigate([], { queryParams: lote ? { lote } : {} }); }

  /** Atualiza a lista a cada 3 s (a leitura acontece na DGX, fora desta tela). */
  private acompanhar() {
    this.atualizacao?.unsubscribe();
    this.atualizacao = timer(0, 3000).pipe(switchMap(() => this.api.rascunhos(this.filtro())), takeUntilDestroyed(this.destroy))
      .subscribe({ next: (l) => this.mostrar(l), error: (e) => this.erro.set(erroApi(e, 'Não foi possível carregar as guias.')) });
  }
  private carregar() { this.api.rascunhos(this.filtro()).subscribe((l) => this.mostrar(l)); }
  private filtro() { const l = this.loteId(); return l ? { loteId: l } : {}; }
  private mostrar(l: Rascunho[]) {
    this.itens.set(l);
    this.aRevisar.set(l.filter((r) => r.status === 'EXTRAIDO' || r.status === 'FALHA').length);
  }

  revisarProxima() {
    const r = this.itens().find((x) => x.status === 'EXTRAIDO') ?? this.itens().find((x) => x.status === 'FALHA');
    if (r) this.router.navigate(['/encaminhamentos/nova'], { queryParams: this.q(r) });
  }

  reler(r: Rascunho) {
    this.api.reprocessarRascunho(r.id).subscribe({ next: () => this.carregar(), error: (e) => this.erro.set(erroApi(e)) });
  }

  descartar(r: Rascunho) {
    if (!confirm(`Descartar "${r.nomeArquivo || 'guia'}"? Ela não entra na fila (o arquivo fica guardado para auditoria).`)) return;
    this.api.descartarRascunho(r.id).subscribe({ next: () => this.carregar(), error: (e) => this.erro.set(erroApi(e)) });
  }
}
