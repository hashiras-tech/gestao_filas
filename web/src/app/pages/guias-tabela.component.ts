import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { GuiaResumo, ORIGEM_LABEL, Page, STATUS_LABEL, TIPO_LABEL, fmt, prioClasse, prioLabel } from '../core/api';
import { IconComponent } from '../core/icon.component';

/** Colunas que a tabela sabe mostrar. `fixa` = chave da linha, sempre visível. */
export const COLUNAS_GUIA = [
  { id: 'posicao', nome: 'Posição na fila', num: true },
  { id: 'paciente', nome: 'Paciente', fixa: true },
  { id: 'cpf', nome: 'CPF' },
  { id: 'nascimento', nome: 'Nascimento' },
  { id: 'numero', nome: 'Nº da guia' },
  { id: 'procedimento', nome: 'Procedimento' },
  { id: 'tipo', nome: 'Tipo' },
  { id: 'sigtap', nome: 'Código SIGTAP' },
  { id: 'cid', nome: 'CID-10' },
  { id: 'unidade', nome: 'Unidade de origem' },
  { id: 'regiao', nome: 'Região sanitária' },
  { id: 'prestador', nome: 'Prestador' },
  { id: 'prioridade', nome: 'Prioridade' },
  { id: 'entrada', nome: 'Entrada' },
  { id: 'dias', nome: 'Dias de espera', num: true },
  { id: 'situacao', nome: 'Dias na situação', num: true },
  { id: 'status', nome: 'Status' },
  { id: 'origem', nome: 'Origem (acervo/digital)' },
  { id: 'regulador', nome: 'Regulador' },
  { id: 'caixa', nome: 'Caixa física' },
] as const;
export type ColunaGuia = (typeof COLUNAS_GUIA)[number]['id'];
const PADRAO: ColunaGuia[] = ['paciente', 'cpf', 'procedimento', 'cid', 'unidade', 'prioridade', 'entrada', 'dias', 'status', 'caixa'];

/**
 * Tabela de guias reutilizada em Fila, Encaminhamentos, Busca e Relatórios.
 * O usuário escolhe e ordena as colunas (botão "Colunas"); a escolha fica salva no navegador, por tela (`chave`).
 */
@Component({
  selector: 'app-guias-tabela',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="barra no-print">
    <button class="btn outline peq" type="button" (click)="abrirConfig()" aria-haspopup="dialog">
      <app-icon name="table" [size]="16" /> Colunas ({{ visiveis().length }})</button>
  </div>
  <div class="table-wrap">
  <table class="grid stack">
    <caption class="sr-only">{{ legenda() }}</caption>
    <thead><tr>
      @for (c of visiveis(); track c.id) { <th scope="col" [class.num]="c.num">{{ c.id === 'posicao' ? 'Posição' : c.nome }}</th> }
    </tr></thead>
    <tbody>
      @for (g of page()?.items; track g.id) {
        <tr (click)="abrir(g)">
          @for (c of visiveis(); track c.id) {
            <td [attr.data-label]="c.nome" [class.num]="c.num">
              @switch (c.id) {
                @case ('posicao') { <span class="pos tnum">{{ g.posicao ? g.posicao + 'º' : '—' }}</span> }
                @case ('paciente') { <button type="button" class="linklike" (click)="$event.stopPropagation(); abrir(g)">{{ g.pacienteNome }}</button> }
                @case ('cpf') { <span class="tnum">{{ f.cpf(g.cpf) }}</span> }
                @case ('nascimento') { <span class="tnum">{{ f.data(g.nascimento) }}</span> }
                @case ('numero') { <span class="tnum">{{ g.numero }}</span> }
                @case ('procedimento') { {{ g.procedimento }} }
                @case ('tipo') { {{ tipo[g.tipo] }} }
                @case ('sigtap') { <span class="tnum">{{ f.sigtap(g.sigtapCodigo) }}</span> }
                @case ('cid') { <span class="tnum">{{ f.cid(g.cid) }}</span> }
                @case ('unidade') { {{ g.unidade }} }
                @case ('regiao') { {{ g.regiao ?? '—' }} }
                @case ('prestador') { {{ g.prestador ?? '—' }} }
                @case ('prioridade') { <span class="badge {{ pc(g.prioridade) }}">{{ pl(g.prioridade) }}</span> }
                @case ('entrada') { <span class="tnum">{{ f.data(g.dataEntrada) }}</span> }
                @case ('dias') { {{ g.dias }} }
                @case ('situacao') { {{ g.diasSituacao }} }
                @case ('status') { <span class="badge st-{{ g.status }}">{{ st[g.status] }}</span> }
                @case ('origem') { {{ origem[g.origem] ?? '—' }} }
                @case ('regulador') { {{ g.regulador ?? '—' }} }
                @case ('caixa') { {{ g.caixa ?? '—' }} }
              }
            </td>
          }
        </tr>
      } @empty { <tr><td [attr.colspan]="visiveis().length" class="muted">Nenhum registro encontrado.</td></tr> }
    </tbody>
  </table>
  </div>
  @if (page(); as p) {
    <nav class="pager" aria-label="Paginação">
      <span class="muted" aria-live="polite">{{ f.int(p.total) }} registros @if (paginas() > 1) { · página {{ p.page }} de {{ paginas() }} }</span>
      @if (paginas() > 1) {
        <button class="btn outline" type="button" [disabled]="p.page <= 1" (click)="pagina.emit(p.page - 1)">Anterior</button>
        <button class="btn outline" type="button" [disabled]="p.page >= paginas()" (click)="pagina.emit(p.page + 1)">Próxima</button>
      }
    </nav>
  }

  <dialog #dlg class="dlg" aria-labelledby="t-col" (click)="fora($event, dlg)">
    <div class="dlg-in">
      <header class="dlg-head"><h2 id="t-col" class="card-title">Colunas da tabela</h2>
        <button class="icon-x" type="button" (click)="dlg.close()" aria-label="Fechar">✕</button></header>
      <p class="muted">Marque o que aparece e use as setas para mudar a ordem. "Paciente" é a chave e fica sempre visível.</p>
      <ul class="cols">
        @for (id of ordem(); track id; let i = $index, last = $last) {
          <li>
            <label><input type="checkbox" [checked]="ativa(id)" [disabled]="fixa(id)" (change)="alternar(id)" /> {{ nome(id) }}</label>
            <span class="setas">
              <button type="button" class="icon-x peq" [disabled]="i === 0" (click)="mover(i, -1)" [attr.aria-label]="'Subir ' + nome(id)">↑</button>
              <button type="button" class="icon-x peq" [disabled]="last" (click)="mover(i, 1)" [attr.aria-label]="'Descer ' + nome(id)">↓</button>
            </span>
          </li>
        }
      </ul>
      <div class="acoes">
        <button class="btn" type="button" (click)="dlg.close()">Concluir</button>
        <button class="btn outline" type="button" (click)="restaurar()">Restaurar padrão</button>
      </div>
    </div>
  </dialog>
  `,
  styles: [`
    tbody tr { cursor: pointer; }
    .pos { font-family: var(--font-display); font-weight: 600; font-size: 1.05rem; color: var(--brand-700); }
    .barra { display: flex; justify-content: flex-end; margin-bottom: var(--s3); }
    .peq { min-height: 36px; padding: 0 var(--s3); font-size: .85rem; }
    .dlg { border: 0; padding: 0; border-radius: var(--r); width: min(520px, calc(100vw - 32px)); max-height: calc(100dvh - 48px);
      background: var(--surface); color: var(--ink); box-shadow: 0 30px 60px -20px rgba(8,26,51,.5); }
    .dlg::backdrop { background: rgba(8,26,51,.55); }
    .dlg-in { padding: var(--s5); overflow: auto; max-height: calc(100dvh - 48px); box-sizing: border-box; }
    .dlg-head { display: flex; justify-content: space-between; align-items: center; }
    .dlg-head h2 { margin: 0; }
    .icon-x { all: unset; cursor: pointer; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 10px; }
    .icon-x:hover:not(:disabled) { background: var(--brand-50); }
    .icon-x:focus-visible { box-shadow: var(--focus); }
    .icon-x:disabled { opacity: .3; cursor: default; }
    .icon-x.peq { width: 30px; height: 30px; }
    /* Uma coluna só: a ordem de cima para baixo é a ordem das colunas na tabela. */
    .cols { list-style: none; margin: var(--s3) 0; padding: 0; display: block; columns: auto; }
    .cols li { display: flex; justify-content: space-between; align-items: center; padding: 4px 0; border-bottom: 1px solid var(--line); }
    .cols label { display: flex; gap: var(--s2); align-items: center; cursor: pointer; }
    .setas { display: flex; gap: 2px; }
    .acoes { display: flex; gap: var(--s2); flex-wrap: wrap; }
  `],
})
export class GuiasTabelaComponent {
  private router = inject(Router);
  page = input<Page<GuiaResumo> | null>(null);
  mostrarPosicao = input(false);
  legenda = input('Lista de guias');
  /** Identifica a tela para salvar a escolha de colunas separadamente (ex.: 'fila', 'relatorios'). */
  chave = input('padrao');
  pagina = output<number>();
  private dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  f = fmt;
  st = STATUS_LABEL;
  tipo = TIPO_LABEL;
  origem = ORIGEM_LABEL as Record<string, string>;
  pl = prioLabel;
  pc = prioClasse;

  /** Ordem de todas as colunas + quais estão ligadas. */
  ordem = signal<ColunaGuia[]>(COLUNAS_GUIA.map((c) => c.id));
  ligadas = signal<Set<ColunaGuia>>(new Set(PADRAO));
  visiveis = computed(() => this.ordem().filter((id) => this.ligadas().has(id))
    .map((id) => COLUNAS_GUIA.find((c) => c.id === id) as { id: ColunaGuia; nome: string; num?: boolean }));
  paginas = computed(() => { const p = this.page(); return p ? Math.max(1, Math.ceil(p.total / p.size)) : 1; });
  private carregado = false;

  constructor() {
    // Carrega a escolha salva quando os inputs (chave, mostrarPosicao) já estão definidos.
    effect(() => {
      const k = this.chave(), pos = this.mostrarPosicao();
      if (this.carregado) return;
      this.carregado = true;
      const salvo = this.ler(k);
      if (salvo) {
        const validas = COLUNAS_GUIA.map((c) => c.id) as ColunaGuia[];
        const ordem = salvo.ordem.filter((id) => validas.includes(id));
        this.ordem.set([...ordem, ...validas.filter((id) => !ordem.includes(id))]);
        this.ligadas.set(new Set(salvo.ligadas.filter((id) => validas.includes(id)).concat('paciente')));
      } else if (pos) this.ligadas.set(new Set<ColunaGuia>(['posicao', ...PADRAO]));
    }, { allowSignalWrites: true });
  }

  private get storageKey() { return `colunas-guias:${this.chave()}`; }
  private ler(k: string): { ordem: ColunaGuia[]; ligadas: ColunaGuia[] } | null {
    try { return JSON.parse(localStorage.getItem(`colunas-guias:${k}`) ?? 'null'); } catch { return null; }
  }
  private salvar() {
    try { localStorage.setItem(this.storageKey, JSON.stringify({ ordem: this.ordem(), ligadas: [...this.ligadas()] })); } catch { /* modo privado */ }
  }

  /** Fecha ao clicar no fundo escuro. Não retorna valor: `false` faria o Angular cancelar o clique (checkbox não marcaria). */
  fora(e: MouseEvent, d: HTMLDialogElement): void { if (e.target === d) d.close(); }
  abrirConfig() { this.dlg().nativeElement.showModal(); }
  nome(id: ColunaGuia) { return COLUNAS_GUIA.find((c) => c.id === id)!.nome; }
  fixa(id: ColunaGuia) { return id === 'paciente'; }
  ativa(id: ColunaGuia) { return this.ligadas().has(id); }
  alternar(id: ColunaGuia) {
    if (this.fixa(id)) return;
    const s = new Set(this.ligadas());
    s.has(id) ? s.delete(id) : s.add(id);
    this.ligadas.set(s);
    this.salvar();
  }
  mover(i: number, d: number) {
    const o = [...this.ordem()];
    [o[i], o[i + d]] = [o[i + d], o[i]];
    this.ordem.set(o);
    this.salvar();
  }
  restaurar() {
    this.ordem.set(COLUNAS_GUIA.map((c) => c.id));
    this.ligadas.set(new Set<ColunaGuia>(this.mostrarPosicao() ? ['posicao', ...PADRAO] : PADRAO));
    try { localStorage.removeItem(this.storageKey); } catch { /* ignora */ }
  }
  abrir(g: GuiaResumo) { this.router.navigate(['/pacientes', g.pacienteId], { queryParams: { guia: g.id } }); }
}
