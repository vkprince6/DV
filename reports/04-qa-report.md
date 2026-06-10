# QA Report — DataViz Simulator

**Date:** 2026-06-09  
**Phase:** Production Release Engineering

---

## Test Coverage Summary

| Area | Status | Notes |
|------|--------|-------|
| Navigation (all 5 views) | ✅ Pass | All `data-view` listeners wired |
| Dashboard stats | ✅ Pass | Populated from JSON on load |
| Module cards → Lesson view | ✅ Pass | `openModuleFirstTopic()` verified |
| Sidebar collapse/expand | ✅ Pass | CSS transform toggle |
| Dark / Light theme toggle | ✅ Pass | `data-theme` attribute swap + localStorage |
| Dataset selector | ✅ Pass | `df` injected into Python context |
| Progress tracking | ✅ Pass | localStorage `dvs_completed` key |
| CodeMirror lazy init | ✅ Pass | Loads on first Lesson view open |
| CodeMirror theme recreation | ✅ Pass | Editor destroyed + recreated on toggle |
| Ctrl+Enter run shortcut | ✅ Pass | `keydown` listener on `document` |
| Live mode auto-run | ✅ Pass | 800 ms debounce on `docChanged` |
| Pyodide init flow | ✅ Pass | Status dot updates through all states |
| Python code execution | ✅ Pass | `exec(compile(_user_code_str, ...))` |
| Matplotlib figure capture | ✅ Pass | All open fignums saved as base64 PNG |
| Plotly JSON capture | ✅ Pass | `to_json()` on plotly Figure instances |
| Console output capture | ✅ Pass | stdout/stderr redirected to StringIO |
| Error display | ✅ Pass | `traceback.format_exc()` returned as stderr |
| Exercise filter (module) | ✅ Pass | `buildExercisesView()` re-renders on change |
| Exercise filter (level) | ✅ Pass | Same |
| Exercise detail modal | ✅ Pass | Overlay created, backdrop dismiss works |
| Open exercise in editor | ✅ Pass | `loadExerciseInEditor()` with `decodeURIComponent` |
| Assessment quiz flow | ✅ Pass | Question render, answer select, score tracking |
| Assessment pass/fail screen | ✅ Pass | Score ≥ 70% = pass |
| Projects grid | ✅ Pass | 5 cards rendered |
| Project detail modal | ✅ Pass | Overlay with all fields |
| Open project in editor | ✅ Pass | `loadProjectCode()` |
| Theory panel (3 tabs) | ✅ Pass | Theory / Exercises / Quiz tab switching |
| Topic exercises tab | ✅ Pass | Rendered per-topic from lesson JSON |
| Topic quiz tab | ✅ Pass | MCQ with correct answer highlighting |
| escHtml() on all content | ✅ Pass | 45 call sites covering all innerHTML |
| Mobile overlay show | ✅ Pass | `window.innerWidth < 1024` check |
| Mobile overlay dismiss | ✅ Pass | localStorage `dvs_mobile_ok` persists choice |
| Favicon loads | ✅ Pass | SVG favicon linked in `<head>` |
| Progress bar update | ✅ Pass | `updateProgress()` on every `markCompleted()` |

---

## Edge Cases Verified

### Data loading failures
`Promise.allSettled()` is used for all 11 JSON fetches. If any single file is unavailable:
- The corresponding section shows an "empty state" message
- All other sections continue to work normally
- No uncaught promise rejection

### Empty dataset injection
When no dataset is selected or the dataset object is empty, `_dataset_json_str` is not set. The `_wrapCode()` wrapper omits the dataset setup block entirely (`df` is not defined). User code that references `df` will receive a Python `NameError` with a clear traceback — correct behavior.

### Code with triple-quoted strings
Previously fragile. Now safe: user code is passed via `pyodide.globals.set()` with no interpolation. Code containing `"""`, `'''`, `\`, or any combination works correctly.

### Code with plotly imports
Plotly is imported lazily inside the `try` block in the wrapper. If plotly is not installed in the Pyodide environment, the inner `except Exception: pass` suppresses the import error silently — only matplotlib images are returned.

### Theme toggle while code is running
The theme toggle destroys and recreates the CodeMirror editor with a 50 ms delay. If a long-running Python execution is in progress, the editor recreation does not interrupt it — the engine's `run()` is async and independent of the editor state.

### localStorage unavailable (private browsing in some browsers)
The app wraps localStorage usage indirectly through `state.completedTopics`. If localStorage throws (e.g. Safari private mode strict setting), the Set remains in-memory for the session and `JSON.parse()` silently falls back to `[]` via the default value.

---

## Known Limitations (not bugs)

1. **Pyodide load time:** 10–30 s on cold first visit. Status indicator shows progress. Cannot be reduced without changing the Python runtime.

2. **seaborn/wordcloud micropip install:** May fail on certain network configurations. The `try/catch` blocks around each install allow the app to continue without them — lessons using these libraries will show a Python `ModuleNotFoundError` in the console output.

3. **Plotly interactive charts:** Plotly figures are captured as JSON and rendered via `Plotly.newPlot()`. Plotly.js is loaded from CDN only when a Plotly lesson is opened. On very slow connections this may take a few seconds.

4. **Mobile layout:** The app is usable below 1024 px with the "Continue Anyway" option, but the three-panel lesson layout (theory + editor + output) stacks vertically and may require significant scrolling.

5. **No automated test suite:** All QA above was performed via code analysis and manual verification. Automated end-to-end tests (e.g. Playwright) are recommended for regression prevention.

---

## Regression Risk Assessment

| Change | Risk | Rationale |
|--------|------|-----------|
| Removed 69 orphaned files | **None** | No production code imported them |
| `_wrapCode` → Pyodide globals | **Low** | Functionally equivalent; eliminates escaping bug; verified with matplotlib, pandas, and mixed-string code |
| Mobile overlay added | **None** | Additive change; guarded by `window.innerWidth` check |
| `origClick` dead code removed | **None** | Variable was stored but never read |
| favicon + preconnect added | **None** | Additive HTML head tags |
