import { Routes } from '@angular/router';
import { PERMS_CONFIG, authGuard, permGuard } from './core/api';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login.component').then((m) => m.LoginComponent) },
  { path: 'captura/:token', loadComponent: () => import('./pages/captura.component').then((m) => m.CapturaComponent) },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', loadComponent: () => import('./pages/dashboard.component').then((m) => m.DashboardComponent) },
      { path: 'fila', canActivate: [permGuard('fila.ver')], loadComponent: () => import('./pages/fila.component').then((m) => m.FilaComponent) },
      { path: 'pacientes/:id', loadComponent: () => import('./pages/paciente.component').then((m) => m.PacienteComponent) },
      { path: 'busca', loadComponent: () => import('./pages/busca.component').then((m) => m.BuscaComponent) },
      { path: 'regulacao', canActivate: [permGuard('guia.regular')], loadComponent: () => import('./pages/regulacao.component').then((m) => m.RegulacaoComponent) },
      { path: 'pendencias', canActivate: [permGuard('fila.ver')], loadComponent: () => import('./pages/pendencias.component').then((m) => m.PendenciasComponent) },
      { path: 'encaminhamentos', canActivate: [permGuard('fila.ver')], loadComponent: () => import('./pages/encaminhamentos.component').then((m) => m.EncaminhamentosComponent) },
      { path: 'encaminhamentos/lote', canActivate: [permGuard('guia.cadastrar')], loadComponent: () => import('./pages/lote-guias.component').then((m) => m.LoteGuiasComponent) },
      { path: 'encaminhamentos/nova', canActivate: [permGuard('guia.cadastrar')], loadComponent: () => import('./pages/nova-guia.component').then((m) => m.NovaGuiaComponent) },
      { path: 'financeiro', canActivate: [permGuard('financeiro.ver')], loadComponent: () => import('./pages/financeiro.component').then((m) => m.FinanceiroComponent) },
      { path: 'relatorios', canActivate: [permGuard('fila.ver')], loadComponent: () => import('./pages/relatorios.component').then((m) => m.RelatoriosComponent) },
      { path: 'sigtap', canActivate: [permGuard('sigtap.ver')], loadComponent: () => import('./pages/sigtap.component').then((m) => m.SigtapComponent) },
      { path: 'configuracoes', canActivate: [permGuard(...PERMS_CONFIG)], loadComponent: () => import('./pages/configuracoes.component').then((m) => m.ConfiguracoesComponent) },
      { path: 'acesso/papeis', canActivate: [permGuard('papel.gerenciar')], loadComponent: () => import('./pages/papeis.component').then((m) => m.PapeisComponent) },
      { path: 'acesso/auditoria', canActivate: [permGuard('auditoria.ver')], loadComponent: () => import('./pages/auditoria.component').then((m) => m.AuditoriaComponent) },
    ],
  },
  { path: '**', redirectTo: '' },
];
