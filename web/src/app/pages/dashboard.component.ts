import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Alertas, Api, AuthService, Dashboard, Meta, TIPO_LABEL, Tipo, cid, fmt } from '../core/api';
import { IconComponent } from '../core/icon.component';
import { BarChartComponent, DonutChartComponent, Fatia, TrendChartComponent } from '../ui/charts';
import { KpiCardComponent } from '../ui/kpi-card.component';

const COR: Record<Tipo, string> = { CIRURGIA: 'var(--d1)', CONSULTA: 'var(--d2)', EXAME: 'var(--d3)', OUTRO: 'var(--d4)' };

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, KpiCardComponent, BarChartComponent, DonutChartComponent, TrendChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="page">
    <header class="page-head">
      <div>
        <span class="eyebrow">Painel de Regulação</span>
        <h1>Atenção Especializada</h1>
        <p>{{ resumoFiltros() }}</p>
      </div>
      <button class="btn outline" type="button" (click)="limpar()" [disabled]="!temFiltro()">
        <app-icon name="refresh" [size]="18" /> Limpar filtros
      </button>
    </header>

    <section class="card filtros" aria-labelledby="t-filtros">
      <h2 id="t-filtros" class="sr-only">Filtros assistenciais</h2>
      <label class="field">Especialidade
        <select [ngModel]="especialidadeId()" (ngModelChange)="especialidadeId.set($event); carregar()">
          <option value="">Todas</option>
          @for (e of meta()?.especialidades; track e.id) { <option [value]="e.id">{{ e.nome }}</option> }
        </select>
      </label>
      <label class="field">Tipo de procedimento
        <select [ngModel]="tipo()" (ngModelChange)="tipo.set($event); carregar()">
          <option value="">Todos</option>
          @for (t of tipos; track t) { <option [value]="t">{{ tipoLabel[t] }}</option> }
        </select>
      </label>
      <label class="field">Região sanitária
        <select [ngModel]="regiaoId()" (ngModelChange)="regiaoId.set($event); carregar()">
          <option value="">Todas</option>
          @for (r of meta()?.regioes; track r.id) { <option [value]="r.id">{{ r.nome }}</option> }
        </select>
      </label>
      <div class="field periodo">
        <span id="l-periodo">Período de encaminhamento</span>
        <div class="seg" role="group" aria-labelledby="l-periodo">
          @for (p of periodos; track p.v) {
            <button type="button" [attr.aria-pressed]="dias() === p.v" (click)="dias.set(p.v); carregar()">{{ p.nome }}</button>
          }
        </div>
      </div>
    </section>

    @if (alertas(); as a) {
      <section class="alertas" aria-label="Alertas da regulação">
        <a class="alerta" [class.on]="a.analise > 0" routerLink="/regulacao">
          <b class="tnum">{{ f.int(a.analise) }}</b><span>em análise há mais de {{ a.dias.analise }} dias</span>
          <small class="muted">{{ f.int(a.emAnalise) }} aguardando análise no total</small></a>
        <a class="alerta" [class.on]="a.pendencias > 0" routerLink="/pendencias">
          <b class="tnum">{{ f.int(a.pendencias) }}</b><span>pendências paradas há mais de {{ a.dias.pendencia }} dias</span>
          <small class="muted">{{ f.int(a.devolvidas) }} devolvidas no total</small></a>
        <div class="alerta" [class.on]="a.reguladoresInativos.length > 0">
          <b class="tnum">{{ a.reguladoresInativos.length }}</b><span>reguladores sem acesso há mais de {{ a.dias.regulador }} dias</span>
          @if (a.reguladoresInativos.length) {
            <small class="muted">@for (r of a.reguladoresInativos; track r.id) { {{ r.nome }} ({{ f.data(r.ultimoAcesso) }}){{ $last ? '' : ', ' }} }</small>
          }
        </div>
      </section>
    }

    @if (d(); as d) {
      <section class="kpis" aria-label="Indicadores principais" aria-live="polite">
        <app-kpi-card label="Solicitações na fila" [value]="f.int(d.total)" hint="Demandas aguardando" icon="users" tom="d1" />
        <app-kpi-card label="Cirurgias pendentes" [value]="f.int(d.cirurgias)" hint="Procedimentos cirúrgicos" icon="scalpel" tom="d2" />
        <app-kpi-card label="Sem classificação" [value]="f.int(d.semClassificacao)" hint="Aguardando prioridade do regulador" icon="info" tom="d1" />
        <app-kpi-card label="Espera média" [value]="f.int(d.esperaMedia) + ' dias'" hint="Tempo médio na fila" icon="clock" tom="d3" />
        <app-kpi-card label="Custo SIGTAP estimado" [value]="f.brl(d.custo)" hint="Para atender toda a demanda" icon="coins" tom="d4" />
      </section>

      <section class="graficos">
        <article class="card" aria-labelledby="t-proc">
          <h2 id="t-proc" class="card-title"><app-icon name="bars" [size]="20" /> Fila por procedimento</h2>
          <p class="card-sub">Toque em um procedimento para abrir a fila ordenada.</p>
          <app-bar-chart [items]="barras()" (select)="abrirFila($event)" />
        </article>
        <article class="card" aria-labelledby="t-tipo">
          <h2 id="t-tipo" class="card-title"><app-icon name="donut" [size]="20" /> Distribuição por tipo</h2>
          <p class="card-sub">Toque em uma fatia para filtrar o painel.</p>
          <app-donut-chart [items]="fatias()" [total]="d.total" [ativo]="tipo() || null"
                           titulo="Distribuição das solicitações por tipo de procedimento" (select)="filtrarTipo($event)" />
        </article>
        <article class="card" aria-labelledby="t-reg">
          <h2 id="t-reg" class="card-title"><app-icon name="bars" [size]="20" /> Fila por região sanitária</h2>
          <p class="card-sub">Toque em uma região para filtrar o painel.</p>
          <app-bar-chart [items]="regioes()" [ativo]="regiaoAtiva()" acao="Ativar para filtrar o painel por esta região." (select)="filtrarRegiao($event)" />
        </article>
        <article class="card" aria-labelledby="t-cid">
          <h2 id="t-cid" class="card-title"><app-icon name="clipboard" [size]="20" /> CIDs mais frequentes</h2>
          <ol class="cids">
            @for (c of d.topCid; track c.codigo) {
              <li><b class="tnum">{{ fc(c.codigo) }}</b> <span>{{ c.nome }}</span> <span class="tnum q">{{ f.int(c.qtd) }}</span></li>
            } @empty { <li class="muted">Sem CID informado.</li> }
          </ol>
        </article>
        <article class="card largo" aria-labelledby="t-tend">
          <h2 id="t-tend" class="card-title"><app-icon name="chart" [size]="20" /> Entradas × saídas da fila</h2>
          <p class="card-sub">Últimos 12 meses. Passe o dedo, o mouse ou use as setas do teclado.</p>
          <app-trend-chart [pontos]="d.serie" />
        </article>
      </section>
    } @else {
      <p class="muted" role="status">Carregando indicadores…</p>
    }

  </div>
  `,
  styles: [`
  .filtros { display: grid; grid-template-columns: 1fr 1fr 1fr 1.4fr; gap: var(--s4); align-items: end; }
  .periodo span { font-weight: 700; }
  .kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--s4); }
  .graficos { display: grid; grid-template-columns: 1.2fr 1fr; gap: var(--s4); }
  .largo { grid-column: 1 / -1; }
  .alertas { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s4); }
  .alerta { display: flex; flex-direction: column; gap: 2px; padding: var(--s4); border-radius: var(--r-lg); border: 1px solid var(--line);
    background: var(--surface); color: var(--ink); text-decoration: none; }
  a.alerta:hover { border-color: var(--brand-600); }
  a.alerta:focus-visible { box-shadow: var(--focus); }
  .alerta b { font-family: var(--font-display); font-size: 1.6rem; }
  .alerta.on { border-color: var(--danger); background: var(--danger-soft); }
  .alerta.on b { color: var(--danger); }
  .cids { margin: var(--s3) 0 0; padding-left: var(--s5); display: flex; flex-direction: column; gap: var(--s2); }
  .cids li { display: flex; gap: var(--s2); align-items: baseline; }
  .cids span:not(.q) { flex: 1; }
  .q { font-weight: 700; }
  .rodape { display: flex; align-items: center; gap: var(--s2); margin: 0; color: var(--ink-2); font-size: .88rem; }
  @media (max-width: 1280px) { .kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @media (max-width: 860px) { .alertas { grid-template-columns: 1fr; } .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 1100px) { .graficos { grid-template-columns: 1fr; } }
  @media (max-width: 1100px) { .filtros { grid-template-columns: 1fr 1fr; } .periodo { grid-column: 1 / -1; } }
  @media (max-width: 560px) {
    .filtros { grid-template-columns: 1fr; }
    .kpis { grid-template-columns: 1fr; }
    .seg button { padding: 0 6px; font-size: .82rem; }
  }
  `],
})
export class DashboardComponent {
  private api = inject(Api);
  private router = inject(Router);
  f = fmt;
  tipoLabel = TIPO_LABEL;
  tipos: Tipo[] = ['CIRURGIA', 'CONSULTA', 'EXAME', 'OUTRO'];
  periodos = [{ v: 30, nome: '30 dias' }, { v: 90, nome: '90 dias' }, { v: 180, nome: '6 meses' }, { v: 365, nome: '12 meses' }];
  especialidadeId = signal('');
  tipo = signal('');
  regiaoId = signal('');
  alertas = signal<Alertas | null>(null);
  fc = cid;
  dias = signal(365);
  meta = signal<Meta | null>(null);
  d = signal<Dashboard | null>(null);

  temFiltro = computed(() => !!this.especialidadeId() || !!this.tipo() || !!this.regiaoId() || this.dias() !== 365);
  resumoFiltros = computed(() => {
    const esp = this.meta()?.especialidades.find((e) => String(e.id) === String(this.especialidadeId()))?.nome ?? 'Todas as especialidades';
    const t = this.tipo() ? TIPO_LABEL[this.tipo() as Tipo] : 'todos os tipos';
    const p = this.periodos.find((x) => x.v === this.dias())?.nome;
    const r = this.meta()?.regioes.find((x) => String(x.id) === String(this.regiaoId()))?.nome ?? 'todas as regiões';
    return `${esp} · ${t} · ${r} · últimos ${p}`;
  });
  barras = computed<Fatia[]>(() => (this.d()?.porProcedimento ?? []).map((b, i, a) => ({
    key: String(b.id ?? 'outros'), label: b.nome, value: b.qtd, pct: b.pct,
    cor: b.id === null ? 'var(--line-strong)' : i === 0 ? 'var(--brand-700)' : `color-mix(in srgb, var(--brand-700) ${100 - (i * 50) / a.length}%, var(--accent))`,
  })));
  regioes = computed<Fatia[]>(() => {
    const l = this.d()?.porRegiao ?? [];
    const tot = l.reduce((a, r) => a + r.qtd, 0) || 1;
    return l.map((r) => ({ key: r.regiao, label: r.regiao, value: r.qtd, pct: (r.qtd / tot) * 100, cor: 'var(--d2)' }));
  });
  regiaoAtiva = computed(() => this.meta()?.regioes.find((x) => String(x.id) === String(this.regiaoId()))?.nome ?? null);
  fatias = computed<Fatia[]>(() => (this.d()?.porTipo ?? []).map((t) => ({
    key: t.tipo, label: TIPO_LABEL[t.tipo], value: t.qtd, pct: t.pct, cor: COR[t.tipo],
  })));

  constructor() {
    this.api.meta().subscribe((m) => this.meta.set(m));
    this.carregar();
    if (inject(AuthService).pode('alertas.ver')) this.api.alertas().subscribe((a) => this.alertas.set(a));
  }
  carregar() {
    this.api.dashboard({ especialidadeId: this.especialidadeId(), tipo: this.tipo(), regiaoId: this.regiaoId(), dias: this.dias() }).subscribe((d) => this.d.set(d));
  }
  filtrarRegiao(nome: string) {
    const r = this.meta()?.regioes.find((x) => x.nome === nome);
    this.regiaoId.set(!r || String(r.id) === String(this.regiaoId()) ? '' : String(r.id));
    this.carregar();
  }
  filtrarTipo(t: string) { this.tipo.set(this.tipo() === t ? '' : t); this.carregar(); }
  abrirFila(key: string) {
    if (key === 'outros') this.router.navigate(['/relatorios'], { queryParams: { tipo: 'OUTRO' } });
    else this.router.navigate(['/fila'], { queryParams: { procedimentoId: key } });
  }
  limpar() { this.especialidadeId.set(''); this.tipo.set(''); this.regiaoId.set(''); this.dias.set(365); this.carregar(); }
}
