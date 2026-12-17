import { ChangeDetectionStrategy, Component, Input, OnDestroy, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, Subscription, debounceTime, of, switchMap, timer } from 'rxjs';
import { Api, ArquivoCaptura, CampoIa, CampoSugerido, Cid, Meta, RascunhoDetalhe, StatusExtrator, SugestaoIa, cid as fmtCid, erroApi, fmt, hojeLocal, mb } from '../core/api';
import { DataBrDirective } from '../core/data-br.directive';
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

/** CNS: 15 dígitos, começa com 1, 2, 7, 8 ou 9 e soma ponderada (15..1) múltipla de 11 (mesma regra do servidor). */
export function cnsValido(c: string): boolean {
  c = (c || '').replace(/\D/g, '');
  if (!/^[12789]\d{14}$/.test(c)) return false;
  let s = 0;
  for (let i = 0; i < 15; i++) s += +c[i] * (15 - i);
  return s % 11 === 0;
}

/** Etapas reais da leitura: envio → fila do leitor → modelo lendo → validação (CPF/CNS/CID/SIGTAP) no extrator. */
const ETAPAS = ['Enviando o arquivo', 'Na fila do leitor de IA', 'Lendo a guia (Gemma, servidor local)', 'Validando CPF, CNS, CID e SIGTAP'];
/** Leitura que passa disso deixa de travar a tela: a guia segue na fila e pode ser revisada depois. */
const ESPERA_MAX_MS = 5 * 60 * 1000;

type Campo = CampoIa;
const CAMPOS_PACIENTE: Campo[] = ['cpf', 'cns', 'nome', 'nascimento', 'telefone', 'nomeMae'];
/** Tamanho máximo aceito no navegador (o servidor confere de novo pelo parâmetro `anexo_max_mb`). */
const MAX_MB = 25;

/** Marca de um campo preenchido pela IA: confiança em % (ou null) e se pede atenção (baixa confiança ou valor inválido). */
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
  imports: [FormsModule, DataBrDirective, IconComponent, CapturaCelularComponent, SeloIaComponent],
  changeDetection: ChangeDetectionStrategy.Default,
  template: `
  <div class="page">
  <header class="page-head"><div><span class="eyebrow">Digitalização</span><h1>Nova guia de encaminhamento</h1>
    <p>Campos com * são obrigatórios.</p></div></header>

  <section class="card modo" aria-labelledby="t-modo">
    <h2 id="t-modo" class="card-title">Como deseja preencher?</h2>
    <div class="seg" role="group" aria-labelledby="t-modo">
      <button type="button" [attr.aria-pressed]="modo() === 'manual'" (click)="trocarModo('manual')" [disabled]="!!rascunho()">Digitar manualmente</button>
      <button type="button" [attr.aria-pressed]="modo() === 'ia'" (click)="trocarModo('ia')">✦ Ler guia com IA</button>
      <button type="button" [attr.aria-pressed]="modo() === 'celular'" (click)="trocarModo('celular')" [disabled]="!!rascunho()">📱 Foto pelo celular</button>
    </div>

    @if (modo() === 'ia') {
      <div class="ia-area">
        <label class="drop" [class.over]="arrastando()" (dragover)="$event.preventDefault(); arrastando.set(true)"
               (dragleave)="arrastando.set(false)" (drop)="soltar($event)">
          <input type="file" accept="image/*,application/pdf" class="sr-only" (change)="arquivoIa($event)" [disabled]="lendo()" />
          @if (preview()) {
            <img [src]="preview()" alt="Pré-visualização da guia enviada" />
          } @else if (file || rascunho()) {
            <span class="pdf" aria-hidden="true">PDF</span>
          } @else {
            <app-icon name="download" [size]="28" />
          }
          <span class="drop-t"><b>{{ file ? file.name : rascunho()?.nomeArquivo || (rascunho() ? 'Guia enviada' : 'Envie a guia digitalizada') }}</b>
            <small>{{ file || rascunho() ? 'Toque para trocar o arquivo' : 'Arraste aqui ou toque para escolher · JPG, PNG, WEBP ou PDF até ' + maxMb + ' MB' }}</small></span>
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
          <button type="button" class="btn ia-btn" (click)="extrair()" [disabled]="(!file && !podeReler()) || lendo()">
            {{ lendo() ? 'Lendo a guia…' : podeReler() ? 'Ler novamente' : '✦ Extrair dados da guia' }}
          </button>
          @if (falhaIa()) { <p class="falha" role="alert">{{ falhaIa() }}</p> }
          @if (extrator() && !extrator()!.online) {
            <p class="nota aviso-off">Leitor de IA fora do ar no momento: a guia fica na fila e é lida quando ele voltar.
              Você pode digitar os dados agora.</p>
          } @else {
            <p class="nota">Leitura feita por IA local (Gemma) no servidor da equipe: a imagem não vai para serviços de IA externos.
              Confira cada campo com a guia antes de salvar.</p>
          }
        </div>
      </div>
      <p class="sr-only" aria-live="polite">{{ anuncio() }}</p>
    }

    @if (modo() === 'celular') {
      <div class="cel-area">
        <ol class="cel-passos">
          <li>Aponte a câmera do celular para o QR code (se fechou, clique em <b>Tirar foto pelo celular</b>).</li>
          <li>Fotografe a guia no celular (a foto vai no tamanho original).</li>
          <li>A IA local (Gemma) lê a foto e <b>preenche o formulário abaixo</b>. Confira cada campo antes de salvar.</li>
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
        <p class="nota">O celular precisa alcançar este sistema pela rede. A leitura é feita no servidor da equipe: a imagem não vai para serviços de IA externos.</p>
      </div>
    }
  </section>

  @if (iaCampos().size || iaDicas().size) {
    <div class="banner" [class.banner-atencao]="nAtencao()">
      <app-icon name="info" [size]="20" />
      <span><b>Campos preenchidos pela IA: confira com a guia antes de salvar.</b>
        {{ iaCampos().size }} {{ iaCampos().size === 1 ? 'campo preenchido' : 'campos preenchidos' }}@if (nAtencao()) {; <b>{{ nAtencao() }} {{ nAtencao() === 1 ? 'precisa' : 'precisam' }} de atenção</b> (em amarelo)}.</span>
      @if (iaCampos().size) { <button type="button" class="btn ghost" (click)="desfazer()">Desfazer preenchimento da IA</button> }
    </div>
  }
  @if (avisosIa().length) {
    <section class="avisos-ia" aria-labelledby="t-avisos">
      <h2 id="t-avisos">Pontos para conferir na guia</h2>
      <ul>@for (a of avisosIa(); track a) { <li>{{ a }}</li> }</ul>
    </section>
  }

  <div class="rev" [class.com-img]="!!rascunho()">
  <form class="page" #form="ngForm" (ngSubmit)="salvar()">
    <section class="card">
      <h2 class="card-title">Paciente</h2>
      <p class="card-sub">Informe o CPF <b>ou</b> o CNS (basta um dos dois). Se a paciente já existir, os dados são preenchidos.</p>
      <div class="form-grid">
        <label class="field" [class.ia]="ia('cpf')" [class.ia-atencao]="atencao('cpf')">CPF @if (!soDig(p.cns)) { * } @if (marca('cpf'); as m) { <app-selo-ia [m]="m" /> }
          <input name="cpf" [(ngModel)]="p.cpf" (ngModelChange)="tocar('cpf')" (blur)="buscarDoc(p.cpf)" [required]="!soDig(p.cns)" maxlength="14" inputmode="numeric" placeholder="000.000.000-00"
            [attr.aria-invalid]="!!p.cpf && !cpfOk()" [attr.aria-describedby]="desc('cpf', 'cpf-erro')" />
          <small id="cpf-erro" class="erro" aria-live="polite">{{ p.cpf && !cpfOk() ? 'CPF inválido' : '' }}</small>
          @if (dica('cpf')) { <small id="ia-cpf" class="ia-dica">{{ dica('cpf') }}</small> }
        </label>
        <label class="field" [class.ia]="ia('cns')" [class.ia-atencao]="atencao('cns')">CNS (Cartão SUS) @if (!soDig(p.cpf)) { * } @if (marca('cns'); as m) { <app-selo-ia [m]="m" /> }
          <input name="cns" [(ngModel)]="p.cns" [required]="!soDig(p.cpf)" (ngModelChange)="tocar('cns')" (blur)="p.cns = fmtCns(p.cns); buscarDoc(p.cns)" maxlength="22" inputmode="numeric"
            placeholder="000 0000 0000 0000" [attr.aria-invalid]="!!p.cns && !cnsOk()" [attr.aria-describedby]="desc('cns', 'cns-erro')" />
          <small id="cns-erro" class="erro" aria-live="polite">{{ p.cns && !cnsOk() ? (soDig(p.cns).length !== 15 ? 'CNS deve ter 15 dígitos (' + soDig(p.cns).length + ' digitados)' : 'CNS inválido') : '' }}</small>
          @if (dica('cns')) { <small id="ia-cns" class="ia-dica">{{ dica('cns') }}</small> }</label>
        <label class="field span2" [class.ia]="ia('nome')" [class.ia-atencao]="atencao('nome')">Nome completo * @if (marca('nome'); as m) { <app-selo-ia [m]="m" /> }
          <input name="nome" [(ngModel)]="p.nome" (ngModelChange)="tocar('nome')" required [attr.aria-describedby]="desc('nome')" />
          @if (dica('nome')) { <small id="ia-nome" class="ia-dica">{{ dica('nome') }}</small> }</label>
        <label class="field" [class.ia]="ia('nascimento')" [class.ia-atencao]="atencao('nascimento')">Data de nascimento * @if (marca('nascimento'); as m) { <app-selo-ia [m]="m" /> }
          <input name="nasc" dataBr [max]="hoje" [(ngModel)]="p.nascimento" (ngModelChange)="tocar('nascimento')" required [attr.aria-describedby]="desc('nascimento')" />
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
          <select name="unidade" [(ngModel)]="g.unidadeId" (ngModelChange)="tocar('unidadeId')" required>
            <option value="">Selecione</option>
            @for (u of meta()?.unidades; track u.id) { <option [value]="u.id">{{ u.nome }}</option> }
          </select>
          @if (dica('unidadeId')) { <small id="ia-unidadeId" class="ia-dica">{{ dica('unidadeId') }}</small> }
        </label>
        <label class="field" [class.ia]="ia('especialidadeId')" [class.ia-atencao]="atencao('especialidadeId')">Especialidade @if (marca('especialidadeId'); as m) { <app-selo-ia [m]="m" /> }
          <select name="esp" [(ngModel)]="especialidadeId" (ngModelChange)="tocar('especialidadeId')">
            <option value="">Todas</option>
            @for (e of meta()?.especialidades; track e.id) { <option [value]="e.id">{{ e.nome }}</option> }
          </select>
        </label>
        <label class="field" [class.ia]="ia('procedimentoId')" [class.ia-atencao]="atencao('procedimentoId')">Procedimento * @if (marca('procedimentoId'); as m) { <app-selo-ia [m]="m" /> }
          <select name="proc" [(ngModel)]="g.procedimentoId" (ngModelChange)="tocar('procedimentoId')" required>
            <option value="">Selecione</option>
            @for (pr of procedimentos(); track pr.id) { <option [value]="pr.id">{{ pr.nome }}</option> }
          </select>
          @if (dica('procedimentoId')) { <small id="ia-procedimentoId" class="ia-dica">{{ dica('procedimentoId') }}</small> }
          @if (rascunho()?.dados?.procedimentoSigtap; as ps) {
            <small class="lido-sigtap" [class.fora]="!ps.noCatalogo">Lido na guia: <b class="tnum">{{ fs(ps.codigo) }}</b> — {{ ps.nome }}
              ({{ (ps.confianca * 100).toFixed(0) }}%){{ ps.noCatalogo ? '' : '. Não está no catálogo do município: peça o cadastro em SIGTAP / Catálogo.' }}</small>
          }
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
          <input name="dsol" dataBr [max]="hoje" [(ngModel)]="g.dataSolicitacao" (ngModelChange)="tocar('dataSolicitacao'); dsolEditada = true" required [attr.aria-describedby]="desc('dataSolicitacao')" />
          @if (dica('dataSolicitacao')) { <small id="ia-dataSolicitacao" class="ia-dica">{{ dica('dataSolicitacao') }}</small> }</label>
        <label class="field" [class.ia]="ia('medico')" [class.ia-atencao]="atencao('medico')">Médico solicitante @if (marca('medico'); as m) { <app-selo-ia [m]="m" /> }
          <input name="med" [(ngModel)]="g.medico" (ngModelChange)="tocar('medico')" [attr.aria-describedby]="desc('medico')" />
          @if (dica('medico')) { <small id="ia-medico" class="ia-dica">{{ dica('medico') }}</small> }</label>
        <label class="field">Data de entrada na fila
          <input name="dent" dataBr [(ngModel)]="g.dataEntrada" [max]="hoje" aria-describedby="dent-dica" />
          <small id="dent-dica" class="muted">Para guias do acervo em papel, informe a data original. Padrão: hoje.</small>
        </label>
        <label class="field">Caixa física / lote <input name="caixa" [(ngModel)]="g.caixa" placeholder="CX-012" /></label>
        @if (modo() === 'manual') {
          <label class="field">Foto ou PDF da guia (do computador, até {{ maxMb }} MB)
            <input type="file" accept="image/*,application/pdf" (change)="arquivo($event)" />
          </label>
        } @else if (modo() === 'celular') {
          <div class="field">Guia digitalizada <span class="muted anexo">{{ fotos().length ? fotos().length + ' foto(s) do celular (anexadas)' : 'Envie pelo celular no bloco acima' }}</span></div>
        } @else {
          <div class="field">Guia digitalizada <span class="muted anexo">{{ rascunho() ? (rascunho()!.nomeArquivo || 'Arquivo') + ' (anexada)' : file ? file.name + ' (anexada)' : 'Envie no bloco acima' }}</span></div>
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
      @if (rascunho(); as r) {
        @if (r.status !== 'CONFIRMADO' && r.status !== 'DESCARTADO') {
          <button type="button" class="btn ghost" (click)="descartar()" [disabled]="salvando()">Descartar esta guia</button>
        }
      }
      <button type="button" class="btn outline" (click)="cancelar()">{{ loteId ? 'Voltar ao lote' : 'Cancelar' }}</button>
      <button class="btn" [disabled]="form.invalid || !docOk() || !cpfOk() || !cnsOk() || salvando() || lendo()">
        {{ rascunho() ? 'Conferi — cadastrar guia' : 'Salvar guia' }}</button>
    </div>
  </form>
  @if (rascunho(); as r) {
    <aside class="card img-guia" aria-labelledby="t-original">
      <h2 id="t-original" class="card-title">Guia original</h2>
      @if (r.mime.startsWith('image/')) {
        <a [href]="r.anexoUrl" target="_blank" rel="noopener" title="Abrir em tamanho real">
          <img [src]="r.anexoUrl" alt="Imagem da guia enviada, para conferência dos campos" /></a>
      } @else {
        <p class="muted">Arquivo PDF{{ r.dados?.paginas ? ' (' + r.dados!.paginas + ' página(s) lida(s))' : '' }}.</p>
      }
      <a class="btn outline" [href]="r.anexoUrl" target="_blank" rel="noopener">Abrir em nova aba</a>
      @if (r.modelo) { <small class="muted">Lida por {{ r.modelo }}{{ r.dados?.usouReserva ? ' (com conferência do modelo reserva)' : '' }}.</small> }
    </aside>
  }
  </div>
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
  .aviso-off { color: var(--warning); font-weight: 700; }
  .lido-sigtap { font-weight: 400; color: var(--ink-2); }
  .lido-sigtap.fora { color: var(--warning); font-weight: 700; }
  .falha { margin: 0; padding: var(--s3); border-radius: var(--r); background: var(--warning-soft); color: var(--warning); font-weight: 700; }
  .avisos-ia { padding: var(--s3) var(--s4); border-radius: var(--r); background: var(--warning-soft); color: var(--ink); }
  .avisos-ia h2 { margin: 0 0 var(--s2); font-size: 1rem; color: var(--warning); }
  .avisos-ia ul { margin: 0; padding-left: 1.2em; }
  .rev.com-img { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: var(--s5); align-items: start; }
  .img-guia { position: sticky; top: var(--s4); display: flex; flex-direction: column; gap: var(--s3); }
  .img-guia img { width: 100%; max-height: 78vh; object-fit: contain; border-radius: var(--r-sm); background: var(--surface-2); }
  @media (max-width: 1100px) { .rev.com-img { grid-template-columns: 1fr; } .img-guia { position: static; order: -1; } }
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
  fs = fmt.sigtap;
  hoje = hojeLocal();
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
  maxMb = MAX_MB;
  /** Fotos recebidas pelo celular (QR code): entram na guia ao salvar (`capturaId`). */
  fotos = signal<ArquivoCaptura[]>([]);
  capturaId: string | null = null;
  /** Nome do paciente já cadastrado, quando o CPF/CNS bate com o cadastro. */
  pacienteExistente = signal<string | null>(null);
  /** A data da solicitação começa com hoje: só conta como "vazia" para a IA enquanto ninguém a editou. */
  dsolEditada = false;
  erro = signal('');
  salvando = signal(false);
  /** CPF é opcional quando há CNS (basta um dos dois), mas se preenchido precisa ser válido. */
  cpfOk = () => !this.soDig(this.p.cpf) || cpfValido(this.p.cpf);
  /** Pelo menos um documento: CPF ou CNS. */
  docOk = () => !!this.soDig(this.p.cpf) || !!this.soDig(this.p.cns);
  /** CNS é opcional, mas se preenchido precisa ser válido. */
  cnsOk = () => !this.p.cns || cnsValido(this.p.cns);
  soDig = (v: string) => (v || '').replace(/\D/g, '');
  /** Aceita o CNS colado com espaço, tab, ponto ou traço e mostra no padrão do cartão: 000 0000 0000 0000. */
  fmtCns = (v: string) => { const d = this.soDig(v); return d.length === 15 ? `${d.slice(0, 3)} ${d.slice(3, 7)} ${d.slice(7, 11)} ${d.slice(11)}` : v; };
  procedimentos = computed(() => this.meta()?.procedimentos ?? []);

  // ---- Leitura com IA (extrator na DGX) + revisão humana ----
  private route = inject(ActivatedRoute);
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
  /** Rascunho em revisão (a guia lida pela IA). Ao salvar, confirma o rascunho em vez de criar outra guia. */
  rascunho = signal<RascunhoDetalhe | null>(null);
  avisosIa = signal<string[]>([]);
  falhaIa = signal('');
  extrator = signal<StatusExtrator | null>(null);
  /** Quando veio da leitura em lote: depois de salvar, abre a próxima guia do lote. */
  loteId: string | null = null;
  private poll?: Subscription;
  private previewLocal = false;

  constructor() {
    this.api.meta().subscribe((m) => this.meta.set(m));
    this.cid$.pipe(debounceTime(250),
      switchMap((q) => (q.trim().length >= 2 ? this.api.cid(q.trim(), this.g.procedimentoId || undefined) : of([]))), takeUntilDestroyed(),
    ).subscribe((r) => { this.cids.set(r); this.cidAtivo.set(-1); });
    this.api.statusExtrator().subscribe({ next: (e) => this.extrator.set(e), error: () => this.extrator.set(null) });
    // ?rascunho=<id>&lote=<id>: revisão de uma guia lida pela IA (a mesma tela é reaproveitada entre guias do lote).
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => {
      const id = q.get('rascunho');
      this.loteId = q.get('lote');
      if (id && id !== this.rascunho()?.id) { this.limpar(); this.modo.set('ia'); this.abrirRascunho(id); }
    });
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
  ngOnDestroy() { this.poll?.unsubscribe(); this.revogarPreview(); }

  ia(c: Campo) { return this.iaCampos().has(c); }
  marca(c: Campo) { return this.iaCampos().get(c) ?? null; }
  atencao(c: Campo) { return !!this.iaCampos().get(c)?.atencao; }
  dica(c: Campo) { return this.iaDicas().get(c) ?? ''; }
  /** aria-describedby do campo: descrições fixas mais a dica da IA, se houver. */
  desc(c: Campo, ...fixos: string[]) {
    const ids = [...fixos, ...(this.dica(c) ? ['ia-' + c] : [])];
    return ids.length ? ids.join(' ') : null;
  }
  podeReler() { const st = this.rascunho()?.status; return st === 'EXTRAIDO' || st === 'FALHA'; }
  /** Edição manual tira a marca de IA: o campo passa a ser responsabilidade de quem digitou. */
  tocar(c: Campo) {
    if (this.lendo()) return;
    if (this.iaCampos().has(c)) { const m = new Map(this.iaCampos()); m.delete(c); this.iaCampos.set(m); }
    if (this.iaDicas().has(c)) { const d = new Map(this.iaDicas()); d.delete(c); this.iaDicas.set(d); }
  }

  trocarModo(m: 'manual' | 'ia' | 'celular') {
    if (this.lendo() || this.rascunho() || this.modo() === m) return;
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
    if (f.size > MAX_MB * 1024 * 1024) { this.erro.set(`Arquivo maior que ${MAX_MB} MB.`); return; }
    // Trocar o arquivo começa uma leitura nova; o rascunho anterior continua na lista de revisão.
    if (this.rascunho()) { this.rascunho.set(null); this.iaCampos.set(new Map()); this.iaDicas.set(new Map()); this.avisosIa.set([]); }
    this.falhaIa.set('');
    this.file = f;
    this.revogarPreview();
    this.previewLocal = f.type.startsWith('image/');
    this.preview.set(this.previewLocal ? URL.createObjectURL(f) : null);
    this.etapa.set(-1);
  }

  /** Envia para a fila do leitor (ou pede releitura) e acompanha até a IA terminar. */
  extrair() {
    if (this.lendo()) return;
    this.falhaIa.set('');
    this.erro.set('');
    const r = this.rascunho();
    if (r && this.podeReler()) {
      this.lendo.set(true); this.etapa.set(1);
      this.api.reprocessarRascunho(r.id).subscribe({
        next: () => this.acompanhar(r.id),
        error: (e) => { this.lendo.set(false); this.falhaIa.set(erroApi(e, 'Não foi possível pedir nova leitura.')); },
      });
      return;
    }
    if (!this.file) return;
    this.lendo.set(true);
    this.etapa.set(0);
    this.anuncio.set('Enviando a guia para leitura por IA.');
    this.api.enviarRascunho(this.file, { caixa: this.g.caixa }).subscribe({
      next: (novo) => this.abrirRascunho(novo.id),
      error: (e) => { this.lendo.set(false); this.etapa.set(-1); this.falhaIa.set(erroApi(e, 'Não foi possível enviar a guia.')); },
    });
  }

  private abrirRascunho(id: string) {
    this.api.rascunho(id).subscribe({
      next: (r) => {
        this.rascunho.set(r);
        if (!this.previewLocal) this.preview.set(r.mime.startsWith('image/') ? r.anexoUrl : null);
        if (r.caixa && !this.g.caixa) this.g.caixa = r.caixa;
        if (r.status === 'PENDENTE' || r.status === 'PROCESSANDO') {
          this.lendo.set(true); this.etapa.set(r.status === 'PENDENTE' ? 1 : 2);
          this.acompanhar(id);
        } else this.aplicar(r);
      },
      error: (e) => { this.lendo.set(false); this.erro.set(erroApi(e, 'Guia não encontrada.')); },
    });
  }

  private acompanhar(id: string) {
    this.poll?.unsubscribe();
    const inicio = Date.now();
    this.poll = timer(1500, 2000).pipe(switchMap(() => this.api.rascunho(id))).subscribe({
      next: (r) => {
        this.rascunho.set(r);
        if (r.status === 'PENDENTE' || r.status === 'PROCESSANDO') {
          this.etapa.set(r.status === 'PENDENTE' ? 1 : 2);
          if (r.status === 'PENDENTE' && r.naFrente > 0) this.anuncio.set(`${r.naFrente} guia(s) na frente na fila de leitura.`);
          if (Date.now() - inicio > ESPERA_MAX_MS) {
            this.poll?.unsubscribe();
            this.lendo.set(false);
            this.falhaIa.set('A leitura está demorando. A guia continua na fila: digite os dados agora ou revise depois em "Leitura em lote".');
          }
          return;
        }
        this.poll?.unsubscribe();
        this.etapa.set(3);
        setTimeout(() => this.aplicar(r), 300);
      },
      error: (e) => { this.poll?.unsubscribe(); this.lendo.set(false); this.falhaIa.set(erroApi(e, 'Falha ao consultar a leitura.')); },
    });
  }

  private aplicar(r: RascunhoDetalhe) {
    this.lendo.set(false);
    if (r.status === 'CONFIRMADO') { this.erro.set(`Esta guia já foi cadastrada${r.guiaNumero ? ` (nº ${r.guiaNumero})` : ''}.`); return; }
    if (r.status === 'DESCARTADO') { this.erro.set('Esta guia foi descartada.'); return; }
    if (r.dados) this.preencher(r);
    if (r.status === 'FALHA') {
      this.etapa.set(-1);
      this.falhaIa.set(`Não foi possível ler automaticamente${r.erro ? ` (${r.erro})` : ''}. Preencha os dados olhando a guia ao lado.`);
      this.anuncio.set('A IA não conseguiu ler a guia. Preencha manualmente.');
    } else this.etapa.set(ETAPAS.length);
  }

  /** Aplica só os campos que a IA leu (não apaga o que já foi digitado). */
  private preencher(r: RascunhoDetalhe) {
    const c = r.dados?.campos ?? {};
    const v = (k: Campo) => c[k]?.valor;
    const m = new Map<Campo, MarcaIa>();
    const marcar = (k: Campo) => { const pct = Math.round((c[k]?.confianca ?? 0) * 100); m.set(k, { conf: pct, atencao: pct < 80 }); };
    for (const k of CAMPOS_PACIENTE) { const x = v(k); if (x && this.vazio(k)) { this.p = { ...this.p, [k]: k === 'cns' ? this.fmtCns(x) : x }; marcar(k); } }
    for (const k of ['unidadeId', 'procedimentoId', 'dataSolicitacao', 'medico'] as const) { const x = v(k); if (x && this.vazio(k)) { this.g = { ...this.g, [k]: x }; marcar(k); } }
    if (v('especialidadeId') && this.vazio('especialidadeId')) { this.especialidadeId = v('especialidadeId')!; marcar('especialidadeId'); }
    if (v('cid') && this.vazio('cid')) { this.g.cid = v('cid')!; this.cidTexto = fmtCid(v('cid')!); marcar('cid'); }
    this.iaCampos.set(m);
    this.iaDicas.set(new Map());
    this.avisosIa.set(r.dados?.avisos ?? []);
    this.pacienteExistente.set(null);
    this.anuncio.set(`${m.size} campos preenchidos pela IA. Revise antes de salvar.`);
    // AIH quase nunca traz CPF do paciente: se o CNS lido já está cadastrado, completa com o cadastro.
    if (!this.cpfOk() && this.p.cns) this.buscarDoc(this.p.cns);
  }

  /** Limpa só os campos que a IA preencheu e que ninguém editou (os que ainda têm a marca). */
  desfazer() {
    for (const c of this.iaCampos().keys()) this.limparCampo(c);
    this.iaCampos.set(new Map());
    this.iaDicas.set(new Map());
    this.avisosIa.set([]);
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

  // ---- Leitura pela IA da foto enviada pelo celular (contrato HTTP, docs/ia-contrato.md) ----
  leituraCelular(l: LeituraConcluida) {
    if (this.rascunho()) return;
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
    const texto = (c: Campo, cs: CampoSugerido | undefined, set: (v: string) => void) => {
      const v = txt(cs);
      if (!cs || !v || !this.vazio(c)) return;
      set(v);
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
    texto('cns', s.cns, (v) => (this.p.cns = this.fmtCns(v)));
    texto('nascimento', s.nascimento, (v) => (this.p.nascimento = v));
    texto('nomeMae', s.nomeMae, (v) => (this.p.nomeMae = v));
    texto('telefone', s.telefone, (v) => (this.p.telefone = mascaraTel(v.replace(/\D/g, ''))));

    const uni = s.unidadeSolicitante;
    validado('unidadeId', uni, !!uni?.valido && uni.id != null, () => (this.g.unidadeId = String(uni!.id)), 'unidade fora do cadastro: escolha manualmente');
    // Procedimento: pelo nome casado; se não casou, tenta o código SIGTAP casado.
    const proc = s.procedimento?.valido && s.procedimento.id != null ? s.procedimento
      : s.codigoSigtap?.valido && s.codigoSigtap.id != null ? s.codigoSigtap : s.procedimento ?? s.codigoSigtap;
    validado('procedimentoId', proc, !!proc?.valido && proc.id != null, () => (this.g.procedimentoId = String(proc!.id)), 'procedimento fora do catálogo: escolha manualmente');
    // Código SIGTAP lido mas fora do catálogo do município: o campo não tem essa opção. Mostra o que foi lido
    // (com o nome oficial, se der para consultar) para o digitador escolher ou pedir o cadastro.
    const codLido = txt(s.codigoSigtap).replace(/\D/g, '');
    if (codLido.length === 10 && this.vazio('procedimentoId')) {
      const base = `A IA leu o código ${fmt.sigtap(codLido)}`;
      const fim = 'não está no catálogo do município: escolha manualmente ou peça o cadastro em SIGTAP / Catálogo';
      dicas.set('procedimentoId', `${base} — ${fim}`);
      this.api.sigtap({ q: codLido }).subscribe({
        next: (r) => {
          const x = r.find((i) => i.codigo === codLido);
          if (!x || !this.iaDicas().has('procedimentoId')) return;
          const d = new Map(this.iaDicas());
          d.set('procedimentoId', `${base} (${x.nome}) — ${fim}`);
          this.iaDicas.set(d);
        },
        error: () => undefined, // sem sigtap.ver: fica só o código
      });
    }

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

  private limpar() {
    this.poll?.unsubscribe();
    this.revogarPreview();
    this.preview.set(null);
    this.previewLocal = false;
    this.p = { cpf: '', cns: '', nome: '', nascimento: '', telefone: '', nomeMae: '' };
    this.g = { unidadeId: '', procedimentoId: '', prestadorId: '', cid: '', dataSolicitacao: this.hoje, dataEntrada: this.hoje, medico: '', caixa: '' };
    this.especialidadeId = ''; this.cidTexto = ''; this.links = []; this.file = null; this.dsolEditada = false;
    this.fotos.set([]); this.capturaId = null; this.leiturasCelular.set(0);
    this.rascunho.set(null); this.iaCampos.set(new Map()); this.iaDicas.set(new Map()); this.avisosIa.set([]); this.falhaIa.set('');
    this.erro.set(''); this.aviso.set(''); this.etapa.set(-1); this.lendo.set(false); this.salvando.set(false);
    this.pacienteExistente.set(null);
  }

  private revogarPreview() { const u = this.preview(); if (u && this.previewLocal) URL.revokeObjectURL(u); }

  cancelar() {
    if (this.loteId) this.router.navigate(['/encaminhamentos/lote'], { queryParams: { lote: this.loteId } });
    else this.router.navigate(['/encaminhamentos']);
  }

  /** Próxima guia do lote para revisar (lida ou com falha); sem mais nenhuma, volta para o lote. */
  private proxima() {
    const atual = this.rascunho()?.id;
    this.api.rascunhos({ loteId: this.loteId!, status: 'EXTRAIDO,FALHA' }).subscribe({
      next: (l) => {
        const n = l.find((x) => x.id !== atual);
        if (n) this.router.navigate(['/encaminhamentos/nova'], { queryParams: { rascunho: n.id, lote: this.loteId } });
        else this.cancelar();
      },
      error: () => this.cancelar(),
    });
  }

  descartar() {
    const r = this.rascunho();
    if (!r || !confirm('Descartar esta guia? Ela não entra na fila (o arquivo fica guardado para auditoria).')) return;
    const motivo = prompt('Motivo (opcional), ex.: foto repetida, não é guia:') ?? '';
    this.salvando.set(true);
    this.api.descartarRascunho(r.id, motivo).subscribe({
      next: () => (this.loteId ? this.proxima() : this.router.navigate(['/encaminhamentos'])),
      error: (e) => { this.erro.set(erroApi(e, 'Não foi possível descartar.')); this.salvando.set(false); },
    });
  }

  buscarDoc(doc: string) {
    const d = (doc || '').replace(/\D/g, '');
    if (d.length < 11) return;
    this.api.pacientePorDoc(d).subscribe((pac) => {
      this.pacienteExistente.set(pac ? pac.nome : null);
      if (pac) {
        this.p = { cpf: pac.cpf ?? '', cns: this.fmtCns(pac.cns ?? ''), nome: pac.nome, nascimento: pac.nascimento, telefone: pac.telefone ?? '', nomeMae: pac.nomeMae ?? '' };
        // Dados vieram do cadastro, não da leitura: tira a marca de IA desses campos.
        const m = new Map(this.iaCampos()); const dd = new Map(this.iaDicas());
        CAMPOS_PACIENTE.forEach((k) => { m.delete(k); dd.delete(k); });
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
    if (f.size > MAX_MB * 1024 * 1024) { this.erro.set(`Arquivo maior que ${MAX_MB} MB.`); return; }
    this.file = f;
  }
  arquivo(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    if (f && f.size > MAX_MB * 1024 * 1024) { this.erro.set(`Arquivo maior que ${MAX_MB} MB.`); return; }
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
    const paciente = { ...this.p, cpf: this.p.cpf.replace(/\D/g, ''), cns: this.p.cns.replace(/\D/g, '') };
    const rasc = this.rascunho();
    let envio;
    if (rasc) {
      // Revisão humana de guia lida pela IA: o arquivo já está no rascunho.
      const body: Record<string, unknown> = { ...paciente };
      Object.entries(this.g).forEach(([k, v]) => { if (v) body[k] = v; });
      if (links.length) body['links'] = links;
      if (this.capturaId) body['capturaId'] = this.capturaId;
      envio = this.api.confirmarRascunho(rasc.id, body);
    } else {
      const fd = new FormData();
      Object.entries(paciente).forEach(([k, v]) => fd.append(k, v));
      Object.entries(this.g).forEach(([k, v]) => { if (v) fd.append(k, v); });
      if (links.length) fd.append('links', JSON.stringify(links));
      if (this.file) fd.append('anexo', this.file, this.file.name);
      if (this.capturaId) fd.append('capturaId', this.capturaId);
      envio = this.api.criarGuia(fd);
    }
    this.salvando.set(true);
    envio.subscribe({
      next: (r) => {
        const ir = () => (this.loteId ? this.proxima()
          : this.api.guia(r.id).subscribe((gd) => this.router.navigate(['/pacientes', gd.pacienteId], { queryParams: { guia: r.id } })));
        if (r.duplicada) {
          this.aviso.set(`Esta paciente já tinha guia em aberto para o mesmo procedimento: mantida a data de entrada de ${fmt.data(r.dataEntrada)}. Abrindo a ficha…`);
          setTimeout(ir, 3500);
        } else ir();
      },
      error: (e) => { this.erro.set(erroApi(e, 'Erro ao salvar.')); this.salvando.set(false); },
    });
  }
}
