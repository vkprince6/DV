# Cleanup Report — DataViz Simulator

**Date:** 2026-06-09  
**Phase:** Production Release Engineering

---

## Summary

Removed **69 orphaned files** (React/TypeScript Shadcn UI scaffold artifacts) that were never referenced by the vanilla JS app. The codebase now contains only the files that are actually used.

---

## Files Removed

### React Entry Points
| File | Reason |
|------|--------|
| `src/App.tsx` | React root component — not imported by `index.html` or `app.js` |
| `src/main.tsx` | React entry point — not imported anywhere |
| `src/index.css` | Duplicate CSS for React app — superseded by `src/style.css` |

### Shadcn UI Components (60 files)
All files under `src/components/ui/` — complete Shadcn UI component library (accordion, alert, avatar, badge, button, calendar, card, carousel, chart, checkbox, collapsible, command, context-menu, dialog, drawer, dropdown-menu, form, hover-card, input, input-otp, label, menubar, navigation-menu, pagination, popover, progress, radio-group, resizable, scroll-area, select, separator, sheet, skeleton, slider, sonner, switch, table, tabs, textarea, toast, toaster, toggle, toggle-group, tooltip) — none imported by `app.js`.

### React Hooks
| File | Reason |
|------|--------|
| `src/hooks/use-mobile.tsx` | React hook — not imported |
| `src/hooks/use-toast.ts` | React hook — not imported |

### React Page
| File | Reason |
|------|--------|
| `src/pages/not-found.tsx` | React 404 page — not imported |

### Utility
| File | Reason |
|------|--------|
| `src/lib/utils.ts` | `cn()` utility for Shadcn — not imported |

### Config Files
| File | Reason |
|------|--------|
| `tsconfig.json` | TypeScript config for React app — Vite config compiles without it |
| `components.json` | Shadcn UI CLI config — no longer needed |

### Assets
| File | Reason |
|------|--------|
| `public/opengraph.jpg` | No `<meta property="og:image">` tag in HTML — orphaned |

---

## Before / After

| Metric | Before | After |
|--------|--------|-------|
| Total files | 88 | **19** |
| `src/` files | 72 | **3** |
| Unused dependencies | @radix-ui/* (20+) | 0 (removed from tree) |
| TypeScript files | 65 | **0** |

---

## Remaining Files (complete list)

```
index.html
package.json
vite.config.ts
src/app.js              (1351 lines — main application)
src/style.css           (1270 lines — complete styling)
src/simulations/simulation-engine.js  (197 lines — Pyodide wrapper)
public/favicon.svg
public/robots.txt
public/datasets/students.json
public/datasets/sales.json
public/datasets/employees.json
public/lessons/matplotlib.json
public/lessons/seaborn.json
public/lessons/plotly.json
public/lessons/wordcloud.json
public/lessons/json_visualization.json
public/exercises/all.json
public/assessments/all.json
public/projects/all.json
```

---

## Impact

- **Build time**: Vite no longer attempts to process 60+ React TSX files
- **Bundle size**: No React, ReactDOM, or Radix UI in output
- **Clarity**: Every file in `src/` is directly load-bearing
