import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  Api, AuthService, GuiaDetalhe, GuiaResumo, ORIGEM_LABEL, Paciente, STATUS_ABERTOS, STATUS_LABEL, Status, erroApi, fmt,
  prioClasse, prioLabel, transicoes,
} from '../core/api';

@Component({
  selector: 'app-paciente',
  standalone: true,
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  @if (paciente(); as p) {
  <div class="page">
    <header class="page-head">
      <div><span class="eyebrow">Ficha da paciente</span><h1>{{ p.nome }}</h1>
        <p class="tnum">CPF {{ f.cpf(p.cpf) }} · CNS {{ p.cns ?? '—' }} · Nasc. {{ f.data(p.nascimento) }} · Tel. {{ p.telefone ?? '—' }}
          @if (p.nomeMae) { · Mãe: {{ p.nomeMae }} }</p></div>
    </header>

    <div class="cols-p">
      <section class="card" aria-labelledby="t-guias">
        <h2 id="t-guias" class="card-title">Guias ({{ guias().length }})</h2>
        <ul class="guias" role="list">
          @for (g of guias(); track g.id) {
            <li><button type="button" [attr.aria-current]="g.id === sel()?.id ? 'true' : null" (click)="selecionar(g.id)">
              <b>{{ g.procedimento }}</b>
              <span class="tnum">{{ g.numero }} · {{ f.data(g.dataEntrada) }}</span>
              <span class="badge st-{{ g.status }}">{{ st[g.status] }}</span>
            </button></li>
          }
        </ul>
      </section>

      @if (sel(); as g) {
      <div class="stack">
        <section class="card hero" aria-labelledby="t-pos">
          <h2 id="t-pos" class="sr-only">Situação na fila</h2>
          @if (aberto(g.status) && g.posicao) {
            <figure class="ring" role="img"
              [attr.aria-label]="'Posição ' + g.posicao + ' de ' + g.totalFila + ' na fila de ' + g.procedimento">
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="52" class="r-bg" />
                <circle cx="60" cy="60" r="52" class="r-fg" [attr.stroke-dasharray]="C" [attr.stroke-dashoffset]="C * (1 - progresso())" />
              </svg>
              <figcaption><b class="tnum">{{ g.posicao }}º</b><span>de {{ f.int(g.totalFila!) }}</span></figcaption>
            </figure>
          } @else {
            <div class="st-big"><span class="badge st-{{ g.status }}">{{ st[g.status] }}</span></div>
          }
          <dl class="facts">
            <div><dt>Procedimento</dt><dd>{{ g.procedimento }}</dd></div>
            <div><dt>Situação</dt><dd><span class="badge st-{{ g.status }}">{{ st[g.status] }}</span>
              <small class="muted"> há {{ g.diasSituacao }} dias</small></dd></div>
            <div><dt>Entrou na fila</dt><dd class="tnum">{{ f.data(g.dataEntrada) }}</dd></div>
            <div><dt>Tempo de espera</dt><dd class="tnum">{{ g.dias }} dias</dd></div>
            <div><dt>Prioridade</dt><dd><span class="badge {{ pc(g.prioridade) }}">{{ pl(g.prioridade) }}</span></dd></div>
            @if (aberto(g.status) && g.posicao) {
              <div><dt>À frente dela</dt><dd class="tnum">{{ f.int(g.posicao - 1) }} pessoas</dd></div>
            }
            <div><dt>Unidade de origem</dt><dd>{{ g.unidade }}@if (g.regiao) { <small class="muted"> · {{ g.regiao }}</small> }</dd></div>
          </dl>
        </section>

        <div class="cols">
          <section class="card" aria-labelledby="t-dados">
            <h2 id="t-dados" class="card-title">Guia {{ g.numero }}</h2>
            <dl class="dl">
              <dt>Origem</dt><dd>{{ origem[g.origem] || g.origem }}</dd>
              <dt>Especialidade</dt><dd>{{ g.especialidade }}</dd>
              <dt>Código SIGTAP</dt><dd class="tnum">{{ f.sigtap(g.sigtapCodigo) }}</dd>
              <dt>CID-10</dt><dd>@if (g.cid) { <b class="tnum">{{ f.cid(g.cid) }}</b> {{ g.cidNome ?? '' }} } @else { — }</dd>
              <dt>Prestador</dt><dd>{{ g.prestador ?? '—' }}</dd>
              <dt>Médico solicitante</dt><dd>{{ g.medico ?? '—' }}</dd>
              <dt>Data da solicitação</dt><dd class="tnum">{{ f.data(g.dataSolicitacao) }}</dd>
              <dt>Regulador</dt><dd>{{ g.regulador ?? '—' }}@if (g.reguladoEm) { <small class="muted"> em {{ f.dataHora(g.reguladoEm) }}</small> }</dd>
              <dt>Caixa física</dt><dd>{{ g.caixa ?? '—' }}</dd>
              @if (g.duplicada) { <dt>Duplicidade</dt><dd class="erro">Guia repetida para o mesmo procedimento{{ g.duplicadaDe ? ' (ver ' + g.duplicadaDe + ')' : '' }}</dd> }
              <dt>Guia digitalizada</dt>
              <dd>@if (g.anexoUrl) { <a [href]="g.anexoUrl" target="_blank" rel="noopener">Abrir arquivo<span class="sr-only"> (abre em nova aba)</span></a> } @else { Sem anexo }</dd>
            </dl>
            @if (g.anexoUrl && ehImagem(g.anexoUrl)) { <img [src]="g.anexoUrl" [alt]="'Imagem da guia ' + g.numero" class="anexo" /> }

            <h3 class="h-hist">Links de exames</h3>
            <ul class="links" role="list">
              @for (l of g.links; track l.id) {
                <li><a [href]="l.url" target="_blank" rel="noopener noreferrer">{{ l.descricao || l.url }}<span class="sr-only"> (abre em nova aba)</span></a>
                  <small class="muted tnum">{{ f.data(l.criadoEm) }}</small>
                  @if (podeLinks()) { <button type="button" class="btn ghost" (click)="removerLink(g, l.id)" [attr.aria-label]="'Remover link ' + (l.descricao || l.url)">Remover</button> }
                </li>
              } @empty { <li class="muted">Nenhum link.</li> }
            </ul>
            @if (podeLinks()) {
              <div class="add-link">
                <label class="field">Endereço (https) <input type="url" [(ngModel)]="novoUrl" placeholder="https://..." /></label>
                <label class="field">Descrição <input [(ngModel)]="novoDesc" placeholder="ex.: Laudo de ultrassom" /></label>
                <button type="button" class="btn outline" (click)="addLink(g)" [disabled]="!novoUrl.trim()">Adicionar link</button>
              </div>
            }
          </section>

          <section class="card" aria-labelledby="t-st">
            <h2 id="t-st" class="card-title">Situação</h2>
            @if (podeRegular() && g.status === 'AGUARDANDO_ANALISE') {
              <a class="btn" routerLink="/regulacao" [queryParams]="{ guia: g.id }">Regular esta guia</a>
            }
            @if (acoes().length) {
              <div class="st-form">
                <label class="field">Observação
                  <input [(ngModel)]="obs" placeholder="ex.: agendado no Hospital X em 10/12" />
                </label>
                <div class="acoes">
                  @for (a of acoes(); track a.para) {
                    <button class="btn" [class.outline]="a.para === 'AGUARDANDO_VAGA'" type="button" (click)="mudar(g, a.para)" [disabled]="salvando()">{{ a.rotulo }}</button>
                  }
                </div>
              </div>
            } @else if (!(podeRegular() && g.status === 'AGUARDANDO_ANALISE')) {
              <p class="muted">Nenhuma ação disponível para as suas permissões nesta situação.</p>
            }
            @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }
            <p class="sr-only" role="status">{{ msg() }}</p>
            <h3 class="h-hist">Histórico</h3>
            <ol class="hist">
              @for (h of g.historico; track $index) {
                <li>
                  @if (h.tipo === 'PRIORIDADE') {
                    <span class="tag">Classificação</span> <span class="badge {{ pc(h.prioridade) }}">{{ pl(h.prioridade) }}</span>
                  } @else if (h.status) {
                    <span class="badge st-{{ h.status }}">{{ st[h.status] }}</span>
                  }
                  <span class="tnum">{{ f.dataHora(h.data) }}</span> · {{ h.usuario }}
                  @if (h.justificativa) { <span class="obs">Justificativa: {{ h.justificativa }}</span> }
                  @if (h.observacao) { <span class="obs">{{ h.observacao }}</span> }</li>
              }
            </ol>
          </section>
        </div>
      </div>
      }
    </div>
  </div>
  }`,
  styles: [`
  .cols-p { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: var(--s5); align-items: start; }
  .stack { display: flex; flex-direction: column; gap: var(--s5); min-width: 0; }
  .guias { list-style: none; margin: var(--s3) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
  .guias button { all: unset; box-sizing: border-box; width: 100%; cursor: pointer; display: flex; flex-direction: column; gap: 4px;
    border: 1px solid var(--line); border-radius: var(--r); padding: var(--s3); }
  .guias button:hover { border-color: var(--brand-600); }
  .guias button:focus-visible { box-shadow: var(--focus); }
  .guias button[aria-current='true'] { border-color: var(--accent-ink); background: var(--accent-soft); }
  .guias span { font-size: .85rem; color: var(--ink-2); }
  .guias .badge { align-self: flex-start; }
  .hero { display: grid; grid-template-columns: auto 1fr; gap: var(--s6); align-items: center;
    background: linear-gradient(135deg, var(--surface) 55%, var(--accent-soft)); }
  .ring { position: relative; width: 168px; height: 168px; margin: 0; }
  .ring svg { width: 100%; height: 100%; transform: rotate(-90deg); }
  .r-bg { fill: none; stroke: var(--brand-50); stroke-width: 10; }
  .r-fg { fill: none; stroke: var(--accent); stroke-width: 10; stroke-linecap: round; transition: stroke-dashoffset 1s var(--ease); }
  .ring figcaption { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; }
  .ring b { font-family: var(--font-display); font-size: 2.6rem; font-weight: 600; color: var(--brand-800); line-height: 1; }
  .ring span { color: var(--ink-2); font-size: .9rem; }
  .st-big .badge { font-size: 1.1rem; padding: 8px 16px; }
  .facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: var(--s4) var(--s5); margin: 0; }
  .facts dt { font-size: .8rem; color: var(--ink-2); text-transform: uppercase; letter-spacing: .06em; }
  .facts dd { margin: 2px 0 0; font-weight: 700; font-size: 1.05rem; }
  .dl { display: grid; grid-template-columns: minmax(120px, auto) 1fr; gap: var(--s2) var(--s4); margin: var(--s3) 0 0; }
  .dl dt { color: var(--ink-2); } .dl dd { margin: 0; }
  .anexo { max-width: 100%; max-height: 420px; margin-top: var(--s4); border: 1px solid var(--line); border-radius: var(--r-sm); }
  .links { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
  .links li { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; overflow-wrap: anywhere; }
  .add-link { display: grid; grid-template-columns: 1fr; gap: var(--s3); margin-top: var(--s3); }
  .add-link .btn { justify-self: start; }
  .st-form { display: grid; grid-template-columns: 1fr; gap: var(--s3); margin-top: var(--s3); }
  .acoes { display: flex; flex-wrap: wrap; gap: var(--s2); }
  .h-hist { margin: var(--s5) 0 var(--s2); }
  .hist { padding-left: var(--s5); margin: 0; display: flex; flex-direction: column; gap: var(--s3); }
  .hist li { line-height: 1.6; }
  .tag { font-size: .78rem; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--ink-2); }
  .obs { display: block; color: var(--ink-2); font-style: italic; }
  @media (max-width: 1100px) { .cols-p { grid-template-columns: 1fr; } }
  @media (max-width: 640px) { .hero { grid-template-columns: 1fr; justify-items: center; text-align: center; } .ring { width: 144px; height: 144px; } }
  `],
})
export class PacienteComponent {
  private api = inject(Api);
  private auth = inject(AuthService);
  private router = inject(Router);
  id = input('');
  guia = input('');
  f = fmt;
  st = STATUS_LABEL;
  origem = ORIGEM_LABEL as Record<string, string>;
  pl = prioLabel;
  pc = prioClasse;
  C = 2 * Math.PI * 52;
  paciente = signal<Paciente | null>(null);
  guias = signal<GuiaResumo[]>([]);
  sel = signal<GuiaDetalhe | null>(null);
  msg = signal('');
  erro = signal('');
  salvando = signal(false);
  obs = '';
  novoUrl = '';
  novoDesc = '';
  podeLinks = () => this.auth.pode('guia.anexar');
  podeRegular = () => this.auth.pode('guia.regular');
  acoes = computed(() => { const g = this.sel(); return g ? transicoes(g.status, (p) => this.auth.pode(p)) : []; });
  /** Quanto da fila já ficou para trás (1 = é a próxima). */
  progresso = computed(() => {
    const g = this.sel();
    return g?.posicao && g.totalFila ? Math.max(0.03, 1 - (g.posicao - 1) / g.totalFila) : 0;
  });

  constructor() { effect(() => this.carregar(this.id(), this.guia()), { allowSignalWrites: true }); }

  aberto(s: Status) { return STATUS_ABERTOS.includes(s); }
  carregar(id: string, guia: string) {
    if (!id) return;
    this.api.paciente(id).subscribe((r) => {
      this.paciente.set(r.paciente);
      this.guias.set(r.guias);
      const alvo = guia && r.guias.some((g) => g.id === guia) ? guia : r.guias[0]?.id;
      if (alvo) this.selecionar(alvo);
    });
  }
  selecionar(id: string) {
    this.erro.set('');
    this.api.guia(id).subscribe((g) => { this.sel.set(g); this.obs = ''; });
  }
  mudar(g: GuiaDetalhe, para: Status) {
    this.erro.set('');
    this.salvando.set(true);
    this.api.mudarStatus(g.id, para, this.obs).subscribe({
      next: () => {
        this.salvando.set(false);
        this.msg.set(`Situação alterada para ${this.st[para]}.`);
        this.router.navigate([], { queryParams: { guia: g.id }, replaceUrl: true });
        this.carregar(this.id(), g.id);
      },
      error: (e) => { this.salvando.set(false); this.erro.set(erroApi(e)); },
    });
  }
  addLink(g: GuiaDetalhe) {
    const url = this.novoUrl.trim();
    this.erro.set('');
    if (!/^https:\/\/\S+$/i.test(url)) { this.erro.set('O link deve começar com https://'); return; }
    this.api.addLink(g.id, { url, descricao: this.novoDesc.trim() || undefined }).subscribe({
      next: () => { this.novoUrl = ''; this.novoDesc = ''; this.msg.set('Link adicionado.'); this.selecionar(g.id); },
      error: (e) => this.erro.set(erroApi(e)),
    });
  }
  removerLink(g: GuiaDetalhe, linkId: number | string) {
    this.api.removerLink(g.id, linkId).subscribe({
      next: () => { this.msg.set('Link removido.'); this.selecionar(g.id); },
      error: (e) => this.erro.set(erroApi(e)),
    });
  }
  ehImagem(u: string) { return /\.(png|jpe?g|webp|gif)(\?|$)/i.test(u); }
}
