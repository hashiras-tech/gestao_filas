import { HttpClient } from '@angular/common/http';
import { Injectable, NgZone, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService, sessaoInfo } from './api';

const CANAL = 'gestao-fila-sessao';
const KEEPALIVE_MS = 2 * 60 * 1000;
const AVISO_MS = 60 * 1000;
const EVENTOS = ['keydown', 'click', 'scroll', 'touchstart'] as const;

type Msg = { t: 'atividade'; em: number } | { t: 'logout'; motivo?: string };

/**
 * Encerra a sessão por inatividade (limite em `auth.user().inatividadeMin`, padrão 15 min).
 * - Atividade do usuário com o último contato com o servidor há mais de 2 min: GET /auth/eu (keep-alive).
 * - Faltando 60 s: aviso modal (ver AvisoInatividadeComponent).
 * - Entre abas: BroadcastChannel (atividade conta para todas; logout derruba todas).
 */
@Injectable({ providedIn: 'root' })
export class InatividadeService {
  private auth = inject(AuthService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private zone = inject(NgZone);

  /** Aviso de expiração visível e segundos restantes. */
  aviso = signal(false);
  segundos = signal(60);

  private ativo = false;
  private ultimaAtividade = Date.now();
  private ultimoMove = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private canal: BroadcastChannel | null = null;
  private renovando = false;

  private onAtividade = () => this.atividade(true);
  private onMove = () => {
    const n = Date.now();
    if (n - this.ultimoMove < 1000) return; // throttle
    this.ultimoMove = n;
    this.atividade(true);
  };
  private onVisivel = () => { if (document.visibilityState === 'visible') this.atividade(true); };

  private get limiteMs() {
    const m = Number(this.auth.user()?.inatividadeMin);
    return (Number.isFinite(m) && m > 0 ? m : 15) * 60 * 1000;
  }

  iniciar() {
    if (this.ativo || !this.auth.token) return;
    this.ativo = true;
    this.ultimaAtividade = Date.now();
    this.aviso.set(false);
    this.zone.runOutsideAngular(() => {
      window.addEventListener('mousemove', this.onMove, { passive: true });
      for (const e of EVENTOS) window.addEventListener(e, this.onAtividade, { passive: true, capture: true });
      document.addEventListener('visibilitychange', this.onVisivel);
      this.timer = setInterval(() => this.verificar(), 1000);
    });
    if (typeof BroadcastChannel !== 'undefined') {
      this.canal = new BroadcastChannel(CANAL);
      this.canal.onmessage = (ev: MessageEvent<Msg>) => this.zone.run(() => this.mensagem(ev.data));
    }
  }

  parar() {
    if (!this.ativo) return;
    this.ativo = false;
    window.removeEventListener('mousemove', this.onMove);
    for (const e of EVENTOS) window.removeEventListener(e, this.onAtividade, { capture: true });
    document.removeEventListener('visibilitychange', this.onVisivel);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.canal?.close();
    this.canal = null;
    this.zone.run(() => this.aviso.set(false));
  }

  /** "Continuar conectado": renova no servidor e fecha o aviso. */
  continuar() {
    this.ultimaAtividade = Date.now();
    this.aviso.set(false);
    this.canal?.postMessage({ t: 'atividade', em: this.ultimaAtividade } satisfies Msg);
    this.renovar(true);
  }

  /** "Sair agora" ou "Sair" do menu. */
  sairAgora(motivo?: string) {
    this.avisarLogout(motivo);
    this.parar();
    this.auth.sair().then(() => this.router.navigate(['/login'], motivo ? { queryParams: { motivo } } : {}));
  }

  /** Avisa as outras abas que esta saiu. */
  avisarLogout(motivo?: string) {
    try {
      if (this.canal) this.canal.postMessage({ t: 'logout', motivo } satisfies Msg);
      else if (typeof BroadcastChannel !== 'undefined') { const c = new BroadcastChannel(CANAL); c.postMessage({ t: 'logout', motivo }); c.close(); }
    } catch { /* sem BroadcastChannel */ }
  }

  private atividade(propagar: boolean) {
    if (!this.ativo || this.aviso()) return; // com o aviso aberto, só o botão renova
    const agora = Date.now();
    if (agora - this.ultimaAtividade >= this.limiteMs) { this.zone.run(() => this.expirar()); return; }
    this.ultimaAtividade = agora;
    if (propagar) this.canal?.postMessage({ t: 'atividade', em: agora } satisfies Msg);
    if (agora - sessaoInfo.ultimoContato > KEEPALIVE_MS) this.renovar(false);
  }

  private renovar(forcar: boolean) {
    if (this.renovando && !forcar) return;
    this.renovando = true;
    this.zone.run(() => this.http.get('/api/auth/eu').subscribe({
      next: () => { this.renovando = false; },
      error: () => { this.renovando = false; /* 401: o interceptor manda para o login */ },
    }));
  }

  private mensagem(m: Msg) {
    if (!m || !this.ativo) return;
    if (m.t === 'atividade') {
      if (m.em > this.ultimaAtividade) this.ultimaAtividade = m.em;
      if (this.aviso()) this.aviso.set(false);
    } else if (m.t === 'logout') {
      this.parar();
      this.auth.logout();
      this.router.navigate(['/login'], m.motivo ? { queryParams: { motivo: m.motivo } } : {});
    }
  }

  private verificar() {
    if (!this.ativo) return;
    if (!this.auth.token) { this.zone.run(() => this.parar()); return; }
    const resta = this.limiteMs - (Date.now() - this.ultimaAtividade);
    if (resta <= 0) { this.zone.run(() => this.expirar()); return; }
    if (resta <= AVISO_MS) {
      const s = Math.ceil(resta / 1000);
      if (!this.aviso() || this.segundos() !== s) this.zone.run(() => { this.segundos.set(s); this.aviso.set(true); });
    } else if (this.aviso()) this.zone.run(() => this.aviso.set(false));
  }

  private expirar() { this.sairAgora('inatividade'); }
}
