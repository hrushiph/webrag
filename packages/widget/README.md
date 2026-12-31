# `@webrag/widget`

Self-contained, framework-agnostic Shadow DOM Web Component (`<webrag-widget>`) for [`webrag`](https://github.com/hrushiph/webrag) — zero runtime dependencies (bundles `@webrag/core` + `@webrag/runtime-static` inside ~46 KB minified IIFE).

```html
<script src="https://unpkg.com/@webrag/widget/dist/widget.global.js"></script>
<webrag-widget
  base-url="/webrag"
  title="Ask our docs"
  avatar="eclipse"
  launcher="icon"
  suggestions='["How does it work?","How big is it?"]'>
</webrag-widget>
```

Features: animated **Event-Horizon Eclipse** SVG emblem (plus `bot`, `orb`, `spark`, or `avatar-url`), circular download progress ring, idle/hover deferred manifest loading, automatic light/dark `data-theme` sync (WCAG AA coral in light mode), `data-lenis-prevent`, XSS-safe DOM rendering, and `webrag:navigate` events.

Docs: https://hrushiph.github.io/webrag | Live Demo: https://hrushiph.web.app | License: MIT
