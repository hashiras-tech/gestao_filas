import { Injectable, effect, signal } from '@angular/core';

/** Preferências de acessibilidade persistidas por usuário/navegador. */
@Injectable({ providedIn: 'root' })
export class A11yPrefs {
  textoGrande = signal(this.ler('a11y-texto-grande'));
  contraste = signal(this.ler('a11y-contraste'));

  constructor() {
    effect(() => this.aplicar('a11y-texto-grande', this.textoGrande()));
    effect(() => this.aplicar('a11y-contraste', this.contraste()));
  }

  private ler(k: string): boolean {
    try { return localStorage.getItem(k) === '1'; } catch { return false; }
  }
  private aplicar(k: string, on: boolean) {
    document.documentElement.classList.toggle(k, on);
    try { localStorage.setItem(k, on ? '1' : '0'); } catch { /* armazenamento indisponível */ }
  }
}
