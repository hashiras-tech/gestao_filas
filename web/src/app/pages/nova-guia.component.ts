import { ChangeDetectionStrategy, Component, Input, OnDestroy, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subject, debounceTime, of, switchMap } from 'rxjs';
import { Api, ArquivoCaptura, CampoSugerido, Cid, Meta, SugestaoIa, cid as fmtCid, erroApi, fmt, mb } from '../core/api';
import { IconComponent } from '../core/icon.component';
import { CapturaCelularComponent, CapturaConcluida, LeituraConcluida } from '../ui/captura-celular.component';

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

/** Marca de um campo preenchido pela IA: confiança em % (ou null) e se pede atenção (confiança < 70% ou valor inválido). */
interface MarcaIa { conf: number | null; atencao: boolean; }

const mascaraCpf = (d: string) => d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : d;
const mascaraTel = (d: string) => d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d;

/** Selo "IA" com a confiança, ao lado do rótulo do campo. */
@Component({
  selector: 'app-selo-ia',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="chip" [class.atencao]="m.atencao" [title]="texto()"><span aria-hidden="true">✦ IA{{ m.conf != null ? ' ' + m.conf + '%' : '' }}</span><span class="sr-only">({{ texto() }})</span></span>`,
  styles: [`
  :host { display: inline; }
  .chip { display: inline-block; margin-left: 4px; font-size: .72rem; font-weight: 700; color: var(--accent-ink); background: var(--accent-soft); border-radius: 999px; padding: 1px 8px; }
  .chip.atencao { color: var(--warning); background: var(--warning-soft); }
  `],
})
export class SeloIaComponent {
  @Input({ required: true }) m!: MarcaIa;
  texto() {
    return `Preenchido pela IA${this.m.conf != null ? `, confiança ${this.m.conf}%` : ''}${this.m.atencao ? ', confira com atenção' : ''}`;
  }
}

@Component({
  selector: 'app-nova-guia',
  standalone: true,
  imports: [FormsModule, IconComponent, CapturaCelularComponent, SeloIaComponent],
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
      <button type="button" [attr.aria-pressed]="modo() === 'celular'" (click)="trocarModo('celular')">📱 Foto pelo celular</button>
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
            <small>{{ file ? 'Toque para trocar o arquivo' : 'Arraste aqui ou toque para escolher · JPG, PNG, WEBP ou PDF' }}</small></span>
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
    }

    @if (modo() === 'celular') {
      <div class="cel-area">
        <ol class="cel-passos">
          <li>Aponte a câmera do celular para o QR code (se fechou, clique em <b>Tirar foto pelo celular</b>).</li>
          <li>Fotografe a guia no celular (a foto vai no tamanho original).</li>
          <li>A IA local lê a foto e <b>preenche o formulário abaixo</b>. Confira cada campo antes de salvar.</li>
        </ol>
        <div class="cel-acoes">
          <app-captura-celular (concluido)="fotosCelular($event)" (leitura)="leituraCelular($event)" />
          @if (leiturasCelular()) {
            <span class="ok" role="status">✓ {{ leiturasCelular() }} {{ leiturasCelular() === 1 ? 'foto lida' : 'fotos lidas' }} pela IA: campos preenchidos abaixo.</span>
          }
        </div>
        @if (fotos().length) {
          <ul class="mini" role="list" aria-label="Fotos recebidas do celular">
            @for (a of fotos(); track a.anexoId) {
              <li>
                @if (a.mime.startsWith('image/')) { <img [src]="a.url" alt="" /> } @else { <span class="pdf-mini" aria-hidden="true">PDF</span> }
                <small>{{ a.nome || 'Arquivo' }} · {{ mb(a.tamanho) }}</small>
              </li>
            }
          </ul>
          <small class="ok" role="status">{{ fotos().length }} foto(s) do celular serão anexadas à guia.</small>
        }
        <p class="nota">A leitura é feita no servidor de IA da equipe: a imagem não vai para serviços de IA externos.</p>
      </div>
    }
  </section>
  <p class="sr-only" aria-live="polite">{{ anuncio() }}</p>

  @if (iaCampos().size || iaDicas().size) {
    <div class="banner" [class.banner-atencao]="nAtencao()">
      <app-icon name="info" [size]="20" />
      <span><b>Campos preenchidos pela IA a partir da foto — confira antes de salvar.</b>
        {{ iaCampos().size }} {{ iaCampos().size === 1 ? 'campo preenchido' : 'campos preenchidos' }}@if (nAtencao()) {; <b>{{ nAtencao() }} {{ nAtencao() === 1 ? 'precisa' : 'precisam' }} de atenção</b> (em amarelo)}.</span>
      @if (iaCampos().size) { <button type="button" class="btn ghost" (click)="desfazer()">Desfazer preenchimento da IA</button> }
    </div>
  }

  <form class="page" #form="ngForm" (ngSubmit)="salvar()">
    <section class="card">
      <h2 class="card-title">Paciente</h2>
      <p class="card-sub">Digite o CPF ou CNS: se a paciente já existir, os dados são preenchidos.</p>
      <div class="form-grid">
        <label class="field" [class.ia]="ia('cpf')" [class.ia-atencao]="atencao('cpf')">CPF * @if (marca('cpf'); as m) { <app-selo-ia [m]="m" /> }
          <input name="cpf" [(ngModel)]="p.cpf" (ngModelChange)="tocar('cpf')" (blur)="buscarDoc(p.cpf)" required maxlength="14" inputmode="numeric" placeholder="000.000.000-00"
            [attr.aria-invalid]="!!p.cpf && !cpfOk()" [attr.aria-describedby]="desc('cpf', 'cpf-erro')" />
          <small id="cpf-erro" class="erro" aria-live="polite">{{ p.cpf && !cpfOk() ? 'CPF inválido' : '' }}</small>
          @if (dica('cpf')) { <small id="ia-cpf" class="ia-dica">{{ dica('cpf') }}</small> }
        </label>
        <label class="field" [class.ia]="ia('cns')" [class.ia-atencao]="atencao('cns')">CNS (Cartão SUS) @if (marca('cns'); as m) { <app-selo-ia [m]="m" /> }
          <input name="cns" [(ngModel)]="p.cns" (ngModelChange)="tocar('cns')" (blur)="buscarDoc(p.cns)" maxlength="15" inputmode="numeric" [attr.aria-describedby]="desc('cns')" />
          @if (dica('cns')) { <small id="ia-cns" class="ia-dica">{{ dica('cns') }}</small> }</label>
        <label class="field span2" [class.ia]="ia('nome')" [class.ia-atencao]="atencao('nome')">Nome completo * @if (marca('nome'); as m) { <app-selo-ia [m]="m" /> }
          <input name="nome" [(ngModel)]="p.nome" (ngModelChange)="tocar('nome')" required [attr.aria-describedby]="desc('nome')" />
          @if (dica('nome')) { <small id="ia-nome" class="ia-dica">{{ dica('nome') }}</small> }</label>
        <label class="field" [class.ia]="ia('nascimento')" [class.ia-atencao]="atencao('nascimento')">Data de nascimento * @if (marca('nascimento'); as m) { <app-selo-ia [m]="m" /> }
          <input name="nasc" type="date" [(ngModel)]="p.nascimento" (ngModelChange)="tocar('nascimento')" required [attr.aria-describedby]="desc('nascimento')" />
          @if (dica('nascimento')) { <small id="ia-nascimento" class="ia-dica">{{ dica('nascimento') }}</small> }</label>
        <label class="field" [class.ia]="ia('telefone')" [class.ia-atencao]="atencao('telefone')">Telefone @if (marca('telefone'); as m) { <app-selo-ia [m]="m" /> }
          <input name="tel" [(ngModel)]="p.telefone" (ngModelChange)="tocar('telefone')" placeholder="(31) 9...." [attr.aria-describedby]="desc('telefone')" />
          @if (dica('telefone')) { <small id="ia-telefone" class="ia-dica">{{ dica('telefone') }}</small> }</label>
        <label class="field span2" [class.ia]="ia('nomeMae')" [class.ia-atencao]="atencao('nomeMae')">Nome da mãe @if (marca('nomeMae'); as m) { <app-selo-ia [m]="m" /> }
          <input name="mae" [(ngModel)]="p.nomeMae" (ngModelChange)="tocar('nomeMae')" [attr.aria-describedby]="desc('nomeMae')" />
          @if (dica('nomeMae')) { <small id="ia-nomeMae" class="ia-dica">{{ dica('nomeMae') }}</small> }</label>
      </div>
      @if (pacienteExistente()) { <p class="ok" role="status">Paciente já cadastrado: {{ pacienteExistente() }} — dados do cadastro preenchidos.</p> }
    </section>

    <section class="card">
      <h2 class="card-title">Guia</h2>
      <div class="form-grid">
        <label class="field span2" [class.ia]="ia('unidadeId')" [class.ia-atencao]="atencao('unidadeId')">Unidade de origem * @if (marca('unidadeId'); as m) { <app-selo-ia [m]="m" /> }
          <select name="unidade" [(ngModel)]="g.unidadeId" (ngModelChange)="tocar('unidadeId')" required [attr.aria-describedby]="desc('unidadeId')">
            <option value="">Selecione</option>
            @for (u of meta()?.unidades; track u.id) { <option [value]="u.id">{{ u.nome }}</option> }
          </select>
          @if (dica('unidadeId')) { <small id="ia-unidadeId" class="ia-dica">{{ dica('unidadeId') }}</small> }
        </label>
        <label class="field" [class.ia]="ia('especialidadeId')">Especialidade @if (marca('especialidadeId'); as m) { <app-selo-ia [m]="m" /> }
          <select name="esp" [(ngModel)]="especialidadeId" (ngModelChange)="tocar('especialidadeId')">
            <option value="">Todas</option>
            @for (e of meta()?.especialidades; track e.id) { <option [value]="e.id">{{ e.nome }}</option> }
          </select>
        </label>
        <label class="field" [class.ia]="ia('procedimentoId')" [class.ia-atencao]="atencao('procedimentoId')">Procedimento * @if (marca('procedimentoId'); as m) { <app-selo-ia [m]="m" /> }
          <select name="proc" [(ngModel)]="g.procedimentoId" (ngModelChange)="tocar('procedimentoId')" required [attr.aria-describedby]="desc('procedimentoId')">
            <option value="">Selecione</option>
            @for (pr of procedimentos(); track pr.id) { <option [value]="pr.id">{{ pr.nome }}</option> }
          </select>
          @if (dica('procedimentoId')) { <small id="ia-procedimentoId" class="ia-dica">{{ dica('procedimentoId') }}</small> }
        </label>
        <div class="field span2 cid-box" [class.ia]="ia('cid')" [class.ia-atencao]="atencao('cid')">
          <label for="cid-in">CID-10 @if (marca('cid'); as m) { <app-selo-ia [m]="m" /> }</label>
          <input id="cid-in" name="cid" autocomplete="off" [(ngModel)]="cidTexto" (ngModelChange)="digitarCid($event)"
                 placeholder="Código ou nome, ex.: H25 ou catarata" role="combobox" aria-autocomplete="list" aria-controls="cid-lista"
                 [attr.aria-expanded]="cidAberto() && cids().length > 0" [attr.aria-activedescendant]="cidAtivo() >= 0 ? 'cid-op-' + cidAtivo() : null"
                 (keydown)="teclaCid($event)" (focus)="cidAberto.set(true)" (blur)="fecharCid()" [attr.aria-describedby]="desc('cid', 'cid-dica')" />
          <small id="cid-dica" class="muted">{{ g.procedimentoId ? 'Compatíveis com o procedimento aparecem primeiro.' : 'Escolha o procedimento para ver os CIDs compatíveis primeiro.' }}</small>
          @if (dica('cid')) { <small id="ia-cid" class="ia-dica">{{ dica('cid') }}</small> }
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
        <label class="field" [class.ia]="ia('dataSolicitacao')" [class.ia-atencao]="atencao('dataSolicitacao')">Data da solicitação * @if (marca('dataSolicitacao'); as m) { <app-selo-ia [m]="m" /> }
          <input name="dsol" type="date" [(ngModel)]="g.dataSolicitacao" (ngModelChange)="tocar('dataSolicitacao'); dsolEditada = true" required [attr.aria-describedby]="desc('dataSolicitacao')" />
          @if (dica('dataSolicitacao')) { <small id="ia-dataSolicitacao" class="ia-dica">{{ dica('dataSolicitacao') }}</small> }</label>
        <label class="field" [class.ia]="ia('medico')" [class.ia-atencao]="atencao('medico')">Médico solicitante @if (marca('medico'); as m) { <app-selo-ia [m]="m" /> }
          <input name="med" [(ngModel)]="g.medico" (ngModelChange)="tocar('medico')" [attr.aria-describedby]="desc('medico')" />
          @if (dica('medico')) { <small id="ia-medico" class="ia-dica">{{ dica('medico') }}</small> }</label>
        <label class="field">Data de entrada na fila
          <input name="dent" type="date" [(ngModel)]="g.dataEntrada" [max]="hoje" aria-describedby="dent-dica" />
          <small id="dent-dica" class="muted">Para guias do acervo em papel, informe a data original. Padrão: hoje.</small>
        </label>
        <label class="field">Caixa física / lote <input name="caixa" [(ngModel)]="g.caixa" placeholder="CX-012" /></label>
        @if (modo() === 'manual') {
          <label class="field">Foto ou PDF da guia (do computador)
            <input type="file" accept="image/*,application/pdf" (change)="arquivo($event)" />
          </label>
        } @else if (modo() === 'celular') {
          <div class="field">Guia digitalizada <span class="muted anexo">{{ fotos().length ? fotos().length + ' foto(s) do celular (anexadas)' : 'Envie pelo celular no bloco acima' }}</span></div>
        } @else {
          <div class="field">Guia digitalizada <span class="muted anexo">{{ file ? file.name + ' (anexada)' : 'Envie no bloco acima' }}</span></div>
        }
        @if (modo() === 'manual') {
          <div class="field span2 fotos">
            <span>Ou fotografe com este aparelho</span>
            <div class="fotos-bts">
              <label class="btn outline cam">
                <input type="file" accept="image/*" capture="environment" class="sr-only" (change)="camera($event)" />
                <app-icon name="camera" [size]="18" /> Usar câmera deste aparelho
              </label>
            </div>
            <small class="muted">A imagem é enviada no tamanho original, sem compressão. Para ler com IA pelo celular, use "📱 Foto pelo celular" no topo.</small>
            @if (file) { <small class="muted">Arquivo deste aparelho: <b>{{ file.name }}</b> ({{ mb(file.size) }})</small> }
          </div>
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
  .modo .seg { max-width: 680px; margin-top: var(--s3); }
  .cel-area { display: flex; flex-direction: column; gap: var(--s4); margin-top: var(--s5); }
  .cel-passos { margin: 0; padding-left: 1.3em; display: flex; flex-direction: column; gap: var(--s2); }
  .cel-acoes { display: flex; align-items: center; gap: var(--s4); flex-wrap: wrap; }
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
  .field.ia-atencao input, .field.ia-atencao select { border-color: var(--warning); background: var(--warning-soft); }
  .ia-dica { font-weight: 400; font-size: .8rem; color: var(--warning); }
  .banner-atencao { border-color: color-mix(in srgb, var(--warning) 50%, transparent); }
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
  .fotos { font-weight: 400; }
  .fotos > span { font-weight: 700; }
  .fotos-bts { display: flex; gap: var(--s3); flex-wrap: wrap; }
  .cam { cursor: pointer; gap: 6px; }
  .cam:focus-within { box-shadow: var(--focus); }
  .mini { list-style: none; margin: var(--s2) 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--s3); }
  .mini li { width: 120px; display: flex; flex-direction: column; gap: 2px; font-size: .75rem; overflow-wrap: anywhere; }
  .mini img, .pdf-mini { width: 120px; height: 90px; object-fit: cover; border-radius: var(--r-sm); border: 1px solid var(--line); }
  .pdf-mini { display: grid; place-items: center; background: var(--brand-800); color: #fff; font-weight: 700; }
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
  mb = mb;
  fotos = signal<ArquivoCaptura[]>([]);
  capturaId: string | null = null;
  /** Nome do paciente já cadastrado, quando o CPF/CNS bate com o cadastro. */
  pacienteExistente = signal<string | null>(null);
  /** A data da solicitação começa com hoje: só conta como "vazia" para a IA enquanto ninguém a editou. */
  dsolEditada = false;
  erro = signal('');
  salvando = signal(false);
  cpfOk = () => cpfValido(this.p.cpf);
  procedimentos = computed(() => this.meta()?.procedimentos ?? []);

  // ---- Leitura com IA (simulada) ----
  modo = signal<'manual' | 'ia' | 'celular'>('manual');
  private celular = viewChild(CapturaCelularComponent);
  /** Quantas fotos do celular a IA já leu e aplicou no formulário. */
  leiturasCelular = signal(0);
  lendo = signal(false);
  etapa = signal(-1);
  arrastando = signal(false);
  preview = signal<string | null>(null);
  anuncio = signal('');
  iaCampos = signal<Map<Campo, MarcaIa>>(new Map());
  /** Dicas da IA por campo: motivo de atenção, ou "A IA leu: '…' — motivo" quando o valor não pôde ser usado. */
  iaDicas = signal<Map<Campo, string>>(new Map());
  nAtencao = computed(() => [...this.iaCampos().values()].filter((m) => m.atencao).length);
  private timers: ReturnType<typeof setTimeout>[] = [];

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
  marca(c: Campo) { return this.iaCampos().get(c) ?? null; }
  atencao(c: Campo) { return !!this.iaCampos().get(c)?.atencao; }
  dica(c: Campo) { return this.iaDicas().get(c) ?? ''; }
  /** aria-describedby do campo: descrições fixas mais a dica da IA, se houver. */
  desc(c: Campo, ...fixos: string[]) {
    const ids = [...fixos, ...(this.dica(c) ? ['ia-' + c] : [])];
    return ids.length ? ids.join(' ') : null;
  }
  /** Edição manual tira a marca de IA: o campo passa a ser responsabilidade de quem digitou. */
  tocar(c: Campo) {
    if (this.lendo()) return;
    if (this.iaCampos().has(c)) { const m = new Map(this.iaCampos()); m.delete(c); this.iaCampos.set(m); }
    if (this.iaDicas().has(c)) { const d = new Map(this.iaDicas()); d.delete(c); this.iaDicas.set(d); }
  }

  trocarModo(m: 'manual' | 'ia' | 'celular') {
    if (this.lendo() || this.modo() === m) return;
    this.modo.set(m);
    // Foto pelo celular: já abre o QR code.
    if (m === 'celular') setTimeout(() => this.celular()?.abrir());
  }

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
    if (f.size > 25 * 1024 * 1024) { this.erro.set('Arquivo maior que 25 MB.'); return; }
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
    const campos = new Map<Campo, MarcaIa>(([
      ['cpf', c(95, 99)], ['cns', c(92, 98)], ['nome', c(94, 99)], ['nascimento', c(90, 97)], ['telefone', c(78, 90)],
      ['nomeMae', c(80, 92)], ['unidadeId', c(93, 99)], ['especialidadeId', c(90, 97)], ['procedimentoId', c(91, 98)],
      ['cid', c(85, 96)], ['dataSolicitacao', c(90, 98)], ['medico', c(76, 89)],
    ] as [Campo, number][]).map(([k, v]) => [k, { conf: v, atencao: false }]));
    this.iaCampos.set(campos);
    this.iaDicas.set(new Map());
    this.pacienteExistente.set(null);
    this.lendo.set(false);
    this.anuncio.set(`${campos.size} campos preenchidos pela IA. Revise antes de salvar.`);
  }

  /** Limpa só os campos que a IA preencheu e que ninguém editou (os que ainda têm a marca). */
  desfazer() {
    for (const c of this.iaCampos().keys()) this.limparCampo(c);
    this.iaCampos.set(new Map());
    this.iaDicas.set(new Map());
    this.etapa.set(-1);
    this.anuncio.set('Preenchimento da IA desfeito.');
  }

  private limparCampo(c: Campo) {
    switch (c) {
      case 'cpf': case 'cns': case 'nome': case 'nascimento': case 'telefone': case 'nomeMae': this.p[c] = ''; break;
      case 'unidadeId': case 'procedimentoId': case 'medico': this.g[c] = ''; break;
      case 'especialidadeId': this.especialidadeId = ''; break;
      case 'cid': this.g.cid = ''; this.cidTexto = ''; break;
      case 'dataSolicitacao': this.g.dataSolicitacao = this.hoje; this.dsolEditada = false; break;
    }
  }

  private vazio(c: Campo): boolean {
    switch (c) {
      case 'cpf': case 'cns': case 'nome': case 'nascimento': case 'telefone': case 'nomeMae': return !this.p[c].trim();
      case 'unidadeId': case 'procedimentoId': case 'medico': return !String(this.g[c] ?? '').trim();
      case 'especialidadeId': return !this.especialidadeId;
      case 'cid': return !this.cidTexto.trim() && !this.g.cid;
      case 'dataSolicitacao': return !this.g.dataSolicitacao || (this.g.dataSolicitacao === this.hoje && !this.dsolEditada);
    }
  }

  // ---- Leitura real pela IA (foto enviada pelo celular) ----
  leituraCelular(l: LeituraConcluida) {
    this.aplicarSugestao(l.sugestao);
    this.leiturasCelular.update((n) => n + 1);
  }

  /**
   * Aplica a sugestão da IA somente nos campos vazios. Valores inválidos de CPF, CID, unidade e procedimento
   * não entram no campo: viram dica para o digitador escolher. Com várias fotos, cada leitura só completa o que falta.
   */
  aplicarSugestao(s: SugestaoIa) {
    const marcas = new Map(this.iaCampos());
    const dicas = new Map(this.iaDicas());
    let n = 0;
    const txt = (cs?: CampoSugerido) => (cs?.valor == null ? '' : String(cs.valor).trim());
    const pct = (cs: CampoSugerido) => (cs.confianca == null ? null : Math.round(cs.confianca * 100));
    const atenc = (cs: CampoSugerido) => !cs.valido || (cs.confianca != null && cs.confianca < 0.7);
    const leu = (cs: CampoSugerido, padrao: string) => `A IA leu: '${txt(cs)}' — ${cs.motivo || padrao}`;
    const marcar = (c: Campo, cs: CampoSugerido) => {
      const a = atenc(cs);
      marcas.set(c, { conf: pct(cs), atencao: a });
      if (a && cs.motivo) dicas.set(c, cs.motivo); else dicas.delete(c);
      n++;
    };
    /** Campo de texto livre: entra mesmo se inválido, mas marcado em amarelo com o motivo. */
    const texto = (c: Campo, cs: CampoSugerido | undefined, set: (v: string) => void, fmtV: (v: string) => string = (v) => v) => {
      const v = txt(cs);
      if (!cs || !v || !this.vazio(c)) return;
      set(fmtV(v));
      marcar(c, cs);
    };
    /** Campo validado (CPF, CID, ids do cadastro): inválido não entra; vira dica. */
    const validado = (c: Campo, cs: CampoSugerido | undefined, ok: boolean, set: () => void, padrao: string) => {
      if (!cs || !txt(cs) || !this.vazio(c)) return;
      if (ok) { set(); marcar(c, cs); } else dicas.set(c, leu(cs, padrao));
    };

    const pe = s.pacienteExistente;
    texto('nome', s.pacienteNome, (v) => (this.p.nome = v));
    validado('cpf', s.cpf, !!s.cpf?.valido, () => (this.p.cpf = mascaraCpf(txt(s.cpf).replace(/\D/g, ''))), 'CPF inválido ou ilegível');
    texto('cns', s.cns, (v) => (this.p.cns = v.replace(/\D/g, '')));
    texto('nascimento', s.nascimento, (v) => (this.p.nascimento = v));
    texto('nomeMae', s.nomeMae, (v) => (this.p.nomeMae = v));
    texto('telefone', s.telefone, (v) => (this.p.telefone = mascaraTel(v.replace(/\D/g, ''))));

    const uni = s.unidadeSolicitante;
    validado('unidadeId', uni, !!uni?.valido && uni.id != null, () => (this.g.unidadeId = String(uni!.id)), 'unidade fora do cadastro: escolha manualmente');
    // Procedimento: pelo nome casado; se não casou, tenta o código SIGTAP casado.
    const proc = s.procedimento?.valido && s.procedimento.id != null ? s.procedimento
      : s.codigoSigtap?.valido && s.codigoSigtap.id != null ? s.codigoSigtap : s.procedimento ?? s.codigoSigtap;
    validado('procedimentoId', proc, !!proc?.valido && proc.id != null, () => (this.g.procedimentoId = String(proc!.id)), 'procedimento fora do catálogo: escolha manualmente');

    const cidS = s.cid;
    validado('cid', cidS, !!cidS?.valido, () => {
      const cod = txt(cidS).replace('.', '').toUpperCase();
      this.g.cid = cod;
      this.cidTexto = cidS!.nome ? `${fmtCid(cod)} — ${cidS!.nome}` : fmtCid(cod);
    }, 'CID não encontrado');

    texto('dataSolicitacao', s.dataSolicitacao, (v) => (this.g.dataSolicitacao = v));
    texto('medico', s.medico, (v) => (this.g.medico = v));
    // observacoes e crm: não há campo equivalente no formulário.

    this.iaCampos.set(marcas);
    this.iaDicas.set(dicas);
    this.anuncio.set(`Leitura da IA concluída: ${n} ${n === 1 ? 'campo preenchido' : 'campos preenchidos'}.`);

    if (pe) {
      const doc = (txt(s.cpf) || this.p.cpf).replace(/\D/g, '');
      this.pacienteExistente.set(pe.nome);
      if (doc.length === 11) this.buscarDoc(doc);
    }
  }

  private limparTimers() { this.timers.forEach(clearTimeout); this.timers = []; }
  private revogarPreview() { const u = this.preview(); if (u) URL.revokeObjectURL(u); }

  buscarDoc(doc: string) {
    const d = (doc || '').replace(/\D/g, '');
    if (d.length < 11) return;
    this.api.pacientePorDoc(d).subscribe((pac) => {
      this.pacienteExistente.set(pac ? pac.nome : null);
      if (pac) {
        this.p = { cpf: pac.cpf, cns: pac.cns ?? '', nome: pac.nome, nascimento: pac.nascimento, telefone: pac.telefone ?? '', nomeMae: pac.nomeMae ?? '' };
        // Dados do paciente vêm do cadastro: tiram as marcas e dicas da IA desses campos.
        const pac_: Campo[] = ['cpf', 'cns', 'nome', 'nascimento', 'telefone', 'nomeMae'];
        const m = new Map(this.iaCampos()); const dd = new Map(this.iaDicas());
        pac_.forEach((c) => { m.delete(c); dd.delete(c); });
        this.iaCampos.set(m); this.iaDicas.set(dd);
      }
    });
  }
  fotosCelular(c: CapturaConcluida) { this.capturaId = c.capturaId; this.fotos.set(c.arquivos); }
  /** Foto tirada pela câmera deste aparelho: arquivo original, sem redimensionar. */
  camera(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    if (!f) return;
    this.erro.set('');
    if (f.size > 25 * 1024 * 1024) { this.erro.set('Arquivo grande demais.'); return; }
    this.file = f;
  }
  arquivo(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    if (f && f.size > 25 * 1024 * 1024) { this.erro.set('Arquivo maior que 25 MB.'); return; }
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
    if (this.file) fd.append('anexo', this.file, this.file.name);
    if (this.capturaId) fd.append('capturaId', this.capturaId);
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
