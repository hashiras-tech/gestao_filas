import { Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { Observable } from 'rxjs';
import { erroApi } from '../core/api';
import { IconComponent } from '../core/icon.component';

export interface ColunaCrud<T> {
  rotulo: string;
  valor: (r: T) => string | number | null | undefined;
  num?: boolean;
  /** Classe de badge (ex.: 'st-ENCERRADO'); quando definida o valor é exibido como badge. */
  badge?: (r: T) => string | null;
}

/**
 * Listagem de cadastro: título, contador, busca local, "Novo", tabela e Editar/Excluir por linha.
 * A exclusão pede confirmação num `<dialog>` e mostra o 409 da API (registro em uso).
 */
@Component({
  selector: 'app-crud-lista',
  standalone: true,
  imports: [IconComponent],
  template: `
  <div class="cl-head">
    <div>
      <h2 class="card-title" [id]="id + '-t'">{{ titulo() }} <span class="cl-n" aria-label="registros">{{ filtradas().length }}{{ q() ? ' de ' + linhas().length : '' }}</span></h2>
    </div>
    <div class="cl-tools">
      <label class="cl-busca"><span class="sr-only">Buscar em {{ titulo() }}</span>
        <app-icon name="search" [size]="18" />
        <input type="search" [value]="q()" (input)="q.set($any($event.target).value)" placeholder="Buscar" /></label>
      @if (podeCriar()) {
        <button class="btn" type="button" (click)="novo.emit()"><app-icon name="plus" [size]="18" /> {{ genero() === 'a' ? 'Nova' : 'Novo' }} {{ entidade() }}</button>
      }
    </div>
  </div>
  @if (msg()) { <p class="ok" role="status">{{ msg() }}</p> }

  @if (carregando()) {
    <p class="muted cl-vazio" role="status">Carregando…</p>
  } @else if (!linhas().length) {
    <div class="cl-vazio"><p class="muted">Nenhum registro cadastrado.</p>
      @if (podeCriar()) { <button class="btn outline" type="button" (click)="novo.emit()">Cadastrar o primeiro</button> }</div>
  } @else {
    <div class="table-wrap"><table class="grid stack" [attr.aria-labelledby]="id + '-t'">
      <thead><tr>
        @for (c of colunas(); track c.rotulo) { <th scope="col" [class.num]="c.num">{{ c.rotulo }}</th> }
        @if (podeEditar() || podeExcluir()) { <th scope="col"><span class="sr-only">Ações</span></th> }
      </tr></thead>
      <tbody>
        @for (r of filtradas(); track $index) {
          <tr>
            @for (c of colunas(); track c.rotulo) {
              <td [attr.data-label]="c.rotulo" [class.num]="c.num">
                @if (c.badge && c.badge(r); as b) { <span class="badge" [class]="'badge ' + b">{{ c.valor(r) }}</span> }
                @else { {{ texto(c, r) }} }
              </td>
            }
            @if (podeEditar() || podeExcluir()) {
              <td class="cl-acoes">
                @if (podeEditar()) { <button class="btn ghost" type="button" (click)="editar.emit(r)" [attr.aria-label]="'Editar ' + nome()(r)">Editar</button> }
                @if (podeExcluir() && excluivel()(r)) {
                  <button class="btn ghost cl-del" type="button" (click)="pedirExclusao(r)" [attr.aria-label]="'Excluir ' + nome()(r)" aria-haspopup="dialog">Excluir</button>
                }
              </td>
            }
          </tr>
        } @empty { <tr><td [attr.colspan]="colunas().length + 1" class="muted">Nenhum resultado para "{{ q() }}".</td></tr> }
      </tbody>
    </table></div>
  }

  <dialog #dlg class="cl-dlg" [attr.aria-labelledby]="id + '-dt'" [attr.aria-describedby]="id + '-dd'" (click)="fora($event)" (close)="aoFechar()">
    <div class="cl-in">
      @if (alvo(); as a) {
        <h2 class="card-title" [id]="id + '-dt'">Excluir {{ entidade() }} “{{ nome()(a) }}”?</h2>
        <p [id]="id + '-dd'">Esta ação não pode ser desfeita.</p>
        @if (erroEx()) { <p class="cl-erro" role="alert">{{ erroEx() }}</p> }
        <div class="cl-bts">
          @if (!emUso()) {
            <button class="btn danger" type="button" (click)="confirmar()" [disabled]="excluindo()">{{ excluindo() ? 'Excluindo…' : 'Excluir' }}</button>
          }
          <button class="btn outline" type="button" (click)="dlgEl().close()" [disabled]="excluindo()">{{ emUso() ? 'Fechar' : 'Cancelar' }}</button>
        </div>
      }
    </div>
  </dialog>
  `,
  styles: [`
  :host { display: block; }
  .cl-head { display: flex; justify-content: space-between; align-items: center; gap: var(--s3); flex-wrap: wrap; margin-bottom: var(--s4); }
  .cl-head h2 { margin: 0; }
  .cl-n { font-family: var(--font-body); font-size: .8rem; font-weight: 700; color: var(--ink-2); background: var(--brand-50);
    border: 1px solid var(--line); border-radius: 999px; padding: 2px 10px; }
  .cl-tools { display: flex; gap: var(--s2); flex-wrap: wrap; align-items: center; }
  .cl-busca { display: flex; align-items: center; gap: var(--s2); border: 1px solid var(--line-strong); border-radius: var(--r-sm); padding: 0 var(--s3);
    background: var(--surface); color: var(--ink-2); }
  .cl-busca:focus-within { border-color: var(--accent-ink); box-shadow: 0 0 0 3px var(--accent-soft); }
  .cl-busca input { border: 0; padding: 0; min-height: 42px; box-shadow: none !important; width: 200px; max-width: 50vw; }
  .cl-vazio { padding: var(--s5) 0; text-align: center; }
  .cl-acoes { white-space: nowrap; text-align: right; }
  .cl-del { color: var(--danger); }
  .cl-dlg { border: 0; padding: 0; border-radius: var(--r); width: min(480px, calc(100vw - 32px));
    background: var(--surface); color: var(--ink); box-shadow: 0 30px 60px -20px rgba(8,26,51,.5); }
  .cl-dlg::backdrop { background: rgba(8,26,51,.55); }
  .cl-in { padding: var(--s5); }
  .cl-in h2 { margin: 0 0 var(--s2); }
  .cl-erro { padding: var(--s3) var(--s4); border-radius: var(--r-sm); background: var(--danger-soft); color: var(--danger); font-weight: 700; }
  .cl-bts { display: flex; gap: var(--s2); flex-wrap: wrap; margin-top: var(--s4); }
  .btn.danger { background: var(--danger); border-color: var(--danger); color: #fff; }
  `],
})
export class CrudListaComponent<T = any> {
  titulo = input.required<string>();
  /** Nome do registro em minúsculas (ex.: "unidade"). */
  entidade = input.required<string>();
  genero = input<'o' | 'a'>('o');
  colunas = input.required<ColunaCrud<T>[]>();
  linhas = input<T[]>([]);
  carregando = input(false);
  podeCriar = input(false);
  podeEditar = input(false);
  podeExcluir = input(false);
  /** Linha a linha: permite esconder Excluir (ex.: papel padrão). */
  excluivel = input<(r: T) => boolean>(() => true);
  /** Nome legível da linha (aria-label e confirmação). */
  nome = input<(r: T) => string>((r: any) => String(r?.nome ?? ''));
  excluir = input<((r: T) => Observable<unknown>) | null>(null);

  novo = output<void>();
  editar = output<T>();
  excluido = output<T>();

  private static seq = 0;
  id = `cl${++CrudListaComponent.seq}`;
  q = signal('');
  msg = signal('');
  alvo = signal<T | null>(null);
  erroEx = signal('');
  emUso = signal(false);
  excluindo = signal(false);
  private dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  dlgEl = () => this.dlg().nativeElement;

  filtradas = computed(() => {
    const q = this.normal(this.q().trim());
    if (!q) return this.linhas();
    return this.linhas().filter((r) => this.colunas().some((c) => this.normal(String(c.valor(r) ?? '')).includes(q)));
  });

  private normal(s: string) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  texto(c: ColunaCrud<T>, r: T) { const v = c.valor(r); return v === null || v === undefined || v === '' ? '—' : v; }

  pedirExclusao(r: T) {
    this.alvo.set(r); this.erroEx.set(''); this.emUso.set(false); this.msg.set('');
    this.dlgEl().showModal();
  }
  confirmar() {
    const r = this.alvo(), fn = this.excluir();
    if (!r || !fn) return;
    this.excluindo.set(true);
    fn(r).subscribe({
      next: () => {
        this.excluindo.set(false);
        this.msg.set(`${this.cap(this.entidade())} “${this.nome()(r)}” excluíd${this.genero()}.`);
        this.dlgEl().close();
        this.excluido.emit(r);
      },
      error: (e) => {
        this.excluindo.set(false);
        if (e?.status === 409) {
          this.emUso.set(true);
          this.erroEx.set(erroApi(e, `Não é possível excluir: ${this.genero() === 'a' ? 'esta' : 'este'} ${this.entidade()} está em uso por outros registros.`));
        } else this.erroEx.set(erroApi(e));
      },
    });
  }
  private cap(s: string) { return s.charAt(0).toUpperCase() + s.slice(1); }
  /** Clique no fundo. Retorna void (um `false` faria o Angular cancelar o clique). */
  fora(e: MouseEvent): void { if (e.target === this.dlgEl() && !this.excluindo()) this.dlgEl().close(); }
  aoFechar(): void { this.alvo.set(null); }
}
