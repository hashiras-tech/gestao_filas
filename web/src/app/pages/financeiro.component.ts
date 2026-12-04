import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, AuthService, LinhaFin, Orcamento, fmt } from '../core/api';
import { IconComponent } from '../core/icon.component';

@Component({
  selector: 'app-financeiro',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
  <header class="page-head"><div><span class="eyebrow">Orçamento</span><h1>Gestão Financeira</h1><p>Valores demonstrativos — não representam repasses reais.</p></div></header>
  <div class="cols">
    <section class="card">
      <div class="ht"><h2 class="card-title">Simulador de impacto financeiro</h2><app-icon name="calc" /></div>
      <p class="card-sub">Simulação ilustrativa. Informe o valor unitário de referência do procedimento para calcular a necessidade financeira.</p>
      <label class="field">Procedimento
        <select [(ngModel)]="simId" (ngModelChange)="selecionarSim()">
          @for (l of linhas(); track l.procedimentoId) { <option [value]="l.procedimentoId">{{ l.procedimento }}</option> }
        </select></label>
      <div class="dois">
        <label class="field">Quantidade na fila <input type="number" min="0" [(ngModel)]="simQtd" /></label>
        <label class="field">Valor unitário (R$) <input type="number" min="0" step="0.01" [(ngModel)]="simValor" /></label>
      </div>
      <div class="meta"><span>Meta de atendimento</span><b>{{ simMeta }}%</b></div>
      <input type="range" min="0" max="100" step="5" [(ngModel)]="simMeta" class="range" aria-label="Meta de atendimento" [attr.aria-valuetext]="simMeta + '%'" />
      <div class="escala"><span>0%</span><span>50%</span><span>100%</span></div>
      <div class="res" aria-live="polite"><small>Investimento estimado</small><b>{{ f.brl(simQtd * simValor * simMeta / 100) }}</b>
        <span class="muted">{{ f.int(Math.round(simQtd * simMeta / 100)) }} procedimentos previstos</span></div>
    </section>

    <section class="card">
      <div class="ht"><div><h2 class="card-title">Gestão Financeira Municipal</h2><p class="card-sub">Secretaria Municipal de Saúde — Ribeirão das Neves/MG</p></div><app-icon name="bank" /></div>
      <div class="seg" role="group" aria-label="Período do orçamento"><button type="button" [attr.aria-pressed]="periodo() === 'm'" (click)="periodo.set('m')">Mensal</button>
        <button type="button" [attr.aria-pressed]="periodo() === 'a'" (click)="periodo.set('a')">Anual</button></div>
      <p class="card-sub">Valores demonstrativos editáveis, em R$. Os valores não representam repasses reais de Ribeirão das Neves. Base mensal; anual = ×12.</p>
      <label class="field">Valor disponível — Teto MAC (R$) <input type="number" [readonly]="!podeEditar" [(ngModel)]="o.tetoMac" (ngModelChange)="tick()" /></label>
      <label class="field">Valor disponível — Atenção Especializada (R$) <input type="number" [readonly]="!podeEditar" [(ngModel)]="o.atencaoEspecializada" (ngModelChange)="tick()" /></label>
      <label class="field">Valor disponível — FAEC (R$) <input type="number" [readonly]="!podeEditar" [(ngModel)]="o.faec" (ngModelChange)="tick()" /></label>
      <label class="field">Recursos já comprometidos (R$) <input type="number" [readonly]="!podeEditar" [(ngModel)]="o.comprometido" (ngModelChange)="tick()" /></label>
      <label class="field">Valor estimado da demanda selecionada (R$) <input type="number" [(ngModel)]="demanda" (ngModelChange)="tick()" /></label>
      @if (podeEditar) { <button class="btn" (click)="salvar()">{{ salvo() ? 'Salvo ✓' : 'Salvar orçamento' }}</button> }
    </section>
  </div>

  <section class="card">
    <h2 class="card-title">Consolidação financeira simulada</h2>
    <div class="cons">
      <div><small>Recursos informados</small><b>{{ f.brl(c().recursos) }}</b></div>
      <div><small>Saldo não comprometido</small><b>{{ f.brl(c().livre) }}</b></div>
      <div><small>Demanda estimada</small><b>{{ f.brl(c().demanda) }}</b></div>
      <div><small>Saldo projetado</small><b [class.erro]="c().saldo < 0">{{ f.brl(c().saldo) }}</b></div>
    </div>
    <div class="cob" aria-live="polite"><span>Cobertura financeira teórica</span><b>{{ f.pct(c().cobertura) }}</b></div>
    <div class="bar" aria-hidden="true"><div [style.width.%]="Math.min(100, c().cobertura)"></div></div>
    @if (c().saldo < 0) { <p class="erro">Déficit projetado de {{ f.brl(-c().saldo) }}</p> }
    @else { <p class="ok">Superávit projetado de {{ f.brl(c().saldo) }}</p> }
  </section>

  <section class="card">
    <h2 class="card-title">Demanda por procedimento (SIGTAP)</h2>
    <p class="card-sub">Pacientes em aberto (aguardando análise, aguardando vaga ou devolvidos). Marque os procedimentos para compor a “demanda selecionada”.</p>
    <div class="table-wrap"><table class="grid stack">
      <thead><tr><th></th><th>Procedimento</th><th>Código SIGTAP</th><th class="num">Pacientes na fila</th><th class="num">Valor SIGTAP</th><th class="num">Demanda financeira</th><th class="num">Recurso elegível</th><th class="num">Saldo</th></tr></thead>
      <tbody>
        @for (l of linhas(); track l.procedimentoId) {
          <tr><td data-label="Incluir"><input type="checkbox" [attr.aria-label]="'Incluir ' + l.procedimento + ' na demanda'" [checked]="marcados().has(l.procedimentoId)" (change)="toggle(l.procedimentoId)" /></td>
            <td data-label="Procedimento">{{ l.procedimento }}</td><td data-label="Código SIGTAP" class="tnum">{{ f.sigtap(l.sigtapCodigo) }}</td><td class="num" data-label="Pacientes">{{ f.int(l.pacientes) }}</td><td class="num" data-label="Valor SIGTAP">{{ f.brl(l.valor) }}</td>
            <td class="num" data-label="Demanda">{{ f.brl(l.demanda) }}</td><td class="num" data-label="Recurso elegível">{{ f.brl(rateio(l)) }}</td>
            <td class="num" data-label="Saldo" [class.erro]="rateio(l) - l.demanda < 0">{{ f.brl(rateio(l) - l.demanda) }}</td></tr>
        }
        <tr class="tot"><td></td><td>Total</td><td></td><td class="num">{{ f.int(tot().pacientes) }}</td><td></td>
          <td class="num">{{ f.brl(tot().demanda) }}</td><td class="num">{{ f.brl(c().livre) }}</td>
          <td class="num" [class.erro]="c().livre - tot().demanda < 0">{{ f.brl(c().livre - tot().demanda) }}</td></tr>
      </tbody>
    </table></div>
    <p class="muted nota">Recurso elegível = saldo não comprometido rateado proporcionalmente à demanda de cada procedimento.</p>
  </section>`,
  styles: [`
  :host { display: flex; flex-direction: column; gap: var(--s5); }
  section.card { display: flex; flex-direction: column; gap: 14px; }
  .card-sub { margin: 0; }
  .ht { display: flex; justify-content: space-between; align-items: flex-start; }
  .dois { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: var(--s4); }
  .meta { display: flex; justify-content: space-between; font-weight: 500; }
  .range { width: 100%; accent-color: var(--brand-700); }
  .escala { display: flex; justify-content: space-between; color: var(--ink-2); font-size: .85rem; }
  .res { display: flex; flex-direction: column; gap: 4px; }
  .res b { font-family: var(--font-display); font-size: 2rem; font-weight: 600; }
  .cons { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--s4) var(--s6); }
  .cons div { display: flex; flex-direction: column; gap: 4px; }
  .cons small { color: var(--ink-2); }
  .cons b { font-family: var(--font-display); font-size: 1.5rem; font-weight: 600; }
  .cob { display: flex; justify-content: space-between; font-weight: 700; border-top: 1px solid var(--line); padding-top: var(--s4); }
  .bar { height: 12px; background: var(--brand-50); border-radius: 6px; overflow: hidden; }
  .bar div { height: 100%; background: linear-gradient(90deg, var(--d3), var(--accent)); border-radius: 6px; transition: width .5s var(--ease); }
  .erro, .ok { margin: 0; }
  .tot td { font-weight: 700; }
  .nota { font-size: 13px; margin: 0; }
  `],
})
export class FinanceiroComponent {
  private api = inject(Api);
  podeEditar = inject(AuthService).pode('financeiro.editar');
  f = fmt;
  Math = Math;
  linhas = signal<LinhaFin[]>([]);
  marcados = signal<Set<number>>(new Set());
  periodo = signal<'m' | 'a'>('m');
  versao = signal(0);
  salvo = signal(false);
  o: Orcamento = { tetoMac: 0, atencaoEspecializada: 0, faec: 0, comprometido: 0 };
  demanda = 0;
  simId = '';
  simQtd = 0;
  simValor = 0;
  simMeta = 100;

  tot = computed(() => {
    const sel = this.linhas().filter((l) => this.marcados().has(l.procedimentoId));
    return { pacientes: sel.reduce((a, l) => a + l.pacientes, 0), demanda: sel.reduce((a, l) => a + l.demanda, 0) };
  });

  c = computed(() => {
    this.versao();
    const k = this.periodo() === 'a' ? 12 : 1;
    const recursos = (Number(this.o.tetoMac) + Number(this.o.atencaoEspecializada) + Number(this.o.faec)) * k;
    const livre = recursos - Number(this.o.comprometido) * k;
    const demanda = Number(this.demanda);
    const saldo = livre - demanda;
    return { recursos, livre, demanda, saldo, cobertura: demanda > 0 ? (livre / demanda) * 100 : 100 };
  });

  constructor() {
    this.api.financeiro().subscribe((r) => {
      this.o = r.orcamento;
      this.linhas.set(r.linhas);
      this.marcados.set(new Set(r.linhas.slice(0, 3).map((l) => l.procedimentoId)));
      this.demanda = Math.round(this.tot().demanda * 100) / 100;
      if (r.linhas[0]) { this.simId = String(r.linhas[0].procedimentoId); this.selecionarSim(); }
      this.tick();
    });
  }
  tick() { this.versao.update((v) => v + 1); this.salvo.set(false); }
  selecionarSim() {
    const l = this.linhas().find((x) => String(x.procedimentoId) === String(this.simId));
    if (l) { this.simQtd = l.pacientes; this.simValor = l.valor; }
  }
  toggle(id: number) {
    const s = new Set(this.marcados());
    s.has(id) ? s.delete(id) : s.add(id);
    this.marcados.set(s);
    this.demanda = Math.round(this.tot().demanda * 100) / 100;
    this.tick();
  }
  rateio(l: LinhaFin) {
    const t = this.tot().demanda;
    return this.marcados().has(l.procedimentoId) && t > 0 ? Math.max(0, this.c().livre) * (l.demanda / t) : 0;
  }
  salvar() { this.api.salvarOrcamento(this.o).subscribe(() => this.salvo.set(true)); }
}
