import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { fmt } from '../core/api';

export interface Fatia { key: string; label: string; value: number; pct: number; cor: string; }

/* =========================================================
   Barras horizontais — cada linha é um botão (teclado + leitor de tela)
   ========================================================= */
@Component({
  selector: 'app-bar-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="bars" role="list">
      @for (b of items(); track b.key) {
        <li>
          <button type="button" class="row" [class.dim]="ativo() && ativo() !== b.key" [attr.aria-pressed]="ativo() === b.key"
                  [attr.aria-label]="b.label + ': ' + f.int(b.value) + ' solicitações, ' + f.pct(b.pct) + '. ' + acao()"
                  (click)="select.emit(b.key)">
            <span class="lbl">{{ b.label }}</span>
            <span class="val tnum"><b>{{ f.int(b.value) }}</b> <span>{{ f.pct(b.pct) }}</span></span>
            <span class="track" aria-hidden="true"><span class="fill" [style.width.%]="(b.value / max()) * 100" [style.background]="b.cor"></span></span>
          </button>
        </li>
      } @empty { <li class="vazio">Nenhuma solicitação para os filtros.</li> }
    </ul>
  `,
  styles: [`
    .bars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
    .row {
      all: unset; box-sizing: border-box; width: 100%; cursor: pointer; display: grid;
      grid-template-columns: 1fr auto; grid-template-areas: 'lbl val' 'track track'; gap: 6px var(--s3);
      padding: var(--s3); border-radius: var(--r);
      transition: background .15s var(--ease), opacity .2s var(--ease);
    }
    .row:hover { background: var(--brand-50); }
    .row:focus-visible { box-shadow: var(--focus); }
    .row[aria-pressed='true'] { background: var(--accent-soft); }
    .row.dim { opacity: .45; }
    .lbl { grid-area: lbl; font-weight: 700; }
    .val { grid-area: val; color: var(--ink-2); white-space: nowrap; display: inline-flex; gap: var(--s2); align-items: baseline; }
    .val b { color: var(--ink); font-family: var(--font-display); font-size: 1.05rem; }
    .track { grid-area: track; height: 10px; border-radius: 99px; background: var(--brand-50); overflow: hidden; }
    .fill { display: block; height: 100%; border-radius: 99px; min-width: 6px; transition: width .6s var(--ease); }
    .vazio { color: var(--ink-2); padding: var(--s3); }
  `],
})
export class BarChartComponent {
  items = input.required<Fatia[]>();
  ativo = input<string | null>(null);
  acao = input('Ativar para ver a fila.');
  select = output<string>();
  f = fmt;
  max = computed(() => Math.max(1, ...this.items().map((i) => i.value)));
}

/* =========================================================
   Rosca interativa — hover/foco destacam a fatia; clique filtra
   ========================================================= */
@Component({
  selector: 'app-donut-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="donut">
      <svg viewBox="0 0 240 240" role="group" [attr.aria-label]="titulo()">
        @for (s of arcos(); track s.key) {
          <path [attr.d]="s.d" [attr.fill]="s.cor" class="seg"
                [class.on]="foco() === s.key || ativo() === s.key" [class.dim]="(foco() || ativo()) && foco() !== s.key && ativo() !== s.key"
                [style.transform]="(foco() === s.key || ativo() === s.key) ? 'translate(' + s.dx + 'px,' + s.dy + 'px)' : null"
                tabindex="0" role="button" [attr.aria-pressed]="ativo() === s.key"
                [attr.aria-label]="s.label + ': ' + f.int(s.value) + ', ' + f.pct(s.pct)"
                (mouseenter)="foco.set(s.key)" (mouseleave)="foco.set(null)" (focus)="foco.set(s.key)" (blur)="foco.set(null)"
                (click)="select.emit(s.key)" (keydown.enter)="select.emit(s.key)" (keydown.space)="$event.preventDefault(); select.emit(s.key)"></path>
        }
        <text x="120" y="116" class="c1 tnum" aria-hidden="true">{{ f.int(centro().value) }}</text>
        <text x="120" y="142" class="c2" aria-hidden="true">{{ centro().label }}</text>
      </svg>
      <ul class="leg">
        @for (s of items(); track s.key) {
          <li>
            <button type="button" [attr.aria-pressed]="ativo() === s.key" (click)="select.emit(s.key)"
                    (mouseenter)="foco.set(s.key)" (mouseleave)="foco.set(null)">
              <i [style.background]="s.cor" aria-hidden="true"></i>
              <span class="n">{{ s.label }}</span>
              <span class="v tnum">{{ f.int(s.value) }} · {{ f.pct(s.pct) }}</span>
            </button>
          </li>
        }
      </ul>
    </div>
  `,
  styles: [`
    .donut { display: flex; align-items: center; gap: var(--s5); flex-wrap: wrap; justify-content: center; }
    svg { width: min(100%, 240px); height: auto; overflow: visible; }
    .seg { cursor: pointer; transition: transform .25s var(--ease), opacity .2s; stroke: var(--surface); stroke-width: 2; outline: none; }
    .seg.dim { opacity: .35; }
    .seg:focus-visible { stroke: var(--ink); stroke-width: 3; }
    .c1 { font-family: var(--font-display); font-size: 30px; font-weight: 600; text-anchor: middle; fill: var(--ink); }
    .c2 { font-size: 13px; text-anchor: middle; fill: var(--ink-2); }
    .leg { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 200px; }
    .leg button {
      all: unset; box-sizing: border-box; width: 100%; cursor: pointer; display: grid; grid-template-columns: auto 1fr auto;
      align-items: center; gap: var(--s3); padding: 10px var(--s3); border-radius: var(--r-sm); min-height: 44px;
    }
    .leg button:hover { background: var(--brand-50); }
    .leg button:focus-visible { box-shadow: var(--focus); }
    .leg button[aria-pressed='true'] { background: var(--accent-soft); }
    .leg i { width: 14px; height: 14px; border-radius: 4px; }
    .n { font-weight: 700; }
    .v { color: var(--ink-2); white-space: nowrap; }
  `],
})
export class DonutChartComponent {
  items = input.required<Fatia[]>();
  total = input.required<number>();
  ativo = input<string | null>(null);
  titulo = input('Distribuição');
  select = output<string>();
  foco = signal<string | null>(null);
  f = fmt;

  centro = computed(() => {
    const k = this.foco() ?? this.ativo();
    const s = this.items().find((i) => i.key === k);
    return s ? { value: s.value, label: s.label } : { value: this.total(), label: 'Solicitações' };
  });

  arcos = computed(() => {
    const tot = this.items().reduce((a, i) => a + i.value, 0);
    if (!tot) return [];
    let a0 = -Math.PI / 2;
    return this.items().filter((i) => i.value > 0).map((i) => {
      const ang = (i.value / tot) * Math.PI * 2;
      const a1 = a0 + ang;
      const mid = a0 + ang / 2;
      const d = arco(120, 120, 112, 70, a0, a1);
      a0 = a1;
      return { ...i, d, dx: Math.cos(mid) * 6, dy: Math.sin(mid) * 6 };
    });
  });
}

/* =========================================================
   Tendência mensal — ponteiro, toque e setas do teclado
   ========================================================= */
export interface Ponto { mes: string; entradas: number; saidas: number; }

const H = 220, PL = 40, PR = 12, PT = 16, PB = 28;

@Component({
  selector: 'app-trend-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="legenda" aria-hidden="true">
      <span><i class="l1"></i>Entradas na fila</span><span><i class="l2"></i>Saídas (agendadas/realizadas)</span>
    </div>
    <div class="wrap">
      <svg [attr.viewBox]="'0 0 ' + W() + ' ' + H" tabindex="0" role="img"
           [attr.aria-label]="'Tendência mensal. Use as setas para navegar. ' + resumo()"
           (pointermove)="mover($event)" (pointerleave)="idx.set(null)" (keydown)="tecla($event)" (blur)="idx.set(null)">
        @for (t of ticks(); track t.v) {
          <line [attr.x1]="PL" [attr.x2]="W() - PR" [attr.y1]="t.y" [attr.y2]="t.y" class="grid" />
          <text [attr.x]="PL - 6" [attr.y]="t.y + 4" class="ax" text-anchor="end">{{ t.v }}</text>
        }
        <path [attr.d]="geo().areaE" class="area" />
        <path [attr.d]="geo().linhaE" class="ln e" />
        <path [attr.d]="geo().linhaS" class="ln s" />
        @for (p of geo().pts; track p.mes; let i = $index) {
          @if (i % passo() === 0 || i === geo().pts.length - 1) {
            <text [attr.x]="p.x" [attr.y]="H - 8" class="ax" text-anchor="middle">{{ p.rot }}</text>
          }
        }
        @if (sel(); as p) {
          <line [attr.x1]="p.x" [attr.x2]="p.x" [attr.y1]="PT" [attr.y2]="H - PB" class="guia" />
          <circle [attr.cx]="p.x" [attr.cy]="p.ye" r="5" class="pt e" />
          <circle [attr.cx]="p.x" [attr.cy]="p.ys" r="5" class="pt s" />
        }
      </svg>
      @if (sel(); as p) {
        <div class="tip" [style.left.%]="(p.x / W()) * 100" role="status">
          <b>{{ p.rotLongo }}</b>
          <span><i class="l1"></i>{{ f.int(p.entradas) }} entradas</span>
          <span><i class="l2"></i>{{ f.int(p.saidas) }} saídas</span>
        </div>
      }
    </div>
    <table class="sr-only">
      <caption>Entradas e saídas da fila por mês</caption>
      <thead><tr><th scope="col">Mês</th><th scope="col">Entradas</th><th scope="col">Saídas</th></tr></thead>
      <tbody>@for (p of geo().pts; track p.mes) { <tr><th scope="row">{{ p.rotLongo }}</th><td>{{ p.entradas }}</td><td>{{ p.saidas }}</td></tr> }</tbody>
    </table>
  `,
  styles: [`
    :host { display: block; }
    .legenda { display: flex; gap: var(--s4); flex-wrap: wrap; font-size: .85rem; color: var(--ink-2); margin-bottom: var(--s2); }
    .legenda span, .tip span { display: inline-flex; align-items: center; gap: 6px; }
    i { width: 14px; height: 4px; border-radius: 2px; display: inline-block; }
    .l1 { background: var(--d1); } .l2 { background: var(--d2); }
    .wrap { position: relative; }
    svg { width: 100%; height: 220px; display: block; touch-action: pan-y; cursor: crosshair; }
    svg:focus-visible { box-shadow: var(--focus); border-radius: var(--r-sm); }
    .grid { stroke: var(--line); stroke-dasharray: 3 4; }
    .ax { font-size: 11px; fill: var(--ink-3); font-family: var(--font-body); }
    .area { fill: color-mix(in srgb, var(--d1) 12%, transparent); }
    .ln { fill: none; stroke-width: 2.5; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
    .ln.e { stroke: var(--d1); } .ln.s { stroke: var(--d2); stroke-dasharray: 6 4; }
    .guia { stroke: var(--ink-3); stroke-width: 1; vector-effect: non-scaling-stroke; }
    .pt { stroke: var(--surface); stroke-width: 2; vector-effect: non-scaling-stroke; }
    .pt.e { fill: var(--d1); } .pt.s { fill: var(--d2); }
    .tip {
      position: absolute; top: 0; transform: translateX(-50%); pointer-events: none;
      background: var(--brand-950); color: #fff; border-radius: var(--r-sm); padding: var(--s2) var(--s3);
      display: flex; flex-direction: column; gap: 2px; font-size: .85rem; white-space: nowrap; box-shadow: var(--shadow);
    }
  `],
})
export class TrendChartComponent {
  pontos = input.required<Ponto[]>();
  idx = signal<number | null>(null);
  f = fmt;
  W = signal(640); H = H; PL = PL; PR = PR; PT = PT; PB = PB;

  constructor() {
    // Usa a largura real do contêiner: o texto do eixo nunca é esticado/espremido.
    const el = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const ro = new ResizeObserver(([e]) => this.W.set(Math.max(280, Math.round(e.contentRect.width))));
    afterNextRender(() => ro.observe(el));
    inject(DestroyRef).onDestroy(() => ro.disconnect());
  }

  private max = computed(() => niceMax(Math.max(1, ...this.pontos().flatMap((p) => [p.entradas, p.saidas]))));
  ticks = computed(() => [0, 0.5, 1].map((k) => ({ v: Math.round(this.max() * k), y: PT + (1 - k) * (H - PT - PB) })));
  passo = computed(() => Math.max(1, Math.ceil(this.pontos().length / Math.floor((this.W() - PL) / 56))));

  geo = computed(() => {
    const ps = this.pontos();
    const n = Math.max(1, ps.length - 1);
    const y = (v: number) => PT + (1 - v / this.max()) * (H - PT - PB);
    const pts = ps.map((p, i) => {
      const d = new Date(p.mes + '-15');
      return {
        ...p, x: PL + (i / n) * (this.W() - PL - PR), ye: y(p.entradas), ys: y(p.saidas),
        rot: d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''),
        rotLongo: d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }),
      };
    });
    const linha = (k: 'ye' | 'ys') => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p[k]}`).join(' ');
    const linhaE = linha('ye');
    const areaE = pts.length ? `${linhaE} L${pts[pts.length - 1].x},${H - PB} L${pts[0].x},${H - PB} Z` : '';
    return { pts, linhaE, linhaS: linha('ys'), areaE };
  });

  sel = computed(() => { const i = this.idx(); return i === null ? null : this.geo().pts[i] ?? null; });
  resumo = computed(() => {
    const p = this.pontos();
    const e = p.reduce((a, x) => a + x.entradas, 0), s = p.reduce((a, x) => a + x.saidas, 0);
    return `${fmt.int(e)} entradas e ${fmt.int(s)} saídas em ${p.length} meses.`;
  });

  mover(ev: PointerEvent) {
    const r = (ev.currentTarget as SVGElement).getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * this.W();
    const n = this.pontos().length - 1;
    this.idx.set(Math.max(0, Math.min(n, Math.round(((x - PL) / (this.W() - PL - PR)) * n))));
  }
  tecla(ev: KeyboardEvent) {
    const n = this.pontos().length - 1;
    const i = this.idx() ?? n;
    if (ev.key === 'ArrowLeft') this.idx.set(Math.max(0, i - (this.idx() === null ? 0 : 1)));
    else if (ev.key === 'ArrowRight') this.idx.set(Math.min(n, i + (this.idx() === null ? 0 : 1)));
    else if (ev.key === 'Home') this.idx.set(0);
    else if (ev.key === 'End') this.idx.set(n);
    else return;
    ev.preventDefault();
  }
}

function niceMax(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  return Math.ceil(v / p / 0.5) * 0.5 * p;
}

export function arco(cx: number, cy: number, r: number, ri: number, a0: number, a1: number): string {
  if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4;
  const p = (rr: number, a: number) => `${cx + rr * Math.cos(a)} ${cy + rr * Math.sin(a)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M ${p(r, a0)} A ${r} ${r} 0 ${large} 1 ${p(r, a1)} L ${p(ri, a1)} A ${ri} ${ri} 0 ${large} 0 ${p(ri, a0)} Z`;
}
