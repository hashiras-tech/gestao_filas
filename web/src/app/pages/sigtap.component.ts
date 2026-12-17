import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, debounceTime, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { especialidadeCadastrada, especialidadePeloSigtap, tipoPeloSigtap } from '../core/especialidade-sigtap';
import {
  Api, AuthService, ConferenciaSigtap, INSTRUMENTOS, Meta, Procedimento, Sigtap, SincronizacaoSigtap, TIPO_LABEL, Tipo, erroApi, fmt,
} from '../core/api';

@Component({
  selector: 'app-sigtap',
  standalone: true,
  imports: [FormsModule],
  template: `
  <div class="page">
  <header class="page-head"><div><span class="eyebrow">Referência</span><h1>Tabela SIGTAP</h1>
    <p>Consulta à tabela de procedimentos do SUS (sem exames de laboratório, grupo 02.02). Máximo de 100 resultados por busca.</p></div></header>

  <section class="card" aria-labelledby="t-cons">
    <h2 id="t-cons" class="card-title">Consulta</h2>
    <div class="form-grid busca">
      <label class="field span2">Buscar código ou nome
        <input type="search" [(ngModel)]="q" (ngModelChange)="buscar()" placeholder="ex.: 0405 ou catarata" /></label>
      <label class="field">Grupo
        <select [(ngModel)]="grupo" (ngModelChange)="buscar()"><option value="">Todos</option>
          @for (g of grupos(); track g.codigo) { <option [value]="g.codigo">{{ g.codigo }} — {{ g.nome }}</option> }</select></label>
      <label class="field">Instrumento
        <select [(ngModel)]="instrumento" (ngModelChange)="buscar()"><option value="">Todos</option>
          @for (i of instrumentos; track i) { <option [value]="i">{{ i }}</option> }</select></label>
    </div>
    <p class="muted" aria-live="polite">{{ lista().length }} procedimentos{{ lista().length >= 100 ? ' (refine a busca)' : '' }}</p>
    <div class="table-wrap"><table class="grid stack">
      <caption class="sr-only">Resultado da consulta SIGTAP</caption>
      <thead><tr><th scope="col">Código</th><th scope="col">Procedimento</th><th scope="col">Grupo / subgrupo</th><th scope="col">Instrumentos</th>
        <th scope="col" class="num">Ambulatorial</th><th scope="col" class="num">Hospitalar</th><th scope="col">Competência</th><th scope="col"><span class="sr-only">Ações</span></th></tr></thead>
      <tbody>@for (s of lista(); track s.codigo) {
        <tr>
          <td data-label="Código" class="tnum">{{ f.sigtap(s.codigo) }}</td>
          <td data-label="Procedimento">{{ s.nome }}</td>
          <td data-label="Grupo">{{ s.grupo }}<small class="muted sub">{{ s.subgrupo }}</small></td>
          <td data-label="Instrumentos">{{ s.instrumentos.join(', ') || '—' }}</td>
          <td data-label="Ambulatorial" class="num">{{ f.brl(s.valorAmbulatorial) }}</td>
          <td data-label="Hospitalar" class="num">{{ f.brl(s.valorHospitalar) }}</td>
          <td data-label="Competência" class="tnum">{{ s.competencia }}</td>
          <td class="acoes-linha">
            @if (s.noCatalogo) { <span class="badge st-ENCERRADO">No catálogo</span> }
            @else if (podeCatalogo) { <button class="btn ghost" type="button" (click)="escolher(s)" [attr.aria-label]="'Adicionar ao catálogo: ' + s.nome">Adicionar ao catálogo</button> }
            <button class="btn ghost" type="button" (click)="conferir(s.codigo)" [disabled]="conferindo() === s.codigo"
                    [attr.aria-label]="'Conferir no SIGTAP oficial: ' + s.nome">{{ conferindo() === s.codigo ? 'Consultando…' : 'Conferir no SIGTAP' }}</button>
          </td>
        </tr>
      } @empty { <tr><td colspan="8" class="muted">Nenhum procedimento encontrado.</td></tr> }</tbody>
    </table></div>
  </section>

  <dialog #dlg class="dlg" aria-labelledby="t-conf" (close)="conf.set(null)" (click)="fora($event, dlg)">
  @if (conf(); as c) {
    <div class="dlg-in">
      <header class="dlg-head">
        <h2 id="t-conf" class="card-title">SIGTAP oficial: {{ f.sigtap(c.oficial?.codigo ?? c.local?.codigo ?? '') }}
          <small class="sub muted">Web service do Ministério da Saúde · consultado em {{ f.dataHora(c.consultadoEm) }}</small></h2>
        <button class="icon-x" type="button" (click)="dlg.close()" aria-label="Fechar">✕</button>
      </header>
      @if (!c.divergencias.length) {
        <p class="ok">Base local igual ao SIGTAP oficial.</p>
      } @else {
        <p class="aviso">Diferenças: {{ c.divergencias.join(', ') }}. A base local é atualizada pela carga mensal e pela sincronização do catálogo.</p>
      }
      @if (c.oficial; as o) {
        <div class="table-wrap"><table class="grid">
          <caption class="sr-only">Comparação entre base local e SIGTAP oficial</caption>
          <thead><tr><th scope="col">Campo</th><th scope="col">SIGTAP oficial</th><th scope="col">Base local</th></tr></thead>
          <tbody>
            <tr><th scope="row">Nome</th><td>{{ o.nome }}</td><td>{{ c.local?.nome ?? '—' }}</td></tr>
            <tr><th scope="row">Grupo / subgrupo</th><td>{{ o.grupo?.nome }} / {{ o.subgrupo?.nome }}</td><td>—</td></tr>
            <tr><th scope="row">Valor ambulatorial (SA)</th><td class="num">{{ f.brl(o.valorAmbulatorial) }}</td><td class="num">{{ c.local ? f.brl(c.local.valorAmbulatorial) : '—' }}</td></tr>
            <tr><th scope="row">Valor hospitalar (SH + SP)</th><td class="num">{{ f.brl(o.valorHospitalar) }}</td><td class="num">{{ c.local ? f.brl(c.local.valorHospitalar) : '—' }}</td></tr>
            <tr><th scope="row">Instrumentos</th><td>{{ o.instrumentos.join(', ') || '—' }}</td><td>{{ c.local?.instrumentos?.join(', ') || '—' }}</td></tr>
            <tr><th scope="row">Complexidade / financiamento</th><td>{{ o.complexidade }} · {{ o.financiamento }}</td><td>—</td></tr>
            <tr><th scope="row">Competência</th><td>vigente (desde {{ o.competenciaInicial }})</td><td>{{ c.local?.competencia ?? '—' }}</td></tr>
            <tr><th scope="row">CIDs vinculados<small class="sub muted">{{ o.cids.length }}{{ o.cids.length >= 20 ? ' (primeiros 20)' : '' }}</small></th>
              <td colspan="2">
                @if (o.cids.length) {
                  <ul class="cids">@for (c of o.cids; track c.codigo) {
                    <li><span class="cid-cod tnum">{{ cidFmt(c.codigo) }}</span><span>{{ c.nome }}</span></li>
                  }</ul>
                } @else { Nenhum }
              </td></tr>
          </tbody>
        </table></div>
      } @else { <p class="aviso">Código não existe mais no SIGTAP oficial.</p> }
      <div class="acoes"><button class="btn outline" type="button" (click)="dlg.close()">Fechar</button></div>
    </div>
  }
  </dialog>

  @if (novo(); as s) {
    <section class="card" aria-labelledby="t-add">
      <h2 id="t-add" class="card-title">Adicionar ao catálogo: {{ f.sigtap(s.codigo) }} — {{ s.nome }}</h2>
      <div class="form-grid">
        <label class="field span2">Nome na fila <input [(ngModel)]="add.nome" /></label>
        <label class="field">Tipo
          <select [(ngModel)]="add.tipo">@for (t of tipos; track t) { <option [value]="t">{{ tipoLabel[t] }}</option> }</select></label>
        <label class="field">Especialidade
          <select [(ngModel)]="add.especialidadeId">
            <option value="">Selecione</option>
            @for (e of meta()?.especialidades; track e.id) { <option [value]="e.id">{{ e.nome }}</option> }
            <option value="nova">+ Nova especialidade…</option>
          </select></label>
        @if (add.especialidadeId === 'nova') {
          <label class="field">Nome da nova especialidade <input [(ngModel)]="add.novaEsp" /></label>
        }
        @if (sugestaoEsp()) { <p class="muted span2 sug-esp" role="status">{{ sugestaoEsp() }}</p> }
      </div>
      <div class="acoes">
        <button class="btn" type="button" (click)="confirmar(s)" [disabled]="!add.especialidadeId || (add.especialidadeId === 'nova' && !add.novaEsp.trim())">Adicionar</button>
        <button class="btn outline" type="button" (click)="novo.set(null)">Cancelar</button>
      </div>
    </section>
  }
  @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }
  <p class="sr-only" role="status">{{ msg() }}</p>

  <section class="card" aria-labelledby="t-cat">
    <h2 id="t-cat" class="card-title">Catálogo de procedimentos da fila</h2>
    <p class="card-sub">O valor alimenta o card “Custo SIGTAP” do painel e a Gestão Financeira. Todo dia às 06:00 o catálogo é conferido
      no SIGTAP oficial e os valores são atualizados, exceto os marcados como valor próprio.</p>
    <div class="sync">
      <p class="muted">
        @if (sync()?.em; as em) {
          Última sincronização: {{ f.dataHora(em) }} ({{ sync()?.origem }}) — {{ sync()?.verificados }} de {{ sync()?.totalCatalogo }} conferidos,
          {{ sync()?.alterados?.length ?? 0 }} valores atualizados
          @if (sync()?.naoEncontrados?.length) {, {{ sync()?.naoEncontrados?.length }} códigos não existem mais }
          @if (sync()?.erros?.length) {, {{ sync()?.erros?.length }} erros }.
        } @else { Catálogo ainda não sincronizado com o SIGTAP oficial. }
      </p>
      @if (podeCatalogo) {
        <button class="btn outline" type="button" (click)="sincronizar()" [disabled]="sincronizando()">
          {{ sincronizando() ? 'Sincronizando…' : 'Sincronizar agora' }}</button>
      }
    </div>
    @if (sync()?.alterados?.length) {
      <ul class="alt">@for (a of sync()!.alterados!; track a.codigo) {
        <li>{{ a.procedimento }}: {{ f.brl(a.antes) }} → <b>{{ f.brl(a.depois) }}</b></li>
      }</ul>
    }
    <div class="table-wrap"><table class="grid stack">
      <caption class="sr-only">Procedimentos do catálogo</caption>
      <thead><tr><th scope="col">Procedimento</th><th scope="col">Código SIGTAP</th><th scope="col">Especialidade</th><th scope="col">Tipo</th><th scope="col" class="num">Valor unitário</th><th scope="col"><span class="sr-only">Ações</span></th></tr></thead>
      <tbody>@for (p of meta()?.procedimentos; track p.id) {
        <tr>
          @if (podeCatalogo) {
            <td data-label="Procedimento"><input [(ngModel)]="p.nome" [attr.aria-label]="'Nome do procedimento ' + p.sigtapCodigo" /></td>
            <td data-label="Código" class="tnum">{{ f.sigtap(p.sigtapCodigo) }}</td>
            <td data-label="Especialidade"><select [(ngModel)]="p.especialidadeId" [attr.aria-label]="'Especialidade de ' + p.nome">
              @for (e of meta()?.especialidades; track e.id) { <option [ngValue]="e.id">{{ e.nome }}</option> }</select></td>
            <td data-label="Tipo"><select [(ngModel)]="p.tipo" [attr.aria-label]="'Tipo de ' + p.nome">
              @for (t of tipos; track t) { <option [value]="t">{{ tipoLabel[t] }}</option> }</select></td>
            <td data-label="Valor" class="num"><input type="number" step="0.01" [(ngModel)]="p.valor" class="val" [attr.aria-label]="'Valor unitário de ' + p.nome" />
              <small class="sub">{{ origemValor(p) }}</small>
              @if (p.valorManual) { <button class="linklike" type="button" (click)="seguirSigtap(p)">Voltar ao valor SIGTAP</button> }</td>
            <td><button class="btn ghost" type="button" (click)="salvar(p)" [attr.aria-label]="'Salvar ' + p.nome">{{ salvo() === p.id ? 'Salvo ✓' : 'Salvar' }}</button></td>
          } @else {
            <td data-label="Procedimento">{{ p.nome }}</td><td data-label="Código" class="tnum">{{ f.sigtap(p.sigtapCodigo) }}</td>
            <td data-label="Especialidade">{{ esp(p.especialidadeId) }}</td><td data-label="Tipo">{{ tipoLabel[p.tipo] }}</td>
            <td data-label="Valor" class="num">{{ f.brl(p.valor) }}<small class="sub">{{ origemValor(p) }}</small></td><td></td>
          }
        </tr>
      }</tbody>
    </table></div>
  </section>
  </div>`,
  styles: [`.busca{margin-bottom:var(--s2)}.val{width:130px;text-align:right}.sub{display:block;font-size:.8rem}
    .acoes{display:flex;gap:var(--s2);margin-top:var(--s4);flex-wrap:wrap}
    .acoes-linha{display:flex;gap:var(--s2);flex-wrap:wrap;align-items:center}
    .sync{display:flex;gap:var(--s3);align-items:center;justify-content:space-between;flex-wrap:wrap;margin:var(--s3) 0}
    .sync p{margin:0}.alt{margin:0 0 var(--s3);padding-left:var(--s5);font-size:.9rem}
    .ok{color:var(--success);font-weight:700}.aviso{color:var(--warning);font-weight:700}
    .dlg{border:0;padding:0;border-radius:var(--r);width:min(920px,calc(100vw - 32px));max-height:calc(100dvh - 48px);
      background:var(--surface);color:var(--ink);box-shadow:0 30px 60px -20px rgba(8,26,51,.5)}
    .dlg::backdrop{background:rgba(8,26,51,.55)}
    .dlg-in{padding:var(--s5);overflow:auto;max-height:calc(100dvh - 48px);box-sizing:border-box}
    .dlg-head{display:flex;justify-content:space-between;align-items:flex-start;gap:var(--s3)}
    .dlg-head h2{margin:0}
    .icon-x{all:unset;cursor:pointer;width:40px;height:40px;display:grid;place-items:center;border-radius:10px;flex:none}
    .cids{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:6px var(--s4)}
    .cids li{display:flex;gap:var(--s2);align-items:baseline;padding:4px 0;border-bottom:1px solid var(--line);font-size:.9rem}
    .cid-cod{flex:none;min-width:48px;font-weight:700;color:var(--accent-ink)}
    .icon-x:hover{background:var(--brand-50)}.icon-x:focus-visible{box-shadow:var(--focus)}`],
})
export class SigtapComponent {
  private api = inject(Api);
  podeCatalogo = inject(AuthService).pode('catalogo.gerenciar');
  f = fmt;
  tipoLabel = TIPO_LABEL;
  tipos: Tipo[] = ['CIRURGIA', 'CONSULTA', 'EXAME', 'OUTRO'];
  instrumentos = INSTRUMENTOS;
  q = '';
  grupo = '';
  instrumento = '';
  lista = signal<Sigtap[]>([]);
  grupos = signal<{ codigo: string; nome: string }[]>([]);
  meta = signal<Meta | null>(null);
  salvo = signal<number | null>(null);
  novo = signal<Sigtap | null>(null);
  erro = signal('');
  msg = signal('');
  conf = signal<ConferenciaSigtap | null>(null);
  private dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  conferindo = signal('');
  sync = signal<SincronizacaoSigtap | null>(null);
  sincronizando = signal(false);
  add = { nome: '', tipo: 'CONSULTA' as Tipo, especialidadeId: '', novaEsp: '' };
  /** Explica de onde veio a especialidade sugerida. */
  sugestaoEsp = signal('');
  private busca$ = new Subject<void>();

  constructor() {
    this.busca$.pipe(debounceTime(250), switchMap(() => this.api.sigtap({ q: this.q.trim(), grupo: this.grupo, instrumento: this.instrumento })), takeUntilDestroyed())
      .subscribe({ next: (l) => this.lista.set(l), error: (e) => this.erro.set(erroApi(e)) });
    this.buscar();
    this.api.sigtapGrupos().subscribe((g) => this.grupos.set(g));
    this.carregarMeta();
    this.api.sigtapSincronizacao().subscribe((s) => this.sync.set(s));
  }
  /** Consulta ao vivo o web service SOAP do SIGTAP e compara com a base local. */
  conferir(codigo: string) {
    this.erro.set('');
    this.conferindo.set(codigo);
    this.api.sigtapOficial(codigo).subscribe({
      next: (c) => {
        this.conf.set(c);
        this.conferindo.set('');
        const d = this.dlg().nativeElement;
        if (!d.open) d.showModal(); // modal nativo: foco preso, Esc fecha
      },
      error: (e) => { this.erro.set(erroApi(e)); this.conferindo.set(''); },
    });
  }
  /** Clique no fundo escuro (fora do conteúdo) fecha o popup. */
  fora(e: MouseEvent, d: HTMLDialogElement) { if (e.target === d) d.close(); }
  sincronizar() {
    this.erro.set('');
    this.sincronizando.set(true);
    this.api.sigtapSincronizar().subscribe({
      next: (s) => { this.sync.set(s); this.sincronizando.set(false); this.carregarMeta(); this.msg.set('Catálogo sincronizado com o SIGTAP.'); },
      error: (e) => { this.erro.set(erroApi(e)); this.sincronizando.set(false); },
    });
  }
  seguirSigtap(p: Procedimento) {
    this.api.atualizarProcedimento(p.id, { valorManual: false })
      .subscribe({ next: () => this.carregarMeta(), error: (e) => this.erro.set(erroApi(e)) });
  }
  origemValor(p: Procedimento) {
    if (p.sigtapStatus === 'NAO_ENCONTRADO') return 'código não existe mais no SIGTAP';
    if (p.valorManual) return 'valor próprio';
    return p.sigtapSyncEm ? `SIGTAP, conferido em ${fmt.data(p.sigtapSyncEm)}` : 'SIGTAP (carga mensal)';
  }
  cidFmt(c: string) { return c.length === 4 ? `${c.slice(0, 3)}.${c.slice(3)}` : c; }
  carregarMeta() { this.api.meta().subscribe((m) => this.meta.set(m)); }
  buscar() { this.busca$.next(); }
  esp(id: number) { return this.meta()?.especialidades.find((e) => e.id === id)?.nome ?? '—'; }
  escolher(s: Sigtap) {
    this.erro.set('');
    // Tipo pelo grupo e especialidade pelo subgrupo do SIGTAP (sugestões; quem cadastra confere).
    const sugerida = especialidadePeloSigtap(s.codigo);
    const existente = especialidadeCadastrada(this.meta()?.especialidades, sugerida);
    this.add = {
      nome: s.nome, tipo: tipoPeloSigtap(s.codigo),
      especialidadeId: existente ? String(existente.id) : sugerida ? 'nova' : '', novaEsp: existente ? '' : sugerida ?? '',
    };
    this.sugestaoEsp.set(sugerida ? `Sugerida pelo SIGTAP: ${sugerida}${s.subgrupo ? ` (subgrupo ${s.codigo.slice(2, 4)} — ${s.subgrupo})` : ''}. Confira.` : '');
    this.novo.set(s);
  }
  confirmar(s: Sigtap) {
    this.erro.set('');
    const enviar = (especialidadeId: number) => this.api.criarProcedimento({ sigtapCodigo: s.codigo, especialidadeId, tipo: this.add.tipo, nome: this.add.nome.trim() || undefined })
      .subscribe({
        next: () => { this.msg.set(`${s.nome} adicionado ao catálogo.`); this.novo.set(null); this.carregarMeta(); this.buscar(); },
        error: (e) => this.erro.set(erroApi(e)),
      });
    if (this.add.especialidadeId === 'nova') {
      this.api.criarEspecialidade({ nome: this.add.novaEsp.trim() }).subscribe({ next: (e) => enviar(e.id), error: (e) => this.erro.set(erroApi(e)) });
    } else enviar(Number(this.add.especialidadeId));
  }
  salvar(p: Procedimento) {
    this.erro.set('');
    this.api.atualizarProcedimento(p.id, { nome: p.nome, especialidadeId: Number(p.especialidadeId), tipo: p.tipo, valor: Number(p.valor) })
      .subscribe({ next: () => this.salvo.set(p.id), error: (e) => this.erro.set(erroApi(e)) });
  }
}
