import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { Observable, Subscription, isObservable } from 'rxjs';
import { erroApi } from '../core/api';

export type TipoCampo =
  | 'text' | 'email' | 'number' | 'date' | 'textarea' | 'select' | 'checkbox' | 'switch' | 'password' | 'cnpj' | 'multiselect';

export interface OpcaoCampo { valor: unknown; rotulo: string; descricao?: string | null; grupo?: string; }
export type Valores = Record<string, any>;
/** Contexto das regras condicionais: valores atuais do formulário e se é edição. */
export type Regra = (valores: Valores, editando: boolean) => boolean;

export interface CampoForm {
  nome: string;
  rotulo: string;
  tipo: TipoCampo;
  obrigatorio?: boolean;
  min?: number; max?: number;
  minLength?: number; maxLength?: number;
  pattern?: string | RegExp;
  /** Mensagem quando o `pattern` falha. */
  mensagemPattern?: string;
  dica?: string;
  placeholder?: string;
  autocomplete?: string;
  /** Ocupa as duas colunas do grid. */
  larguraTotal?: boolean;
  /** Opções de select/multiselect: lista fixa ou carregada ao abrir. */
  opcoes?: OpcaoCampo[] | (() => Observable<OpcaoCampo[]>);
  /** Texto da opção vazia do select (padrão "Selecione"). `false` = sem opção vazia. */
  opcaoVazia?: string | false;
  visivelQuando?: Regra;
  obrigatorioQuando?: Regra;
  /** Dica diferente na edição (ex.: senha: "deixe em branco para manter"). */
  dicaEdicao?: string;
  /** Validação extra: devolve a mensagem de erro ou null. */
  validar?: (valor: any, valores: Valores) => string | null;
}

/** Valida CNPJ com dígitos verificadores. Vazio passa (use `obrigatorio`). */
export function cnpjValido(v: string | null | undefined): boolean {
  const d = (v ?? '').replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = pesos.reduce((a, p, i) => a + Number(d[i]) * p, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}
export function mascaraCnpj(v: string | null | undefined): string {
  const d = (v ?? '').replace(/\D/g, '').slice(0, 14);
  let s = d.slice(0, 2);
  if (d.length > 2) s += '.' + d.slice(2, 5);
  if (d.length > 5) s += '.' + d.slice(5, 8);
  if (d.length > 8) s += '/' + d.slice(8, 12);
  if (d.length > 12) s += '-' + d.slice(12);
  return s;
}

let seq = 0;

/**
 * Formulário em popup (`<dialog>` modal) montado a partir de `campos`.
 * Uso: `<app-form-dialog #fd entidade="unidade" genero="a" [campos]="campos" [salvar]="salvarFn" (salvo)="recarregar()" />`
 * e `fd.abrir(registro | null)`. Com `modo="inline"` o formulário fica na página (sem popup).
 */
@Component({
  selector: 'app-form-dialog',
  standalone: true,
  imports: [ReactiveFormsModule, NgTemplateOutlet],
  template: `
  <ng-template #corpo>
    @if (form(); as fg) {
      <form [formGroup]="fg" (ngSubmit)="enviar()" novalidate [attr.aria-labelledby]="modo() === 'dialog' ? id + '-t' : null">
        @if (modo() === 'dialog') {
          <header class="fd-head">
            <h2 [id]="id + '-t'" class="card-title">{{ titulo() }}</h2>
            <button class="fd-x" type="button" (click)="fechar()" aria-label="Fechar">✕</button>
          </header>
        }
        @if (erro()) { <p class="fd-erro" role="alert">{{ erro() }}</p> }
        @if (confirmando()) {
          <div class="fd-conf" role="alert">
            <b>Descartar alterações?</b> <span class="muted">O que você digitou será perdido.</span>
            <div class="fd-bts">
              <button #btDescartar class="btn danger" type="button" (click)="descartar()">Descartar</button>
              <button class="btn outline" type="button" (click)="confirmando.set(false)">Continuar editando</button>
            </div>
          </div>
        }
        <div class="fd-grid" [class.uma]="colunas() === 1">
          @for (c of campos(); track c.nome) {
            @if (estado()[c.nome]?.visivel) {
              <div class="fd-campo" [class.full]="c.larguraTotal || c.tipo === 'textarea' || c.tipo === 'multiselect'">
                @switch (c.tipo) {
                  @case ('checkbox') {
                    <label class="fd-check"><input type="checkbox" [id]="cid(c)" [formControlName]="c.nome" [attr.aria-describedby]="desc(c)" /> {{ c.rotulo }}</label>
                  }
                  @case ('switch') {
                    <label class="fd-check fd-switch"><input type="checkbox" role="switch" [id]="cid(c)" [formControlName]="c.nome"
                      [attr.aria-checked]="!!fg.get(c.nome)?.value" [attr.aria-describedby]="desc(c)" /><span class="trilho" aria-hidden="true"></span> {{ c.rotulo }}</label>
                  }
                  @case ('multiselect') {
                    <fieldset class="fd-multi" [attr.aria-describedby]="desc(c)" [attr.aria-invalid]="invalido(c)" [id]="cid(c)" tabindex="-1">
                      <legend>{{ c.rotulo }}@if (obrig(c)) { <span aria-hidden="true"> *</span> }
                        <small class="muted"> · {{ marcados(c).length }} de {{ ops(c).length }} marcadas</small></legend>
                      @for (g of grupos(c); track g.nome) {
                        <div class="fd-grupo">
                          @if (g.nome) {
                            <label class="fd-check fd-gtit"><input type="checkbox" [checked]="todosGrupo(c, g.itens)" [indeterminate]="algunsGrupo(c, g.itens)"
                              (change)="marcarGrupo(c, g.itens, $any($event.target).checked)" /> {{ g.nome }} <small class="muted">(marcar todas)</small></label>
                          }
                          <ul>
                            @for (o of g.itens; track $index) {
                              <li><label class="fd-check"><input type="checkbox" [checked]="marcado(c, o.valor)" (change)="alternar(c, o.valor)" />
                                <span><b>{{ o.rotulo }}</b>@if (o.descricao) { <small class="muted fd-od">{{ o.descricao }}</small> }</span></label></li>
                            }
                          </ul>
                        </div>
                      } @empty { <p class="muted">Carregando opções…</p> }
                    </fieldset>
                  }
                  @default {
                    <label class="field" [for]="cid(c)">{{ c.rotulo }}@if (obrig(c)) { <span aria-hidden="true"> *</span> }</label>
                    @switch (c.tipo) {
                      @case ('textarea') {
                        <textarea [id]="cid(c)" [formControlName]="c.nome" rows="3" [attr.maxlength]="c.maxLength ?? null" [attr.placeholder]="c.placeholder ?? null"
                          [attr.aria-invalid]="invalido(c)" [attr.aria-describedby]="desc(c)" [attr.aria-required]="obrig(c)"></textarea>
                      }
                      @case ('select') {
                        <select [id]="cid(c)" [formControlName]="c.nome" [attr.aria-invalid]="invalido(c)" [attr.aria-describedby]="desc(c)" [attr.aria-required]="obrig(c)">
                          @if (c.opcaoVazia !== false) { <option [ngValue]="null">{{ c.opcaoVazia || 'Selecione' }}</option> }
                          @for (o of ops(c); track $index) { <option [ngValue]="o.valor">{{ o.rotulo }}</option> }
                        </select>
                      }
                      @case ('cnpj') {
                        <input [id]="cid(c)" [formControlName]="c.nome" inputmode="numeric" maxlength="18" placeholder="00.000.000/0000-00"
                          (input)="mascarar(c, $any($event.target).value)" [attr.aria-invalid]="invalido(c)" [attr.aria-describedby]="desc(c)" [attr.aria-required]="obrig(c)" />
                      }
                      @default {
                        <input [id]="cid(c)" [type]="c.tipo" [formControlName]="c.nome" [attr.min]="c.min ?? null" [attr.max]="c.max ?? null"
                          [attr.maxlength]="c.maxLength ?? null" [attr.placeholder]="c.placeholder ?? null"
                          [attr.autocomplete]="c.autocomplete ?? (c.tipo === 'password' ? 'new-password' : null)"
                          [attr.aria-invalid]="invalido(c)" [attr.aria-describedby]="desc(c)" [attr.aria-required]="obrig(c)" />
                      }
                    }
                  }
                }
                @if (dica(c); as d) { <small class="hint" [id]="cid(c) + '-d'">{{ d }}</small> }
                @if (invalido(c)) { <small class="fd-msg" [id]="cid(c) + '-e'">{{ mensagem(c) }}</small> }
              </div>
            }
          }
        </div>
        <div class="fd-acoes">
          <button class="btn" type="submit" [disabled]="salvando()">{{ salvando() ? 'Salvando…' : (salvoOk() ? 'Salvo ✓' : rotuloSalvar()) }}</button>
          @if (modo() === 'dialog') { <button class="btn outline" type="button" (click)="fechar()" [disabled]="salvando()">Cancelar</button> }
        </div>
        <p class="sr-only" role="status">{{ salvoOk() ? 'Salvo.' : '' }}</p>
      </form>
    }
  </ng-template>

  @if (modo() === 'dialog') {
    <dialog #dlg class="fd-dlg" [class.grande]="largura() === 'grande'" (cancel)="cancelar($event)" (click)="fora($event)" (close)="aoFechar()">
      <div class="fd-in"><ng-container *ngTemplateOutlet="corpo" /></div>
    </dialog>
  } @else {
    <div #inline><ng-container *ngTemplateOutlet="corpo" /></div>
  }
  `,
  styles: [`
  .fd-dlg { border: 0; padding: 0; border-radius: var(--r); width: min(640px, calc(100vw - 32px)); max-height: calc(100dvh - 48px);
    background: var(--surface); color: var(--ink); box-shadow: 0 30px 60px -20px rgba(8,26,51,.5); }
  .fd-dlg.grande { width: min(960px, calc(100vw - 32px)); }
  .fd-dlg::backdrop { background: rgba(8,26,51,.55); }
  .fd-in { padding: var(--s5); overflow: auto; max-height: calc(100dvh - 48px); box-sizing: border-box; }
  .fd-head { display: flex; justify-content: space-between; align-items: center; gap: var(--s3); margin-bottom: var(--s4); }
  .fd-head h2 { margin: 0; }
  .fd-x { all: unset; cursor: pointer; width: 40px; height: 40px; display: grid; place-items: center; border-radius: 10px; flex: none; }
  .fd-x:hover { background: var(--brand-50); } .fd-x:focus-visible { box-shadow: var(--focus); }
  .fd-erro { margin: 0 0 var(--s4); padding: var(--s3) var(--s4); border-radius: var(--r-sm); background: var(--danger-soft); color: var(--danger); font-weight: 700; }
  .fd-conf { margin: 0 0 var(--s4); padding: var(--s3) var(--s4); border-radius: var(--r-sm); background: var(--warning-soft); color: var(--ink); }
  .fd-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s4); }
  .fd-grid.uma { grid-template-columns: minmax(0, 1fr); }
  .fd-campo { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .fd-campo.full { grid-column: 1 / -1; }
  .fd-campo .field { gap: 0; }
  .fd-msg { color: var(--danger); font-weight: 700; font-size: .85rem; }
  textarea[aria-invalid='true'], select[aria-invalid='true'] { border-color: var(--danger); }
  .fd-check { display: flex; align-items: center; gap: var(--s2); font-weight: 700; min-height: 44px; cursor: pointer; }
  .fd-switch input { position: absolute; opacity: 0; width: 44px; height: 24px; margin: 0; }
  .fd-switch { position: relative; }
  .trilho { width: 44px; height: 24px; border-radius: 999px; background: var(--line-strong); position: relative; flex: none; transition: background .15s; }
  .trilho::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .15s var(--ease); }
  .fd-switch input:checked + .trilho { background: var(--brand-700); }
  .fd-switch input:checked + .trilho::after { transform: translateX(20px); }
  .fd-switch input:focus-visible + .trilho { box-shadow: var(--focus); }
  .fd-multi { border: 1px solid var(--line); border-radius: var(--r-sm); padding: var(--s3) var(--s4); margin: 0; min-width: 0; }
  .fd-multi[aria-invalid='true'] { border-color: var(--danger); }
  .fd-multi legend { font-weight: 700; padding: 0 var(--s1); }
  .fd-grupo { padding: var(--s2) 0; border-bottom: 1px solid var(--line); }
  .fd-grupo:last-child { border-bottom: 0; }
  .fd-gtit { min-height: 36px; color: var(--brand-800); }
  .fd-grupo ul { list-style: none; margin: 0; padding: 0 0 0 var(--s5); display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); gap: 0 var(--s4); }
  .fd-grupo li .fd-check { align-items: flex-start; font-weight: 400; min-height: 0; padding: 6px 0; }
  .fd-grupo li input { flex: none; margin-top: 1px; }
  .fd-od { display: block; font-size: .82rem; }
  .fd-acoes, .fd-bts { display: flex; gap: var(--s2); flex-wrap: wrap; }
  .fd-acoes { margin-top: var(--s5); }
  .fd-bts { margin-top: var(--s2); }
  .btn.danger { background: var(--danger); border-color: var(--danger); color: #fff; }
  @media (max-width: 640px) { .fd-grid { grid-template-columns: minmax(0, 1fr); } }
  `],
})
export class FormDialogComponent {
  /** Nome do registro, em minúsculas (ex.: "unidade"). */
  entidade = input('registro');
  /** 'o' → "Novo X"; 'a' → "Nova X". */
  genero = input<'o' | 'a'>('o');
  campos = input.required<CampoForm[]>();
  /** Envia os valores (já normalizados). Recebe `editando` (id/registro original ou null). */
  salvar = input.required<(valores: Valores, original: Valores | null) => Observable<unknown>>();
  modo = input<'dialog' | 'inline'>('dialog');
  largura = input<'normal' | 'grande'>('normal');
  colunas = input<1 | 2>(2);
  rotuloSalvar = input('Salvar');
  salvo = output<unknown>();

  id = `fd${++seq}`;
  private dlg = viewChild<ElementRef<HTMLDialogElement>>('dlg');
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private destroy = inject(DestroyRef);
  form = signal<FormGroup | null>(null);
  original = signal<Valores | null>(null);
  editando = computed(() => !!this.original());
  titulo = computed(() => this.editando()
    ? `Editar ${this.entidade()}`
    : `${this.genero() === 'a' ? 'Nova' : 'Novo'} ${this.entidade()}`);
  estado = signal<Record<string, { visivel: boolean; obrigatorio: boolean } | undefined>>({});
  opcoes = signal<Record<string, OpcaoCampo[]>>({});
  erro = signal('');
  salvando = signal(false);
  salvoOk = signal(false);
  tentou = signal(false);
  confirmando = signal(false);
  private subs: Subscription[] = [];

  constructor() { this.destroy.onDestroy(() => this.limparSubs()); }

  /** Abre com os valores do registro (edição) ou vazio (criação). */
  abrir(registro: Valores | null = null) {
    this.limparSubs();
    this.original.set(registro);
    this.erro.set(''); this.tentou.set(false); this.confirmando.set(false); this.salvoOk.set(false); this.salvando.set(false);
    const fg = new FormGroup<Record<string, AbstractControl>>({});
    for (const c of this.campos()) fg.addControl(c.nome, new FormControl(this.inicial(c, registro?.[c.nome])));
    this.form.set(fg);
    this.carregarOpcoes();
    this.aplicarRegras();
    this.subs.push(fg.valueChanges.subscribe(() => { this.aplicarRegras(); this.salvoOk.set(false); }));
    if (this.modo() === 'dialog') {
      const d = this.dlg()?.nativeElement;
      if (d && !d.open) d.showModal();
    }
    setTimeout(() => this.focar('.fd-grid input, .fd-grid select, .fd-grid textarea'));
  }

  private inicial(c: CampoForm, v: unknown): unknown {
    if (c.tipo === 'checkbox' || c.tipo === 'switch') return v === undefined || v === null ? false : !!v;
    if (c.tipo === 'multiselect') return Array.isArray(v) ? [...v] : [];
    if (c.tipo === 'cnpj') return mascaraCnpj(v as string);
    if (c.tipo === 'password') return '';
    if (c.tipo === 'select') return v === undefined ? null : v;
    if (c.tipo === 'date' && typeof v === 'string') return v.slice(0, 10);
    return v ?? '';
  }

  private carregarOpcoes() {
    for (const c of this.campos()) {
      if (!c.opcoes) continue;
      if (Array.isArray(c.opcoes)) { this.opcoes.update((o) => ({ ...o, [c.nome]: c.opcoes as OpcaoCampo[] })); continue; }
      const o$ = c.opcoes();
      if (isObservable(o$)) {
        this.subs.push(o$.subscribe({
          // Regras condicionais podem depender de dados que chegam com as opções (ex.: permissões do papel).
          next: (l) => { this.opcoes.update((o) => ({ ...o, [c.nome]: l })); this.aplicarRegras(); },
          error: (e) => this.erro.set(erroApi(e, `Não foi possível carregar as opções de "${c.rotulo}".`)),
        }));
      }
    }
  }

  /** Visibilidade e obrigatoriedade condicionais + validadores. */
  private aplicarRegras() {
    const fg = this.form();
    if (!fg) return;
    const v = fg.getRawValue();
    const ed = this.editando();
    const est: Record<string, { visivel: boolean; obrigatorio: boolean }> = {};
    for (const c of this.campos()) {
      const visivel = c.visivelQuando ? c.visivelQuando(v, ed) : true;
      const obrigatorio = visivel && (!!c.obrigatorio || (c.obrigatorioQuando ? c.obrigatorioQuando(v, ed) : false));
      est[c.nome] = { visivel, obrigatorio };
      const ctrl = fg.get(c.nome)!;
      ctrl.setValidators(this.validadores(c, obrigatorio));
      if (visivel && ctrl.disabled) ctrl.enable({ emitEvent: false });
      else if (!visivel && ctrl.enabled) ctrl.disable({ emitEvent: false });
      ctrl.updateValueAndValidity({ emitEvent: false });
    }
    this.estado.set(est);
  }

  private validadores(c: CampoForm, obrigatorio: boolean): ValidatorFn[] {
    const l: ValidatorFn[] = [];
    if (obrigatorio) {
      if (c.tipo === 'multiselect') l.push((ct) => (Array.isArray(ct.value) && ct.value.length ? null : { required: true }));
      else if (c.tipo === 'checkbox' || c.tipo === 'switch') l.push(Validators.requiredTrue);
      else l.push((ct) => (ct.value === null || ct.value === undefined || String(ct.value).trim() === '' ? { required: true } : null));
    }
    if (c.min !== undefined) l.push(Validators.min(c.min));
    if (c.max !== undefined) l.push(Validators.max(c.max));
    if (c.minLength !== undefined) l.push(Validators.minLength(c.minLength));
    if (c.maxLength !== undefined) l.push(Validators.maxLength(c.maxLength));
    if (c.pattern) l.push(Validators.pattern(c.pattern));
    if (c.tipo === 'email') l.push(Validators.email);
    if (c.tipo === 'cnpj') l.push((ct) => (!ct.value || cnpjValido(ct.value) ? null : { cnpj: true }));
    if (c.validar) {
      const fn = c.validar;
      l.push((ct): ValidationErrors | null => {
        const m = fn(ct.value, this.form()?.getRawValue() ?? {});
        return m ? { custom: m } : null;
      });
    }
    return l;
  }

  // ---- template helpers ----
  cid(c: CampoForm) { return `${this.id}-${c.nome}`; }
  obrig(c: CampoForm) { return !!this.estado()[c.nome]?.obrigatorio; }
  dica(c: CampoForm) { return (this.editando() && c.dicaEdicao) || c.dica || ''; }
  invalido(c: CampoForm): boolean {
    const ct = this.form()?.get(c.nome);
    return !!ct && ct.enabled && ct.invalid && (ct.touched || this.tentou());
  }
  desc(c: CampoForm) {
    const ids = [this.dica(c) ? this.cid(c) + '-d' : '', this.invalido(c) ? this.cid(c) + '-e' : ''].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
  }
  mensagem(c: CampoForm): string {
    const e = this.form()?.get(c.nome)?.errors;
    if (!e) return '';
    if (e['required']) return c.tipo === 'multiselect' ? 'Marque pelo menos uma opção.' : c.tipo === 'select' ? 'Selecione uma opção.' : 'Campo obrigatório.';
    if (e['min']) return `O valor mínimo é ${e['min'].min}.`;
    if (e['max']) return `O valor máximo é ${e['max'].max}.`;
    if (e['minlength']) return `Informe pelo menos ${e['minlength'].requiredLength} caracteres.`;
    if (e['maxlength']) return `Use no máximo ${e['maxlength'].requiredLength} caracteres.`;
    if (e['pattern']) return c.mensagemPattern ?? 'Formato inválido.';
    if (e['email']) return 'Informe um e-mail válido.';
    if (e['cnpj']) return 'CNPJ inválido. Confira os dígitos.';
    if (e['custom']) return e['custom'];
    return 'Valor inválido.';
  }
  ops(c: CampoForm) { return this.opcoes()[c.nome] ?? []; }
  grupos(c: CampoForm) {
    const m = new Map<string, OpcaoCampo[]>();
    for (const o of this.ops(c)) { const g = o.grupo ?? ''; if (!m.has(g)) m.set(g, []); m.get(g)!.push(o); }
    return [...m].map(([nome, itens]) => ({ nome, itens }));
  }
  marcados(c: CampoForm): unknown[] { return (this.form()?.get(c.nome)?.value as unknown[]) ?? []; }
  marcado(c: CampoForm, v: unknown) { return this.marcados(c).includes(v); }
  todosGrupo(c: CampoForm, itens: OpcaoCampo[]) { return itens.every((o) => this.marcado(c, o.valor)); }
  algunsGrupo(c: CampoForm, itens: OpcaoCampo[]) { return !this.todosGrupo(c, itens) && itens.some((o) => this.marcado(c, o.valor)); }
  private definir(c: CampoForm, lista: unknown[]) {
    const ct = this.form()?.get(c.nome);
    if (!ct) return;
    ct.setValue(lista); ct.markAsDirty(); ct.markAsTouched();
  }
  alternar(c: CampoForm, v: unknown) {
    const l = this.marcados(c);
    this.definir(c, l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  }
  marcarGrupo(c: CampoForm, itens: OpcaoCampo[], marcar: boolean) {
    const vs = itens.map((o) => o.valor);
    const l = this.marcados(c).filter((x) => !vs.includes(x));
    this.definir(c, marcar ? [...l, ...vs] : l);
  }
  mascarar(c: CampoForm, digitado: string) {
    const ct = this.form()?.get(c.nome);
    if (!ct) return;
    const m = mascaraCnpj(digitado);
    if (m !== ct.value || m !== digitado) ct.setValue(m);
  }

  /** Valores normalizados (só campos visíveis): texto aparado, número, CNPJ só dígitos, vazio → null. */
  private valores(): Valores {
    const fg = this.form()!;
    const out: Valores = {};
    for (const c of this.campos()) {
      const ct = fg.get(c.nome)!;
      if (ct.disabled) continue;
      let v = ct.value;
      if (c.tipo === 'cnpj') v = String(v ?? '').replace(/\D/g, '') || null;
      else if (c.tipo === 'number') v = v === '' || v === null || v === undefined ? null : Number(v);
      else if (c.tipo === 'password') v = v || '';
      else if (typeof v === 'string') v = v.trim() === '' ? (c.tipo === 'select' ? null : '') : v.trim();
      out[c.nome] = v;
    }
    return out;
  }

  enviar() {
    const fg = this.form();
    if (!fg || this.salvando()) return;
    this.tentou.set(true);
    this.confirmando.set(false);
    fg.markAllAsTouched();
    if (fg.invalid) { setTimeout(() => this.focar('.fd-grid [aria-invalid="true"]')); return; }
    this.erro.set('');
    this.salvando.set(true);
    this.salvar()(this.valores(), this.original()).subscribe({
      next: (r) => {
        this.salvando.set(false);
        fg.markAsPristine();
        this.salvo.emit(r);
        if (this.modo() === 'dialog') this.dlg()?.nativeElement.close();
        else this.salvoOk.set(true);
      },
      error: (e) => {
        this.salvando.set(false);
        this.erro.set(erroApi(e));
        setTimeout(() => this.raiz()?.querySelector<HTMLElement>('.fd-erro')?.scrollIntoView({ block: 'nearest' }));
      },
    });
  }

  /** Pede para fechar: com alterações não salvas, pede confirmação. */
  fechar() {
    if (this.salvando()) return;
    if (this.form()?.dirty && !this.confirmando()) {
      this.confirmando.set(true);
      setTimeout(() => this.focar('.fd-conf .btn'));
      return;
    }
    this.dlg()?.nativeElement.close();
  }
  descartar() { this.form()?.markAsPristine(); this.confirmando.set(false); this.dlg()?.nativeElement.close(); }
  /** Esc: o navegador dispara `cancel`; tratamos para respeitar a confirmação. */
  cancelar(e: Event): void { e.preventDefault(); this.fechar(); }
  /** Clique no fundo escuro. Não retorna valor (um `false` faria o Angular cancelar o clique). */
  fora(e: MouseEvent): void { if (e.target === this.dlg()?.nativeElement) this.fechar(); }
  aoFechar(): void { this.confirmando.set(false); this.limparSubs(); }

  private raiz(): HTMLElement | null { return this.host.nativeElement as HTMLElement; }
  private focar(sel: string) { this.raiz()?.querySelector<HTMLElement>(sel)?.focus(); }
  private limparSubs() { this.subs.forEach((s) => s.unsubscribe()); this.subs = []; }
}
