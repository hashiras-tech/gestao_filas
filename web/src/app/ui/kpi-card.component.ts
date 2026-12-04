import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconComponent } from '../core/icon.component';

export type Tom = 'd1' | 'd2' | 'd3' | 'd4';

@Component({
  selector: 'app-kpi-card',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="kpi" [attr.data-tom]="tom()">
      <span class="ic" aria-hidden="true"><app-icon [name]="icon()" [size]="22" /></span>
      <h2 class="label">{{ label() }}</h2>
      <p class="value tnum">{{ value() }}</p>
      <p class="hint">{{ hint() }}</p>
    </article>
  `,
  styles: [`
    .kpi {
      --c: var(--d1);
      position: relative; height: 100%; container-type: inline-size;
      display: grid; grid-template-columns: auto 1fr; grid-template-areas: 'ic label' 'value value' 'hint hint';
      align-items: center; column-gap: var(--s3); row-gap: var(--s1);
      padding: var(--s5); background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg);
      box-shadow: var(--shadow); overflow: hidden;
    }
    /* Assinatura visual: régua de luz no topo, na cor do indicador */
    .kpi::before {
      content: ''; position: absolute; inset: 0 0 auto 0; height: 3px;
      background: linear-gradient(90deg, var(--c), color-mix(in srgb, var(--c) 10%, transparent));
    }
    .kpi[data-tom='d2'] { --c: var(--d2); }
    .kpi[data-tom='d3'] { --c: var(--d3); }
    .kpi[data-tom='d4'] { --c: var(--d4); }
    .ic {
      grid-area: ic; width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center;
      color: var(--c); background: color-mix(in srgb, var(--c) 12%, var(--surface));
    }
    .label { grid-area: label; font-family: var(--font-body); font-size: .9rem; font-weight: 700; color: var(--ink-2); }
    .value {
      grid-area: value; margin: var(--s3) 0 0; font-family: var(--font-display); font-weight: 600;
      font-size: clamp(1.3rem, 11cqi, 2.2rem); letter-spacing: -0.02em; color: var(--ink); line-height: 1.1; white-space: nowrap;
    }
    .hint { grid-area: hint; margin: 0; font-size: .88rem; color: var(--ink-2); }
  `],
})
export class KpiCardComponent {
  label = input.required<string>();
  value = input.required<string>();
  hint = input('');
  icon = input('info');
  tom = input<Tom>('d1');
}
