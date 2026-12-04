import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AcaoRegulacao, Api, GuiaDetalhe, GuiaResumo, Meta, PRIORIDADES, Page, STATUS_LABEL, erroApi, fmt, prioClasse, prioLabel,
} from '../core/api';

@Component({
  selector: 'app-regulacao',
  standalone: true,
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="page">
    <header class="page-head">
      <div><span class="eyebrow">Regulação</span><h1>Análise de guias</h1>
        <p>Guias aguardando análise, das mais antigas na situação para as mais recentes. Defina a prioridade e decida.</p></div>
    </header>

    <div class="reg">
      <section class="card lista" aria-labelledby="t-lista">
        <h2 id="t-lista" class="card-title">Aguardando análise ({{ page()?.total ?? 0 }})</h2>
        <div class="filtros">
          <label class="field">Procedimento
            <select [ngModel]="proc()" (ngModelChange)="proc.set($event); ir(1)">
              <option value="">Todos</option>
              @for (p of meta()?.procedimentos; track p.id) { <option [value]="p.id">{{ p.nome }}</option> }
            </select>
          </label>
          <label class="field">Unidade de origem
            <select [ngModel]="unidade()" (ngModelChange)="unidade.set($event); ir(1)">
              <option value="">Todas</option>
              @for (u of meta()?.unidades; track u.id) { <option [value]="u.id">{{ u.nome }}</option> }
            </select>
          </label>
        </div>
        <ul class="itens" role="list">
          @for (g of page()?.items; track g.id) {
            <li><button type="button" [attr.aria-current]="g.id === sel()?.id ? 'true' : null" (click)="abrir(g.id)">
              <b>{{ g.pacienteNome }}</b>
              <span>{{ g.procedimento }}</span>
              <span class="tnum">{{ g.unidade }} · há {{ g.diasSituacao }} dias · entrada {{ f.data(g.dataEntrada) }}</span>
              <span class="badge {{ pc(g.prioridade) }}">{{ pl(g.prioridade) }}</span>
            </button></li>
          } @empty { <li class="muted">Nenhuma guia aguardando análise.</li> }
        </ul>
        @if (page(); as p) {
          @if (p.total > p.size) {
            <nav class="pager" aria-label="Paginação">
              <button class="btn outline" type="button" [disabled]="p.page <= 1" (click)="ir(p.page - 1)">Anterior</button>
              <span class="muted">página {{ p.page }}</span>
              <button class="btn outline" type="button" [disabled]="p.page * p.size >= p.total" (click)="ir(p.page + 1)">Próxima</button>
            </nav>
          }
        }
      </section>

      @if (sel(); as g) {
      <div class="stack">
        <section class="card" aria-labelledby="t-guia">
          <div class="cab">
            <h2 id="t-guia" class="card-title">{{ g.pacienteNome }} — guia {{ g.numero }}</h2>
            <span class="badge st-{{ g.status }}">{{ st[g.status] }}</span>
          </div>
          <dl class="dl">
            <dt>CPF</dt><dd class="tnum">{{ f.cpf(g.cpf) }} · nasc. {{ f.data(g.nascimento) }}</dd>
            <dt>Procedimento</dt><dd>{{ g.procedimento }} <small class="muted tnum">{{ f.sigtap(g.sigtapCodigo) }}</small></dd>
            <dt>Especialidade</dt><dd>{{ g.especialidade }}</dd>
            <dt>CID-10</dt><dd>@if (g.cid) { <b class="tnum">{{ f.cid(g.cid) }}</b> {{ g.cidNome ?? '' }} } @else { — }</dd>
            <dt>Unidade de origem</dt><dd>{{ g.unidade }}@if (g.regiao) { · {{ g.regiao }} }</dd>
            <dt>Prestador</dt><dd>{{ g.prestador ?? '—' }}</dd>
            <dt>Médico solicitante</dt><dd>{{ g.medico ?? '—' }}</dd>
            <dt>Solicitação / entrada</dt><dd class="tnum">{{ f.data(g.dataSolicitacao) }} / {{ f.data(g.dataEntrada) }} ({{ g.dias }} dias)</dd>
            <dt>Origem</dt><dd>{{ g.origem === 'ACERVO' ? 'Acervo (papel)' : 'Digital' }}</dd>
            @if (g.duplicada) { <dt>Duplicidade</dt><dd class="erro">Guia repetida para o mesmo procedimento</dd> }
            <dt>Guia digitalizada</dt>
            <dd>@if (g.anexoUrl) { <a [href]="g.anexoUrl" target="_blank" rel="noopener">Abrir arquivo<span class="sr-only"> (abre em nova aba)</span></a> } @else { Sem anexo }</dd>
            <dt>Links de exames</dt>
            <dd>
              @for (l of g.links; track l.id) {
                <a class="lk" [href]="l.url" target="_blank" rel="noopener noreferrer">{{ l.descricao || l.url }}<span class="sr-only"> (abre em nova aba)</span></a>
              } @empty { Nenhum }
            </dd>
          </dl>
          @if (g.anexoUrl && ehImagem(g.anexoUrl)) { <img [src]="g.anexoUrl" [alt]="'Imagem da guia ' + g.numero" class="anexo" /> }
          <p><a [routerLink]="['/pacientes', g.pacienteId]" [queryParams]="{ guia: g.id }">Abrir ficha completa da paciente</a></p>
        </section>

        <section class="card" aria-labelledby="t-dec">
          <h2 id="t-dec" class="card-title">Decisão</h2>
          <div class="dec">
            <label class="field">Prioridade
              <select [(ngModel)]="prioridade">
                <option [ngValue]="null">Sem classificação</option>
                @for (p of prioridades; track p.v) { <option [ngValue]="p.v">{{ p.nome }}</option> }
              </select>
            </label>
            <label class="field">Justificativa / motivo
              <textarea rows="3" [(ngModel)]="justificativa" aria-describedby="j-dica"></textarea>
              <small id="j-dica" class="muted">Obrigatória para devolver, indeferir ou alterar uma prioridade já definida.</small>
            </label>
          </div>
          <div class="acoes">
            <button class="btn" type="button" (click)="agir(g, 'APROVAR')" [disabled]="salvando() || !prioridade">Aprovar</button>
            <button class="btn outline" type="button" (click)="agir(g, 'PRIORIDADE')"
                    [disabled]="salvando() || !prioridade || prioridade === g.prioridade">Só salvar prioridade</button>
            <button class="btn outline" type="button" (click)="agir(g, 'DEVOLVER')" [disabled]="salvando()">Devolver</button>
            <button class="btn outline perigo" type="button" (click)="agir(g, 'INDEFERIR')" [disabled]="salvando()">Indeferir</button>
          </div>
          @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }
          <p class="ok" role="status">{{ msg() }}</p>

          <h3 class="h-hist">Histórico</h3>
          <ol class="hist">
            @for (h of g.historico; track $index) {
              <li>
                @if (h.tipo === 'PRIORIDADE') { <span class="badge {{ pc(h.prioridade) }}">{{ pl(h.prioridade) }}</span> }
                @else if (h.status) { <span class="badge st-{{ h.status }}">{{ st[h.status] }}</span> }
                <span class="tnum">{{ f.dataHora(h.data) }}</span> · {{ h.usuario }}
                @if (h.justificativa) { <span class="obs">{{ h.justificativa }}</span> }
                @if (h.observacao) { <span class="obs">{{ h.observacao }}</span> }
              </li>
            }
          </ol>
        </section>
      </div>
      } @else {
        <section class="card"><p class="muted">Selecione uma guia na lista para analisar.</p>
          @if (msg()) { <p class="ok" role="status">{{ msg() }}</p> }
          @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }</section>
      }
    </div>
  </div>`,
  styles: [`
  .reg { display: grid; grid-template-columns: 340px minmax(0, 1fr); gap: var(--s5); align-items: start; }
  .stack { display: flex; flex-direction: column; gap: var(--s5); min-width: 0; }
  .filtros { display: grid; gap: var(--s3); margin: var(--s3) 0; }
  .itens { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); max-height: 70vh; overflow: auto; }
  .itens button { all: unset; box-sizing: border-box; width: 100%; cursor: pointer; display: flex; flex-direction: column; gap: 4px;
    border: 1px solid var(--line); border-radius: var(--r); padding: var(--s3); }
  .itens button:hover { border-color: var(--brand-600); }
  .itens button:focus-visible { box-shadow: var(--focus); }
  .itens button[aria-current='true'] { border-color: var(--accent-ink); background: var(--accent-soft); }
  .itens span { font-size: .85rem; color: var(--ink-2); }
  .itens .badge { align-self: flex-start; }
  .pager { display: flex; align-items: center; gap: var(--s3); margin-top: var(--s3); }
  .cab { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); flex-wrap: wrap; }
  .dl { display: grid; grid-template-columns: minmax(140px, auto) 1fr; gap: var(--s2) var(--s4); margin: var(--s3) 0 0; }
  .dl dt { color: var(--ink-2); } .dl dd { margin: 0; overflow-wrap: anywhere; }
  .lk { display: block; }
  .anexo { max-width: 100%; max-height: 520px; margin-top: var(--s4); border: 1px solid var(--line); border-radius: var(--r-sm); }
  .dec { display: grid; grid-template-columns: 1fr 2fr; gap: var(--s4); margin-top: var(--s3); }
  textarea { width: 100%; font: inherit; }
  .acoes { display: flex; flex-wrap: wrap; gap: var(--s2); margin-top: var(--s4); }
  .perigo { color: var(--danger); border-color: var(--danger); }
  .ok:empty { display: none; }
  .h-hist { margin: var(--s5) 0 var(--s2); }
  .hist { padding-left: var(--s5); margin: 0; display: flex; flex-direction: column; gap: var(--s3); }
  .obs { display: block; color: var(--ink-2); font-style: italic; }
  @media (max-width: 1100px) { .reg { grid-template-columns: 1fr; } .itens { max-height: 40vh; } }
  @media (max-width: 640px) { .dec { grid-template-columns: 1fr; } }
  `],
})
export class RegulacaoComponent implements OnInit {
  private api = inject(Api);
  guia = input<string>(); // ?guia=
  f = fmt;
  st = STATUS_LABEL;
  pl = prioLabel;
  pc = prioClasse;
  prioridades = PRIORIDADES;
  meta = signal<Meta | null>(null);
  page = signal<Page<GuiaResumo> | null>(null);
  sel = signal<GuiaDetalhe | null>(null);
  proc = signal('');
  unidade = signal('');
  salvando = signal(false);
  erro = signal('');
  msg = signal('');
  prioridade: number | null = null;
  justificativa = '';

  ngOnInit() {
    this.api.meta().subscribe((m) => this.meta.set(m));
    this.ir(1);
    if (this.guia()) this.abrir(this.guia()!);
  }
  ir(page: number) {
    this.api.guias({ status: 'AGUARDANDO_ANALISE', procedimentoId: this.proc(), unidadeId: this.unidade(), ordem: 'situacao', page, size: 30 })
      .subscribe((p) => this.page.set(p));
  }
  abrir(id: string) {
    this.erro.set('');
    this.msg.set('');
    this.api.guia(id).subscribe({
      next: (g) => { this.sel.set(g); this.prioridade = g.prioridade; this.justificativa = ''; },
      error: (e) => this.erro.set(erroApi(e)),
    });
  }
  agir(g: GuiaDetalhe, acao: AcaoRegulacao) {
    this.erro.set('');
    this.msg.set('');
    const just = this.justificativa.trim();
    if ((acao === 'DEVOLVER' || acao === 'INDEFERIR') && !just) { this.erro.set('Informe o motivo para devolver ou indeferir.'); return; }
    if ((acao === 'APROVAR' || acao === 'PRIORIDADE') && !this.prioridade) { this.erro.set('Defina a prioridade.'); return; }
    if (g.prioridade && this.prioridade !== g.prioridade && !just) { this.erro.set('Justifique a alteração da prioridade já definida.'); return; }
    const body: { acao: AcaoRegulacao; prioridade?: number | null; justificativa?: string } = { acao };
    if (acao === 'APROVAR' || acao === 'PRIORIDADE') body.prioridade = this.prioridade;
    if (just) body.justificativa = just;
    this.salvando.set(true);
    this.api.regular(g.id, body).subscribe({
      next: (r) => {
        this.salvando.set(false);
        if (acao === 'PRIORIDADE') { this.msg.set(`Prioridade salva: ${prioLabel(r.prioridade)}.`); this.abrir(g.id); this.ir(this.page()?.page ?? 1); return; }
        this.sel.set(null);
        this.msg.set(`Guia de ${g.pacienteNome}: ${STATUS_LABEL[r.status]}.`);
        this.ir(this.page()?.page ?? 1);
      },
      error: (e) => { this.salvando.set(false); this.erro.set(erroApi(e)); },
    });
  }
  ehImagem(u: string) { return /\.(png|jpe?g|webp|gif)(\?|$)/i.test(u); }
}
