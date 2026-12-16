import { HttpEventType } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, input, signal } from '@angular/core';
import { Api, CapturaPublica, erroApi, mb } from '../core/api';

type Estado = 'enviando' | 'enviada' | 'erro';
interface Item { id: number; file: File; preview: string | null; estado: Estado; progresso: number; erro: string; }

const DICA_HEIC = "No iPhone, use 'Tirar foto' ou ajuste Câmera > Formatos > Mais compatível.";

/** Página pública (sem login) aberta pelo QR code: o celular envia as fotos da guia. */
@Component({
  selector: 'app-captura',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <main class="cp">
    <header class="cp-head">
      <span class="logo" aria-hidden="true"><i></i><i></i></span>
      <span>Gestão SUS · Envio de fotos</span>
    </header>

    @if (carregando()) {
      <p role="status" class="cp-msg">Carregando…</p>
    } @else if (falha()) {
      <section class="cp-card cp-fim" role="alert">
        <h1>Link indisponível</h1>
        <p>{{ falha() }}</p>
        <p>Peça um novo QR code no computador.</p>
      </section>
    } @else if (info()) { @let i = info()!;
      <section class="cp-card">
        <h1>Envio de fotos para {{ i.enviadoPor }}</h1>
        @if (i.guiaNumero) { <p>Guia <b>{{ i.guiaNumero }}</b></p> } @else { <p>Guia em cadastro</p> }
        @if (encerrada()) {
          <p class="cp-alerta" role="alert">{{ expirou() ? 'Este QR code expirou.' : 'Este envio foi encerrado.' }} Peça um novo QR code no computador.</p>
        } @else {
          <p class="cp-status" aria-live="polite">
            Ainda pode enviar <b>{{ restantes() }}</b> {{ restantes() === 1 ? 'arquivo' : 'arquivos' }} · tempo restante <b class="tnum">{{ tempo() }}</b>
          </p>
        }
      </section>

      @if (!encerrada() && restantes() > 0) {
        <section class="cp-card">
          <h2>Para uma foto legível</h2>
          <ul class="cp-dicas">
            <li>Boa iluminação, de preferência luz natural.</li>
            <li>A guia inteira dentro do quadro.</li>
            <li>Sem sombra e sem reflexo sobre o papel.</li>
            <li>Celular paralelo ao papel, sem inclinar.</li>
          </ul>
          <div class="cp-bts">
            <label class="cp-bt">
              <input type="file" accept="image/*" capture="environment" (change)="escolher($event)" />
              Tirar foto
            </label>
            <label class="cp-bt sec">
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple (change)="escolher($event)" />
              Escolher da galeria
            </label>
          </div>
          <p class="cp-nota">Formatos: JPG, PNG, WEBP ou PDF, até {{ i.maxMb }} MB cada. A foto é enviada no tamanho original.</p>
        </section>
      }

      @if (itens().length) {
        <section class="cp-card">
          <h2>Seus envios</h2>
          <ul class="cp-lista" role="list">
            @for (it of itens(); track it.id) {
              <li [class]="it.estado">
                @if (it.preview) { <img [src]="it.preview" alt="" /> } @else { <span class="cp-pdf" aria-hidden="true">PDF</span> }
                <div class="cp-it">
                  <b>{{ it.file.name }}</b>
                  <small>{{ mb(it.file.size) }}</small>
                  @switch (it.estado) {
                    @case ('enviando') {
                      <progress max="100" [value]="it.progresso" [attr.aria-label]="'Enviando ' + it.file.name"></progress>
                      <span>Enviando… {{ it.progresso }}%</span>
                    }
                    @case ('enviada') { <span class="ok">✓ Enviada</span> }
                    @case ('erro') {
                      <span class="err" role="alert">{{ it.erro }}</span>
                      @if (!encerrada()) { <button type="button" class="cp-bt peq" (click)="tentar(it)">Tentar de novo</button> }
                    }
                  }
                </div>
              </li>
            }
          </ul>
          @if (pronto()) { <p class="cp-pronto" role="status">Pronto! As fotos já aparecem no computador.</p> }
        </section>
      }
    }
  </main>`,
  styles: [`
  :host { display: block; min-height: 100vh; background: var(--brand-950, #04202c); }
  .cp { max-width: 560px; margin: 0 auto; padding: 16px; display: flex; flex-direction: column; gap: 16px; font-size: 17px; line-height: 1.5; color: #111; }
  .cp-head { display: flex; align-items: center; gap: 12px; color: #fff; font-weight: 700; font-size: 16px; }
  .logo { position: relative; width: 28px; height: 28px; }
  .logo i { position: absolute; background: var(--accent, #19a7b5); border-radius: 2px; }
  .logo i:first-child { left: 10px; top: 0; width: 8px; height: 28px; }
  .logo i:last-child { top: 10px; left: 0; width: 28px; height: 8px; }
  .cp-msg { color: #fff; }
  .cp-card { background: #fff; border-radius: 14px; padding: 18px; display: flex; flex-direction: column; gap: 10px; }
  h1 { font-size: 1.35rem; margin: 0; line-height: 1.25; } h2 { font-size: 1.1rem; margin: 0; }
  p { margin: 0; }
  .cp-alerta { background: #fdecea; color: #8a1c12; padding: 12px; border-radius: 10px; font-weight: 700; }
  .cp-dicas { margin: 0; padding-left: 20px; }
  .cp-bts { display: flex; flex-direction: column; gap: 12px; margin-top: 6px; }
  .cp-bt { position: relative; display: flex; align-items: center; justify-content: center; min-height: 56px; padding: 12px 18px; border-radius: 12px;
    background: #0b5d6b; color: #fff; font-weight: 700; font-size: 18px; cursor: pointer; border: 2px solid #0b5d6b; text-align: center; }
  .cp-bt.sec { background: #fff; color: #0b5d6b; }
  .cp-bt.peq { min-height: 48px; font-size: 16px; align-self: flex-start; }
  .cp-bt input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; font-size: 16px; }
  .cp-bt:focus-within { outline: 3px solid #f5b400; outline-offset: 2px; }
  .cp-nota { font-size: 16px; color: #444; }
  .cp-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .cp-lista li { display: flex; gap: 12px; align-items: flex-start; border: 1px solid #ccd; border-radius: 10px; padding: 10px; }
  .cp-lista li.erro { border-color: #b3261e; }
  .cp-lista img, .cp-pdf { width: 84px; height: 84px; object-fit: cover; border-radius: 8px; flex: none; }
  .cp-pdf { display: grid; place-items: center; background: #0b3d4a; color: #fff; font-weight: 700; }
  .cp-it { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; overflow-wrap: anywhere; }
  .cp-it small { font-size: 16px; color: #444; }
  progress { width: 100%; height: 12px; }
  .ok { color: #1b6e2e; font-weight: 700; }
  .err { color: #b3261e; font-weight: 700; }
  .cp-pronto { background: #e6f4ea; color: #1b6e2e; padding: 14px; border-radius: 10px; font-weight: 700; font-size: 18px; }
  `],
})
export class CapturaComponent implements OnDestroy {
  private api = inject(Api);
  token = input('');
  mb = mb;
  info = signal<CapturaPublica | null>(null);
  carregando = signal(true);
  falha = signal('');
  itens = signal<Item[]>([]);
  agora = signal(Date.now());
  restantes = signal(0);
  private fechadaServidor = signal(false);
  private seq = 0;
  private fila: Item[] = [];
  private ocupado = false;
  private relogio = setInterval(() => this.agora.set(Date.now()), 1000);

  private expiraMs = computed(() => { const i = this.info(); return i ? new Date(i.expiraEm).getTime() : 0; });
  expirou = computed(() => this.agora() >= this.expiraMs());
  encerrada = computed(() => !this.info()?.ativa || this.fechadaServidor() || this.expirou());
  tempo = computed(() => {
    const s = Math.max(0, Math.floor((this.expiraMs() - this.agora()) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });
  pronto = computed(() => { const l = this.itens(); return l.length > 0 && l.every((i) => i.estado === 'enviada'); });

  constructor() {
    queueMicrotask(() => this.carregar());
  }

  private carregar() {
    this.api.capturaPublica(this.token()).subscribe({
      next: (i) => { this.info.set(i); this.restantes.set(i.restantes); this.carregando.set(false); },
      error: (e) => { this.falha.set(erroApi(e, 'Este link não é válido ou já expirou.')); this.carregando.set(false); },
    });
  }

  escolher(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    const livres = this.restantes() - this.fila.length;
    const novos = files.slice(0, Math.max(0, livres)).map<Item>((f) => ({
      id: ++this.seq, file: f, estado: 'enviando', progresso: 0, erro: '',
      preview: f.type.startsWith('image/') && !/hei[cf]/i.test(f.type) ? URL.createObjectURL(f) : null,
    }));
    if (files.length > novos.length) alert(`Só é possível enviar mais ${Math.max(0, livres)} arquivo(s).`);
    this.itens.update((l) => [...l, ...novos]);
    this.fila.push(...novos);
    this.processar();
  }

  tentar(it: Item) {
    this.atualizar(it.id, { estado: 'enviando', progresso: 0, erro: '' });
    this.fila.push(it);
    this.processar();
  }

  /** Um arquivo por vez, original, sem compressão. */
  private processar() {
    if (this.ocupado) return;
    const it = this.fila.shift();
    if (!it) return;
    this.ocupado = true;
    this.api.enviarCapturaPublica(this.token(), it.file).subscribe({
      next: (e) => {
        if (e.type === HttpEventType.UploadProgress && e.total) this.atualizar(it.id, { progresso: Math.round((e.loaded / e.total) * 100) });
        else if (e.type === HttpEventType.Response) {
          this.atualizar(it.id, { estado: 'enviada', progresso: 100 });
          if (e.body) this.restantes.set(e.body.restantes);
          this.ocupado = false;
          this.processar();
        }
      },
      error: (e) => {
        let msg = erroApi(e, 'Falha no envio. Verifique a conexão.');
        if (/hei[cf]/i.test(it.file.type) || /\.hei[cf]$/i.test(it.file.name) || /formato/i.test(msg)) msg += ' ' + DICA_HEIC;
        if (e?.status === 409) this.fechadaServidor.set(true);
        this.atualizar(it.id, { estado: 'erro', erro: msg });
        this.ocupado = false;
        this.processar();
      },
    });
  }

  private atualizar(id: number, p: Partial<Item>) { this.itens.update((l) => l.map((i) => (i.id === id ? { ...i, ...p } : i))); }

  ngOnDestroy() {
    clearInterval(this.relogio);
    this.itens().forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
  }
}
