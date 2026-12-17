import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../core/api';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <main class="wrap">
    <section class="intro" aria-hidden="true">
      <span class="logo"><i></i><i></i></span>
      <p class="big">Cada guia<br />no seu lugar<br />da fila.</p>
    </section>
    <form class="card" (ngSubmit)="entrar()" aria-labelledby="t-login">
      <span class="eyebrow">Prefeitura de Ribeirão das Neves · SMS</span>
      <h1 id="t-login">Gestão SUS</h1>
      <p class="muted">Painel de Regulação da Atenção Especializada</p>
      @if (aviso()) { <p class="aviso-sessao" role="status">{{ aviso() }}</p> }
      <label class="field">Usuário
        <input name="login" [(ngModel)]="login" autocomplete="username" required [attr.aria-invalid]="!!erro()" aria-describedby="erro-login" />
      </label>
      <label class="field">Senha
        <input name="senha" type="password" [(ngModel)]="senha" autocomplete="current-password" required [attr.aria-invalid]="!!erro()" aria-describedby="erro-login" />
      </label>
      <p id="erro-login" class="erro" role="alert">{{ erro() }}</p>
      <button class="btn" [disabled]="carregando()">{{ carregando() ? 'Entrando…' : 'Entrar' }}</button>
      <p class="dica muted">Acesso restrito à Secretaria Municipal de Saúde. Esqueceu a senha? Fale com a gerência de regulação.</p>
    </form>
  </main>`,
  styles: [`
  .wrap { min-height: 100vh; display: grid; grid-template-columns: 1.1fr 1fr; background: var(--brand-950); }
  .intro { display: flex; flex-direction: column; justify-content: center; gap: var(--s6); padding: clamp(var(--s5), 6vw, 96px); color: #fff;
    background: radial-gradient(120% 80% at 0% 100%, rgba(25,167,181,.22), transparent 60%); }
  .big { font-family: var(--font-display); font-size: clamp(2rem, 1rem + 3.5vw, 3.6rem); line-height: 1.05; margin: 0; letter-spacing: -.02em; }
  .logo { position: relative; width: 56px; height: 56px; }
  .logo i { position: absolute; background: var(--accent); border-radius: 3px; }
  .logo i:first-child { left: 19px; top: 0; width: 18px; height: 56px; }
  .logo i:last-child { top: 19px; left: 0; width: 56px; height: 18px; }
  form { align-self: center; justify-self: center; width: min(92vw, 420px); margin: var(--s5); display: flex; flex-direction: column; gap: var(--s4); }
  h1 { font-size: 2rem; } p { margin: 0; }
  .erro:empty { display: none; }
  .dica { font-size: .85rem; }
  .aviso-sessao { padding: var(--s3) var(--s4); border-radius: var(--r); background: var(--warning-soft); color: var(--warning); font-weight: 700; }
  @media (max-width: 860px) { .wrap { grid-template-columns: 1fr; } .intro { padding-bottom: 0; } .big { font-size: 1.8rem; } }
  `],
})
export class LoginComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  login = '';
  senha = '';
  erro = signal('');
  carregando = signal(false);
  private motivo = inject(ActivatedRoute).snapshot.queryParamMap.get('motivo');
  aviso = signal(
    this.motivo === 'inatividade' ? 'Sua sessão foi encerrada por inatividade. Entre novamente.'
      : this.motivo === 'sessao' ? 'Sua sessão expirou. Entre novamente.' : '',
  );

  entrar() {
    this.carregando.set(true);
    this.erro.set('');
    this.aviso.set('');
    this.auth.login(this.login, this.senha).subscribe({
      next: () => this.router.navigate(['/dashboard']),
      error: () => { this.erro.set('Usuário ou senha inválidos.'); this.carregando.set(false); },
    });
  }
}
