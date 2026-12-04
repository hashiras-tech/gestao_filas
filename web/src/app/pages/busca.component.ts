import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { Api, GuiaResumo, Page } from '../core/api';
import { GuiasTabelaComponent } from './guias-tabela.component';

@Component({
  selector: 'app-busca',
  standalone: true,
  imports: [GuiasTabelaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="page">
    <header class="page-head"><div><span class="eyebrow">Busca</span><h1>Resultados para “{{ q() }}”</h1></div></header>
    <section class="card"><app-guias-tabela chave="busca" [page]="page()" [mostrarPosicao]="true" [legenda]="'Resultados para ' + q()" /></section>
  </div>`,
})
export class BuscaComponent {
  private api = inject(Api);
  q = input('');
  page = signal<Page<GuiaResumo> | null>(null);
  constructor() {
    effect(() => {
      const q = this.q();
      this.api.buscarPacientes(q).subscribe((items) => this.page.set({ items, total: items.length, page: 1, size: Math.max(1, items.length) }));
    });
  }
}
