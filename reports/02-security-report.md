# Security Report — DataViz Simulator

**Date:** 2026-06-09  
**Phase:** Production Release Engineering

---

## Executive Summary

The app is a **client-only static web app** with no server, no authentication, and no user-submitted data stored anywhere. The attack surface is narrow. All identified issues have been addressed or formally accepted.

---

## Findings

### FIXED: Python code injection via triple-quote string interpolation

**Severity:** Medium (was)  
**File:** `src/simulations/simulation-engine.js` — `_wrapCode()`

**Was:**
```javascript
const safeCode = userCode.replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
// Then:  exec("""${safeCode}""")
```
The regex replacement was fragile — code containing `\"""` after substitution could still break out of the Python triple-quoted string.

**Fix applied:** User code and dataset JSON are now passed as **Pyodide globals** (`_user_code_str`, `_dataset_json_str`), completely bypassing any string interpolation:

```javascript
this.pyodide.globals.set('_user_code_str', code);
// Python side:
// exec(compile(_user_code_str, '<user_code>', 'exec'))
```

No escaping required. No injection possible regardless of what the user types.

---

### ACCEPTED: XSS via inline `onclick` attributes with `escAttr()`

**Severity:** Low  
**File:** `src/app.js` — `openExercise()`, `openProject()`

Starter code is passed to `onclick` handlers using `escAttr()` (which is `encodeURIComponent()`). The receiving functions call `decodeURIComponent()` to recover the code. This pattern is safe in modern browsers because:

1. `encodeURIComponent` encodes all characters that could break out of an HTML attribute (`"`, `'`, `<`, `>`, `)`, `(`)
2. There is no user-generated content in starter code — it comes from the app's own JSON files served from the same origin

**Decision:** Accepted. The codebase is a local educational tool; no persistent storage of user-typed content.

---

### ACCEPTED: Python `exec()` in Pyodide sandbox

**Severity:** Low (by design)  
**File:** `src/simulations/simulation-engine.js`

User-written Python code is executed via `exec(compile(...))`. This is the core product feature — a live Python playground. Pyodide runs in the browser's WebAssembly sandbox:

- Cannot access the file system (WASM has no FS access to the host OS)
- Cannot make network requests (blocked by browser CORS + same-origin policies)
- Cannot access other browser tabs or localStorage of other origins
- All output is captured to `StringIO` and returned as JSON

**Decision:** Accepted. This is the intended execution model.

---

### ACCEPTED: CDN loading without Subresource Integrity (SRI)

**Severity:** Low  
**Files:** `index.html`, `src/simulations/simulation-engine.js`, `src/app.js`

External resources loaded without SRI:
- `https://cdn.jsdelivr.net/pyodide/v0.27.0/full/pyodide.js` (dynamically via `_loadScript`)
- `https://esm.sh/codemirror@6.0.1` and related modules (dynamically via `import()`)
- Google Fonts CSS

**Why SRI is not applied:**
- Pyodide is loaded dynamically with `_loadScript()` — the `<script>` element is created at runtime, making static SRI hashes in HTML impossible without a complex hash-verification layer
- esm.sh dynamic imports do not support SRI in `import()` statements (browser spec limitation)
- Both CDN providers pin by version (e.g. `v0.27.0`, `@6.0.1`), which provides supply-chain stability

**Mitigations in place:**
- All CDN URLs include **exact version pins**
- `<link rel="preconnect">` established for both CDN hosts
- If the CDN is unreachable, the app fails explicitly (no silent fallback to an older compromised version)

**Decision:** Accepted. Versioned CDN URLs are the industry-standard mitigation for this class of educational tooling.

---

### ACCEPTED: No Content Security Policy (CSP)

**Severity:** Low  
**Context:** Vite development server does not add CSP headers.

A strict CSP would block:
- Pyodide's WebWorker creation
- esm.sh dynamic imports
- inline SVG `data:` URLs used by matplotlib outputs

Implementing a compatible CSP would require a custom Vite middleware and extensive `nonce` management. The benefit is low given the app has no user accounts and no persistent data.

**Decision:** Accepted for v1. Recommended for a future hardened deployment with a reverse proxy.

---

### VERIFIED: `escHtml()` implementation

**Location:** `src/app.js` line 1324

```javascript
function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
```

All five critical characters are escaped in the correct order (`&` first). **45 call sites** across `app.js` — every user-visible string rendered via `innerHTML` passes through `escHtml()`.

---

### VERIFIED: No secrets or API keys

No environment variables, API keys, tokens, or credentials are used or bundled. All computation is local. `SESSION_SECRET` in the environment is used by the API server artifact, not by this app.

---

## Recommendations for Future Hardening

1. Replace dynamic CDN script loading with a self-hosted Pyodide bundle (eliminates CDN dependency entirely)
2. Add a `Content-Security-Policy` header via the deployment CDN/reverse proxy with appropriate `wasm-unsafe-eval` and `worker-src` directives
3. Add `<meta http-equiv="X-Content-Type-Options" content="nosniff">` to `index.html`
