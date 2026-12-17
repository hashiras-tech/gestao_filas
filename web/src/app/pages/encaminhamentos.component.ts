import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, AuthService, GuiaResumo, Meta, Page, STATUS, STATUS_LABEL } from '../core/api';
import { DataBrDirective } from '../core/data-br.directive';
import { IconComponent } from '../core/icon.component';
import { GuiasTabelaComponent } from './guias-tabela.component';

@Component({
  selector: 'app-encaminhamentos',
  standalone: true,
  imports: [FormsModule, DataBrDirective, RouterLink, IconComponent, GuiasTabelaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="page">
    <header class="page-head">
      <div><span class="eyebrow">Entrada</span><h1>Encaminhamentos recebidos</h1><p>Guias digitalizadas, mais recentes primeiro.</p></div>
      @if (podeCriar) {
        <div class="botoes">
          <a class="btn outline" routerLink="/encaminhamentos/lote"><app-icon name="download" [size]="18" /> Leitura em lote (IA)</a>
          <a class="btn" routerLink="/encaminhamentos/nova"><app-icon name="plus" [size]="18" /> Digitalizar nova guia</a>
        </div>
      }
    </header>
    <section class="card">
      <div class="form-grid f">
        <label class="field">Unidade de origem
          <select [(ngModel)]="unidadeId" (ngModelChange)="ir(1)">
            <option value="">Todas</option>
            @for (u of meta()?.unidades; track u.id) { <option [value]="u.id">{{ u.nome }}</option> }
          </select>
        </label>
        <label class="field">Origem
          <select [(ngModel)]="origem" (ngModelChange)="ir(1)">
            <option value="">Todas</option><option value="ACERVO">Acervo (papel)</option><option value="DIGITAL">Digital</option>
          </select>
        </label>
        <label class="field">Status
          <select [(ngModel)]="status" (ngModelChange)="ir(1)">
            <option value="">Todos</option>
            @for (s of statusL; track s) { <option [value]="s">{{ st[s] }}</option> }
          </select>
        </label>
        <label class="field">De <input dataBr [(ngModel)]="de" (ngModelChange)="ir(1)" /></label>
        <label class="field">Até <input dataBr [(ngModel)]="ate" (ngModelChange)="ir(1)" /></label>
        <label class="field">Caixa física <input [(ngModel)]="caixa" (ngModelChange)="ir(1)" placeholder="ex.: CX-012" /></label>
      </div>
      <app-guias-tabela chave="encaminhamentos" [page]="page()" legenda="Encaminhamentos recebidos" (pagina)="ir($event)" />
    </section>
  </div>`,
  styles: ['.f{margin-bottom:var(--s4)}', '.botoes{display:flex;gap:var(--s3);flex-wrap:wrap}'],
})
export class EncaminhamentosComponent {
  private api = inject(Api);
  meta = signal<Meta | null>(null);
  page = signal<Page<GuiaResumo> | null>(null);
  unidadeId = '';
  de = '';
  ate = '';
  caixa = '';
  origem = '';
  status = '';
  statusL = STATUS;
  st = STATUS_LABEL;
  podeCriar = inject(AuthService).pode('guia.cadastrar');
  constructor() {
    this.api.meta().subscribe((m) => this.meta.set(m));
    this.ir(1);
  }
  ir(page: number) {
    this.api.guias({ unidadeId: this.unidadeId, de: this.de, ate: this.ate, caixa: this.caixa, origem: this.origem, status: this.status, ordem: 'recentes', page, size: 25 })
      .subscribe((p) => this.page.set(p));
  }
}
