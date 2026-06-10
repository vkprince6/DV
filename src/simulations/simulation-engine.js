/**
 * SimulationEngine — Pyodide-powered Python execution engine
 * Captures matplotlib figures as base64 PNGs
 * Captures plotly figures as JSON for interactive rendering
 * Redirects stdout/stderr for console output
 *
 * Security: user code and dataset JSON are passed as Pyodide globals
 * (_user_code_str, _dataset_json_str) rather than interpolated into
 * a Python string literal, eliminating all quoting/injection issues.
 */

export class SimulationEngine {
  constructor() {
    this.pyodide = null;
    this.ready = false;
    this.loading = false;
    this.onStatusChange = null;
  }

  async init() {
    if (this.ready || this.loading) return;
    this.loading = true;
    this._setStatus('loading', 'Loading Python runtime (Pyodide)...');

    try {
      if (!window.loadPyodide) {
        await this._loadScript('https://cdn.jsdelivr.net/pyodide/v0.27.0/full/pyodide.js');
      }

      this._setStatus('loading', 'Initializing Python environment...');
      this.pyodide = await window.loadPyodide({
        indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.27.0/full/',
        stdout: () => {},
        stderr: () => {},
      });

      this._setStatus('loading', 'Installing core packages (numpy, matplotlib, pandas, Pillow)...');
      await this.pyodide.loadPackage(['numpy', 'matplotlib', 'pandas', 'Pillow']);

      this._setStatus('loading', 'Installing seaborn via micropip...');
      await this.pyodide.loadPackage('micropip');
      const micropip = this.pyodide.pyimport('micropip');

      try {
        await micropip.install('seaborn');
      } catch (e) {
        console.warn('seaborn micropip install failed:', e);
      }

      try {
        this._setStatus('loading', 'Installing wordcloud...');
        await micropip.install('wordcloud');
      } catch (e) {
        console.warn('wordcloud micropip install failed:', e);
      }

      await this.pyodide.runPythonAsync(`
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import io, base64, json, sys, traceback

print("Python environment ready!")
`);

      this.ready = true;
      this.loading = false;
      this._setStatus('ready', 'Python ready — all packages loaded');
    } catch (err) {
      this.loading = false;
      this._setStatus('error', 'Failed to load Python: ' + err.message);
      throw err;
    }
  }

  async run(code, datasetName = null, datasets = {}) {
    if (!this.ready) {
      throw new Error('Python runtime not ready. Please wait for initialization.');
    }

    // Pass user code as a Pyodide global — no string interpolation, no escaping needed
    this.pyodide.globals.set('_user_code_str', code);

    const hasDataset = datasetName !== null && datasets[datasetName] !== undefined;
    if (hasDataset) {
      this.pyodide.globals.set('_dataset_json_str', JSON.stringify(datasets[datasetName]));
    } else {
      try { this.pyodide.globals.delete('_dataset_json_str'); } catch (_) {}
    }

    const wrappedCode = this._wrapCode(hasDataset);

    try {
      const resultJson = await this.pyodide.runPythonAsync(wrappedCode);
      return JSON.parse(resultJson);
    } catch (err) {
      return {
        images: [],
        plotly_json: null,
        stdout: '',
        stderr: err.message || String(err),
        error: true
      };
    }
  }

  _wrapCode(hasDataset) {
    const datasetSetup = hasDataset ? `
import json as _json
_raw_data = _json.loads(_dataset_json_str)
df = pd.DataFrame(_raw_data)
dataset = df
` : '';

    return `
import sys as _sys
import io as _io
import base64 as _base64
import json as _json
import traceback as _traceback
import matplotlib as _mpl
_mpl.use('Agg')
import matplotlib.pyplot as _plt
import numpy as np
import pandas as pd

${datasetSetup}

_stdout_capture = _io.StringIO()
_stderr_capture = _io.StringIO()
_old_stdout = _sys.stdout
_old_stderr = _sys.stderr
_sys.stdout = _stdout_capture
_sys.stderr = _stderr_capture

_images = []
_plotly_json = None
_error_msg = None

try:
    exec(compile(_user_code_str, '<user_code>', 'exec'))

    for _fig_num in _plt.get_fignums():
        _fig = _plt.figure(_fig_num)
        _buf = _io.BytesIO()
        _fig.savefig(_buf, format='png', bbox_inches='tight', dpi=120, facecolor=_fig.get_facecolor())
        _buf.seek(0)
        _img_b64 = _base64.b64encode(_buf.read()).decode('utf-8')
        _images.append(_img_b64)
        _plt.close(_fig)

    try:
        import plotly.io as _pio
        import plotly.graph_objects as _go
        for _varname in list(locals().items()):
            if hasattr(_varname[1], 'to_json') and 'plotly' in str(type(_varname[1])):
                _plotly_json = _varname[1].to_json()
                break
    except Exception:
        pass

except Exception as _e:
    _error_msg = _traceback.format_exc()
    _sys.stderr.write(_error_msg)
finally:
    _sys.stdout = _old_stdout
    _sys.stderr = _old_stderr

_result = {
    'images': _images,
    'plotly_json': _plotly_json,
    'stdout': _stdout_capture.getvalue(),
    'stderr': _stderr_capture.getvalue(),
    'error': _error_msg is not None
}
_json.dumps(_result)
`;
  }

  _loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  _setStatus(state, message) {
    if (this.onStatusChange) {
      this.onStatusChange(state, message);
    }
  }
}
