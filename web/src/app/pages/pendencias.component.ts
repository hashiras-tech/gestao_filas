import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, AuthService, GuiaDetalhe, GuiaResumo, Meta, Page, erroApi, fmt } from '../core/api';

interface Item { g: GuiaResumo; d: GuiaDetalhe | null; motivo: string; url: string; desc: string; erro: string; }

@Component({
  selector: 'app-pendencias',
  standalone: true,
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="page">
    <header class="page-head">
      <div><span class="eyebrow">Regulação</span><h1>Pendências</h1>
        <p>Guias devolvidas pelo regulador. Elas mantêm o lugar na fila: corrija e reenvie para análise.</p></div>
    </header>
    <section class="card">
      <div class="form-grid f">
        <label class="field">Unidade de origem
          <select [ngModel]="unidade()" (ngModelChange)="unidade.set($event); ir(1)">
            <option value="">Todas</option>
            @for (u of meta()?.unidades; track u.id) { <option [value]="u.id">{{ u.nome }}</option> }
          </select>
        </label>
        <label class="field">Procedimento
          <select [ngModel]="proc()" (ngModelChange)="proc.set($event); ir(1)">
            <option value="">Todos</option>
            @for (p of meta()?.procedimentos; track p.id) { <option [value]="p.id">{{ p.nome }}</option> }
          </select>
        </label>
      </div>
      <p class="muted" aria-live="polite">{{ fm.int(total()) }} guias devolvidas</p>
      <ul class="lista" role="list">
        @for (it of itens(); track it.g.id) {
          <li class="item">
            <div class="topo">
              <div>
                <a [routerLink]="['/pacientes', it.g.pacienteId]" [queryParams]="{ guia: it.g.id }" class="nome">{{ it.g.pacienteNome }}</a>
                <span class="muted"> · {{ it.g.procedimento }} · {{ it.g.unidade }} · guia {{ it.g.numero }}</span>
              </div>
              <span class="dias tnum" [class.alerta]="it.g.diasSituacao >= 7">{{ it.g.diasSituacao }} dias parada</span>
            </div>
            <p class="motivo"><b>Motivo:</b> {{ it.motivo || '—' }}</p>
            @if (it.d?.links?.length) {
              <p class="muted">Links: @for (l of it.d!.links; track l.id) { <a [href]="l.url" target="_blank" rel="noopener noreferrer">{{ l.descricao || l.url }}</a>{{ $last ? '' : ', ' }} }</p>
            }
            @if (podeLinks || podeReenviar) {
              <div class="acoes">
                @if (podeLinks) {
                  <label class="field">Novo link (https) <input type="url" [(ngModel)]="it.url" placeholder="https://..." [name]="'u' + it.g.id" /></label>
                  <label class="field">Descrição <input [(ngModel)]="it.desc" [name]="'d' + it.g.id" /></label>
                  <button type="button" class="btn outline" (click)="addLink(it)" [disabled]="!it.url.trim()">Adicionar link</button>
                }
                @if (podeReenviar) { <button type="button" class="btn" (click)="reenviar(it)">Reenviar para análise</button> }
              </div>
            }
            @if (it.erro) { <p class="erro" role="alert">{{ it.erro }}</p> }
          </li>
        } @empty { <li class="muted">Nenhuma pendência.</li> }
      </ul>
      @if (total() > size) {
        <nav class="pager" aria-label="Paginação">
          <button class="btn outline" type="button" [disabled]="pagina() <= 1" (click)="ir(pagina() - 1)">Anterior</button>
          <span class="muted">página {{ pagina() }}</span>
          <button class="btn outline" type="button" [disabled]="pagina() * size >= total()" (click)="ir(pagina() + 1)">Próxima</button>
        </nav>
      }
      <p class="sr-only" role="status">{{ msg() }}</p>
    </section>
  </div>`,
  styles: [`
  .f { margin-bottom: var(--s4); }
  .lista { list-style: none; margin: var(--s3) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--s3); }
  .item { border: 1px solid var(--line); border-radius: var(--r); padding: var(--s4); display: flex; flex-direction: column; gap: var(--s2); }
  .topo { display: flex; justify-content: space-between; gap: var(--s3); flex-wrap: wrap; align-items: baseline; }
  .nome { font-weight: 700; }
  .dias { font-weight: 700; color: var(--ink-2); }
  .dias.alerta { color: var(--danger); }
  .motivo { margin: 0; }
  .acoes { display: grid; grid-template-columns: 2fr 1.4fr auto auto; gap: var(--s3); align-items: end; }
  .pager { display: flex; align-items: center; gap: var(--s3); margin-top: var(--s4); }
  @media (max-width: 860px) { .acoes { grid-template-columns: 1fr; } }
  `],
})
export class PendenciasComponent implements OnInit {
  private api = inject(Api);
  private auth = inject(AuthService);
  podeLinks = this.auth.pode('guia.anexar');
  podeReenviar = this.auth.pode('guia.reenviar');
  fm = fmt;
  size = 20;
  meta = signal<Meta | null>(null);
  itens = signal<Item[]>([]);
  total = signal(0);
  pagina = signal(1);
  unidade = signal('');
  proc = signal('');
  msg = signal('');

  ngOnInit() {
    this.api.meta().subscribe((m) => this.meta.set(m));
    this.ir(1);
  }
  ir(page: number) {
    this.api.guias({ status: 'DEVOLVIDO', unidadeId: this.unidade(), procedimentoId: this.proc(), ordem: 'situacao', page, size: this.size })
      .subscribe((p: Page<GuiaResumo>) => {
        this.total.set(p.total);
        this.pagina.set(p.page);
        this.itens.set(p.items.map((g) => ({ g, d: null, motivo: '', url: '', desc: '', erro: '' })));
        // O motivo vem do último registro do histórico: busca o detalhe de cada guia da página.
        p.items.forEach((g) => this.detalhe(g.id));
      });
  }
  private detalhe(id: string) {
    this.api.guia(id).subscribe((d) => {
      const ult = [...d.historico].reverse().find((h) => h.tipo === 'STATUS' && h.status === 'DEVOLVIDO') ?? d.historico[d.historico.length - 1];
      const motivo = ult?.justificativa || ult?.observacao || '';
      this.itens.update((l) => l.map((it) => (it.g.id === id ? { ...it, d, motivo } : it)));
    });
  }
  private patch(id: string, mud: Partial<Item>) { this.itens.update((l) => l.map((it) => (it.g.id === id ? { ...it, ...mud } : it))); }
  addLink(it: Item) {
    const url = it.url.trim();
    if (!/^https:\/\/\S+$/i.test(url)) { this.patch(it.g.id, { erro: 'O link deve começar com https://' }); return; }
    this.api.addLink(it.g.id, { url, descricao: it.desc.trim() || undefined }).subscribe({
      next: () => { this.patch(it.g.id, { url: '', desc: '', erro: '' }); this.msg.set('Link adicionado.'); this.detalhe(it.g.id); },
      error: (e) => this.patch(it.g.id, { erro: erroApi(e) }),
    });
  }
  reenviar(it: Item) {
    this.api.mudarStatus(it.g.id, 'AGUARDANDO_ANALISE', 'Reenviado após correção da pendência').subscribe({
      next: () => { this.msg.set(`Guia de ${it.g.pacienteNome} reenviada para análise.`); this.ir(this.pagina()); },
      error: (e) => this.patch(it.g.id, { erro: erroApi(e) }),
    });
  }
}
