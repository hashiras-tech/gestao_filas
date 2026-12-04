import { ChangeDetectionStrategy, Component, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, GuiaResumo, Meta, Page, PRIORIDADES, SEM_CLASSIFICACAO, STATUS_ABERTOS, STATUS_LABEL } from '../core/api';
import { GuiasTabelaComponent } from './guias-tabela.component';

@Component({
  selector: 'app-fila',
  standalone: true,
  imports: [FormsModule, GuiasTabelaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="page">
    <header class="page-head">
      <div><span class="eyebrow">Regulação</span><h1>Fila de Espera</h1>
        <p>Ordem: prioridade clínica (Vermelho → Azul; sem classificação por último) e, depois, data de entrada.</p></div>
    </header>
    <section class="card">
      <div class="form-grid f">
        <label class="field">Procedimento
          <select [ngModel]="proc()" (ngModelChange)="proc.set($event); ir(1)">
            @for (p of meta()?.procedimentos; track p.id) { <option [value]="p.id">{{ p.nome }}</option> }
          </select>
        </label>
        <label class="field">Situação
          <select [ngModel]="status()" (ngModelChange)="status.set($event); ir(1)">
            <option value="ABERTOS">Todas em aberto</option>
            @for (s of abertos; track s) { <option [value]="s">{{ st[s] }}</option> }
          </select>
        </label>
        <label class="field">Prioridade
          <select [ngModel]="prioridade()" (ngModelChange)="prioridade.set($event); ir(1)">
            <option value="">Todas</option>
            @for (p of prioridades; track p.v) { <option [value]="p.v">{{ p.nome }}</option> }
            <option value="sem">{{ sem }}</option>
          </select>
        </label>
        <label class="field">Região sanitária
          <select [ngModel]="regiaoId()" (ngModelChange)="regiaoId.set($event); ir(1)">
            <option value="">Todas</option>
            @for (r of meta()?.regioes; track r.id) { <option [value]="r.id">{{ r.nome }}</option> }
          </select>
        </label>
        <label class="field">Prestador
          <select [ngModel]="prestadorId()" (ngModelChange)="prestadorId.set($event); ir(1)">
            <option value="">Todos</option>
            @for (p of meta()?.prestadores; track p.id) { <option [value]="p.id">{{ p.nome }}</option> }
          </select>
        </label>
      </div>
      <app-guias-tabela chave="fila" [page]="page()" [mostrarPosicao]="true" legenda="Fila de espera ordenada" (pagina)="ir($event)" />
    </section>
  </div>`,
  styles: ['.f{margin-bottom:var(--s4)}'],
})
export class FilaComponent implements OnInit {
  private api = inject(Api);
  procedimentoId = input<string>(); // via query param (?procedimentoId=)
  meta = signal<Meta | null>(null);
  page = signal<Page<GuiaResumo> | null>(null);
  prioridades = PRIORIDADES;
  sem = SEM_CLASSIFICACAO;
  abertos = STATUS_ABERTOS;
  st = STATUS_LABEL;
  proc = signal('');
  prioridade = signal('');
  status = signal('ABERTOS');
  regiaoId = signal('');
  prestadorId = signal('');

  ngOnInit() {
    this.api.meta().subscribe((m) => {
      this.meta.set(m);
      this.proc.set(this.procedimentoId() ?? String(m.procedimentos[0]?.id ?? ''));
      this.ir(1);
    });
  }
  ir(page: number) {
    this.api.guias({
      procedimentoId: this.proc(), prioridade: this.prioridade(), status: this.status(), regiaoId: this.regiaoId(),
      prestadorId: this.prestadorId(), ordem: 'fila', page, size: 25,
    }).subscribe((p) => this.page.set(p));
  }
}
