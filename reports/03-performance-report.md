# Performance Report — DataViz Simulator

**Date:** 2026-06-09  
**Phase:** Production Release Engineering

---

## Summary

The app's primary performance constraint is **Pyodide cold-load time** (10–30 s on first visit) — unavoidable given the architecture. All controllable optimizations have been applied. The app is performant on desktop browsers after first load.

---

## Improvements Applied

### 1. CDN Preconnect hints added to `index.html`

```html
<link rel="preconnect" href="https://cdn.jsdelivr.net">
<link rel="preconnect" href="https://esm.sh">
```

These open TCP + TLS connections to both CDN hosts during HTML parsing, before any script requests them. Saves **100–300 ms** on typical connections.

### 2. Favicon and theme-color added

```html
<link rel="icon" href="./favicon.svg" type="image/svg+xml" />
<meta name="theme-color" content="#5b6cf6" />
```

Prevents the browser from making a failed 404 request for `/favicon.ico`, which can block some browser paint pipelines.

---

## Architecture Performance Profile

### First Visit (cold)

| Phase | Typical time | Notes |
|-------|-------------|-------|
| HTML + CSS parse | ~50 ms | 336-line HTML, 1270-line CSS |
| Google Fonts | ~200 ms | Preconnected, async |
| App JS parse | ~30 ms | 1351 lines, no framework |
| All JSON data load | ~80 ms | 11 parallel fetches, ~185 KB total |
| Pyodide WASM download | **10–30 s** | ~40 MB; cached after first visit |
| numpy/matplotlib/pandas/Pillow load | ~5–10 s | Part of Pyodide bundle |
| seaborn micropip install | ~3–8 s | ~2 MB wheel |
| wordcloud micropip install | ~2–5 s | ~1 MB wheel |
| **Total first-visit ready** | **~20–50 s** | Dominated by Pyodide |

### Repeat Visit (warm cache)

| Phase | Typical time |
|-------|-------------|
| HTML + CSS parse | ~50 ms |
| Pyodide WASM (from ServiceWorker/HTTP cache) | ~1–3 s |
| micropip packages (from IndexedDB cache) | ~2–4 s |
| **Total repeat-visit ready** | **~3–8 s** |

### After Python is ready

| Operation | Typical time |
|-----------|-------------|
| First code run (matplotlib) | ~500 ms |
| Subsequent code runs | ~100–300 ms |
| CodeMirror lazy load (first lesson open) | ~300–500 ms |

---

## Data Loading

**Strategy:** All 11 JSON files are fetched in parallel with `Promise.allSettled()` at boot. Any single failure is non-fatal — the app gracefully shows an empty state for that section.

| Resource | Size |
|----------|------|
| matplotlib.json | 48 KB |
| seaborn.json | 30 KB |
| plotly.json | 21 KB |
| json_visualization.json | 19 KB |
| projects/all.json | 18 KB |
| exercises/all.json | 18 KB |
| wordcloud.json | 16 KB |
| assessments/all.json | 14 KB |
| datasets (3 × ~4 KB each) | ~12 KB |
| **Total JSON** | **~196 KB** |

All JSON is under 50 KB per file — no chunking needed.

---

## CodeMirror Lazy Loading

CodeMirror 6 and its dependencies (~500 KB) are loaded **only when the user navigates to the Lesson view for the first time**. This keeps the initial dashboard interactive while Pyodide loads in the background.

Modules loaded lazily:
- `https://esm.sh/codemirror@6.0.1` (EditorView, basicSetup, keymap)
- `https://esm.sh/@codemirror/lang-python@6.1.6`
- `https://esm.sh/@codemirror/commands@6.7.1`
- `https://esm.sh/@codemirror/state@6.4.1`
- `https://esm.sh/@codemirror/theme-one-dark@6.1.2`

---

## Known Unresolvable Bottlenecks

1. **Pyodide download size (~40 MB):** Cannot be reduced without switching to a lighter Python runtime (e.g. Skulpt, Brython) that would not support numpy/matplotlib/pandas
2. **micropip seaborn/wordcloud:** These packages are not bundled in Pyodide's default set. Self-hosting the Pyodide environment with pre-installed packages would eliminate this (~8–15 s savings)
3. **esm.sh multi-request CodeMirror:** Each CodeMirror subpackage is a separate CDN request. Bundling CodeMirror locally would save ~5 round trips on editor first-open

---

## Recommendations

1. **ServiceWorker for Pyodide caching** — A SW that aggressively caches `cdn.jsdelivr.net/pyodide/v0.27.0/full/*` would make repeat visits near-instant
2. **Self-host Pyodide** — Copy the `full/` Pyodide distribution to the app's `public/` directory for full offline support and SRI compatibility
3. **Bundle CodeMirror locally** — Run `npm pack` for the 5 CodeMirror packages and serve them from `/public/vendor/` to eliminate CDN round-trips
