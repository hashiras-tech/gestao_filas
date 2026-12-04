import { Component, OnInit, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, AuthService, GuiaResumo, INSTRUMENTOS, Meta, ORIGEM_LABEL, PRIORIDADES, Page, SEM_CLASSIFICACAO, STATUS, STATUS_LABEL, TIPO_LABEL, Tipo, baixar } from '../core/api';
import { IconComponent } from '../core/icon.component';
import { GuiasTabelaComponent } from './guias-tabela.component';

type Filtros = ReturnType<typeof filtrosVazios>;
const filtrosVazios = () => ({
  q: '', especialidadeId: '', tipo: '', procedimentoId: '', unidadeId: '', prioridade: '', regiaoId: '', prestadorId: '', cid: '',
  instrumento: '', origem: '', status: '', dias: '', idadeMin: '', idadeMax: '', esperaMin: '',
});

/** Filtros-chave ficam sempre na tela; os demais o usuário liga em "Escolher filtros" (salvo no navegador). */
const CHAVES: (keyof Filtros)[] = ['q', 'procedimentoId', 'status', 'prioridade'];
const OPCIONAIS: { id: keyof Filtros; nome: string }[] = [
  { id: 'especialidadeId', nome: 'Especialidade' },
  { id: 'tipo', nome: 'Tipo de procedimento' },
  { id: 'unidadeId', nome: 'Unidade de origem' },
  { id: 'regiaoId', nome: 'Região sanitária' },
  { id: 'prestadorId', nome: 'Prestador' },
  { id: 'cid', nome: 'CID-10' },
  { id: 'instrumento', nome: 'Instrumento SIGTAP' },
  { id: 'origem', nome: 'Origem (acervo/digital)' },
  { id: 'dias', nome: 'Período de entrada' },
  { id: 'idadeMin', nome: 'Idade mínima' },
  { id: 'idadeMax', nome: 'Idade máxima' },
  { id: 'esperaMin', nome: 'Espera mínima (dias)' },
];
const PADRAO_OPCIONAIS: (keyof Filtros)[] = ['especialidadeId', 'unidadeId', 'dias'];
const STORAGE = 'filtros-relatorios';

@Component({
  selector: 'app-relatorios',
  standalone: true,
  imports: [FormsModule, IconComponent, GuiasTabelaComponent],
  template: `
  <div class="page">
  <header class="page-head"><div><span class="eyebrow">Análise</span><h1>Relatórios</h1><p>Combine filtros, escolha as colunas e exporte.</p></div>
    <div class="actions no-print">
      <button class="btn outline" (click)="limpar()"><app-icon name="refresh" [size]="18" /> Limpar filtros</button>
      @if (podeExportar) { <button class="btn" (click)="exportar()"><app-icon name="download" [size]="18" /> Exportar Excel</button> }
      <button class="btn outline" (click)="imprimir()">Imprimir / PDF</button>
    </div></header>
  <section class="card filtros no-print" aria-labelledby="t-f">
    <div class="topo">
      <h2 id="t-f" class="card-title"><app-icon name="filter" /> Filtros</h2>
      <button class="btn outline peq" type="button" (click)="dlg.showModal()" aria-haspopup="dialog">
        <app-icon name="gear" [size]="16" /> Escolher filtros ({{ ligados().size }} extras)</button>
    </div>
    <div class="form-grid">
      <label class="field">Paciente / CPF / CNS / nº guia <input [(ngModel)]="f.q" (keyup.enter)="ir(1)" placeholder="ex.: Dani" /></label>
      <label class="field">Procedimento
        <select [(ngModel)]="f.procedimentoId"><option value="">Todos</option>
          @for (p of meta()?.procedimentos; track p.id) { <option [value]="p.id">{{ p.nome }}</option> }</select></label>
      <label class="field">Status
        <select [(ngModel)]="f.status"><option value="">Todos</option><option value="ABERTOS">Todos em aberto</option>
          @for (s of status; track s) { <option [value]="s">{{ st[s] }}</option> }</select></label>
      <label class="field">Prioridade
        <select [(ngModel)]="f.prioridade"><option value="">Todas</option>
          @for (p of prioridades; track p.v) { <option [value]="p.v">{{ p.nome }}</option> }
          <option value="sem">{{ sem }}</option></select></label>

      @for (o of opcionais; track o.id) {
        @if (ligados().has(o.id)) {
          @switch (o.id) {
            @case ('especialidadeId') { <label class="field">Especialidade
              <select [(ngModel)]="f.especialidadeId"><option value="">Todas</option>
                @for (e of meta()?.especialidades; track e.id) { <option [value]="e.id">{{ e.nome }}</option> }</select></label> }
            @case ('tipo') { <label class="field">Tipo de procedimento
              <select [(ngModel)]="f.tipo"><option value="">Todos</option>
                @for (t of tipos; track t) { <option [value]="t">{{ tipoLabel[t] }}</option> }</select></label> }
            @case ('unidadeId') { <label class="field">Unidade de origem
              <select [(ngModel)]="f.unidadeId"><option value="">Todas</option>
                @for (u of meta()?.unidades; track u.id) { <option [value]="u.id">{{ u.nome }}</option> }</select></label> }
            @case ('regiaoId') { <label class="field">Região sanitária
              <select [(ngModel)]="f.regiaoId"><option value="">Todas</option>
                @for (r of meta()?.regioes; track r.id) { <option [value]="r.id">{{ r.nome }}</option> }</select></label> }
            @case ('prestadorId') { <label class="field">Prestador
              <select [(ngModel)]="f.prestadorId"><option value="">Todos</option>
                @for (p of meta()?.prestadores; track p.id) { <option [value]="p.id">{{ p.nome }}</option> }</select></label> }
            @case ('cid') { <label class="field">CID-10 <input [(ngModel)]="f.cid" (keyup.enter)="ir(1)" placeholder="ex.: H25" maxlength="6" /></label> }
            @case ('instrumento') { <label class="field">Instrumento SIGTAP
              <select [(ngModel)]="f.instrumento"><option value="">Todos</option>
                @for (i of instrumentos; track i) { <option [value]="i">{{ i }}</option> }</select></label> }
            @case ('origem') { <label class="field">Origem
              <select [(ngModel)]="f.origem"><option value="">Todas</option>
                <option value="ACERVO">{{ origem.ACERVO }}</option><option value="DIGITAL">{{ origem.DIGITAL }}</option></select></label> }
            @case ('dias') { <label class="field">Período
              <select [(ngModel)]="f.dias"><option value="">Todo o período</option><option value="30">30 dias</option>
                <option value="90">90 dias</option><option value="180">6 meses</option><option value="365">12 meses</option></select></label> }
            @case ('idadeMin') { <label class="field">Idade mínima <input type="number" min="0" [(ngModel)]="f.idadeMin" /></label> }
            @case ('idadeMax') { <label class="field">Idade máxima <input type="number" min="0" [(ngModel)]="f.idadeMax" /></label> }
            @case ('esperaMin') { <label class="field">Espera mínima (dias) <input type="number" min="0" [(ngModel)]="f.esperaMin" /></label> }
          }
        }
      }
      <div class="field fim"><button class="btn" (click)="ir(1)">Aplicar filtros</button></div>
    </div>
  </section>
  <section class="card"><app-guias-tabela chave="relatorios" [page]="page()" legenda="Resultado do relatório" (pagina)="ir($event)" /></section>

  <dialog #dlg class="dlg" aria-labelledby="t-esc" (click)="fora($event, dlg)">
    <div class="dlg-in">
      <header class="dlg-head"><h2 id="t-esc" class="card-title">Escolher filtros</h2>
        <button class="icon-x" type="button" (click)="dlg.close()" aria-label="Fechar">✕</button></header>
      <p class="muted">Paciente, Procedimento, Status e Prioridade são filtros-chave e ficam sempre visíveis. Marque os demais que quer usar.
        Ao desmarcar, o valor daquele filtro é limpo.</p>
      <ul class="lista">
        @for (o of opcionais; track o.id) {
          <li><label><input type="checkbox" [checked]="ligados().has(o.id)" (change)="alternar(o.id)" /> {{ o.nome }}</label></li>
        }
      </ul>
      <div class="acoes">
        <button class="btn" type="button" (click)="dlg.close(); ir(1)">Concluir</button>
        <button class="btn outline" type="button" (click)="restaurar()">Restaurar padrão</button>
      </div>
    </div>
  </dialog>
  </div>`,
  styles: [`
  .fim { justify-content: flex-end; }
  .topo { display: flex; justify-content: space-between; align-items: center; gap: var(--s3); flex-wrap: wrap; margin-bottom: var(--s3); }
  .topo h2 { margin: 0; }
  .peq { min-height: 36px; padding: 0 var(--s3); font-size: .85rem; }
  .dlg { border: 0; padding: 0; border-radius: var(--r); width: min(560px, calc(100vw - 32px)); max-height: calc(100dvh - 48px);
    background: var(--surface); color: var(--ink); box-shadow: 0 30px 60px -20px rgba(8,26,51,.5); }
  .dlg::backdrop { background: rgba(8,26,51,.55); }
  .dlg-in { padding: var(--s5); overflow: auto; max-height: calc(100dvh - 48px); box-sizing: border-box; }
  .dlg-head { display: flex; justify-content: space-between; align-items: center; }
  .dlg-head h2 { margin: 0; }
  .icon-x { all: unset; cursor: pointer; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 10px; }
  .icon-x:hover { background: var(--brand-50); } .icon-x:focus-visible { box-shadow: var(--focus); }
  .lista { list-style: none; margin: var(--s3) 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: var(--s2); }
  .lista label { display: flex; gap: var(--s2); align-items: center; cursor: pointer; }
  .acoes { display: flex; gap: var(--s2); flex-wrap: wrap; }
  `],
})
export class RelatoriosComponent implements OnInit {
  tipo = input<string>(); // ?tipo= vindo do dashboard
  private api = inject(Api);
  podeExportar = inject(AuthService).pode('relatorio.exportar');
  meta = signal<Meta | null>(null);
  page = signal<Page<GuiaResumo> | null>(null);
  tipos: Tipo[] = ['CIRURGIA', 'CONSULTA', 'EXAME', 'OUTRO'];
  tipoLabel = TIPO_LABEL;
  prioridades = PRIORIDADES;
  status = STATUS;
  sem = SEM_CLASSIFICACAO;
  instrumentos = INSTRUMENTOS;
  origem = ORIGEM_LABEL;
  st = STATUS_LABEL;
  opcionais = OPCIONAIS;
  ligados = signal<Set<keyof Filtros>>(this.lerEscolha());
  f: Filtros = filtrosVazios();

  ngOnInit() {
    this.api.meta().subscribe((m) => this.meta.set(m));
    if (this.tipo()) { this.f.tipo = this.tipo()!; this.ligar('tipo'); }
    this.ir(1);
  }
  private lerEscolha(): Set<keyof Filtros> {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE) ?? 'null');
      if (Array.isArray(s)) return new Set(s.filter((id: keyof Filtros) => OPCIONAIS.some((o) => o.id === id)));
    } catch { /* sem storage */ }
    return new Set(PADRAO_OPCIONAIS);
  }
  /** Fecha ao clicar no fundo escuro. Não retorna valor: `false` faria o Angular cancelar o clique (checkbox não marcaria). */
  fora(e: MouseEvent, d: HTMLDialogElement): void { if (e.target === d) d.close(); }
  private gravar() { try { localStorage.setItem(STORAGE, JSON.stringify([...this.ligados()])); } catch { /* ignora */ } }
  private ligar(id: keyof Filtros) { const s = new Set(this.ligados()); s.add(id); this.ligados.set(s); this.gravar(); }
  alternar(id: keyof Filtros) {
    const s = new Set(this.ligados());
    if (s.has(id)) { s.delete(id); this.f[id] = ''; } else s.add(id);
    this.ligados.set(s);
    this.gravar();
  }
  restaurar() {
    for (const o of OPCIONAIS) if (!PADRAO_OPCIONAIS.includes(o.id)) this.f[o.id] = '';
    this.ligados.set(new Set(PADRAO_OPCIONAIS));
    try { localStorage.removeItem(STORAGE); } catch { /* ignora */ }
  }
  /** Só envia os filtros-chave e os opcionais visíveis. */
  private params() {
    const p: Record<string, string> = {};
    for (const k of Object.keys(this.f) as (keyof Filtros)[]) {
      if (CHAVES.includes(k) || this.ligados().has(k)) p[k] = this.f[k];
    }
    if (p['cid']) p['cid'] = p['cid'].replace('.', '').toUpperCase();
    return p;
  }
  ir(page: number) { this.api.guias({ ...this.params(), page, size: 25, ordem: 'fila' }).subscribe((p) => this.page.set(p)); }
  limpar() { this.f = filtrosVazios(); this.ir(1); }
  exportar() { this.api.exportar({ ...this.params(), ordem: 'fila' }).subscribe((b) => baixar(b, `relatorio-fila-${new Date().toISOString().slice(0, 10)}.csv`)); }
  imprimir() { window.print(); }
}
