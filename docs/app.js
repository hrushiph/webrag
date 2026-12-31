(() => {
  // Theme toggle
  const root = document.documentElement;
  const saved = localStorage.getItem('webrag-docs-theme');
  if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    localStorage.setItem('webrag-docs-theme', next);
  });

  // Helper for copyable code blocks
  function makeCode(text) {
    const wrap = document.createElement('div');
    wrap.className = 'code-wrap';
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = text;
    pre.appendChild(code);
    const btn = document.createElement('button');
    btn.className = 'copy-btn';
    btn.type = 'button';
    btn.textContent = 'Copy';
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied!';
        setTimeout(() => (btn.textContent = 'Copy'), 1200);
      } catch {
        btn.textContent = 'Failed';
      }
    });
    wrap.append(pre, btn);
    return wrap;
  }

  // 1. 9-Stage Pipeline Explorer
  const STAGES = [
    {
      num: '01', name: 'Ingest', title: 'Multi-Source Ingestion',
      input: 'PDF, HTML, JS module, Markdown, JSON',
      output: 'RawDocument[] with page/anchor refs',
      why: 'Normalizes disparate docs into one intermediate representation so buyers mix PDFs and app content in one config.',
      catches: 'Scanned/image-only PDFs (< 40 chars/page) and empty client-rendered SPA HTML shells (< 400 chars).',
      code: 'npx webrag inspect --config webrag.config.json --json'
    },
    {
      num: '02', name: 'Clean & PII', title: 'Cleaning, Dedup & PII/Secret Scan',
      input: 'RawDocument[]',
      output: 'CleanedBlock[] + CleanStats',
      why: 'Garbage in = garbage out. Standardizes text before indexing and prevents secrets from leaking into public browser bundles.',
      catches: 'Cross-line PDF hyphenation, repeating headers/footers, exact & Jaccard near-duplicates (>= 0.88), non-English blocks, API keys/SSNs/emails.',
      code: 'cleanDocuments(rawDocs)\n// -> { blocks, stats: { droppedDuplicates, piiFlagCount } }'
    },
    {
      num: '03', name: 'Classify', title: 'Data Classification & Quality Scoring',
      input: 'CleanedBlock[]',
      output: 'Class, topic, entities, quality (0–1)',
      why: 'Separates real knowledge (faq_qa, policy, procedure, project, event_talk) from low-info chrome and boilerplate.',
      catches: 'Boilerplate headers, TOC fragments, short UI labels, and word-boundary-safe tech entities.',
      code: 'classifyBlock(block)\n// -> { recordClass, topic, entities, qualityScore, dropped }'
    },
    {
      num: '04', name: 'Transform', title: 'Chunking, Paraphrases & SFT Export',
      input: 'CleanedBlock[] + optional overrides.json',
      output: 'ClassifiedRecord[] + dataset.jsonl',
      why: 'Produces self-contained, citeable retrieval units with overlap plus a training-ready JSONL export for future distillation/LoRA.',
      catches: 'Mid-thought truncation and missing source citations (keeps page/anchor quotes intact).',
      code: 'transformBlocks(blocks, { chunkMaxWords: 130, chunkOverlapWords: 24 })'
    },
    {
      num: '05', name: 'Splits', title: 'Split Hygiene & Leakage Audit',
      input: 'ClassifiedRecord[] + eval-set.json',
      output: 'SplitReport (val, test, OOD, leakage)',
      why: 'Separates calibration (val) from final reporting (test) and forces honest out-of-domain negative queries (expectedId: null).',
      catches: 'Verbatim eval queries copied from indexed questions or paraphrases (inflated accuracy).',
      code: 'auditSplits(allRecords, evalSet)\n// flags cross-split verbatim overlaps automatically'
    },
    {
      num: '06', name: 'Model/Index', title: 'BM25+ + Model2Vec + Tier 2a Head',
      input: 'Active records + HF safetensors',
      output: 'BM25+ index, embeddings, linear head',
      why: 'Combines exact lexical matching with semantic lookup tables and a tiny in-TS multinomial logistic classifier head — zero Python or WASM.',
      catches: 'Exact entities/SKUs (BM25+), minor typos (char 3-grams), and synonym phrasing (Model2Vec).',
      code: 'const head = trainClassifierHead(train, val);\nconst bm25 = buildBm25Index(docs);'
    },
    {
      num: '07', name: 'Quantize', title: 'Vocab Pruning & Binary Packing',
      input: 'FP32 embeddings + WordPiece vocab',
      output: '.wrm model + .wri vectors + SHA-256',
      why: 'Prunes rare unused vocab while keeping 100% of corpus tokens, then applies per-row symmetric int8 quantization (~4x smaller, 0.999990 parity).',
      catches: 'Version drift and silent corruption via magic headers + SHA-256 integrity digests.',
      code: 'const pruned = base.pruneVocab(corpusTexts, 12000);\nconst packed = pruned.pack("int8", true);'
    },
    {
      num: '08', name: 'Calibrate', title: 'Val-Only Calibration & Model Card',
      input: 'val split + held-out test split',
      output: 'webrag-report.md/.json + CI exit code',
      why: 'Replaces hard-coded 0.72 thresholds with grid-searched threshold, margin, and fusion weights plus ECE and automated pass/fail gates.',
      catches: 'Over-sized bundles (> 10 MB), weak Recall@3, poor Precision@Threshold, and OOD false accepts.',
      code: 'npx webrag build --config webrag.config.json --json\n// exits non-zero if any gate fails'
    },
    {
      num: '09', name: 'Serve', title: 'Progressive Browser Runtime & Widget',
      input: 'manifest.json + .wrm + .wri',
      output: 'Shadow DOM <webrag-widget>',
      why: 'Loads ~84 KB manifest first for instant BM25, then lazy-caches binary weights in Cache API / IndexedDB on open with zero API calls.',
      catches: 'SPA HTML fallback rewrites, QuotaExceededError, XSS, and CSS bleed via Shadow DOM.',
      code: '<webrag-widget base-url="/webrag" avatar="bot" launcher="icon"></webrag-widget>'
    }
  ];

  const stageStrip = document.getElementById('stage-strip');
  const stageDetail = document.getElementById('stage-detail');
  function renderStage(idx) {
    const s = STAGES[idx];
    stageStrip.querySelectorAll('.stage-btn').forEach((b, i) => b.classList.toggle('active', i === idx));
    stageDetail.replaceChildren();
    const left = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.textContent = `Stage ${s.num}: ${s.title}`;
    const why = document.createElement('p');
    why.textContent = s.why;
    why.style.color = 'var(--muted)';
    const meta = document.createElement('div');
    meta.className = 'stage-meta';
    for (const [k, v] of [['Input', s.input], ['Output', s.output]]) {
      const box = document.createElement('div');
      box.className = 'meta-box';
      const b = document.createElement('b');
      b.textContent = k;
      box.append(b, document.createTextNode(v));
      meta.appendChild(box);
    }
    const catchBox = document.createElement('div');
    catchBox.className = 'meta-box';
    const cb = document.createElement('b');
    cb.textContent = 'Failure Modes Caught';
    catchBox.append(cb, document.createTextNode(s.catches));
    left.append(h3, why, meta, catchBox);

    const right = document.createElement('div');
    right.appendChild(makeCode(s.code));
    stageDetail.append(left, right);
  }
  STAGES.forEach((s, i) => {
    const btn = document.createElement('button');
    btn.className = 'stage-btn';
    btn.type = 'button';
    const sm = document.createElement('small');
    sm.textContent = `STAGE ${s.num}`;
    const st = document.createElement('strong');
    st.textContent = s.name;
    btn.append(sm, st);
    btn.addEventListener('click', () => renderStage(i));
    stageStrip.appendChild(btn);
  });
  renderStage(0);

  // 2. Bundle Size & Storage Budget Calculator
  const calcIds = ['calc-model', 'calc-quant', 'calc-vocab', 'calc-faqs', 'calc-para'];
  function updateBudget() {
    const model = document.getElementById('calc-model').value;
    const quant = document.getElementById('calc-quant').value;
    const vocab = Number(document.getElementById('calc-vocab').value);
    const faqs = Number(document.getElementById('calc-faqs').value);
    const para = Number(document.getElementById('calc-para').value);
    document.getElementById('calc-vocab-val').textContent = vocab.toLocaleString();
    document.getElementById('calc-faqs-val').textContent = faqs;
    document.getElementById('calc-para-val').textContent = para;

    const dims = model === '2m' ? 64 : model === '8m' ? 256 : 0;
    const bytesPerElem = quant === 'fp32' ? 4 : quant === 'fp16' ? 2 : 1;
    const scaleOverhead = quant === 'int8' ? 4 : 0;
    const modelBytes = dims === 0 ? 0 : vocab * (dims * bytesPerElem + scaleOverhead) + vocab * 8.5 + 128;
    const entries = faqs * para;
    const vecBytes = dims === 0 ? 0 : entries * (dims * bytesPerElem + scaleOverhead) + 16;
    const manifestBytes = 12000 + faqs * 1850;
    const widgetBytes = 40980;
    const totalMB = (modelBytes + vecBytes + manifestBytes + widgetBytes) / (1024 * 1024);

    const rows = [
      { label: 'Your webrag build (raw)', mb: totalMB, cls: totalMB <= 10 ? 'green' : 'amber' },
      { label: 'window.localStorage (5 MB)', mb: 5.0, cls: 'coral' },
      { label: 'webrag product cap (10 MB)', mb: 10.0, cls: 'indigo' },
      { label: 'MiniLM int8 + ORT WASM', mb: 33.0, cls: 'red' },
      { label: 'WebGPU JSEP + MiniLM int8', mb: 43.0, cls: 'red' }
    ];
    const maxScale = Math.max(45, totalMB * 1.1);
    const wrap = document.getElementById('budget-bars');
    wrap.replaceChildren();
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = 'bar-row';
      const lab = document.createElement('span');
      lab.textContent = r.label;
      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      fill.className = `bar-fill ${r.cls}`;
      fill.style.width = `${Math.max(2, (r.mb / maxScale) * 100)}%`;
      track.appendChild(fill);
      const val = document.createElement('span');
      val.className = 'bar-val';
      val.textContent = `${r.mb.toFixed(2)} MB`;
      row.append(lab, track, val);
      wrap.appendChild(row);
    }

    const v = document.getElementById('budget-verdict');
    v.className = `budget-verdict ${totalMB <= 10 ? 'ok' : 'warn'}`;
    v.textContent =
      `Estimated raw total: ${totalMB.toFixed(2)} MB ` +
      `(model ${(modelBytes / 1048576).toFixed(2)} MB + vectors ${(vecBytes / 1024).toFixed(1)} KB + manifest ${(manifestBytes / 1024).toFixed(1)} KB + widget 41 KB). ` +
      (totalMB <= 10
        ? `Fits cleanly inside the 10 MB budget (${((totalMB / 10) * 100).toFixed(0)}% used). Store in Cache API / IndexedDB — never window.localStorage.`
        : 'Exceeds the 10 MB target — switch to int8 quantization or lower vocab pruning budget.');
  }
  calcIds.forEach((id) => document.getElementById(id).addEventListener('input', updateBudget));
  updateBudget();

  // 3. Real Measured Benchmarks
  const BENCH = {
    portfolio: [
      { v: 'BM25-only', raw: 0.06, brotli: 0.01, r1: 86.7, r3: 100.0, mrr: 0.933, prec: 86.7, cov: 86.7, ood: 25.0, lat: 0.37, gate: 'FAIL' },
      { v: 'potion-2M fp32', raw: 7.58, brotli: 6.76, r1: 93.3, r3: 100.0, mrr: 0.967, prec: 100.0, cov: 80.0, ood: 0.0, lat: 0.77, gate: 'PASS' },
      { v: 'potion-2M int8', raw: 2.27, brotli: 1.91, r1: 93.3, r3: 100.0, mrr: 0.967, prec: 100.0, cov: 80.0, ood: 0.0, lat: 0.58, gate: 'PASS' },
      { v: 'potion-2M int8+prune10k', raw: 0.83, brotli: 0.67, r1: 93.3, r3: 100.0, mrr: 0.967, prec: 100.0, cov: 80.0, ood: 0.0, lat: 0.41, gate: 'PASS' },
      { v: 'potion-8M int8', raw: 7.70, brotli: 6.51, r1: 93.3, r3: 100.0, mrr: 0.967, prec: 100.0, cov: 73.3, ood: 0.0, lat: 0.62, gate: 'PASS' },
      { v: 'potion-8M int8+prune12k', raw: 3.23, brotli: 2.71, r1: 93.3, r3: 100.0, mrr: 0.967, prec: 100.0, cov: 73.3, ood: 0.0, lat: 0.52, gate: 'PASS' }
    ],
    pdf: [
      { v: 'BM25-only', raw: 0.05, brotli: 0.01, r1: 80.0, r3: 80.0, mrr: 0.800, prec: 88.9, cov: 80.0, ood: 0.0, lat: 0.63, gate: 'PASS' },
      { v: 'potion-2M fp32', raw: 7.55, brotli: 6.75, r1: 80.0, r3: 90.0, mrr: 0.833, prec: 80.0, cov: 80.0, ood: 0.0, lat: 0.70, gate: 'PASS' },
      { v: 'potion-2M int8', raw: 2.24, brotli: 1.91, r1: 80.0, r3: 90.0, mrr: 0.833, prec: 80.0, cov: 80.0, ood: 0.0, lat: 0.66, gate: 'PASS' },
      { v: 'potion-2M int8+prune10k', raw: 0.80, brotli: 0.66, r1: 80.0, r3: 90.0, mrr: 0.833, prec: 80.0, cov: 80.0, ood: 0.0, lat: 0.67, gate: 'PASS' },
      { v: 'potion-8M int8', raw: 7.67, brotli: 6.50, r1: 80.0, r3: 90.0, mrr: 0.833, prec: 88.9, cov: 80.0, ood: 0.0, lat: 0.88, gate: 'PASS' },
      { v: 'potion-8M int8+prune12k', raw: 3.19, brotli: 2.69, r1: 80.0, r3: 90.0, mrr: 0.833, prec: 88.9, cov: 80.0, ood: 0.0, lat: 0.83, gate: 'PASS' }
    ]
  };
  let curDs = 'portfolio';
  let curMetric = 'size';
  function renderBench() {
    const data = BENCH[curDs];
    const bars = document.getElementById('bench-bars');
    bars.replaceChildren();
    for (const r of data) {
      const row = document.createElement('div');
      row.className = 'bar-row';
      const lab = document.createElement('span');
      lab.textContent = r.v;
      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      let pctVal = 0;
      let labelVal = '';
      let cls = 'indigo';
      if (curMetric === 'size') {
        pctVal = Math.max(1.5, (r.raw / 10) * 100);
        labelVal = `${r.raw.toFixed(2)} MB`;
        cls = r.raw <= 3.5 ? 'green' : 'indigo';
      } else if (curMetric === 'quality') {
        pctVal = r.prec;
        labelVal = `${r.prec.toFixed(1)}%`;
        cls = r.prec >= 95 ? 'green' : 'indigo';
      } else {
        pctVal = r.ood;
        labelVal = `${r.ood.toFixed(1)}%`;
        cls = r.ood === 0 ? 'green' : 'red';
      }
      fill.className = `bar-fill ${cls}`;
      fill.style.width = `${pctVal}%`;
      track.appendChild(fill);
      const val = document.createElement('span');
      val.className = 'bar-val';
      val.textContent = labelVal;
      row.append(lab, track, val);
      bars.appendChild(row);
    }

    const tbl = document.getElementById('bench-table');
    tbl.replaceChildren();
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    ['Variant', 'Raw', 'Brotli', 'R@1', 'R@3', 'MRR', 'Prec@T', 'Cov', 'OOD-FA', 'Lat', 'Gate'].forEach((h) => {
      const th = document.createElement('th');
      th.textContent = h;
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    const tbody = document.createElement('tbody');
    for (const r of data) {
      const tr = document.createElement('tr');
      if (r.v.includes('prune12k') || r.v.includes('prune10k')) tr.className = 'highlight-row';
      [
        r.v, `${r.raw.toFixed(2)} MB`, `${r.brotli.toFixed(2)} MB`,
        `${r.r1.toFixed(1)}%`, `${r.r3.toFixed(1)}%`, r.mrr.toFixed(3),
        `${r.prec.toFixed(1)}%`, `${r.cov.toFixed(1)}%`, `${r.ood.toFixed(1)}%`,
        `${r.lat.toFixed(2)} ms`, r.gate
      ].forEach((cell, ci) => {
        const td = document.createElement('td');
        td.textContent = cell;
        if (ci === 10) td.className = cell === 'PASS' ? 'yes' : 'no';
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    tbl.append(thead, tbody);
  }
  document.getElementById('bench-dataset-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-ds]');
    if (!b) return;
    curDs = b.dataset.ds;
    b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderBench();
  });
  document.getElementById('bench-metric-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-metric]');
    if (!b) return;
    curMetric = b.dataset.metric;
    b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderBench();
  });
  renderBench();

  // 4. Hybrid Fusion & Margin-Gating Simulator (exact rankAndGate formula from packages/core/src/hybrid.ts)
  const simIds = ['sim-dense', 'sim-bm25', 'sim-intent', 'sim-second', 'sim-thr', 'sim-margin'];
  function updateSim() {
    const d = Number(document.getElementById('sim-dense').value);
    const b = Number(document.getElementById('sim-bm25').value);
    const p = Number(document.getElementById('sim-intent').value);
    const second = Number(document.getElementById('sim-second').value);
    const thr = Number(document.getElementById('sim-thr').value);
    const reqMargin = Number(document.getElementById('sim-margin').value);

    document.getElementById('sim-dense-val').textContent = d.toFixed(2);
    document.getElementById('sim-bm25-val').textContent = b.toFixed(2);
    document.getElementById('sim-intent-val').textContent = p.toFixed(2);
    document.getElementById('sim-second-val').textContent = second.toFixed(2);
    document.getElementById('sim-thr-val').textContent = thr.toFixed(2);
    document.getElementById('sim-margin-val').textContent = reqMargin.toFixed(2);

    const wD = 0.5, wB = 0.45, wI = 0.05;
    const raw = (wD * d + wB * b + wI * p) / (wD + wB + wI);
    const synergy = d >= 0.45 && b >= 0.35 ? 0.04 * Math.min(d, b) : 0;
    const score = Math.min(1, raw + synergy);
    const margin = score - second;

    let decision = 'fallback';
    let reason = `Top score ${score.toFixed(3)} is below ${(thr * 0.78).toFixed(3)} (78% of threshold). Widget abstains cleanly.`;
    if (score >= thr) {
      if (second >= thr * 0.92 && margin < reqMargin) {
        decision = 'ambiguous';
        reason = `Top score clears threshold (${thr.toFixed(2)}), but runner-up (${second.toFixed(2)}) is too close: margin ${margin.toFixed(3)} < ${reqMargin.toFixed(2)}. Widget offers "Did you mean?" chips.`;
      } else {
        decision = 'answered';
        reason = `Clears threshold (${thr.toFixed(2)}) with healthy separation (margin ${margin.toFixed(3)}). Widget returns grounded answer + citation.`;
      }
    } else if (score >= thr * 0.78) {
      decision = 'ambiguous';
      reason = `Near-miss zone ([${(thr * 0.78).toFixed(2)}, ${thr.toFixed(2)}]). Widget offers closest topic chips instead of guessing.`;
    }

    const out = document.getElementById('sim-output');
    out.replaceChildren();
    const badge = document.createElement('span');
    badge.className = `pill-badge ${decision}`;
    badge.textContent = decision.toUpperCase();
    const big = document.createElement('div');
    big.className = 'sim-score';
    big.textContent = score.toFixed(3);
    const sub = document.createElement('p');
    sub.textContent = reason;
    sub.style.color = 'var(--muted)';
    sub.style.marginTop = '8px';
    const form = document.createElement('div');
    form.className = 'sim-formula';
    const dScore = Number(score.toFixed(3));
    const dMargin = dScore - second;
    form.textContent =
      `base = (0.50×${d.toFixed(2)} + 0.45×${b.toFixed(2)} + 0.05×${p.toFixed(2)}) = ${raw.toFixed(3)}\n` +
      `synergy = ${synergy.toFixed(3)}  |  margin = ${dScore.toFixed(3)} − ${second.toFixed(2)} = ${dMargin.toFixed(3)}`;
    form.style.whiteSpace = 'pre-wrap';
    out.append(badge, big, sub, form);
  }
  simIds.forEach((id) => document.getElementById(id).addEventListener('input', updateSim));
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const presets = {
        strong: [0.68, 0.76, 0.85, 0.42, 0.52, 0.04],
        tie: [0.62, 0.58, 0.50, 0.59, 0.52, 0.05],
        ood: [0.18, 0.08, 0.25, 0.14, 0.52, 0.04]
      }[btn.dataset.preset];
      simIds.forEach((id, i) => (document.getElementById(id).value = presets[i]));
      updateSim();
    });
  });
  updateSim();

  // 5. Competitive Landscape Matrix
  const LANDSCAPE = [
    { name: 'webrag', tags: ['oss', 'zeroback', 'static'], lic: 'MIT (Free)', size: '0.80–3.23 MB + 41 KB', sem: 'Yes (Model2Vec TS)', zb: 'Yes', pipe: 'Yes (PDF/HTML/JS/PII/Eval)', agent: 'Yes', widget: 'Yes' },
    { name: 'mini-semantic-search', tags: ['oss', 'zeroback', 'static'], lic: 'MIT (Free)', size: '~2.2 MB bundled', sem: 'Yes (Model2Vec TS)', zb: 'Yes', pipe: 'No', agent: 'No', widget: 'No' },
    { name: 'Pagefind', tags: ['oss', 'zeroback'], lic: 'MIT (Free)', size: '~30–100 KB chunked', sem: 'No (keyword)', zb: 'Yes', pipe: 'Partial (HTML)', agent: 'No', widget: 'Search bar' },
    { name: 'MiniSearch', tags: ['oss', 'zeroback'], lic: 'MIT (Free)', size: '~3–5 KB gzip', sem: 'No (keyword/fuzzy)', zb: 'Yes', pipe: 'No', agent: 'No', widget: 'No' },
    { name: 'Orama', tags: ['oss', 'zeroback', 'hosted'], lic: 'Apache-2.0 (Cloud paid)', size: '~23.8 KB gzip core', sem: 'Plugin / BYO', zb: 'Core yes', pipe: 'No', agent: 'No', widget: 'Cloud / sep.' },
    { name: 'Voy', tags: ['oss', 'zeroback'], lic: 'MIT (Free)', size: '~75 KB gzip WASM', sem: 'Index only (BYO)', zb: 'Yes', pipe: 'No', agent: 'No', widget: 'No' },
    { name: 'Transformers.js', tags: ['oss', 'zeroback'], lic: 'Apache-2.0 (Free)', size: '~33–43+ MB (MiniLM+ORT)', sem: 'Yes (ONNX neural)', zb: 'Yes', pipe: 'No', agent: 'No', widget: 'No' },
    { name: 'WebLLM / wllama', tags: ['oss', 'zeroback'], lic: 'Apache-2.0 / MIT', size: '200 MB–2+ GB', sem: 'Full generative LLM', zb: 'Yes', pipe: 'No', agent: 'No', widget: 'No' },
    { name: 'DocsGPT', tags: ['oss', 'hosted'], lic: 'MIT (Cloud ~$20/seat+)', size: 'Server / Docker', sem: 'Yes (LLM API/Ollama)', zb: 'No', pipe: 'Partial', agent: 'No', widget: 'Yes' },
    { name: 'Inkeep', tags: ['hosted'], lic: 'Fair-code / Ent. paid', size: 'Server / SaaS', sem: 'Yes (managed RAG)', zb: 'No', pipe: 'SaaS', agent: 'No', widget: 'Yes' },
    { name: 'kapa.ai / Algolia DocSearch', tags: ['hosted'], lic: 'Proprietary (OSS free tier)', size: 'SaaS hosted', sem: 'Yes / paid AI', zb: 'No', pipe: 'SaaS', agent: 'No', widget: 'Yes' }
  ];
  function renderLandscape(filter) {
    const rows = filter === 'all' ? LANDSCAPE : LANDSCAPE.filter((x) => x.tags.includes(filter));
    const tbl = document.getElementById('land-table');
    tbl.replaceChildren();
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    ['Product', 'License / Price', 'Footprint', 'Embeddings', 'Zero Backend', '101 Pipeline', 'Agent Kit', 'Widget'].forEach((h) => {
      const th = document.createElement('th');
      th.textContent = h;
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    const tbody = document.createElement('tbody');
    for (const r of rows) {
      const tr = document.createElement('tr');
      if (r.name === 'webrag') tr.className = 'highlight-row';
      [r.name, r.lic, r.size, r.sem, r.zb, r.pipe, r.agent, r.widget].forEach((val, i) => {
        const td = document.createElement('td');
        td.textContent = val;
        if (i >= 4) {
          if (val.startsWith('Yes')) td.className = 'yes';
          else if (val === 'No') td.className = 'no';
          else if (val.startsWith('Partial') || val.startsWith('Core')) td.className = 'partial';
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    tbl.append(thead, tbody);
  }
  document.getElementById('land-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-filter]');
    if (!b) return;
    b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderLandscape(b.dataset.filter);
  });
  renderLandscape('all');

  // 6. Embedded Docs & Paper Switcher
  const DOCS = [
    {
      id: 'start',
      label: 'Quickstart',
      title: 'Quickstart in 4 Commands',
      body: 'Clone, build, inspect any PDF/HTML/JS app, and produce a calibrated <= 10 MB browser artifact plus a readable Model Card.',
      bullets: [
        'Requires Node >= 20 (unpdf pinned to 1.4.0 for Node 20 compatibility).',
        'No Python, GPU, API keys, or COOP/COEP headers required.',
        'Outputs manifest.json, .wrm model, .wri vectors, webrag-report.md, records.json, and dataset.jsonl.'
      ],
      code: 'npm install && npm run build\nnode packages/cli/dist/cli.js init --out webrag.config.json\nnode packages/cli/dist/cli.js inspect --config webrag.config.json\nnode packages/cli/dist/cli.js build --config webrag.config.json'
    },
    {
      id: 'widget',
      label: 'Widget Embed',
      title: 'Shadow DOM <webrag-widget>',
      body: 'Drop a single custom element into any static site, Vite/React app, or plain HTML page. Automatically syncs dark/light theme and lazy-loads binary weights on click.',
      bullets: [
        'Launcher presets: avatar="bot" | "orb" | "spark" or custom avatar-url.',
        'Includes circular download progress ring, starter prompt chips, data-lenis-prevent, and WCAG AA light-mode contrast.',
        'Emits webrag:navigate ({ anchor, recordId }) and auto-collapses the drawer on jump.'
      ],
      code: '<script src="/webrag/widget.global.js"></script>\n<webrag-widget\n  base-url="/webrag"\n  title="Ask our docs"\n  avatar="bot"\n  launcher="icon"\n  suggestions=\'["How big is it?","Quickstart"]\'>\n</webrag-widget>'
    },
    {
      id: 'agent',
      label: 'Agent Kit',
      title: 'Build-Time Agentic Curation (@webrag/agent-kit)',
      body: 'Scaffold SKILL.md, AGENTS.md, JSON Schemas, and 5 task prompts so any AI harness (Claude Code, Antigravity, Cursor, Codex) can enrich paraphrases and eval sets.',
      bullets: [
        'Keep authoring agentic at build time; browser runtime stays 100% deterministic.',
        'Every agent edit must carry origin: "synthetic_agent" and grounded sourceRef quotes.',
        'CI quality gates verify Recall@3, Precision@Threshold, OOD False-Accept Rate, and <= 10 MB cap.'
      ],
      code: 'npx webrag agent-init --dest .webrag-agent\nnpx webrag inspect --config webrag.config.json --json\nnpx webrag build --config webrag.config.json --json'
    },
    {
      id: 'paper',
      label: 'Paper Abstract & Equations',
      title: 'Technical Paper Highlights (docs/PAPER.md)',
      body: 'Full peer-review-style technical paper covering problem formulation, competitive analysis, binary .wrm/.wri layouts, exact equations, ablations, live Chrome metrics, and threats to validity.',
      bullets: [
        'fp32 vs unpacked int8 parity: 0.999990 cosine similarity.',
        'Hybrid ablation (PDF 8M): Dense-only had 33.3% OOD-FA -> Hybrid dropped it to 0.0% while keeping 90.0% R@3.',
        'Live Firebase Hosting demo (hrushiph.web.app): +16 KB gzip JS overhead, 3.15 MB lazy-cached, 1.6–6.4 ms query latency.'
      ],
      code: 'e(x) = sum(W[t]) / ||sum(W[t])||_2\ns = max(|w_i|) / 127,  q_i = clip(round(w_i / s), -127, 127)\nJ = 1.1*Prec@thr + 0.9*Cov - 2.5*OOD_FAR - 0.05*Ambiguous'
    }
  ];
  const docsNav = document.getElementById('docs-nav');
  const docsPane = document.getElementById('docs-pane');
  function renderDoc(idx) {
    const d = DOCS[idx];
    docsNav.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', i === idx));
    docsPane.replaceChildren();
    const h3 = document.createElement('h3');
    h3.textContent = d.title;
    const p = document.createElement('p');
    p.textContent = d.body;
    const ul = document.createElement('ul');
    for (const item of d.bullets) {
      const li = document.createElement('li');
      li.textContent = item;
      ul.appendChild(li);
    }
    docsPane.append(h3, p, ul, makeCode(d.code));
  }
  DOCS.forEach((d, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = d.label;
    b.addEventListener('click', () => renderDoc(i));
    docsNav.appendChild(b);
  });
  renderDoc(0);
})();
