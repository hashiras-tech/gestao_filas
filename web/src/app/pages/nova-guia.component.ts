import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subject, debounceTime, of, switchMap } from 'rxjs';
import { Api, Cid, Meta, cid as fmtCid, erroApi, fmt } from '../core/api';
import { IconComponent } from '../core/icon.component';

export function cpfValido(c: string): boolean {
  c = (c || '').replace(/\D/g, '');
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += +c[i] * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === +c[9] && dv(10) === +c[10];
}

function cpfAleatorio(): string {
  const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const len of [9, 10]) {
    let s = 0;
    for (let i = 0; i < len; i++) s += n[i] * (len + 1 - i);
    const d = (s * 10) % 11;
    n.push(d === 10 ? 0 : d);
  }
  return n.join('');
}

/** Guias fictícias usadas pela SIMULAÇÃO de leitura por IA (apresentação). */
const AMOSTRAS = [
  { nome: 'Marlene Batista Ferreira', nascimento: '1958-09-22', telefone: '(31) 98745-2210', nomeMae: 'Geralda Batista Ferreira',
    unidade: 'UBS Palmares', procedimento: 'Cirurgia de catarata', cid: 'H25.1', medico: 'Dra. Cláudia Rezende' },
  { nome: 'Antônio Carlos Ribeiro', nascimento: '1949-02-03', telefone: '(31) 99612-0387', nomeMae: 'Maria José Ribeiro',
    unidade: 'UPA Ribeirão das Neves', procedimento: 'Cirurgia de quadril', cid: 'M16.1', medico: 'Dr. Otávio Prado' },
  { nome: 'Juliana Soares Nunes', nascimento: '1987-11-30', telefone: '(31) 98120-5544', nomeMae: 'Rosângela Soares Nunes',
    unidade: 'UBS Durval de Barros', procedimento: 'Ressonância magnética', cid: 'G43.9', medico: 'Dr. Henrique Matos' },
  { nome: 'Sebastião Gomes Lima', nascimento: '1966-05-17', telefone: '(31) 99350-7781', nomeMae: 'Tereza Gomes Lima',
    unidade: 'UBS Jardim das Rosas', procedimento: 'Consulta cardiológica', cid: 'I20.9', medico: 'Dra. Beatriz Campos' },
];

const ETAPAS = ['Lendo o documento', 'Reconhecendo o texto (OCR)', 'Identificando os campos da guia', 'Validando CPF, CNS e CID-10'];

type Campo = 'cpf' | 'cns' | 'nome' | 'nascimento' | 'telefone' | 'nomeMae' | 'unidadeId' | 'especialidadeId' | 'procedimentoId'
  | 'cid' | 'dataSolicitacao' | 'medico';

@Component({
  selector: 'app-nova-guia',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.Default,
  template: `
  <div class="page">
  <header class="page-head"><div><span class="eyebrow">Digitalização</span><h1>Nova guia de encaminhamento</h1>
    <p>Campos com * são obrigatórios.</p></div></header>

  <section class="card modo" aria-labelledby="t-modo">
    <h2 id="t-modo" class="card-title">Como deseja preencher?</h2>
    <div class="seg" role="group" aria-labelledby="t-modo">
      <button type="button" [attr.aria-pressed]="modo() === 'manual'" (click)="trocarModo('manual')">Digitar manualmente</button>
      <button type="button" [attr.aria-pressed]="modo() === 'ia'" (click)="trocarModo('ia')">✦ Ler guia com IA</button>
    </div>

    @if (modo() === 'ia') {
      <div class="ia-area">
        <label class="drop" [class.over]="arrastando()" (dragover)="$event.preventDefault(); arrastando.set(true)"
               (dragleave)="arrastando.set(false)" (drop)="soltar($event)">
          <input type="file" accept="image/*,application/pdf" class="sr-only" (change)="arquivoIa($event)" [disabled]="lendo()" />
          @if (preview()) {
            <img [src]="preview()" alt="Pré-visualização da guia enviada" />
          } @else if (file) {
            <span class="pdf" aria-hidden="true">PDF</span>
          } @else {
            <app-icon name="download" [size]="28" />
          }
          <span class="drop-t"><b>{{ file ? file.name : 'Envie a guia digitalizada' }}</b>
            <small>{{ file ? 'Toque para trocar o arquivo' : 'Arraste aqui ou toque para escolher · imagem ou PDF até 10 MB' }}</small></span>
        </label>

        <div class="ia-side">
          @if (lendo() || etapa() >= ETAPAS.length) {
            <ol class="etapas" aria-label="Progresso da leitura">
              @for (e of ETAPAS; track e; let i = $index) {
                <li [class.feita]="etapa() > i" [class.atual]="etapa() === i && lendo()">
                  <span class="dot" aria-hidden="true"></span>{{ e }}
                  <span class="sr-only">{{ etapa() > i ? '(concluído)' : etapa() === i ? '(em andamento)' : '' }}</span>
                </li>
              }
            </ol>
          } @else {
            <p class="muted">A IA lê a guia e preenche os campos abaixo. Você revisa e corrige antes de salvar.</p>
          }
          <button type="button" class="btn ia-btn" (click)="extrair()" [disabled]="!file || lendo()">
            {{ lendo() ? 'Lendo a guia…' : iaCampos().size ? 'Ler novamente' : '✦ Extrair dados da guia' }}
          </button>
          <p class="nota">Simulação para apresentação: os dados preenchidos são fictícios, não lidos do arquivo.</p>
        </div>
      </div>
      <p class="sr-only" aria-live="polite">{{ anuncio() }}</p>
    }
  </section>

  @if (iaCampos().size) {
    <div class="banner" role="status">
      <app-icon name="info" [size]="20" />
      <span><b>{{ iaCampos().size }} campos preenchidos pela IA.</b> Os campos marcados com ✦ precisam ser conferidos com a guia antes de salvar.</span>
      <button type="button" class="btn ghost" (click)="desfazer()">Desfazer preenchimento</button>
    </div>
  }

  <form class="page" #form="ngForm" (ngSubmit)="salvar()">
    <section class="card">
      <h2 class="card-title">Paciente</h2>
      <p class="card-sub">Digite o CPF ou CNS: se a paciente já existir, os dados são preenchidos.</p>
      <div class="form-grid">
        <label class="field" [class.ia]="ia('cpf')">CPF * @if (ia('cpf')) { <span class="chip">✦ IA {{ conf('cpf') }}%</span> }
          <input name="cpf" [(ngModel)]="p.cpf" (ngModelChange)="tocar('cpf')" (blur)="buscarDoc(p.cpf)" required maxlength="14" inputmode="numeric" placeholder="000.000.000-00"
            [attr.aria-invalid]="!!p.cpf && !cpfOk()" aria-describedby="cpf-erro" />
          <small id="cpf-erro" class="erro" aria-live="polite">{{ p.cpf && !cpfOk() ? 'CPF inválido' : '' }}</small>
        </label>
        <label class="field" [class.ia]="ia('cns')">CNS (Cartão SUS) @if (ia('cns')) { <span class="chip">✦ IA {{ conf('cns') }}%</span> }
          <input name="cns" [(ngModel)]="p.cns" (ngModelChange)="tocar('cns')" (blur)="buscarDoc(p.cns)" maxlength="15" inputmode="numeric" /></label>
        <label class="field span2" [class.ia]="ia('nome')">Nome completo * @if (ia('nome')) { <span class="chip">✦ IA {{ conf('nome') }}%</span> }
          <input name="nome" [(ngModel)]="p.nome" (ngModelChange)="tocar('nome')" required /></label>
        <label class="field" [class.ia]="ia('nascimento')">Data de nascimento * @if (ia('nascimento')) { <span class="chip">✦ IA {{ conf('nascimento') }}%</span> }
          <input name="nasc" type="date" [(ngModel)]="p.nascimento" (ngModelChange)="tocar('nascimento')" required /></label>
        <label class="field" [class.ia]="ia('telefone')">Telefone @if (ia('telefone')) { <span class="chip">✦ IA {{ conf('telefone') }}%</span> }
          <input name="tel" [(ngModel)]="p.telefone" (ngModelChange)="tocar('telefone')" placeholder="(31) 9...." /></label>
        <label class="field span2" [class.ia]="ia('nomeMae')">Nome da mãe @if (ia('nomeMae')) { <span class="chip">✦ IA {{ conf('nomeMae') }}%</span> }
          <input name="mae" [(ngModel)]="p.nomeMae" (ngModelChange)="tocar('nomeMae')" /></label>
      </div>
      @if (pacienteExistente()) { <p class="ok" role="status">Paciente já cadastrada — dados preenchidos.</p> }
    </section>

    <section class="card">
      <h2 class="card-title">Guia</h2>
      <div class="form-grid">
        <label class="field span2" [class.ia]="ia('unidadeId')">Unidade de origem * @if (ia('unidadeId')) { <span class="chip">✦ IA {{ conf('unidadeId') }}%</span> }
          <select name="unidade" [(ngModel)]="g.unidadeId" (ngModelChange)="tocar('unidadeId')" required>
            <option value="">Selecione</option>
            @for (u of meta()?.unidades; track u.id) { <option [value]="u.id">{{ u.nome }}</option> }
          </select>
        </label>
        <label class="field" [class.ia]="ia('especialidadeId')">Especialidade @if (ia('especialidadeId')) { <span class="chip">✦ IA {{ conf('especialidadeId') }}%</span> }
          <select name="esp" [(ngModel)]="especialidadeId" (ngModelChange)="tocar('especialidadeId')">
            <option value="">Todas</option>
            @for (e of meta()?.especialidades; track e.id) { <option [value]="e.id">{{ e.nome }}</option> }
          </select>
        </label>
        <label class="field" [class.ia]="ia('procedimentoId')">Procedimento * @if (ia('procedimentoId')) { <span class="chip">✦ IA {{ conf('procedimentoId') }}%</span> }
          <select name="proc" [(ngModel)]="g.procedimentoId" (ngModelChange)="tocar('procedimentoId')" required>
            <option value="">Selecione</option>
            @for (pr of procedimentos(); track pr.id) { <option [value]="pr.id">{{ pr.nome }}</option> }
          </select>
        </label>
        <div class="field span2 cid-box" [class.ia]="ia('cid')">
          <label for="cid-in">CID-10 @if (ia('cid')) { <span class="chip">✦ IA {{ conf('cid') }}%</span> }</label>
          <input id="cid-in" name="cid" autocomplete="off" [(ngModel)]="cidTexto" (ngModelChange)="digitarCid($event)"
                 placeholder="Código ou nome, ex.: H25 ou catarata" role="combobox" aria-autocomplete="list" aria-controls="cid-lista"
                 [attr.aria-expanded]="cidAberto() && cids().length > 0" [attr.aria-activedescendant]="cidAtivo() >= 0 ? 'cid-op-' + cidAtivo() : null"
                 (keydown)="teclaCid($event)" (focus)="cidAberto.set(true)" (blur)="fecharCid()" aria-describedby="cid-dica" />
          <small id="cid-dica" class="muted">{{ g.procedimentoId ? 'Compatíveis com o procedimento aparecem primeiro.' : 'Escolha o procedimento para ver os CIDs compatíveis primeiro.' }}</small>
          @if (cidAberto() && cids().length) {
            <ul class="cid-drop" id="cid-lista" role="listbox" aria-label="CIDs encontrados">
              @for (c of cids(); track c.codigo; let i = $index) {
                <li role="option" [id]="'cid-op-' + i" [attr.aria-selected]="i === cidAtivo()" [class.on]="i === cidAtivo()" (mousedown)="escolherCid(c)">
                  <b class="tnum">{{ fc(c.codigo) }}</b> {{ c.nome }}
                  @if (c.compativel) { <span class="comp">compatível</span> }
                </li>
              }
            </ul>
          }
        </div>
        <label class="field">Prestador
          <select name="prest" [(ngModel)]="g.prestadorId">
            <option value="">Não informado</option>
            @for (pr of meta()?.prestadores; track pr.id) { <option [value]="pr.id">{{ pr.nome }}</option> }
          </select>
        </label>
        <label class="field" [class.ia]="ia('dataSolicitacao')">Data da solicitação * @if (ia('dataSolicitacao')) { <span class="chip">✦ IA {{ conf('dataSolicitacao') }}%</span> }
          <input name="dsol" type="date" [(ngModel)]="g.dataSolicitacao" (ngModelChange)="tocar('dataSolicitacao')" required /></label>
        <label class="field" [class.ia]="ia('medico')">Médico solicitante @if (ia('medico')) { <span class="chip">✦ IA {{ conf('medico') }}%</span> }
          <input name="med" [(ngModel)]="g.medico" (ngModelChange)="tocar('medico')" /></label>
        <label class="field">Data de entrada na fila
          <input name="dent" type="date" [(ngModel)]="g.dataEntrada" [max]="hoje" aria-describedby="dent-dica" />
          <small id="dent-dica" class="muted">Para guias do acervo em papel, informe a data original. Padrão: hoje.</small>
        </label>
        <label class="field">Caixa física / lote <input name="caixa" [(ngModel)]="g.caixa" placeholder="CX-012" /></label>
        @if (modo() === 'manual') {
          <label class="field">Foto ou PDF da guia (até 10 MB)
            <input type="file" accept="image/*,application/pdf" (change)="arquivo($event)" />
          </label>
        } @else {
          <div class="field">Guia digitalizada <span class="muted anexo">{{ file ? file.name + ' (anexada)' : 'Envie no bloco acima' }}</span></div>
        }
      </div>
    </section>

    <section class="card" aria-labelledby="t-links">
      <h2 id="t-links" class="card-title">Links de exames</h2>
      <p class="card-sub">Endereços (https) de laudos ou imagens hospedados em outros sistemas.</p>
      <ul class="links" role="list">
        @for (l of links; track $index; let i = $index) {
          <li>
            <label class="field">Endereço (https)
              <input [name]="'lurl' + i" type="url" [(ngModel)]="l.url" placeholder="https://..." [attr.aria-invalid]="!!l.url && !https(l.url)" /></label>
            <label class="field">Descrição <input [name]="'ldesc' + i" [(ngModel)]="l.descricao" placeholder="ex.: Ultrassom 03/2025" /></label>
            <button type="button" class="btn ghost" (click)="links.splice(i, 1)" [attr.aria-label]="'Remover link ' + (i + 1)">Remover</button>
          </li>
        }
      </ul>
      <button type="button" class="btn outline add-link" (click)="links.push({ url: '', descricao: '' })">+ Adicionar link</button>
    </section>

    @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }
    @if (aviso()) { <p class="aviso-dup" role="alert">{{ aviso() }}</p> }
    <div class="actions">
      <button type="button" class="btn outline" (click)="router.navigate(['/encaminhamentos'])">Cancelar</button>
      <button class="btn" [disabled]="form.invalid || !cpfOk() || salvando() || lendo()">Salvar guia</button>
    </div>
  </form>
  </div>`,
  styles: [`
  .ok { margin: var(--s3) 0 0; }
  small.erro:empty { display: none; }
  input[type='file'] { padding: 8px; }
  .modo .seg { max-width: 460px; margin-top: var(--s3); }
  .ia-area { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--s5); margin-top: var(--s5); }
  .drop { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--s3); text-align: center;
    min-height: 220px; padding: var(--s5); border: 2px dashed var(--line-strong); border-radius: var(--r-lg); cursor: pointer;
    background: var(--surface-2); color: var(--accent-ink); transition: border-color .15s, background .15s; }
  .drop:hover, .drop.over { border-color: var(--accent); background: var(--accent-soft); }
  .drop:focus-within { box-shadow: var(--focus); }
  .drop img { max-width: 100%; max-height: 220px; border-radius: var(--r-sm); box-shadow: var(--shadow); }
  .pdf { font-family: var(--font-display); font-weight: 700; padding: 18px 14px; border-radius: 8px; background: var(--brand-800); color: #fff; }
  .drop-t { display: flex; flex-direction: column; gap: 2px; color: var(--ink); overflow-wrap: anywhere; }
  .drop-t small { color: var(--ink-2); }
  .ia-side { display: flex; flex-direction: column; gap: var(--s4); justify-content: center; }
  .ia-btn { align-self: flex-start; background: linear-gradient(90deg, var(--brand-800), var(--accent-ink)); border: 0; }
  .nota { margin: 0; font-size: .8rem; color: var(--ink-2); }
  .etapas { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s3); }
  .etapas li { display: flex; align-items: center; gap: var(--s3); color: var(--ink-3); }
  .etapas li.atual { color: var(--ink); font-weight: 700; }
  .etapas li.feita { color: var(--success); }
  .dot { width: 18px; height: 18px; border-radius: 50%; border: 2px solid currentColor; flex: none; position: relative; }
  .feita .dot { background: var(--success); border-color: var(--success); }
  .feita .dot::after { content: ''; position: absolute; left: 5px; top: 1px; width: 4px; height: 9px; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); }
  .atual .dot { border-color: var(--accent); border-top-color: transparent; animation: gira .8s linear infinite; }
  @keyframes gira { to { transform: rotate(360deg); } }
  .banner { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; padding: var(--s3) var(--s4);
    border-radius: var(--r); background: var(--accent-soft); border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent); color: var(--ink); }
  .banner span { flex: 1; min-width: 220px; }
  .banner app-icon { color: var(--accent-ink); }
  .field.ia input, .field.ia select { border-color: var(--accent); background: color-mix(in srgb, var(--accent-soft) 55%, var(--surface)); }
  .chip { align-self: flex-start; margin-top: -2px; font-size: .72rem; font-weight: 700; color: var(--accent-ink);
    background: var(--accent-soft); border-radius: 999px; padding: 1px 8px; }
  .cid-box { position: relative; }
  .cid-drop { position: absolute; z-index: 20; top: calc(100% - 18px); left: 0; right: 0; margin: 0; padding: var(--s2); list-style: none;
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); box-shadow: var(--shadow); max-height: 300px; overflow: auto; font-weight: 400; }
  .cid-drop li { padding: 8px var(--s3); border-radius: var(--r-sm); cursor: pointer; }
  .cid-drop li.on, .cid-drop li:hover { background: var(--accent-soft); }
  .comp { margin-left: var(--s2); font-size: .72rem; font-weight: 700; color: var(--success); }
  .links { list-style: none; margin: var(--s3) 0; padding: 0; display: flex; flex-direction: column; gap: var(--s3); }
  .links li { display: grid; grid-template-columns: 2fr 1.4fr auto; gap: var(--s3); align-items: end; }
  .add-link { align-self: flex-start; }
  .aviso-dup { margin: 0; padding: var(--s3) var(--s4); border-radius: var(--r); background: var(--warning-soft); color: var(--warning); font-weight: 700; }
  @media (max-width: 640px) { .links li { grid-template-columns: 1fr; } }
  .anexo { font-weight: 400; min-height: 44px; display: flex; align-items: center; overflow-wrap: anywhere; }
  @media (max-width: 860px) { .ia-area { grid-template-columns: 1fr; } .drop { min-height: 160px; } .ia-btn { align-self: stretch; } }
  `],
})
export class NovaGuiaComponent implements OnDestroy {
  private api = inject(Api);
  router = inject(Router);
  meta = signal<Meta | null>(null);
  fc = fmtCid;
  hoje = new Date().toISOString().slice(0, 10);
  ETAPAS = ETAPAS;
  especialidadeId = '';
  p = { cpf: '', cns: '', nome: '', nascimento: '', telefone: '', nomeMae: '' };
  g = { unidadeId: '', procedimentoId: '', prestadorId: '', cid: '', dataSolicitacao: this.hoje, dataEntrada: this.hoje, medico: '', caixa: '' };
  links: { url: string; descricao: string }[] = [];
  aviso = signal('');
  // ---- CID (autocomplete) ----
  cidTexto = '';
  cids = signal<Cid[]>([]);
  cidAberto = signal(false);
  cidAtivo = signal(-1);
  private cid$ = new Subject<string>();
  file: File | null = null;
  pacienteExistente = signal(false);
  erro = signal('');
  salvando = signal(false);
  cpfOk = () => cpfValido(this.p.cpf);
  procedimentos = computed(() => this.meta()?.procedimentos ?? []);

  // ---- Leitura com IA (simulada) ----
  modo = signal<'manual' | 'ia'>('manual');
  lendo = signal(false);
  etapa = signal(-1);
  arrastando = signal(false);
  preview = signal<string | null>(null);
  anuncio = signal('');
  iaCampos = signal<Map<Campo, number>>(new Map());
  private timers: ReturnType<typeof setTimeout>[] = [];
  private antes: { p: NovaGuiaComponent['p']; g: NovaGuiaComponent['g']; esp: string } | null = null;

  constructor() {
    this.api.meta().subscribe((m) => this.meta.set(m));
    this.cid$.pipe(debounceTime(250),
      switchMap((q) => (q.trim().length >= 2 ? this.api.cid(q.trim(), this.g.procedimentoId || undefined) : of([]))), takeUntilDestroyed(),
    ).subscribe((r) => { this.cids.set(r); this.cidAtivo.set(-1); });
  }

  digitarCid(t: string) {
    this.tocar('cid');
    this.g.cid = /^[A-Za-z]\d{2}\.?\d?$/.test(t.trim()) ? t.trim().replace('.', '').toUpperCase() : '';
    this.cidAberto.set(true);
    this.cid$.next(t);
  }
  escolherCid(c: Cid) {
    this.g.cid = c.codigo;
    this.cidTexto = `${fmtCid(c.codigo)} — ${c.nome}`;
    this.cidAberto.set(false);
  }
  teclaCid(e: KeyboardEvent) {
    const n = this.cids().length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); this.cidAberto.set(true); this.cidAtivo.set((this.cidAtivo() + 1) % n); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); this.cidAtivo.set((this.cidAtivo() - 1 + n) % n); }
    else if (e.key === 'Escape') this.cidAberto.set(false);
    else if (e.key === 'Enter' && this.cidAberto() && this.cidAtivo() >= 0) { e.preventDefault(); this.escolherCid(this.cids()[this.cidAtivo()]); }
  }
  fecharCid() { setTimeout(() => this.cidAberto.set(false), 150); }
  https(u: string) { return /^https:\/\/\S+$/i.test(u.trim()); }
  ngOnDestroy() { this.limparTimers(); this.revogarPreview(); }

  ia(c: Campo) { return this.iaCampos().has(c); }
  conf(c: Campo) { return this.iaCampos().get(c); }
  /** Edição manual tira a marca de IA: o campo passa a ser responsabilidade de quem digitou. */
  tocar(c: Campo) {
    if (this.lendo() || !this.iaCampos().has(c)) return;
    const m = new Map(this.iaCampos()); m.delete(c); this.iaCampos.set(m);
  }

  trocarModo(m: 'manual' | 'ia') { if (!this.lendo()) this.modo.set(m); }

  arquivoIa(ev: Event) { this.definirArquivo((ev.target as HTMLInputElement).files?.[0] ?? null); }
  soltar(ev: DragEvent) {
    ev.preventDefault();
    this.arrastando.set(false);
    if (!this.lendo()) this.definirArquivo(ev.dataTransfer?.files?.[0] ?? null);
  }
  private definirArquivo(f: File | null) {
    this.erro.set('');
    if (!f) return;
    if (!/^(image\/|application\/pdf)/.test(f.type)) { this.erro.set('Envie uma imagem ou PDF.'); return; }
    if (f.size > 10 * 1024 * 1024) { this.erro.set('Arquivo maior que 10 MB.'); return; }
    this.file = f;
    this.revogarPreview();
    this.preview.set(f.type.startsWith('image/') ? URL.createObjectURL(f) : null);
    this.etapa.set(-1);
  }

  extrair() {
    if (!this.file || this.lendo()) return;
    this.limparTimers();
    this.lendo.set(true);
    this.etapa.set(0);
    this.anuncio.set('Lendo a guia com IA.');
    ETAPAS.forEach((_, i) => this.timers.push(setTimeout(() => this.etapa.set(i + 1), 650 * (i + 1))));
    this.timers.push(setTimeout(() => this.preencher(), 650 * ETAPAS.length + 100));
  }

  private preencher() {
    const m = this.meta();
    if (!m) return;
    this.antes = { p: { ...this.p }, g: { ...this.g }, esp: this.especialidadeId };
    const a = AMOSTRAS[Math.floor(Math.random() * AMOSTRAS.length)];
    const proc = m.procedimentos.find((x) => x.nome === a.procedimento);
    const uni = m.unidades.find((x) => x.nome === a.unidade);
    const sol = new Date(); sol.setDate(sol.getDate() - (2 + Math.floor(Math.random() * 10)));

    this.p = {
      cpf: cpfAleatorio(), cns: '7' + Array.from({ length: 14 }, () => Math.floor(Math.random() * 10)).join(''),
      nome: a.nome, nascimento: a.nascimento, telefone: a.telefone, nomeMae: a.nomeMae,
    };
    this.g = {
      ...this.g, unidadeId: uni ? String(uni.id) : '', procedimentoId: proc ? String(proc.id) : '', cid: a.cid.replace('.', ''),
      dataSolicitacao: sol.toISOString().slice(0, 10), medico: a.medico,
    };
    this.especialidadeId = proc ? String(proc.especialidadeId) : '';
    this.cidTexto = a.cid;

    // Confiança simulada por campo; campos manuscritos (telefone, mãe, médico) costumam vir menores.
    const c = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
    const campos = new Map<Campo, number>([
      ['cpf', c(95, 99)], ['cns', c(92, 98)], ['nome', c(94, 99)], ['nascimento', c(90, 97)], ['telefone', c(78, 90)],
      ['nomeMae', c(80, 92)], ['unidadeId', c(93, 99)], ['especialidadeId', c(90, 97)], ['procedimentoId', c(91, 98)],
      ['cid', c(85, 96)], ['dataSolicitacao', c(90, 98)], ['medico', c(76, 89)],
    ]);
    this.iaCampos.set(campos);
    this.pacienteExistente.set(false);
    this.lendo.set(false);
    this.anuncio.set(`${campos.size} campos preenchidos pela IA. Revise antes de salvar.`);
  }

  desfazer() {
    if (this.antes) { this.p = this.antes.p; this.g = this.antes.g; this.especialidadeId = this.antes.esp; this.cidTexto = this.g.cid ? fmtCid(this.g.cid) : ''; }
    this.iaCampos.set(new Map());
    this.etapa.set(-1);
    this.anuncio.set('Preenchimento da IA desfeito.');
  }

  private limparTimers() { this.timers.forEach(clearTimeout); this.timers = []; }
  private revogarPreview() { const u = this.preview(); if (u) URL.revokeObjectURL(u); }

  buscarDoc(doc: string) {
    const d = (doc || '').replace(/\D/g, '');
    if (d.length < 11) return;
    this.api.pacientePorDoc(d).subscribe((pac) => {
      this.pacienteExistente.set(!!pac);
      if (pac) {
        this.p = { cpf: pac.cpf, cns: pac.cns ?? '', nome: pac.nome, nascimento: pac.nascimento, telefone: pac.telefone ?? '', nomeMae: pac.nomeMae ?? '' };
      }
    });
  }
  arquivo(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    if (f && f.size > 10 * 1024 * 1024) { this.erro.set('Arquivo maior que 10 MB.'); return; }
    this.file = f;
  }
  salvar() {
    this.erro.set('');
    this.aviso.set('');
    const links = this.links.filter((l) => l.url.trim()).map((l) => ({ url: l.url.trim(), descricao: l.descricao.trim() }));
    if (links.some((l) => !this.https(l.url))) { this.erro.set('Os links de exames devem começar com https://'); return; }
    if (this.cidTexto.trim() && !this.g.cid) { this.erro.set('Escolha o CID-10 na lista ou digite um código válido (ex.: H25.9).'); return; }
    if (this.especialidadeId) {
      const pr = this.procedimentos().find((x) => String(x.id) === String(this.g.procedimentoId));
      if (pr && String(pr.especialidadeId) !== String(this.especialidadeId)) {
        this.erro.set('Procedimento não pertence à especialidade selecionada.');
        return;
      }
    }
    const fd = new FormData();
    Object.entries({ ...this.p, cpf: this.p.cpf.replace(/\D/g, ''), cns: this.p.cns.replace(/\D/g, '') }).forEach(([k, v]) => fd.append(k, v));
    Object.entries(this.g).forEach(([k, v]) => { if (v) fd.append(k, v); });
    if (links.length) fd.append('links', JSON.stringify(links));
    if (this.file) fd.append('anexo', this.file);
    this.salvando.set(true);
    this.api.criarGuia(fd).subscribe({
      next: (r) => {
        const ir = () => this.api.guia(r.id).subscribe((gd) => this.router.navigate(['/pacientes', gd.pacienteId], { queryParams: { guia: r.id } }));
        if (r.duplicada) {
          this.aviso.set(`Esta paciente já tinha guia em aberto para o mesmo procedimento: mantida a data de entrada de ${fmt.data(r.dataEntrada)}. Abrindo a ficha…`);
          setTimeout(ir, 3500);
        } else ir();
      },
      error: (e) => { this.erro.set(erroApi(e, 'Erro ao salvar.')); this.salvando.set(false); },
    });
  }
}
