import { Directive, ElementRef, HostListener, Input, forwardRef, inject } from '@angular/core';
import { AbstractControl, ControlValueAccessor, NG_VALIDATORS, NG_VALUE_ACCESSOR, ValidationErrors, Validator } from '@angular/forms';

/** "AAAA-MM-DD" → "DD/MM/AAAA" ('' se vazio ou inválido). */
export function isoParaBr(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** "DD/MM/AAAA" → "AAAA-MM-DD", ou null se não for uma data real (ex.: 31/02). */
export function brParaIso(br: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br);
  if (!m) return null;
  const [d, mes, a] = [+m[1], +m[2], +m[3]];
  const dt = new Date(Date.UTC(a, mes - 1, d));
  if (a < 1900 || dt.getUTCFullYear() !== a || dt.getUTCMonth() !== mes - 1 || dt.getUTCDate() !== d) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Máscara progressiva: só dígitos, com as barras no lugar ("0412" → "04/12"). */
function mascara(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join('/');
}

/**
 * Campo de data sempre em dd/mm/aaaa, independente do idioma do navegador (o <input type="date"> nativo segue o
 * idioma e mostrava mm/dd/aaaa em navegador em inglês). O modelo continua em AAAA-MM-DD, como a API espera.
 *
 *   <input dataBr name="nasc" [(ngModel)]="p.nascimento" required [max]="hoje" />
 *
 * Enquanto a data está incompleta ou é inválida, o modelo fica '' e o campo marca o erro `data`.
 */
@Directive({
  selector: 'input[dataBr]',
  standalone: true,
  host: {
    type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: '10', placeholder: 'dd/mm/aaaa',
    '[attr.aria-invalid]': 'invalida || null',
  },
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DataBrDirective), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => DataBrDirective), multi: true },
  ],
})
export class DataBrDirective implements ControlValueAccessor, Validator {
  private el = inject<ElementRef<HTMLInputElement>>(ElementRef);
  /** Limites em AAAA-MM-DD (opcionais). */
  @Input() min: string | null = null;
  @Input() max: string | null = null;
  invalida = false;
  /** Último valor mandado ao modelo: evita avisar a cada tecla (filtros disparam busca a cada mudança). */
  private ultimo: string | null = null;
  private onChange: (v: string) => void = () => {};
  private onTouched: () => void = () => {};
  private onValidatorChange: () => void = () => {};

  writeValue(v: string | null): void {
    // Não apaga o que a pessoa está digitando quando o modelo volta '' por data incompleta.
    if (!v && this.el.nativeElement.value && !brParaIso(this.el.nativeElement.value)) return;
    this.el.nativeElement.value = isoParaBr(v);
    this.ultimo = v ?? '';
    this.invalida = false;
  }
  registerOnChange(fn: (v: string) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  registerOnValidatorChange(fn: () => void): void { this.onValidatorChange = fn; }
  setDisabledState(d: boolean): void { this.el.nativeElement.disabled = d; }

  @HostListener('input')
  aoDigitar() {
    const input = this.el.nativeElement;
    const txt = mascara(input.value);
    if (txt !== input.value) input.value = txt;
    const valor = brParaIso(txt) ?? '';
    if (valor !== this.ultimo) { this.ultimo = valor; this.onChange(valor); }
    this.onValidatorChange();
  }

  @HostListener('blur')
  aoSair() {
    this.invalida = !!this.el.nativeElement.value && !!this.validate();
    this.onTouched();
  }

  validate(_c?: AbstractControl): ValidationErrors | null {
    const txt = this.el.nativeElement.value;
    if (!txt) return null; // vazio: quem decide é o `required`
    const iso = brParaIso(txt);
    if (!iso) return { data: 'Data inválida (use dd/mm/aaaa)' };
    if (this.min && iso < this.min) return { data: `Data anterior a ${isoParaBr(this.min)}` };
    if (this.max && iso > this.max) return { data: `Data posterior a ${isoParaBr(this.max)}` };
    return null;
  }
}
