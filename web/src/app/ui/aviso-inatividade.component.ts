import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { InatividadeService } from '../core/inatividade.service';

/** Aviso modal de sessão prestes a expirar por inatividade. */
@Component({
  selector: 'app-aviso-inatividade',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <dialog #dlg class="ai-dlg" role="alertdialog" aria-modal="true" aria-labelledby="ai-t" aria-describedby="ai-d" (cancel)="cancelar($event)">
    <h2 id="ai-t">Sessão prestes a expirar</h2>
    <p id="ai-d" aria-live="assertive">Sua sessão vai expirar em <b class="tnum">{{ s.segundos() }}s</b> por inatividade.</p>
    <div class="ai-acoes">
      <button type="button" class="btn outline" (click)="sair()">Sair agora</button>
      <button #bt type="button" class="btn" (click)="continuar()">Continuar conectado</button>
    </div>
  </dialog>`,
  styles: [`
  .ai-dlg { border: 0; border-radius: var(--r-lg); padding: var(--s5); width: min(92vw, 440px); background: var(--surface); color: var(--ink); box-shadow: var(--shadow); }
  .ai-dlg::backdrop { background: rgba(4, 20, 30, .55); }
  h2 { margin: 0 0 var(--s3); font-size: 1.25rem; }
  p { margin: 0 0 var(--s5); }
  .ai-acoes { display: flex; justify-content: flex-end; gap: var(--s3); flex-wrap: wrap; }
  `],
})
export class AvisoInatividadeComponent {
  s = inject(InatividadeService);
  private dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  private bt = viewChild.required<ElementRef<HTMLButtonElement>>('bt');

  constructor() {
    effect(() => {
      const d = this.dlg().nativeElement;
      if (this.s.aviso()) {
        if (!d.open) { d.showModal(); queueMicrotask(() => this.bt().nativeElement.focus()); }
      } else if (d.open) d.close();
    });
  }
  cancelar(e: Event): void { e.preventDefault(); this.continuar(); }
  continuar(): void { this.s.continuar(); }
  sair(): void { this.s.sairAgora(); }
}
