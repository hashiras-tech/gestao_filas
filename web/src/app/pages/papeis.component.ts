import { Component, inject, signal } from '@angular/core';
import { map } from 'rxjs';
import { Api, Papel, PapelBody, erroApi } from '../core/api';
import { ColunaCrud, CrudListaComponent } from '../ui/crud-lista.component';
import { CampoForm, FormDialogComponent, Valores } from '../ui/form-dialog.component';

@Component({
  selector: 'app-papeis',
  standalone: true,
  imports: [CrudListaComponent, FormDialogComponent],
  template: `
  <div class="page">
    <header class="page-head"><div><span class="eyebrow">Acesso</span><h1>Papéis e permissões</h1>
      <p>Cada usuário tem um papel; o papel reúne as permissões. Mudanças valem na hora, inclusive para quem já está conectado.</p></div></header>
    <section class="card">
      @if (erro()) { <p class="erro" role="alert">{{ erro() }}</p> }
      <app-crud-lista titulo="Papéis" entidade="papel" [colunas]="colunas" [linhas]="papeis()" [carregando]="carregando()"
        [podeCriar]="true" [podeEditar]="true" [podeExcluir]="true" [excluivel]="excluivel" [excluir]="excluir"
        (novo)="fd.abrir()" (editar)="fd.abrir(copia($any($event)))" (excluido)="carregar()" />
    </section>
    <app-form-dialog #fd entidade="papel" largura="grande" [campos]="campos" [salvar]="salvar" (salvo)="carregar()" />
  </div>`,
})
export class PapeisComponent {
  private api = inject(Api);
  papeis = signal<Papel[]>([]);
  carregando = signal(true);
  erro = signal('');

  colunas: ColunaCrud<Papel>[] = [
    { rotulo: 'Nome', valor: (p) => p.nome },
    { rotulo: 'Código', valor: (p) => p.codigo },
    { rotulo: 'Descrição', valor: (p) => p.descricao },
    { rotulo: 'Permissões', valor: (p) => p.permissoes.length, num: true },
    { rotulo: 'Usuários', valor: (p) => p.usuarios, num: true },
    { rotulo: 'Tipo', valor: (p) => (p.sistema ? 'Padrão' : 'Personalizado'), badge: (p) => (p.sistema ? 'p4' : null) },
  ];
  campos: CampoForm[] = [
    { nome: 'nome', rotulo: 'Nome do papel', tipo: 'text', obrigatorio: true, maxLength: 80, placeholder: 'ex.: Coordenador de regulação' },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'text', maxLength: 255 },
    { nome: 'permissoes', rotulo: 'Permissões', tipo: 'multiselect',
      dica: 'Agrupadas por módulo. "Escopo: unidade" restringe o usuário às guias da própria unidade.',
      opcoes: () => this.api.permissoes().pipe(map((l) => l.map((p) => ({ valor: p.codigo, rotulo: p.nome, descricao: p.descricao, grupo: p.grupo })))) },
  ];

  constructor() { this.carregar(); }
  carregar() {
    this.carregando.set(true);
    this.api.papeis().subscribe({
      next: (l) => { this.papeis.set(l); this.carregando.set(false); },
      error: (e) => { this.erro.set(erroApi(e)); this.carregando.set(false); },
    });
  }
  /** Papel padrão (sistema) não pode ser excluído: o botão some. */
  excluivel = (p: Papel) => !p.sistema;
  excluir = (p: Papel) => this.api.excluirPapel(p.id);
  copia(p: Papel) { return { ...p, permissoes: [...p.permissoes] }; }

  salvar = (v: Valores, o: Valores | null) => {
    const body: PapelBody = { nome: v['nome'], descricao: v['descricao'] || null, permissoes: v['permissoes'] ?? [] };
    return o ? this.api.atualizarPapel(o['id'], body) : this.api.criarPapel(body);
  };
}
