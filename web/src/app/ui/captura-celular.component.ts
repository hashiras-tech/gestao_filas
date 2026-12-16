import {
  ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, computed, inject, signal, viewChild,
} from '@angular/core';
import { toDataURL } from 'qrcode';
import { Api, ArquivoCaptura, CapturaNova, SugestaoIa, erroApi, mb } from '../core/api';
import { IconComponent } from '../core/icon.component';

export interface CapturaConcluida { capturaId: string; arquivos: ArquivoCaptura[]; }
export interface LeituraConcluida { anexoId: number | string; leituraId: number | string; sugestao: SugestaoIa; }

/** Botão "Tirar foto pelo celular": abre um QR code; o celular envia as fotos e elas aparecem aqui (consulta a cada 2 s). */
@Component({
  selector: 'app-captura-celular',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <button type="button" class="btn outline" (click)="abrir()" [disabled]="abrindo()">
    <app-icon name="phone" [size]="18" /> {{ abrindo() ? 'Gerando QR…' : 'Tirar foto pelo celular' }}
  </button>
  @if (erro() && !aberto()) { <p class="erro" role="alert">{{ erro() }}</p> }

  <dialog #dlg class="cc-dlg" aria-labelledby="cc-t" (cancel)="cancelar($event)" (click)="fora($event)" (close)="aoFechar()">
    <div class="cc-corpo">
      <header class="cc-head">
        <h2 id="cc-t">Tirar foto pelo celular</h2>
        <button type="button" class="cc-x" (click)="fechar()" aria-label="Fechar">✕</button>
      </header>

      @if (cap(); as c) {
        <div class="cc-grid">
          <div class="cc-qr">
            @if (expirada()) {
              <div class="cc-exp" role="status"><b>QR code expirado.</b><span>Gere um novo para continuar enviando.</span></div>
            } @else if (qr()) {
              <img [src]="qr()" width="240" height="240" alt="QR code para abrir a página de envio de fotos no celular" />
            }
            <p class="cc-instr">Aponte a câmera do celular para o QR code</p>
            <p class="muted tnum" aria-live="off">
              @if (!expirada()) { Expira em <b>{{ restante() }}</b> } @else { Expirado }
              · até {{ c.maxArquivos }} arquivos
            </p>
            <div class="cc-link">
              <input readonly [value]="url()" aria-label="Link da página de envio" (focus)="selecionar($event)" />
              <button type="button" class="btn ghost" (click)="copiar()"><app-icon name="copy" [size]="16" /> {{ copiado() ? 'Copiado' : 'Copiar' }}</button>
            </div>
          </div>

          <div class="cc-lista">
            <h3>Fotos recebidas ({{ arquivos().length }})</h3>
            <p class="sr-only" aria-live="polite">{{ anuncio() }}</p>
            <ul role="list">
              @for (a of arquivos(); track a.anexoId) {
                <li>
                  @if (ehImg(a.mime)) { <img [src]="a.url" alt="" loading="lazy" /> } @else { <span class="cc-pdf" aria-hidden="true">PDF</span> }
                  <span class="cc-info"><b>{{ a.nome || 'Arquivo' }}</b><small class="tnum">{{ mb(a.tamanho) }}</small></span>
                  @if (a.leituraIa; as l) {
                    @switch (l.status) {
                      @case ('CONCLUIDA') { <span class="cc-ia ok">Lida pela IA ✓</span> }
                      @case ('ERRO') {
                        <span class="cc-ia err">Não foi possível ler @if (l.erro) { <small>{{ l.erro }}</small> }</span>
                        <button type="button" class="btn ghost cc-reler" (click)="lerDeNovo(a)" [disabled]="relendo().has(a.anexoId)">Ler de novo</button>
                      }
                      @default { <span class="cc-ia"><span class="cc-spin" aria-hidden="true"></span>Lendo com IA…</span> }
                    }
                  }
                </li>
              } @empty {
                <li class="muted cc-vazio">Aguardando fotos do celular…</li>
              }
            </ul>
          </div>
        </div>
      }
      @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }

      <footer class="cc-acoes">
        @if (expirada()) { <button type="button" class="btn outline" (click)="novo()" [disabled]="abrindo()">Gerar novo QR</button> }
        <button type="button" class="btn outline" (click)="fechar()">Cancelar</button>
        <button type="button" class="btn" (click)="concluir()" [disabled]="!arquivos().length">Concluir</button>
      </footer>
    </div>
  </dialog>`,
  styles: [`
  :host { display: contents; }
  .btn app-icon { margin-right: 4px; }
  .cc-dlg { border: 0; border-radius: var(--r-lg); padding: 0; width: min(96vw, 820px); background: var(--surface); color: var(--ink); box-shadow: var(--shadow); }
  .cc-dlg::backdrop { background: rgba(4, 20, 30, .55); }
  .cc-corpo { padding: var(--s5); display: flex; flex-direction: column; gap: var(--s4); }
  .cc-head { display: flex; justify-content: space-between; align-items: center; }
  .cc-head h2 { margin: 0; font-size: 1.3rem; }
  .cc-x { border: 0; background: transparent; font-size: 1.2rem; cursor: pointer; color: var(--ink-2); min-width: 44px; min-height: 44px; border-radius: var(--r-sm); }
  .cc-x:focus-visible { box-shadow: var(--focus); }
  .cc-grid { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: var(--s5); }
  .cc-qr { display: flex; flex-direction: column; align-items: center; gap: var(--s2); text-align: center; }
  .cc-qr img { width: 240px; height: 240px; background: #fff; padding: 8px; border-radius: var(--r); border: 1px solid var(--line); }
  .cc-exp { width: 240px; height: 240px; display: flex; flex-direction: column; justify-content: center; gap: var(--s2); padding: var(--s4);
    border: 2px dashed var(--line-strong); border-radius: var(--r); color: var(--warning); }
  .cc-instr { margin: 0; font-weight: 700; }
  .cc-qr p { margin: 0; }
  .cc-link { display: flex; gap: var(--s2); width: 100%; }
  .cc-link input { flex: 1; min-width: 0; font-size: .8rem; }
  .cc-lista h3 { margin: 0 0 var(--s3); font-size: 1rem; }
  .cc-lista ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: var(--s3); max-height: 360px; overflow: auto; }
  .cc-lista li { display: flex; flex-direction: column; gap: 4px; border: 1px solid var(--line); border-radius: var(--r-sm); padding: var(--s2); }
  .cc-lista li.cc-vazio { grid-column: 1 / -1; border-style: dashed; padding: var(--s5); text-align: center; }
  .cc-lista img { width: 100%; height: 110px; object-fit: cover; border-radius: 4px; background: var(--surface-2); }
  .cc-pdf { height: 110px; display: grid; place-items: center; font-weight: 700; background: var(--brand-800); color: #fff; border-radius: 4px; }
  .cc-info { display: flex; flex-direction: column; font-size: .8rem; overflow-wrap: anywhere; }
  .cc-info small { color: var(--ink-2); }
  .cc-ia { display: flex; flex-direction: column; gap: 2px; font-size: .78rem; font-weight: 700; color: var(--accent-ink); }
  .cc-ia:not(.ok):not(.err) { flex-direction: row; align-items: center; gap: 6px; }
  .cc-ia.ok { color: var(--success); }
  .cc-ia.err { color: var(--danger, #b42318); }
  .cc-ia small { font-weight: 400; color: var(--ink-2); overflow-wrap: anywhere; }
  .cc-reler { min-height: 36px; padding: 4px 8px; font-size: .8rem; }
  .cc-spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid currentColor; border-top-color: transparent; animation: cc-gira .8s linear infinite; flex: none; }
  @keyframes cc-gira { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .cc-spin { animation-duration: 2.4s; } }
  .cc-acoes { display: flex; justify-content: flex-end; gap: var(--s3); flex-wrap: wrap; }
  @media (max-width: 720px) { .cc-grid { grid-template-columns: 1fr; } }
  `],
})
export class CapturaCelularComponent implements OnDestroy {
  private api = inject(Api);
  @Input() guiaId?: string | null;
  @Output() concluido = new EventEmitter<CapturaConcluida>();
  /** Emitido uma vez por extração, assim que a leitura da IA de uma foto fica CONCLUIDA (inclusive com o diálogo já fechado). */
  @Output() leitura = new EventEmitter<LeituraConcluida>();

  private dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  mb = mb;
  cap = signal<CapturaNova | null>(null);
  qr = signal('');
  arquivos = signal<ArquivoCaptura[]>([]);
  ativa = signal(true);
  agora = signal(Date.now());
  aberto = signal(false);
  abrindo = signal(false);
  erro = signal('');
  copiado = signal(false);
  anuncio = signal('');
  url = computed(() => { const c = this.cap(); return c ? location.origin + c.caminho : ''; });
  private expiraMs = computed(() => { const c = this.cap(); return c ? new Date(c.expiraEm).getTime() : 0; });
  expirada = computed(() => !this.ativa() || this.agora() >= this.expiraMs());
  restante = computed(() => {
    const s = Math.max(0, Math.floor((this.expiraMs() - this.agora()) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });

  private poll: ReturnType<typeof setInterval> | null = null;
  private relogio: ReturnType<typeof setInterval> | null = null;
  private consultando = false;
  private emitidas = new Set<string>();
  private leituraAte = 0;
  relendo = signal<Set<number | string>>(new Set());

  ehImg(m: string) { return (m || '').startsWith('image/'); }

  abrir(): void {
    this.erro.set('');
    if (this.cap() && !this.expirada()) { this.mostrar(); return; }
    this.novo();
  }

  novo(): void {
    this.abrindo.set(true);
    this.erro.set('');
    this.parar();
    this.api.criarCaptura(this.guiaId || undefined).subscribe({
      next: async (c) => {
        this.cap.set(c);
        this.arquivos.set([]);
        this.ativa.set(true);
        this.agora.set(Date.now());
        try {
          this.qr.set(await toDataURL(location.origin + c.caminho, { width: 480, margin: 1, errorCorrectionLevel: 'M' }));
        } catch { this.qr.set(''); this.erro.set('Não foi possível gerar o QR code. Use o link abaixo.'); }
        this.abrindo.set(false);
        this.mostrar();
      },
      error: (e) => { this.abrindo.set(false); this.erro.set(erroApi(e, 'Não foi possível iniciar a captura.')); },
    });
  }

  private mostrar() {
    const d = this.dlg().nativeElement;
    if (!d.open) d.showModal();
    this.aberto.set(true);
    this.iniciar();
  }

  private iniciar() {
    this.parar();
    this.relogio = setInterval(() => {
      this.agora.set(Date.now());
      if (this.expirada()) this.avaliarPoll();
    }, 1000);
    this.consultar();
    this.avaliarPoll();
  }

  private consultar() {
    const c = this.cap();
    if (!c || this.consultando) return;
    this.consultando = true;
    this.api.captura(c.id).subscribe({
      next: (r) => {
        this.consultando = false;
        const antes = this.arquivos().length;
        const arqs = r.arquivos ?? [];
        this.arquivos.set(arqs);
        if (arqs.length > antes) this.anuncio.set(`${arqs.length} foto(s) recebida(s).`);
        this.ativa.set(r.ativa && !r.encerradaEm);
        // Emite cada leitura concluída uma única vez, na ordem das fotos.
        for (const a of arqs) {
          const l = a.leituraIa;
          if (l?.status === 'CONCLUIDA' && l.sugestao && !this.emitidas.has(String(l.id))) {
            this.emitidas.add(String(l.id));
            this.leitura.emit({ anexoId: a.anexoId, leituraId: l.id, sugestao: l.sugestao });
          }
        }
        this.avaliarPoll();
      },
      error: () => { this.consultando = false; this.avaliarPoll(); },
    });
  }

  /** Há leitura da IA em andamento (PENDENTE ou ENVIADA)? */
  private pendentes() {
    return this.arquivos().some((a) => a.leituraIa && (a.leituraIa.status === 'PENDENTE' || a.leituraIa.status === 'ENVIADA'));
  }

  /** Decide se a consulta a cada 2 s continua: diálogo aberto com captura ativa, ou leitura da IA pendente (até 3 min após fechar). */
  private avaliarPoll() {
    const continuar = (this.aberto() && !this.expirada()) || (this.pendentes() && Date.now() < this.leituraAte);
    if (continuar && !this.poll) this.poll = setInterval(() => this.consultar(), 2000);
    else if (!continuar) this.pararPoll();
  }

  lerDeNovo(a: ArquivoCaptura): void {
    const id = a.anexoId;
    this.relendo.update((s) => new Set(s).add(id));
    this.api.pedirLeitura(id).subscribe({
      next: () => {
        this.relendo.update((s) => { const n = new Set(s); n.delete(id); return n; });
        this.arquivos.update((l) => l.map((x) => x.anexoId === id
          ? { ...x, leituraIa: { id: x.leituraIa?.id ?? '', status: 'PENDENTE', erro: null, modelo: null, sugestao: null } } : x));
        this.anuncio.set('Leitura pedida de novo à IA.');
        this.leituraAte = Date.now() + 3 * 60_000;
        this.avaliarPoll();
      },
      error: (e) => {
        this.relendo.update((s) => { const n = new Set(s); n.delete(id); return n; });
        this.erro.set(erroApi(e, 'Não foi possível pedir a leitura de novo.'));
      },
    });
  }

  copiar(): void {
    navigator.clipboard?.writeText(this.url()).then(() => { this.copiado.set(true); setTimeout(() => this.copiado.set(false), 2000); }, () => { /* sem permissão */ });
  }
  selecionar(e: Event): void { (e.target as HTMLInputElement).select(); }

  concluir(): void {
    const c = this.cap();
    if (!c) return;
    this.concluido.emit({ capturaId: c.id, arquivos: this.arquivos() });
    this.fechar();
  }

  fechar(): void { const d = this.dlg().nativeElement; if (d.open) d.close(); }
  cancelar(e: Event): void { e.preventDefault(); this.fechar(); }
  fora(e: MouseEvent): void { if (e.target === this.dlg().nativeElement) this.fechar(); }
  /** Ao fechar, para o relógio; a consulta só continua enquanto a IA estiver lendo (até 3 min). */
  aoFechar(): void {
    this.aberto.set(false);
    if (this.relogio) clearInterval(this.relogio);
    this.relogio = null;
    this.leituraAte = Date.now() + 3 * 60_000;
    this.avaliarPoll();
  }

  private pararPoll() { if (this.poll) clearInterval(this.poll); this.poll = null; }
  private parar() {
    this.pararPoll();
    if (this.relogio) clearInterval(this.relogio);
    this.relogio = null;
  }
  ngOnDestroy() { this.parar(); }
}
