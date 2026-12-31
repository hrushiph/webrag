import { createWebRagClient, type QueryResult, type RuntimeStats, type WebRagClient } from '@webrag/core';
import { StaticEmbeddingModel } from '@webrag/runtime-static';

export type AssistantAvatar = 'eclipse' | 'bot' | 'orb' | 'spark';
export type LauncherStyle = 'icon' | 'pill';

function isSafeUrl(raw: string): boolean {
  if (!raw) return false;
  if (raw.startsWith('#') || raw.startsWith('/')) return true;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function detectHostTheme(el: HTMLElement): 'dark' | 'light' {
  const own = el.getAttribute('theme');
  if (own === 'dark' || own === 'light') return own;
  const rootTheme = document.documentElement.getAttribute('data-theme');
  if (rootTheme === 'dark' || rootTheme === 'light') return rootTheme;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function createAvatarSvg(kind: AssistantAvatar, idPrefix: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', kind === 'eclipse' ? '0 0 64 64' : '0 0 48 48');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('wr-avatar-svg', `wr-avatar-${kind}`);

  const mk = (tag: string, attrs: Record<string, string>) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };

  if (kind === 'eclipse') {
    const uid = (name: string) => `wr-${idPrefix}-${name}`;
    const defs = mk('defs', {});

    const haloG = mk('radialGradient', { id: uid('halo'), cx: '52%', cy: '46%', r: '50%' });
    haloG.append(
      mk('stop', { offset: '0%', 'stop-color': '#4f46e5', 'stop-opacity': '0.58' }),
      mk('stop', { offset: '48%', 'stop-color': '#6366f1', 'stop-opacity': '0.32' }),
      mk('stop', { offset: '100%', 'stop-color': '#09080f', 'stop-opacity': '0' })
    );

    const flareG = mk('radialGradient', { id: uid('flare'), cx: '50%', cy: '50%', r: '50%' });
    flareG.append(
      mk('stop', { offset: '0%', 'stop-color': '#fff7ed', 'stop-opacity': '1' }),
      mk('stop', { offset: '28%', 'stop-color': '#ff7a59', 'stop-opacity': '0.92' }),
      mk('stop', { offset: '65%', 'stop-color': '#ff7a59', 'stop-opacity': '0.28' }),
      mk('stop', { offset: '100%', 'stop-color': '#ff7a59', 'stop-opacity': '0' })
    );

    const ringG = mk('linearGradient', { id: uid('ring'), x1: '0%', y1: '50%', x2: '100%', y2: '50%' });
    ringG.append(
      mk('stop', { offset: '0%', 'stop-color': '#4f46e5', 'stop-opacity': '0.15' }),
      mk('stop', { offset: '22%', 'stop-color': '#818cf8', 'stop-opacity': '0.95' }),
      mk('stop', { offset: '55%', 'stop-color': '#e0e7ff', 'stop-opacity': '0.95' }),
      mk('stop', { offset: '78%', 'stop-color': '#ff7a59', 'stop-opacity': '0.92' }),
      mk('stop', { offset: '100%', 'stop-color': '#ff7a59', 'stop-opacity': '0.18' })
    );

    const rimG = mk('linearGradient', { id: uid('rim'), x1: '10%', y1: '85%', x2: '88%', y2: '15%' });
    rimG.append(
      mk('stop', { offset: '0%', 'stop-color': '#6366f1' }),
      mk('stop', { offset: '52%', 'stop-color': '#a5b4fc' }),
      mk('stop', { offset: '82%', 'stop-color': '#ff7a59' }),
      mk('stop', { offset: '100%', 'stop-color': '#fff7ed' })
    );

    const coreG = mk('radialGradient', { id: uid('core'), cx: '42%', cy: '56%', r: '62%' });
    coreG.append(
      mk('stop', { offset: '0%', 'stop-color': '#020205' }),
      mk('stop', { offset: '80%', 'stop-color': '#05040b' }),
      mk('stop', { offset: '100%', 'stop-color': '#18142b' })
    );

    // Clip upper/lower halves of the tilted accretion ring for authentic 3D wrap around the sphere
    const backClip = mk('clipPath', { id: uid('back') });
    backClip.append(mk('rect', { x: '-4', y: '0', width: '72', height: '32.2' }));
    const frontClip = mk('clipPath', { id: uid('front') });
    frontClip.append(mk('rect', { x: '-4', y: '31.8', width: '72', height: '32.2' }));

    defs.append(haloG, flareG, ringG, rimG, coreG, backClip, frontClip);

    // Subtle concentric orbital hairlines
    const orbits = mk('g', { class: 'wr-ec-orbits' });
    orbits.append(
      mk('circle', { cx: '32', cy: '32', r: '27.5', fill: 'none', stroke: 'rgba(165,180,252,0.16)', 'stroke-width': '0.65' }),
      mk('circle', { cx: '32', cy: '32', r: '22.5', fill: 'none', stroke: 'rgba(165,180,252,0.2)', 'stroke-width': '0.6', 'stroke-dasharray': '18 14 4 18' }),
      mk('circle', { cx: '51.4', cy: '12.6', r: '1.35', fill: '#ff7a59', opacity: '0.9' })
    );

    // Ambient corona + upper-right coral rim bloom
    const corona = mk('g', { class: 'wr-ec-corona' });
    corona.append(
      mk('circle', { cx: '32', cy: '32', r: '24', fill: `url(#${uid('halo')})` }),
      mk('circle', { cx: '39.8', cy: '23.4', r: '10.5', fill: `url(#${uid('flare')})`, class: 'wr-ec-flare' })
    );

    // Back half of tilted accretion disk
    const ringBack = mk('g', { 'clip-path': `url(#${uid('back')})` });
    ringBack.append(
      mk('ellipse', { cx: '32', cy: '32', rx: '25.5', ry: '6.6', transform: 'rotate(-18 32 32)', fill: 'none', stroke: `url(#${uid('ring')})`, 'stroke-width': '3.1', opacity: '0.52' }),
      mk('ellipse', { cx: '32', cy: '32', rx: '22.2', ry: '5.5', transform: 'rotate(-18 32 32)', fill: 'none', stroke: '#c7d2fe', 'stroke-width': '0.85', opacity: '0.5' })
    );

    // Velvety obsidian singularity sphere + razor-thin lensed rim
    const sphere = mk('g', {});
    sphere.append(
      mk('circle', { cx: '32', cy: '32', r: '12.2', fill: `url(#${uid('core')})`, stroke: `url(#${uid('rim')})`, 'stroke-width': '1.35' }),
      // Hot crescent flare kissing the upper-right horizon
      mk('path', {
        d: 'M32 19.8 A12.2 12.2 0 0 1 43.9 29.2',
        fill: 'none', stroke: '#fff7ed', 'stroke-width': '1.6', 'stroke-linecap': 'round', opacity: '0.92', class: 'wr-ec-flare'
      })
    );

    // Front half of tilted accretion disk wrapping in front of the sphere
    const ringFront = mk('g', { 'clip-path': `url(#${uid('front')})`, class: 'wr-ec-ring-front' });
    ringFront.append(
      mk('ellipse', { cx: '32', cy: '32', rx: '25.5', ry: '6.6', transform: 'rotate(-18 32 32)', fill: 'none', stroke: `url(#${uid('ring')})`, 'stroke-width': '3.4', opacity: '0.85' }),
      mk('ellipse', { cx: '32', cy: '32', rx: '25.5', ry: '6.6', transform: 'rotate(-18 32 32)', fill: 'none', stroke: '#eef2ff', 'stroke-width': '1.05', opacity: '0.92' }),
      mk('ellipse', { cx: '32', cy: '32', rx: '20.8', ry: '4.9', transform: 'rotate(-18 32 32)', fill: 'none', stroke: '#818cf8', 'stroke-width': '0.75', opacity: '0.68' })
    );

    svg.append(defs, orbits, corona, ringBack, sphere, ringFront);
    return svg;
  }

  if (kind === 'orb') {
    const defs = mk('defs', {});
    const grad = mk('radialGradient', { id: `wrOrbG-${idPrefix}`, cx: '35%', cy: '30%', r: '70%' });
    grad.append(
      mk('stop', { offset: '0%', 'stop-color': '#ffffff', 'stop-opacity': '0.95' }),
      mk('stop', { offset: '45%', 'stop-color': '#818cf8' }),
      mk('stop', { offset: '100%', 'stop-color': '#4f46e5' })
    );
    defs.append(grad);
    svg.append(
      defs,
      mk('circle', { cx: '24', cy: '24', r: '14', fill: `url(#wrOrbG-${idPrefix})` }),
      mk('ellipse', { cx: '24', cy: '24', rx: '20', ry: '7', fill: 'none', stroke: '#ff7a59', 'stroke-width': '2', transform: 'rotate(-24 24 24)' }),
      mk('circle', { cx: '38', cy: '17', r: '2.5', fill: '#ff7a59' })
    );
    return svg;
  }

  if (kind === 'spark') {
    svg.append(
      mk('path', {
        d: 'M24 6 L28.2 19.8 L42 24 L28.2 28.2 L24 42 L19.8 28.2 L6 24 L19.8 19.8 Z',
        fill: '#ffffff'
      }),
      mk('circle', { cx: '36', cy: '12', r: '3', fill: '#ff7a59' })
    );
    return svg;
  }

  // Legacy 'bot' preset
  const defs = mk('defs', {});
  const bodyG = mk('radialGradient', { id: `wrBotPearl-${idPrefix}`, cx: '34%', cy: '28%', r: '72%' });
  bodyG.append(
    mk('stop', { offset: '0%', 'stop-color': '#ffffff' }),
    mk('stop', { offset: '62%', 'stop-color': '#e2e8f0' }),
    mk('stop', { offset: '100%', 'stop-color': '#94a3b8' })
  );
  defs.append(bodyG);
  svg.append(
    defs,
    mk('line', { x1: '24', y1: '11', x2: '24', y2: '6', stroke: '#cbd5e1', 'stroke-width': '2.2', 'stroke-linecap': 'round' }),
    mk('circle', { cx: '24', cy: '5.5', r: '2.8', fill: '#ff7a59', class: 'wr-beacon' }),
    mk('rect', { x: '6', y: '22', width: '4.5', height: '10', rx: '2.2', fill: '#ff7a59' }),
    mk('rect', { x: '37.5', y: '22', width: '4.5', height: '10', rx: '2.2', fill: '#ff7a59' }),
    mk('rect', { x: '9.5', y: '11', width: '29', height: '28', rx: '12', fill: `url(#wrBotPearl-${idPrefix})` }),
    mk('rect', { x: '13.5', y: '18', width: '21', height: '12.5', rx: '6.2', fill: '#0f172a' }),
    mk('rect', { x: '17.5', y: '22', width: '4.5', height: '4.8', rx: '2.2', fill: '#818cf8', class: 'wr-eye' }),
    mk('rect', { x: '26', y: '22', width: '4.5', height: '4.8', rx: '2.2', fill: '#818cf8', class: 'wr-eye' }),
    mk('circle', { cx: '19.1', cy: '23.3', r: '0.9', fill: '#ffffff' }),
    mk('circle', { cx: '27.6', cy: '23.3', r: '0.9', fill: '#ffffff' }),
    mk('path', { d: 'M20.5 34 Q24 36.2 27.5 34', fill: 'none', stroke: '#475569', 'stroke-width': '1.6', 'stroke-linecap': 'round' })
  );
  return svg;
}

/**
 * Framework-agnostic Shadow DOM Web Component:
 *   <webrag-widget
 *     base-url="/webrag"
 *     title="Ask about Hrushi"
 *     greeting="Ask anything about talks, projects, skills, or experience — runs 100% locally in your browser."
 *     avatar="bot"
 *     launcher="icon"
 *     suggestions='["What patent is Hrushi working on?","GitHub Universe talk","Core skills"]'>
 *   </webrag-widget>
 */
export class WebRagWidgetElement extends HTMLElement {
  private readonly shadow: ShadowRoot;
  private client: WebRagClient | null = null;
  private isOpen = false;
  private feedEl!: HTMLDivElement;
  private inputEl!: HTMLInputElement;
  private statusEl!: HTMLSpanElement;
  private panelEl!: HTMLDivElement;
  private fabEl!: HTMLButtonElement;
  private ringFgEl!: SVGCircleElement;
  private dotEl!: HTMLSpanElement;
  private observer: MutationObserver | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private customSuggestions: string[] = [];
  private modelProgress = 0;
  private initPromise: Promise<void> | null = null;
  private idleTimer: number | null = null;

  static get observedAttributes(): string[] {
    return ['base-url', 'title', 'placeholder', 'greeting', 'theme', 'avatar', 'avatar-url', 'launcher', 'suggestions'];
  }

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open' });
    this.renderShell();
  }

  connectedCallback(): void {
    this.parseSuggestions();
    this.syncTheme();
    this.observer = new MutationObserver(() => this.syncTheme());
    this.observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.keyHandler = (e) => {
      if (e.key === 'Escape' && this.isOpen) this.toggle(false);
    };
    document.addEventListener('keydown', this.keyHandler);
    this.renderWelcome();
    // Defer manifest.json fetch off the initial critical rendering path; hover/open triggers it immediately.
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      this.idleTimer = w.requestIdleCallback(() => void this.initClient(), { timeout: 2500 });
    } else {
      this.idleTimer = window.setTimeout(() => void this.initClient(), 1500);
    }
  }

  disconnectedCallback(): void {
    this.observer?.disconnect();
    if (this.keyHandler) document.removeEventListener('keydown', this.keyHandler);
    if (this.idleTimer !== null) {
      const w = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (typeof w.cancelIdleCallback === 'function') w.cancelIdleCallback(this.idleTimer);
      else window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.client?.destroy();
    this.client = null;
  }

  public setSuggestions(items: string[]): void {
    this.customSuggestions = items.filter((s) => typeof s === 'string' && s.trim().length > 0);
    if (this.feedEl && this.feedEl.children.length <= 1) {
      this.renderWelcome();
    }
  }

  private parseSuggestions(): void {
    const raw = this.getAttribute('suggestions');
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        this.customSuggestions = parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
      }
    } catch {
      this.customSuggestions = raw.split('|').map((s) => s.trim()).filter(Boolean);
    }
  }

  private syncTheme(): void {
    const theme = detectHostTheme(this);
    this.panelEl?.setAttribute('data-theme', theme);
    this.fabEl?.setAttribute('data-theme', theme);
  }

  private setProgressRing(fraction: number): void {
    const clamped = Math.max(0, Math.min(1, fraction));
    this.modelProgress = clamped;
    const circumference = 2 * Math.PI * 30;
    this.ringFgEl.style.strokeDasharray = `${circumference}`;
    this.ringFgEl.style.strokeDashoffset = `${circumference * (1 - clamped)}`;
  }

  private initClient(): Promise<void> {
    if (this.client) return Promise.resolve();
    if (this.initPromise) return this.initPromise;
    const baseUrl = this.getAttribute('base-url') || '/webrag';
    this.initPromise = (async () => {
      try {
        this.client = await createWebRagClient({
          baseUrl,
          lazyLoadSemantic: true,
          loadModel: (bytes) => StaticEmbeddingModel.unpack(bytes),
          onProgress: (stage, loaded, total) => {
            const frac = total > 0 ? loaded / total : 0;
            if (stage === 'model') {
              this.setProgressRing(frac);
              this.fabEl.classList.add('loading');
              this.statusEl.textContent = `Caching local model… ${Math.round(frac * 100)}%`;
            } else {
              this.statusEl.textContent = `Loading local vectors… ${Math.round(frac * 100)}%`;
            }
          },
          onStatusChange: (stats) => this.updateStatusPill(stats)
        });
        this.dotEl.classList.add('ready');
        this.updateStatusPill(this.client.stats());
      } catch (err) {
        this.initPromise = null;
        this.dotEl.classList.add('err');
        this.statusEl.textContent = `Offline: ${err instanceof Error ? err.message : 'failed to load'}`;
      }
    })();
    return this.initPromise;
  }

  private updateStatusPill(stats: RuntimeStats): void {
    if (!this.statusEl) return;
    if (stats.loading) return;
    this.fabEl.classList.remove('loading');
    const mb = (stats.cachedBytes / (1024 * 1024)).toFixed(2);
    if (stats.semanticReady) {
      this.setProgressRing(1);
      this.dotEl.classList.remove('ready');
      this.dotEl.classList.add('hybrid');
      this.statusEl.textContent = `Hybrid Ready · 0 API calls · ${mb} MB cached · ${stats.lastLatencyMs} ms`;
    } else if (this.client) {
      this.dotEl.classList.add('ready');
      this.statusEl.textContent = `Instant BM25 · 0 API calls · opens load local model`;
    }
  }

  private renderShell(): void {
    const title = this.getAttribute('title') || 'Ask locally';
    const placeholder = this.getAttribute('placeholder') || 'Ask a question…';
    const launcher = (this.getAttribute('launcher') || 'icon') as LauncherStyle;
    const avatarAttr = (this.getAttribute('avatar') || 'eclipse') as AssistantAvatar;
    const avatarUrl = this.getAttribute('avatar-url');

    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; font-family: var(--wr-font, Inter, system-ui, -apple-system, sans-serif); }
      @keyframes wrFloat { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
      @keyframes wrOrbitSpin { to { transform: rotate(360deg); } }
      @keyframes wrFlareBreath { 0%, 100% { opacity: 0.82; } 50% { opacity: 1; } }
      @keyframes wrBlink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.15); } }
      @keyframes wrPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
      @keyframes wrPopIn { from { opacity: 0; transform: translateY(10px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
      @media (prefers-reduced-motion: reduce) {
        .wr-fab-orb, .wr-ec-orbits, .wr-ec-flare, .wr-eye, .wr-beacon { animation: none !important; }
      }

      .wr-fab {
        position: fixed; right: 24px; bottom: 24px; z-index: 9999;
        border: none; background: transparent; padding: 0; cursor: pointer;
        display: inline-flex; align-items: center; gap: 10px;
        color: var(--wr-ink, #f5f1ea);
        -webkit-tap-highlight-color: transparent;
      }
      .wr-fab-orb {
        position: relative; width: 64px; height: 64px; border-radius: 50%;
        display: grid; place-items: center;
        background: radial-gradient(circle at 50% 50%, #141226 0%, #09080f 72%, #040407 100%);
        box-shadow: 0 14px 36px -8px rgba(0,0,0,0.72), 0 0 28px -10px rgba(99,102,241,0.72), 0 0 0 1px rgba(165,180,252,0.24) inset;
        animation: wrFloat 4.6s ease-in-out infinite;
        transition: transform .22s ease, box-shadow .22s ease;
      }
      .wr-fab[data-theme="light"] .wr-fab-orb {
        box-shadow: 0 14px 32px -10px rgba(15,14,25,0.52), 0 0 22px -10px rgba(79,70,229,0.55), 0 0 0 1px rgba(165,180,252,0.32) inset;
      }
      .wr-fab:hover .wr-fab-orb {
        transform: scale(1.07);
        box-shadow: 0 18px 42px -10px rgba(0,0,0,0.8), 0 0 30px -6px rgba(99,102,241,0.9), 0 0 18px -6px rgba(255,122,89,0.7);
      }
      .wr-fab:hover .wr-ec-orbits { animation-duration: 12s; }
      .wr-fab.open .wr-fab-orb { animation: none; transform: scale(0.95); }
      .wr-ring {
        position: absolute; inset: -3px; width: 70px; height: 70px;
        transform: rotate(-90deg); pointer-events: none;
      }
      .wr-ring-bg { fill: none; stroke: rgba(165,180,252,0.16); stroke-width: 2; }
      .wr-ring-fg {
        fill: none; stroke: var(--wr-accent2, #ff7a59); stroke-width: 2.4;
        stroke-linecap: round; transition: stroke-dashoffset .18s ease;
      }
      .wr-avatar-svg { width: 42px; height: 42px; display: block; }
      .wr-avatar-eclipse { width: 58px; height: 58px; }
      .wr-ec-orbits { transform-box: view-box; transform-origin: 32px 32px; animation: wrOrbitSpin 38s linear infinite; }
      .wr-ec-flare { animation: wrFlareBreath 3.4s ease-in-out infinite; }
      .wr-fab.loading .wr-ec-orbits { animation-duration: 4s; }
      .wr-avatar-img { width: 40px; height: 40px; border-radius: 50%; object-fit: cover; }
      .wr-eye { transform-box: fill-box; transform-origin: center; animation: wrBlink 4.6s infinite; }
      .wr-beacon { animation: wrPulse 2.2s ease-in-out infinite; }
      .wr-dot {
        position: absolute; right: 3px; bottom: 3px; width: 13px; height: 13px;
        border-radius: 50%; border: 2px solid var(--wr-card, #1c1915);
        background: #94a3b8; transition: background .25s ease;
      }
      .wr-dot.ready { background: #fbbf24; }
      .wr-dot.hybrid { background: #34d399; }
      .wr-dot.err { background: #ef4444; }
      .wr-tooltip {
        padding: 7px 12px; border-radius: 999px; font: 600 12.5px/1 inherit;
        background: var(--wr-card, #1c1915); color: var(--wr-ink, #f5f1ea);
        border: 1px solid var(--wr-line, #2a2620);
        box-shadow: 0 10px 24px -10px rgba(0,0,0,0.45);
        white-space: nowrap; transition: opacity .2s ease, transform .2s ease;
      }
      .wr-fab[data-theme="light"] .wr-tooltip {
        background: #ffffff; color: #16130f; border-color: #e6dfd3;
      }
      .wr-fab.mode-icon .wr-tooltip { opacity: 0; transform: translateX(6px); pointer-events: none; }
      .wr-fab.mode-icon:hover .wr-tooltip, .wr-fab.mode-icon:focus-visible .wr-tooltip {
        opacity: 1; transform: translateX(0);
      }
      .wr-fab.open .wr-tooltip { opacity: 0 !important; pointer-events: none; }

      .wr-panel {
        position: fixed; right: 24px; bottom: 100px; z-index: 9999;
        width: min(400px, calc(100vw - 32px)); max-height: min(560px, calc(100vh - 128px));
        display: flex; flex-direction: column; overflow: hidden;
        border-radius: 20px; border: 1px solid var(--wr-line, #2a2620);
        background: var(--wr-card, #1c1915); color: var(--wr-ink, #f5f1ea);
        box-shadow: 0 28px 70px -20px rgba(0,0,0,0.62);
        animation: wrPopIn .22s ease;
      }
      .wr-panel[hidden] { display: none; }
      .wr-panel[data-theme="light"] {
        --wr-accent2: #c2410c;
        background: #ffffff; color: #16130f; border-color: #e6dfd3;
        box-shadow: 0 24px 60px -20px rgba(22,19,15,0.22);
      }
      .wr-head {
        display: flex; justify-content: space-between; align-items: center; gap: 10px;
        padding: 13px 16px; border-bottom: 1px solid var(--wr-line, #2a2620);
      }
      .wr-panel[data-theme="light"] .wr-head,
      .wr-panel[data-theme="light"] .wr-status-row,
      .wr-panel[data-theme="light"] .wr-form { border-color: #e6dfd3; }
      .wr-head-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
      .wr-head-badge {
        width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; flex: none;
        background: radial-gradient(circle at 50% 50%, #141226 0%, #09080f 75%);
        box-shadow: 0 0 0 1px rgba(165,180,252,0.24) inset;
      }
      .wr-head-badge .wr-avatar-svg { width: 26px; height: 26px; }
      .wr-head-badge .wr-avatar-eclipse { width: 34px; height: 34px; }
      .wr-head h3 { margin: 0; font-size: 14.5px; font-weight: 600; line-height: 1.2; }
      .wr-head small { display: block; font-size: 11px; color: var(--wr-muted, #a39c90); margin-top: 2px; }
      .wr-head-actions { display: flex; align-items: center; gap: 4px; }
      .wr-icon-btn {
        background: transparent; border: none; color: inherit; font-size: 13px;
        cursor: pointer; opacity: 0.7; padding: 5px 7px; border-radius: 8px;
      }
      .wr-icon-btn:hover { opacity: 1; background: rgba(128,128,128,0.14); }
      .wr-status-row {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        font-size: 11px; color: var(--wr-muted, #a39c90);
        padding: 6px 16px; border-bottom: 1px solid var(--wr-line, #2a2620);
      }
      .wr-feed {
        flex: 1; overflow-y: auto; padding: 14px 16px;
        display: flex; flex-direction: column; gap: 12px;
        overscroll-behavior: contain;
      }
      .wr-msg {
        border-radius: 14px; padding: 11px 13px; font-size: 13px; line-height: 1.5;
        border: 1px solid var(--wr-line, #2a2620);
      }
      .wr-panel[data-theme="light"] .wr-msg { border-color: #e6dfd3; background: #faf7f2; }
      .wr-msg.user {
        align-self: flex-end; background: var(--wr-accent, #4f46e5) !important;
        color: #fff; border-color: transparent !important; max-width: 85%;
      }
      .wr-msg-title { font-weight: 600; margin-bottom: 4px; display: block; color: var(--wr-accent2, #ff7a59); }
      .wr-cite { display: block; margin-top: 7px; font-size: 10.5px; color: var(--wr-muted, #a39c90); }
      .wr-links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
      .wr-chip {
        font: 500 11px/1.2 inherit; padding: 5px 10px; border-radius: 999px;
        border: 1px solid var(--wr-accent2, #ff7a59); color: var(--wr-accent2, #ff7a59);
        background: transparent; cursor: pointer; text-decoration: none;
        transition: background .15s ease, color .15s ease;
      }
      .wr-chip:hover { background: var(--wr-accent2, #ff7a59); color: #fff; }
      .wr-chip.starter {
        border-color: var(--wr-line, #2a2620); color: inherit; font-size: 11.5px;
      }
      .wr-panel[data-theme="light"] .wr-chip.starter { border-color: #d6cfc3; }
      .wr-chip.starter:hover { border-color: var(--wr-accent, #4f46e5); background: var(--wr-accent, #4f46e5); color: #fff; }
      .wr-form {
        display: flex; gap: 8px; padding: 12px; border-top: 1px solid var(--wr-line, #2a2620);
      }
      .wr-input {
        flex: 1; border-radius: 11px; border: 1px solid var(--wr-line, #2a2620);
        background: transparent; color: inherit; padding: 9px 12px; font: 13px inherit;
        outline: none;
      }
      .wr-panel[data-theme="light"] .wr-input { border-color: #d6cfc3; }
      .wr-input:focus { border-color: var(--wr-accent, #4f46e5); }
      .wr-send {
        border: none; border-radius: 11px; padding: 9px 15px; cursor: pointer;
        background: var(--wr-accent, #4f46e5); color: #fff; font: 600 13px inherit;
      }
      .wr-send:hover { filter: brightness(1.08); }
    `;

    const fab = document.createElement('button');
    fab.className = `wr-fab mode-${launcher === 'pill' ? 'pill' : 'icon'}`;
    fab.type = 'button';
    fab.setAttribute('aria-label', title);
    fab.setAttribute('aria-expanded', 'false');

    const tooltip = document.createElement('span');
    tooltip.className = 'wr-tooltip';
    tooltip.textContent = title;

    const orb = document.createElement('span');
    orb.className = 'wr-fab-orb';

    const ns = 'http://www.w3.org/2000/svg';
    const ring = document.createElementNS(ns, 'svg');
    ring.classList.add('wr-ring');
    ring.setAttribute('viewBox', '0 0 70 70');
    const ringBg = document.createElementNS(ns, 'circle');
    ringBg.classList.add('wr-ring-bg');
    ringBg.setAttribute('cx', '35');
    ringBg.setAttribute('cy', '35');
    ringBg.setAttribute('r', '30');
    const ringFg = document.createElementNS(ns, 'circle');
    ringFg.classList.add('wr-ring-fg');
    ringFg.setAttribute('cx', '35');
    ringFg.setAttribute('cy', '35');
    ringFg.setAttribute('r', '30');
    ring.append(ringBg, ringFg);
    this.ringFgEl = ringFg;

    if (avatarUrl && isSafeUrl(avatarUrl)) {
      const img = document.createElement('img');
      img.src = avatarUrl;
      img.alt = '';
      img.className = 'wr-avatar-img';
      orb.append(ring, img);
    } else {
      orb.append(ring, createAvatarSvg(avatarAttr, 'fab'));
    }

    const dot = document.createElement('span');
    dot.className = 'wr-dot';
    orb.appendChild(dot);
    this.dotEl = dot;

    fab.append(tooltip, orb);
    fab.addEventListener('pointerenter', () => {
      void this.initClient();
    }, { once: true });
    fab.addEventListener('click', () => this.toggle());
    this.fabEl = fab;
    this.setProgressRing(0);

    const panel = document.createElement('div');
    panel.className = 'wr-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title);
    this.panelEl = panel;

    const head = document.createElement('div');
    head.className = 'wr-head';
    const headLeft = document.createElement('div');
    headLeft.className = 'wr-head-left';
    const badge = document.createElement('span');
    badge.className = 'wr-head-badge';
    badge.appendChild(createAvatarSvg(avatarAttr, 'head'));
    const headText = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.textContent = title;
    const sub = document.createElement('small');
    sub.textContent = 'Powered by webrag · on-device';
    headText.append(h3, sub);
    headLeft.append(badge, headText);

    const actions = document.createElement('div');
    actions.className = 'wr-head-actions';
    const resetBtn = document.createElement('button');
    resetBtn.className = 'wr-icon-btn';
    resetBtn.type = 'button';
    resetBtn.title = 'Clear conversation';
    resetBtn.setAttribute('aria-label', 'Clear conversation');
    resetBtn.textContent = '↺';
    resetBtn.addEventListener('click', () => this.renderWelcome());
    const closeBtn = document.createElement('button');
    closeBtn.className = 'wr-icon-btn';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close assistant');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => this.toggle(false));
    actions.append(resetBtn, closeBtn);
    head.append(headLeft, actions);

    const statusRow = document.createElement('div');
    statusRow.className = 'wr-status-row';
    const status = document.createElement('span');
    status.textContent = 'Initializing local index…';
    this.statusEl = status;
    statusRow.appendChild(status);

    const feed = document.createElement('div');
    feed.className = 'wr-feed';
    feed.setAttribute('data-lenis-prevent', 'true');
    this.feedEl = feed;

    const form = document.createElement('form');
    form.className = 'wr-form';
    const input = document.createElement('input');
    input.className = 'wr-input';
    input.id = 'webrag-query-input';
    input.name = 'webrag-query';
    input.type = 'text';
    input.setAttribute('aria-label', placeholder);
    input.placeholder = placeholder;
    input.addEventListener('focus', () => {
      this.client?.preloadSemantic().catch(() => {
        if (this.statusEl) this.statusEl.textContent = 'Instant BM25 · semantic model unavailable';
      });
    });
    this.inputEl = input;

    const send = document.createElement('button');
    send.className = 'wr-send';
    send.type = 'submit';
    send.textContent = 'Ask';
    form.append(input, send);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.handleAsk(input.value);
    });

    panel.append(head, statusRow, feed, form);
    this.shadow.append(style, fab, panel);
  }

  private renderWelcome(): void {
    this.feedEl.replaceChildren();
    const greeting =
      this.getAttribute('greeting') ||
      'Ask anything about this site — answers come straight from verified local content with zero server calls.';
    const box = document.createElement('div');
    box.className = 'wr-msg bot';
    const txt = document.createElement('div');
    txt.textContent = greeting;
    box.appendChild(txt);

    if (this.customSuggestions.length > 0) {
      const chips = document.createElement('div');
      chips.className = 'wr-links';
      for (const s of this.customSuggestions) {
        const btn = document.createElement('button');
        btn.className = 'wr-chip starter';
        btn.type = 'button';
        btn.textContent = s;
        btn.addEventListener('click', () => this.handleAsk(s));
        chips.appendChild(btn);
      }
      box.appendChild(chips);
    }
    this.feedEl.appendChild(box);
  }

  public toggle(force?: boolean): void {
    this.isOpen = force ?? !this.isOpen;
    this.panelEl.hidden = !this.isOpen;
    this.fabEl.classList.toggle('open', this.isOpen);
    this.fabEl.setAttribute('aria-expanded', String(this.isOpen));
    if (this.isOpen) {
      this.inputEl.focus();
      void this.initClient().then(() => {
        this.client?.preloadSemantic().catch(() => {
          if (this.statusEl) this.statusEl.textContent = 'Instant BM25 · semantic model unavailable';
        });
      });
    }
  }

  public getProgress(): number {
    return this.modelProgress;
  }

  private handleAsk(raw: string): void {
    const q = raw.trim();
    if (!q) return;
    if (!this.client) {
      this.inputEl.value = '';
      this.appendUserBubble(q);
      void this.initClient().then(() => {
        if (!this.client) return;
        const res = this.client.query(q);
        this.appendResultBubble(res);
      });
      return;
    }
    this.inputEl.value = '';
    this.appendUserBubble(q);
    const res = this.client.query(q);
    this.appendResultBubble(res);
  }

  private appendUserBubble(text: string): void {
    const div = document.createElement('div');
    div.className = 'wr-msg user';
    div.textContent = text;
    this.feedEl.appendChild(div);
    this.feedEl.scrollTop = this.feedEl.scrollHeight;
  }

  private appendResultBubble(res: QueryResult): void {
    const div = document.createElement('div');
    div.className = 'wr-msg bot';

    if (res.answer) {
      const title = document.createElement('span');
      title.className = 'wr-msg-title';
      title.textContent = res.answer.record.title;
      const body = document.createElement('div');
      body.textContent = res.answer.record.answer;
      div.append(title, body);

      const ref = res.answer.record.sourceRef;
      const citeParts: string[] = [];
      if (ref.page) citeParts.push(`Page ${ref.page}`);
      if (ref.anchor) citeParts.push(`#${ref.anchor}`);
      citeParts.push(`${res.modeUsed} · ${res.latencyMs} ms · score ${res.topScore.toFixed(2)}`);
      const cite = document.createElement('span');
      cite.className = 'wr-cite';
      cite.textContent = citeParts.join(' · ');
      div.appendChild(cite);

      const links = document.createElement('div');
      links.className = 'wr-links';
      if (ref.anchor) {
        const btn = document.createElement('button');
        btn.className = 'wr-chip';
        btn.type = 'button';
        btn.textContent = `Jump to #${ref.anchor}`;
        btn.addEventListener('click', () => {
          this.dispatchEvent(
            new CustomEvent('webrag:navigate', {
              bubbles: true,
              composed: true,
              detail: { anchor: ref.anchor, recordId: res.answer!.record.id }
            })
          );
          this.toggle(false);
        });
        links.appendChild(btn);
      }
      for (const l of res.answer.record.links ?? []) {
        if (!isSafeUrl(l.url)) continue;
        const a = document.createElement('a');
        a.className = 'wr-chip';
        a.href = l.url;
        a.target = l.url.startsWith('#') ? '_self' : '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = l.label;
        links.appendChild(a);
      }
      if (links.childNodes.length) div.appendChild(links);
    } else {
      const msg = document.createElement('div');
      msg.textContent =
        res.decision === 'ambiguous'
          ? 'I found a few close matches — did you mean one of these?'
          : "I couldn't find a confident answer in the local docs.";
      div.appendChild(msg);

      if (res.suggestions.length) {
        const chips = document.createElement('div');
        chips.className = 'wr-links';
        for (const s of res.suggestions) {
          const btn = document.createElement('button');
          btn.className = 'wr-chip starter';
          btn.type = 'button';
          btn.textContent = s.record.title;
          btn.addEventListener('click', () => this.handleAsk(s.record.question));
          chips.appendChild(btn);
        }
        div.appendChild(chips);
      }
    }

    this.feedEl.appendChild(div);
    this.feedEl.scrollTop = this.feedEl.scrollHeight;
  }
}

export function registerWebRagWidget(tagName = 'webrag-widget'): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, WebRagWidgetElement);
  }
}
