/**
 * DataViz Simulator — Main Application
 * Vanilla JS, no build dependencies beyond Vite serving
 */

import { SimulationEngine } from './simulations/simulation-engine.js';

// ── State ──────────────────────────────────────────────────────────────────
const state = {
  currentView: 'dashboard',
  currentModule: null,
  currentTopic: null,
  currentLesson: null,
  completedTopics: new Set(JSON.parse(localStorage.getItem('dvs_completed') || '[]')),
  datasets: {},
  lessons: {},
  exercises: [],
  assessments: {},
  projects: [],
  liveMode: false,
  liveTimer: null,
  quizState: null,
};

const engine = new SimulationEngine();
let editor = null; // CodeMirror EditorView

// ── Boot ───────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  initMobileOverlay();
  initSidebar();
  initNavigation();
  initEditorPlaceholder();
  updateProgress();
  await loadAllData();
  buildSidebar();
  buildExercisesView();
  buildAssessmentsView();
  buildProjectsView();
  startPyodide();
});

// ── Mobile overlay ─────────────────────────────────────────────────────────
function initMobileOverlay() {
  const overlay = document.getElementById('mobileOverlay');
  if (!overlay) return;
  // Don't show again if user already dismissed this session
  if (localStorage.getItem('dvs_mobile_ok')) return;
  if (window.innerWidth < 1024) {
    overlay.removeAttribute('hidden');
  }
  document.getElementById('mobileOverlayContinue').addEventListener('click', () => {
    overlay.setAttribute('hidden', '');
    localStorage.setItem('dvs_mobile_ok', '1');
  });
}

// ── Theme ──────────────────────────────────────────────────────────────────
function initTheme() {
  const saved = localStorage.getItem('dvs_theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  document.getElementById('themeToggle').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('dvs_theme', next);
  });
}

// ── Sidebar toggle ─────────────────────────────────────────────────────────
function initSidebar() {
  const toggle = document.getElementById('sidebarToggle');
  const sidebar = document.getElementById('sidebar');
  toggle.addEventListener('click', () => sidebar.classList.toggle('collapsed'));
}

// ── Navigation ─────────────────────────────────────────────────────────────
function initNavigation() {
  // Dashboard
  document.querySelector('[data-view="dashboard"]').addEventListener('click', () => showView('dashboard'));

  // Module group toggles
  document.querySelectorAll('.nav-group-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const module = btn.dataset.module;
      const group = btn.closest('.nav-group');
      const isOpen = group.classList.contains('open');

      // Close all groups
      document.querySelectorAll('.nav-group.open').forEach(g => g.classList.remove('open'));

      if (!isOpen) {
        group.classList.add('open');
        if (state.lessons[module] && !state.lessons[module]._loaded) {
          // already built in buildSidebar
        }
      }
    });
  });

  // Practice nav
  document.querySelectorAll('[data-view="exercises"]').forEach(el =>
    el.addEventListener('click', () => showView('exercises')));
  document.querySelectorAll('[data-view="assessments"]').forEach(el =>
    el.addEventListener('click', () => showView('assessments')));
  document.querySelectorAll('[data-view="projects"]').forEach(el =>
    el.addEventListener('click', () => showView('projects')));

  // Dashboard module cards
  document.querySelectorAll('.module-card[data-module]').forEach(card => {
    card.addEventListener('click', () => {
      const module = card.dataset.module;
      openModuleFirstTopic(module);
    });
  });
  document.querySelectorAll('.module-card[data-view]').forEach(card => {
    card.addEventListener('click', () => showView(card.dataset.view));
  });

  // Lesson panel tabs
  document.querySelectorAll('.theory-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.theory-tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.theory-panel-content').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('panel-' + tab.dataset.tab).classList.add('active');
    });
  });

  // Output tabs
  document.querySelectorAll('.output-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.output-tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.output-panel').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('output-' + tab.dataset.output).classList.add('active');
    });
  });

  // Run button
  document.getElementById('btnRun').addEventListener('click', () => runCode());

  // Reset button
  document.getElementById('btnReset').addEventListener('click', () => resetCode());

  // Live mode
  document.getElementById('liveModeToggle').addEventListener('change', (e) => {
    state.liveMode = e.target.checked;
  });

  // Dataset selector
  document.getElementById('datasetSelect').addEventListener('change', () => {
    if (state.liveMode && state.currentLesson) runCode();
  });

  // Exercise filters
  document.getElementById('exerciseModuleFilter').addEventListener('change', () => buildExercisesView());
  document.getElementById('exerciseLevelFilter').addEventListener('change', () => buildExercisesView());

  // Keyboard shortcut: Ctrl+Enter to run
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (state.currentView === 'lesson') runCode();
    }
  });
}

function showView(view) {
  state.currentView = view;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + view).classList.add('active');

  // Update sidebar nav active state
  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.remove('active');
    if (item.dataset.view === view) item.classList.add('active');
  });
}

function openModuleFirstTopic(module) {
  const lessons = state.lessons[module];
  if (!lessons || !lessons.topics || lessons.topics.length === 0) return;

  // Open sidebar group
  document.querySelectorAll('.nav-group').forEach(g => g.classList.remove('open'));
  const group = document.querySelector(`.nav-group-toggle[data-module="${module}"]`)?.closest('.nav-group');
  if (group) group.classList.add('open');

  loadTopic(module, 0);
}

// ── Data loading ────────────────────────────────────────────────────────────
async function loadAllData() {
  const base = import.meta.env.BASE_URL || '/';

  const [students, sales, employees, matplotlibL, seabornL, plotlyL, wordcloudL, jsonvizL,
    exercisesData, assessmentsData, projectsData] = await Promise.allSettled([
    fetch(base + 'datasets/students.json').then(r => r.json()),
    fetch(base + 'datasets/sales.json').then(r => r.json()),
    fetch(base + 'datasets/employees.json').then(r => r.json()),
    fetch(base + 'lessons/matplotlib.json').then(r => r.json()),
    fetch(base + 'lessons/seaborn.json').then(r => r.json()),
    fetch(base + 'lessons/plotly.json').then(r => r.json()),
    fetch(base + 'lessons/wordcloud.json').then(r => r.json()),
    fetch(base + 'lessons/json_visualization.json').then(r => r.json()),
    fetch(base + 'exercises/all.json').then(r => r.json()),
    fetch(base + 'assessments/all.json').then(r => r.json()),
    fetch(base + 'projects/all.json').then(r => r.json()),
  ]);

  if (students.status === 'fulfilled') state.datasets.students = students.value;
  if (sales.status === 'fulfilled') state.datasets.sales = sales.value;
  if (employees.status === 'fulfilled') state.datasets.employees = employees.value;
  if (matplotlibL.status === 'fulfilled') state.lessons.matplotlib = matplotlibL.value;
  if (seabornL.status === 'fulfilled') state.lessons.seaborn = seabornL.value;
  if (plotlyL.status === 'fulfilled') state.lessons.plotly = plotlyL.value;
  if (wordcloudL.status === 'fulfilled') state.lessons.wordcloud = wordcloudL.value;
  if (jsonvizL.status === 'fulfilled') state.lessons.json_visualization = jsonvizL.value;
  if (exercisesData.status === 'fulfilled') state.exercises = exercisesData.value;
  if (assessmentsData.status === 'fulfilled') state.assessments = assessmentsData.value;
  if (projectsData.status === 'fulfilled') state.projects = projectsData.value;
}

// ── Sidebar builder ─────────────────────────────────────────────────────────
function buildSidebar() {
  const modules = ['matplotlib', 'seaborn', 'plotly', 'wordcloud', 'json_visualization'];
  let totalTopics = 0;

  modules.forEach(module => {
    const container = document.getElementById(module + '-items');
    if (!container) return;
    const lessons = state.lessons[module];
    if (!lessons || !lessons.topics) return;

    totalTopics += lessons.topics.length;
    container.innerHTML = '';
    lessons.topics.forEach((topic, idx) => {
      const btn = document.createElement('button');
      btn.className = 'nav-sub-item' + (state.completedTopics.has(`${module}_${idx}`) ? ' completed' : '');
      btn.textContent = topic.title;
      btn.addEventListener('click', () => loadTopic(module, idx));
      container.appendChild(btn);
    });
  });

  // Update stats
  document.getElementById('statTopics').textContent = totalTopics;
  updateProgress();
}

// ── Topic loader ────────────────────────────────────────────────────────────
function loadTopic(module, topicIndex) {
  const lessons = state.lessons[module];
  if (!lessons || !lessons.topics) return;

  const topic = lessons.topics[topicIndex];
  if (!topic) return;

  state.currentModule = module;
  state.currentTopic = topicIndex;
  state.currentLesson = topic;

  // Activate lesson view
  showView('lesson');

  // Mark sidebar active
  document.querySelectorAll('.nav-sub-item').forEach(b => b.classList.remove('active'));
  const container = document.getElementById(module + '-items');
  if (container && container.children[topicIndex]) {
    container.children[topicIndex].classList.add('active');
  }

  // Ensure module group is open
  const group = document.querySelector(`.nav-group-toggle[data-module="${module}"]`)?.closest('.nav-group');
  if (group && !group.classList.contains('open')) {
    document.querySelectorAll('.nav-group.open').forEach(g => g.classList.remove('open'));
    group.classList.add('open');
  }

  // Render theory
  renderTheory(module, topic);

  // Render exercises
  renderTopicExercises(module, topic);

  // Render assessment/quiz
  renderTopicQuiz(module, topic);

  // Load code in editor
  loadCodeInEditor(topic.code || getDefaultCode(module));

  // Clear output
  clearOutput();

  // Mark as visited
  markCompleted(module, topicIndex);
}

function renderTheory(module, topic) {
  const container = document.getElementById('theoryContent');
  if (!container) return;

  container.innerHTML = `
    <div class="theory-content">
      <span class="topic-badge ${module}">${module.replace('_', ' ')}</span>
      <h2>${escHtml(topic.title)}</h2>

      <div class="theory-section">
        <h3>Overview</h3>
        <p>${escHtml(topic.overview || '')}</p>
      </div>

      <div class="theory-section">
        <h3>Beginner Theory</h3>
        <p>${escHtml(topic.beginnerTheory || '')}</p>
      </div>

      ${topic.advancedTheory ? `
      <div class="theory-section">
        <h3>Advanced Theory</h3>
        <p>${escHtml(topic.advancedTheory)}</p>
      </div>` : ''}

      <div class="theory-section">
        <h3>Why It Exists</h3>
        <p>${escHtml(topic.whyItExists || '')}</p>
      </div>

      <div class="theory-section">
        <h3>Real World Example</h3>
        <p>${escHtml(topic.realWorldExample || '')}</p>
      </div>

      <div class="theory-section">
        <h3>Business Example</h3>
        <p>${escHtml(topic.businessExample || '')}</p>
      </div>

      ${topic.explanation && topic.explanation.length ? `
      <div class="theory-section">
        <h3>Code Explanation</h3>
        ${topic.explanation.map(e => `
          <div style="margin-bottom:8px;">
            <code style="background:var(--surface-2);padding:2px 6px;border-radius:3px;font-size:12px;color:var(--primary)">${escHtml(e.code)}</code>
            <p style="font-size:12.5px;color:var(--text-2);margin-top:3px;">${escHtml(e.explanation)}</p>
          </div>
        `).join('')}
      </div>` : ''}

      ${topic.commonMistakes && topic.commonMistakes.length ? `
      <div class="theory-section">
        <h3>Common Mistakes</h3>
        <ul>${topic.commonMistakes.map(m => `<li>${escHtml(m)}</li>`).join('')}</ul>
      </div>` : ''}

      ${topic.debuggingTips && topic.debuggingTips.length ? `
      <div class="theory-section">
        <h3>Debugging Tips</h3>
        <ul>${topic.debuggingTips.map(t => `<li>${escHtml(t)}</li>`).join('')}</ul>
      </div>` : ''}

      ${topic.interviewQuestions && topic.interviewQuestions.length ? `
      <div class="theory-section">
        <h3>Interview Questions</h3>
        <ol>${topic.interviewQuestions.map(q => `<li>${escHtml(q)}</li>`).join('')}</ol>
      </div>` : ''}
    </div>
  `;
}

function renderTopicExercises(module, topic) {
  const container = document.getElementById('exerciseContent');
  if (!container) return;

  const exercises = (topic.practiceExercises || []).concat(topic.challengeExercises || []);
  if (!exercises.length) {
    container.innerHTML = '<div class="empty-state">No exercises for this topic yet.</div>';
    return;
  }

  container.innerHTML = `
    <div style="padding:4px 0;">
      <h3 style="font-size:14px;font-weight:700;margin-bottom:12px;">Practice Exercises</h3>
      ${exercises.map((ex, i) => `
        <div style="margin-bottom:12px;padding:12px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-2);">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
            <span style="font-size:11px;font-weight:700;background:var(--primary-light);color:var(--primary);padding:2px 7px;border-radius:3px;">${i < (topic.practiceExercises||[]).length ? 'PRACTICE' : 'CHALLENGE'}</span>
            <span style="font-size:12.5px;font-weight:600;">${escHtml(ex.title || ex.question || 'Exercise ' + (i+1))}</span>
          </div>
          <p style="font-size:12.5px;color:var(--text-2);line-height:1.5;margin-bottom:8px;">${escHtml(ex.description || ex.question || '')}</p>
          ${ex.hint ? `<div class="callout callout-tip"><span>💡 <strong>Hint:</strong> ${escHtml(ex.hint)}</span></div>` : ''}
          <button class="btn-solve" onclick="loadExerciseCode('${escAttr(ex.starterCode || topic.code || '')}')">Load Starter Code</button>
        </div>
      `).join('')}
    </div>
  `;
}

window.loadExerciseCode = function(code) {
  if (editor) {
    const { EditorView } = window.__cmModules || {};
    if (EditorView) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: decodeURIComponent(code) } });
    }
  }
  // Switch to theory tab showing editor
  showView('lesson');
};

function renderTopicQuiz(module, topic) {
  const container = document.getElementById('assessmentContent');
  if (!container) return;

  const questions = topic.assessmentQuestions || [];
  if (!questions.length) {
    container.innerHTML = '<div class="empty-state">No quiz questions for this topic.</div>';
    return;
  }

  let currentQ = 0;
  let score = 0;
  let answered = [];

  const render = () => {
    const q = questions[currentQ];
    if (!q) {
      // Show results
      container.innerHTML = `
        <div style="padding:16px;text-align:center;">
          <div style="font-size:32px;margin-bottom:8px;">${score >= questions.length * 0.7 ? '🎉' : '📚'}</div>
          <h3 style="font-size:16px;font-weight:700;margin-bottom:6px;">Quiz Complete!</h3>
          <p style="font-size:24px;font-weight:800;color:${score >= questions.length * 0.7 ? 'var(--success)' : 'var(--warning)'};">${score} / ${questions.length}</p>
          <p style="font-size:13px;color:var(--text-2);margin:8px 0;">${score >= questions.length * 0.7 ? 'Excellent! Keep going!' : 'Review the theory and try again.'}</p>
          <button onclick="resetTopicQuiz()" style="margin-top:12px;padding:8px 20px;background:var(--primary);color:white;border:none;border-radius:var(--radius-sm);font-weight:600;cursor:pointer;font-size:13px;">Try Again</button>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div style="padding:8px 0;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <span style="font-size:12px;color:var(--text-3);">Question ${currentQ+1} of ${questions.length}</span>
          <span style="font-size:12px;font-weight:600;color:var(--primary);">Score: ${score}</span>
        </div>
        <p style="font-size:14px;font-weight:500;line-height:1.5;margin-bottom:14px;">${escHtml(q.question)}</p>
        <div class="quiz-options">
          ${(q.options || []).map((opt, oi) => `
            <button class="quiz-option" data-qi="${currentQ}" data-oi="${oi}" onclick="answerTopicQuiz(${oi})">${escHtml(opt)}</button>
          `).join('')}
        </div>
        ${q.type === 'theory' && !q.options ? `
          <button onclick="answerTopicQuiz(0)" style="margin-top:10px;padding:7px 16px;background:var(--primary);color:white;border:none;border-radius:var(--radius-sm);font-size:13px;cursor:pointer;">Continue</button>
        ` : ''}
      </div>
    `;
  };

  window.answerTopicQuiz = function(optionIndex) {
    const q = questions[currentQ];
    if (!q) return;

    const correct = q.correctAnswer !== undefined ? q.correctAnswer : 0;
    const isCorrect = optionIndex === correct;

    // Highlight
    const buttons = container.querySelectorAll('.quiz-option');
    buttons.forEach((btn, i) => {
      btn.onclick = null;
      if (i === correct) btn.classList.add('correct');
      if (i === optionIndex && !isCorrect) btn.classList.add('wrong');
    });

    if (isCorrect) score++;
    answered.push(optionIndex);

    // Next question after delay
    setTimeout(() => {
      currentQ++;
      render();
    }, 1000);
  };

  window.resetTopicQuiz = function() {
    currentQ = 0; score = 0; answered = [];
    render();
  };

  render();
}

// ── Code Editor ─────────────────────────────────────────────────────────────
let cmReady = false;
let pendingCode = null;

async function initEditor() {
  if (cmReady) return;

  try {
    const [
      { EditorView, basicSetup, keymap },
      { python },
      { defaultKeymap, indentWithTab },
    ] = await Promise.all([
      import('https://esm.sh/codemirror@6.0.1'),
      import('https://esm.sh/@codemirror/lang-python@6.1.6'),
      import('https://esm.sh/@codemirror/commands@6.7.1'),
    ]);

    const { EditorState } = await import('https://esm.sh/@codemirror/state@6.4.1');
    const { oneDark } = await import('https://esm.sh/@codemirror/theme-one-dark@6.1.2');

    window.__cmModules = { EditorView, EditorState, oneDark };

    const isDark = () => document.documentElement.getAttribute('data-theme') === 'dark';

    const makeTheme = () => isDark() ? [oneDark] : [];

    const initialCode = pendingCode || getDefaultCode('matplotlib');

    // Live mode extension
    const liveExt = EditorView.updateListener.of((update) => {
      if (!update.docChanged) return;
      if (!state.liveMode) return;
      clearTimeout(state.liveTimer);
      state.liveTimer = setTimeout(() => runCode(), 800);
    });

    editor = new EditorView({
      extensions: [
        basicSetup,
        python(),
        keymap.of([...defaultKeymap, indentWithTab]),
        liveExt,
        ...makeTheme(),
      ],
      doc: initialCode,
      parent: document.getElementById('codeEditor'),
    });

    cmReady = true;

    // Recreate editor when theme toggles so syntax colours update immediately
    const themeBtn = document.getElementById('themeToggle');
    themeBtn.addEventListener('click', () => {
      // Recreate with new theme
      setTimeout(() => {
        if (!editor) return;
        const code = editor.state.doc.toString();
        editor.destroy();
        const newExt = isDark() ? [oneDark] : [];
        editor = new EditorView({
          extensions: [
            basicSetup,
            python(),
            keymap.of([...defaultKeymap, indentWithTab]),
            liveExt,
            ...newExt,
          ],
          doc: code,
          parent: document.getElementById('codeEditor'),
        });
      }, 50);
    });
  } catch (err) {
    console.error('CodeMirror load error:', err);
    // Fallback: plain textarea
    const ta = document.createElement('textarea');
    ta.style.cssText = 'width:100%;height:100%;font-family:var(--font-mono);font-size:13px;padding:12px;border:none;outline:none;background:var(--surface);color:var(--text);resize:none;';
    ta.value = pendingCode || getDefaultCode('matplotlib');
    document.getElementById('codeEditor').appendChild(ta);
    editor = {
      state: { doc: { toString: () => ta.value, length: ta.value.length } },
      dispatch: ({ changes }) => { if (changes?.insert !== undefined) ta.value = changes.insert; },
      destroy: () => ta.remove(),
    };
    ta.addEventListener('input', () => {
      editor.state.doc = { toString: () => ta.value, length: ta.value.length };
    });
  }
}

function initEditorPlaceholder() {
  // Editor loads lazily when lesson view is first shown
}

function loadCodeInEditor(code) {
  if (!cmReady) {
    pendingCode = code;
    // Init editor on first topic load
    initEditor().then(() => {
      if (editor) {
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } });
      }
    });
    return;
  }
  if (editor) {
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } });
  }
}

function resetCode() {
  if (!state.currentLesson) return;
  loadCodeInEditor(state.currentLesson.code || getDefaultCode(state.currentModule));
  clearOutput();
}

function getDefaultCode(module) {
  const defaults = {
    matplotlib: `import matplotlib.pyplot as plt
import numpy as np

x = np.linspace(0, 10, 100)
y = np.sin(x)

plt.figure(figsize=(8, 4))
plt.plot(x, y, color='steelblue', linewidth=2, label='sin(x)')
plt.title('Sine Wave')
plt.xlabel('X')
plt.ylabel('Y')
plt.legend()
plt.grid(True, alpha=0.3)
plt.tight_layout()
plt.show()`,
    seaborn: `import seaborn as sns
import matplotlib.pyplot as plt
import pandas as pd
import numpy as np

# Sample data
np.random.seed(42)
data = pd.DataFrame({
    'score': np.random.normal(70, 15, 100),
    'group': np.random.choice(['A', 'B', 'C'], 100)
})

plt.figure(figsize=(8, 5))
sns.boxplot(data=data, x='group', y='score', palette='Set2')
plt.title('Score Distribution by Group')
plt.tight_layout()
plt.show()`,
    plotly: `import plotly.express as px
import pandas as pd

df = pd.DataFrame({
    'month': ['Jan','Feb','Mar','Apr','May','Jun'],
    'sales': [45000, 52000, 48000, 61000, 58000, 72000],
    'profit': [12000, 15000, 11000, 18000, 16000, 21000]
})

fig = px.bar(df, x='month', y='sales',
             title='Monthly Sales', color='sales',
             color_continuous_scale='Blues')
fig.show()`,
    wordcloud: `from wordcloud import WordCloud
import matplotlib.pyplot as plt

text = """
Python data visualization matplotlib seaborn plotly
charts graphs analytics business intelligence dashboard
data science machine learning statistics visualization
"""

wordcloud = WordCloud(width=800, height=400,
                     background_color='white',
                     colormap='viridis').generate(text)

plt.figure(figsize=(10, 5))
plt.imshow(wordcloud, interpolation='bilinear')
plt.axis('off')
plt.title('Word Cloud', fontsize=16)
plt.tight_layout()
plt.show()`,
    json_visualization: `import json
import pandas as pd
import matplotlib.pyplot as plt

# Sample JSON data
json_data = '''[
  {"name": "Alice", "dept": "Engineering", "salary": 95000},
  {"name": "Bob", "dept": "Marketing", "salary": 72000},
  {"name": "Carol", "dept": "Engineering", "salary": 88000},
  {"name": "David", "dept": "HR", "salary": 65000},
  {"name": "Eve", "dept": "Marketing", "salary": 78000}
]'''

data = json.loads(json_data)
df = pd.DataFrame(data)

avg_salary = df.groupby('dept')['salary'].mean().sort_values()

plt.figure(figsize=(8, 4))
avg_salary.plot(kind='barh', color='steelblue')
plt.title('Average Salary by Department')
plt.xlabel('Average Salary ($)')
plt.tight_layout()
plt.show()`,
  };
  return defaults[module] || defaults.matplotlib;
}

// ── Code Execution ──────────────────────────────────────────────────────────
async function runCode() {
  if (!engine.ready) {
    showToast('Python runtime is still loading. Please wait...', 'warning');
    return;
  }

  const code = editor ? editor.state.doc.toString() : '';
  if (!code.trim()) return;

  const dataset = document.getElementById('datasetSelect').value;
  const runBtn = document.getElementById('btnRun');

  runBtn.classList.add('running');
  runBtn.textContent = '⏳ Running...';

  try {
    const result = await engine.run(code, dataset, state.datasets);
    displayOutput(result, code);
  } catch (err) {
    displayOutput({ images: [], stdout: '', stderr: err.message, error: true }, code);
  } finally {
    runBtn.classList.remove('running');
    runBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg> Run Code';
  }
}

function displayOutput(result, code) {
  // Images
  const vizContainer = document.getElementById('vizContainer');
  if (result.images && result.images.length > 0) {
    vizContainer.innerHTML = result.images.map(img =>
      `<img src="data:image/png;base64,${img}" alt="Chart output" style="max-width:100%;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,0.12);" />`
    ).join('<br/>');
    // Switch to visualization tab
    switchOutputTab('visualization');
  } else if (result.plotly_json) {
    // Render Plotly
    renderPlotly(result.plotly_json);
    switchOutputTab('visualization');
  } else if (!result.error) {
    vizContainer.innerHTML = '<div class="viz-placeholder"><p style="color:var(--text-3);">No chart produced. Check if plt.show() was called or if your code generates a figure.</p></div>';
  }

  // Console
  const consoleOutput = document.getElementById('consoleOutput');
  let consoleHtml = '';
  if (result.stdout) {
    consoleHtml += result.stdout.split('\n').map(line =>
      `<div class="line-out">${escHtml(line)}</div>`
    ).join('');
  }
  if (result.stderr || result.error) {
    const errText = result.stderr || 'An error occurred';
    consoleHtml += `<div class="line-err">${escHtml(errText)}</div>`;
    switchOutputTab('console');
  }
  consoleOutput.innerHTML = consoleHtml || '<span class="console-hint">No console output.</span>';

  // Explanation
  const explanationOutput = document.getElementById('explanationOutput');
  explanationOutput.innerHTML = generateExplanation(code);
}

function renderPlotly(jsonStr) {
  const vizContainer = document.getElementById('vizContainer');

  // Load Plotly if not loaded
  if (!window.Plotly) {
    const script = document.createElement('script');
    script.src = 'https://cdn.plot.ly/plotly-2.35.2.min.js';
    script.onload = () => {
      try {
        const figData = JSON.parse(jsonStr);
        const div = document.createElement('div');
        div.style.width = '100%';
        div.style.minHeight = '350px';
        vizContainer.innerHTML = '';
        vizContainer.appendChild(div);
        window.Plotly.newPlot(div, figData.data || [], figData.layout || {}, { responsive: true });
      } catch (e) {
        console.error('Plotly render error:', e);
      }
    };
    document.head.appendChild(script);
  } else {
    try {
      const figData = JSON.parse(jsonStr);
      const div = document.createElement('div');
      div.style.width = '100%';
      div.style.minHeight = '350px';
      vizContainer.innerHTML = '';
      vizContainer.appendChild(div);
      window.Plotly.newPlot(div, figData.data || [], figData.layout || {}, { responsive: true });
    } catch (e) {
      vizContainer.innerHTML = '<div class="viz-placeholder"><p>Error rendering Plotly chart. Check console.</p></div>';
    }
  }
}

function switchOutputTab(tabName) {
  document.querySelectorAll('.output-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.output-panel').forEach(p => p.classList.remove('active'));
  document.querySelector(`[data-output="${tabName}"]`).classList.add('active');
  document.getElementById(`output-${tabName}`).classList.add('active');
}

function clearOutput() {
  document.getElementById('vizContainer').innerHTML = `
    <div class="viz-placeholder">
      <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.4"><rect x="3" y="3" width="18" height="18" rx="2"/><polyline points="3 9 9 9 12 3 15 9 21 9"/><polyline points="3 15 9 15 12 21 15 15 21 15"/></svg>
      <p>Run your Python code to see the visualization here</p>
      <small>Press <kbd>Ctrl+Enter</kbd> or click Run Code</small>
    </div>`;
  document.getElementById('consoleOutput').innerHTML = '<span class="console-hint">Console output appears here after running code.</span>';
  document.getElementById('explanationOutput').innerHTML = '<span class="explanation-hint">Run code to see a line-by-line explanation of your code.</span>';
}

// ── Code Explanation Engine ──────────────────────────────────────────────────
function generateExplanation(code) {
  const lines = code.split('\n').filter(l => l.trim());
  const explanations = [];

  const rules = [
    // Imports
    { pattern: /^import matplotlib/, explain: 'Imports the matplotlib library — the foundation of Python visualization.' },
    { pattern: /^import matplotlib\.pyplot as plt/, explain: 'Imports matplotlib.pyplot as plt — the primary plotting interface for creating charts.' },
    { pattern: /^import numpy as np/, explain: 'Imports NumPy as np — a powerful library for numerical computations and array operations.' },
    { pattern: /^import pandas as pd/, explain: 'Imports Pandas as pd — essential for data manipulation, DataFrames, and tabular data.' },
    { pattern: /^import seaborn as sns/, explain: 'Imports Seaborn as sns — statistical visualization library built on top of Matplotlib.' },
    { pattern: /^import plotly/, explain: 'Imports Plotly — for creating interactive, web-based charts with zoom and hover support.' },
    { pattern: /^from wordcloud import/, explain: 'Imports WordCloud — for generating word frequency visualizations from text data.' },
    { pattern: /^import json/, explain: 'Imports Python\'s built-in JSON module for parsing and encoding JSON data.' },

    // Figure/Axes
    { pattern: /plt\.figure\(figsize/, explain: 'Creates a new matplotlib figure. figsize=(width, height) sets the chart dimensions in inches.' },
    { pattern: /plt\.figure\(/, explain: 'Creates a new matplotlib Figure object — the top-level container for all plot elements.' },
    { pattern: /plt\.subplot/, explain: 'Creates a subplot — allows multiple charts in a single figure arranged in a grid.' },
    { pattern: /fig, ax = plt\.subplots/, explain: 'Creates a figure and axes objects. fig is the figure, ax is the subplot to draw on.' },
    { pattern: /plt\.subplots\(/, explain: 'Creates a figure with one or more subplots arranged in rows and columns.' },

    // Plot types
    { pattern: /plt\.plot\(/, explain: 'Draws a line plot — connects data points with a line. Ideal for trends over time.' },
    { pattern: /plt\.scatter\(/, explain: 'Draws a scatter plot — shows individual data points. Reveals correlations and clusters.' },
    { pattern: /plt\.bar\(/, explain: 'Creates a vertical bar chart — compares categories using rectangular bars.' },
    { pattern: /plt\.barh\(/, explain: 'Creates a horizontal bar chart — ideal for long category labels or ranking comparisons.' },
    { pattern: /plt\.hist\(/, explain: 'Creates a histogram — shows the frequency distribution of a continuous variable.' },
    { pattern: /plt\.pie\(/, explain: 'Creates a pie chart — shows proportions of a whole as slices.' },
    { pattern: /plt\.boxplot\(/, explain: 'Creates a box plot — shows statistical summary: median, quartiles, and outliers.' },
    { pattern: /plt\.fill_between\(/, explain: 'Fills the area between two curves — creates area plots showing cumulative trends.' },
    { pattern: /plt\.stackplot\(/, explain: 'Creates a stacked area chart — shows cumulative contributions over time.' },
    { pattern: /plt\.annotate\(/, explain: 'Adds an annotation (arrow + text) to highlight a specific data point.' },
    { pattern: /plt\.text\(/, explain: 'Adds text at a specific coordinate in the plot — useful for labeling.' },

    // Labels/Formatting
    { pattern: /plt\.title\(/, explain: 'Sets the chart title — describes what the visualization represents.' },
    { pattern: /plt\.xlabel\(/, explain: 'Labels the X-axis — tells readers what the horizontal axis represents.' },
    { pattern: /plt\.ylabel\(/, explain: 'Labels the Y-axis — tells readers what the vertical axis represents.' },
    { pattern: /plt\.legend\(/, explain: 'Adds a legend — explains which color/marker represents which data series.' },
    { pattern: /plt\.grid\(/, explain: 'Toggles grid lines on the plot — helps readers estimate values more accurately.' },
    { pattern: /plt\.tight_layout\(/, explain: 'Adjusts subplot spacing to prevent overlapping labels and titles.' },
    { pattern: /plt\.show\(/, explain: 'Displays the figure — triggers rendering of all accumulated plot commands.' },
    { pattern: /plt\.savefig\(/, explain: 'Saves the figure to a file. Supports PNG, PDF, SVG formats.' },
    { pattern: /plt\.xticks\(/, explain: 'Customizes the X-axis tick labels — rotation, font size, custom labels.' },
    { pattern: /plt\.yticks\(/, explain: 'Customizes the Y-axis tick marks and labels.' },
    { pattern: /plt\.xlim\(/, explain: 'Sets the X-axis range limits — controls the visible data range.' },
    { pattern: /plt\.ylim\(/, explain: 'Sets the Y-axis range limits — zoom in/out on the data.' },
    { pattern: /plt\.style\.use\(/, explain: 'Applies a built-in style preset to the chart (e.g., seaborn, ggplot, dark_background).' },

    // Seaborn
    { pattern: /sns\.histplot\(/, explain: 'Seaborn histplot — creates a histogram with optional KDE overlay for distribution analysis.' },
    { pattern: /sns\.kdeplot\(/, explain: 'Kernel Density Estimate plot — shows smooth probability distribution of data.' },
    { pattern: /sns\.scatterplot\(/, explain: 'Seaborn scatter plot with hue/size encoding for multivariate analysis.' },
    { pattern: /sns\.pairplot\(/, explain: 'Creates a grid of scatter plots for all pairs of features — great for EDA.' },
    { pattern: /sns\.countplot\(/, explain: 'Bar chart of categorical frequencies — counts occurrences of each category.' },
    { pattern: /sns\.barplot\(/, explain: 'Bar plot with confidence intervals — compares group means with error bars.' },
    { pattern: /sns\.boxplot\(/, explain: 'Seaborn box plot — shows distribution statistics grouped by categories.' },
    { pattern: /sns\.violinplot\(/, explain: 'Violin plot — combines box plot and KDE to show full distribution shape.' },
    { pattern: /sns\.stripplot\(/, explain: 'Strip plot — shows individual data points along a categorical axis.' },
    { pattern: /sns\.swarmplot\(/, explain: 'Swarm plot — like strip plot but avoids point overlap by adjusting positions.' },
    { pattern: /sns\.heatmap\(/, explain: 'Heatmap — visualizes matrix data with color encoding. Perfect for correlation matrices.' },
    { pattern: /sns\.jointplot\(/, explain: 'Joint plot — combines scatter plot with marginal histograms/KDE.' },
    { pattern: /sns\.regplot\(/, explain: 'Regression plot — scatter with fitted regression line and confidence interval.' },
    { pattern: /sns\.set_theme\(/, explain: 'Sets Seaborn global theme — controls style, palette, and font scale.' },
    { pattern: /sns\.set_palette\(/, explain: 'Sets the default color palette for all subsequent Seaborn plots.' },

    // Plotly
    { pattern: /px\.scatter\(/, explain: 'Plotly Express scatter — interactive scatter plot with hover tooltips.' },
    { pattern: /px\.line\(/, explain: 'Plotly Express line chart — interactive time series or trend visualization.' },
    { pattern: /px\.bar\(/, explain: 'Plotly Express bar chart — interactive categorical comparison with hover.' },
    { pattern: /px\.histogram\(/, explain: 'Plotly Express histogram — interactive frequency distribution.' },
    { pattern: /px\.pie\(/, explain: 'Plotly Express pie chart — interactive proportion chart with hover details.' },
    { pattern: /px\.treemap\(/, explain: 'Treemap — shows hierarchical data as nested rectangles sized by value.' },
    { pattern: /px\.sunburst\(/, explain: 'Sunburst chart — radial hierarchy visualization of multi-level data.' },
    { pattern: /fig\.show\(/, explain: 'Renders the Plotly figure — displays it with full interactivity (zoom, pan, hover).' },
    { pattern: /fig\.update_layout\(/, explain: 'Updates figure layout properties like title, axes, margins, and size.' },
    { pattern: /go\.Figure\(/, explain: 'Creates a Plotly Graph Objects Figure — lower-level API for fine-grained control.' },
    { pattern: /go\.Scatter\(/, explain: 'Plotly Graph Object scatter trace — adds a scatter/line series to the figure.' },
    { pattern: /go\.Bar\(/, explain: 'Plotly Graph Object bar trace — adds a bar series to the figure.' },

    // NumPy
    { pattern: /np\.linspace\(/, explain: 'Creates evenly spaced numbers over a range — returns n points from start to stop.' },
    { pattern: /np\.arange\(/, explain: 'Creates an array with evenly spaced values within a given interval.' },
    { pattern: /np\.random\.randn\(/, explain: 'Generates random numbers from the standard normal distribution (mean=0, std=1).' },
    { pattern: /np\.random\.randint\(/, explain: 'Generates random integers within a specified range.' },
    { pattern: /np\.sin\(/, explain: 'Computes the sine of each element — useful for generating wave-shaped data.' },
    { pattern: /np\.cos\(/, explain: 'Computes the cosine of each element.' },
    { pattern: /np\.array\(/, explain: 'Creates a NumPy array — the fundamental data structure for numerical computing.' },

    // Pandas
    { pattern: /pd\.DataFrame\(/, explain: 'Creates a Pandas DataFrame — a 2D labeled data structure with columns of different types.' },
    { pattern: /pd\.read_csv\(/, explain: 'Reads a CSV file into a DataFrame — primary way to load tabular data.' },
    { pattern: /pd\.json_normalize\(/, explain: 'Normalizes semi-structured JSON data into a flat table (DataFrame).' },
    { pattern: /\.groupby\(/, explain: 'Groups the DataFrame by one or more columns — used with aggregation functions like sum(), mean().' },
    { pattern: /\.sort_values\(/, explain: 'Sorts the DataFrame by a column — ascending or descending order.' },
    { pattern: /\.value_counts\(/, explain: 'Counts occurrences of each unique value — useful for categorical frequency analysis.' },
    { pattern: /\.corr\(/, explain: 'Computes the correlation matrix — shows linear relationships between numeric columns (-1 to 1).' },
    { pattern: /\.pivot_table\(/, explain: 'Creates a pivot table — reshapes data by aggregating values across row/column groups.' },
    { pattern: /\.dropna\(/, explain: 'Removes rows with missing values (NaN) — important data cleaning step.' },
    { pattern: /\.fillna\(/, explain: 'Fills missing values with a specified value or method like forward fill.' },

    // WordCloud
    { pattern: /WordCloud\(/, explain: 'Creates a WordCloud generator with customizable width, height, colors, and stopwords.' },
    { pattern: /\.generate\(/, explain: 'Generates the word cloud from a text string — frequency of words determines size.' },
    { pattern: /plt\.imshow\(/, explain: 'Displays an image on the axes — used to render word clouds and images.' },
    { pattern: /plt\.axis\('off'\)/, explain: 'Hides the axis lines and labels — used to display images cleanly.' },

    // JSON
    { pattern: /json\.loads\(/, explain: 'Parses a JSON string into a Python dictionary or list.' },
    { pattern: /json\.dumps\(/, explain: 'Converts a Python object to a JSON string.' },
    { pattern: /json\.load\(/, explain: 'Reads and parses JSON from a file object.' },
  ];

  lines.forEach(line => {
    const stripped = line.trim();
    if (!stripped || stripped.startsWith('#')) return;

    const rule = rules.find(r => r.pattern.test(stripped));
    if (rule) {
      explanations.push({ code: stripped, explanation: rule.explain });
    }
  });

  if (!explanations.length) {
    return '<span class="explanation-hint">No recognized patterns found. Run code containing matplotlib, seaborn, or plotly commands.</span>';
  }

  return explanations.map(e => `
    <div class="explanation-line">
      <code class="line-code">${escHtml(e.code.length > 70 ? e.code.substring(0, 70) + '...' : e.code)}</code>
      <span class="line-desc">${escHtml(e.explanation)}</span>
    </div>
  `).join('');
}

// ── Exercises View ──────────────────────────────────────────────────────────
function buildExercisesView() {
  const grid = document.getElementById('exercisesGrid');
  if (!grid) return;

  const moduleFilter = document.getElementById('exerciseModuleFilter').value;
  const levelFilter = document.getElementById('exerciseLevelFilter').value;

  let exercises = Array.isArray(state.exercises) ? state.exercises : [];

  if (moduleFilter !== 'all') exercises = exercises.filter(e => e.module === moduleFilter);
  if (levelFilter !== 'all') exercises = exercises.filter(e => e.level === levelFilter);

  if (!exercises.length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;padding:32px;">No exercises match the selected filters.</div>';
    return;
  }

  grid.innerHTML = exercises.map((ex, i) => `
    <div class="exercise-card">
      <div class="exercise-card-header">
        <h4>${escHtml(ex.title)}</h4>
        <span class="level-badge ${ex.level}">${ex.level}</span>
      </div>
      <p>${escHtml(ex.description || '').substring(0, 100)}${(ex.description || '').length > 100 ? '...' : ''}</p>
      <div class="exercise-card-footer">
        <span class="module-chip">${escHtml(ex.module.replace('_', ' '))}</span>
        <button class="btn-solve" onclick="openExercise(${i})">Solve</button>
      </div>
    </div>
  `).join('');
}

window.openExercise = function(index) {
  const exercises = Array.isArray(state.exercises) ? state.exercises : [];
  const ex = exercises[index];
  if (!ex) return;

  const overlay = document.createElement('div');
  overlay.className = 'exercise-overlay';
  overlay.innerHTML = `
    <div class="exercise-modal">
      <div class="exercise-modal-header">
        <h3>${escHtml(ex.title)}</h3>
        <button class="btn-close-exercise" onclick="this.closest('.exercise-overlay').remove()">✕</button>
      </div>
      <div class="exercise-modal-body">
        <div style="display:flex;gap:8px;margin-bottom:12px;">
          <span class="level-badge ${ex.level}">${ex.level}</span>
          <span class="module-chip">${escHtml(ex.module.replace('_',' '))}</span>
        </div>
        <p class="exercise-description">${escHtml(ex.description || '')}</p>
        <div class="exercise-instructions">
          <h4>Instructions</h4>
          <ol>${(ex.instructions || []).map(i => `<li>${escHtml(i)}</li>`).join('')}</ol>
        </div>
        ${ex.hint ? `<div class="exercise-hint"><strong>💡 Hint:</strong> ${escHtml(ex.hint)}</div>` : ''}
      </div>
      <div class="exercise-modal-footer">
        <button class="btn-close-exercise" onclick="this.closest('.exercise-overlay').remove()">Close</button>
        <button class="btn-load-exercise" onclick="loadExerciseInEditor('${escAttr(ex.starterCode || '')}', '${escAttr(ex.module || '')}', ${ex.topicIndex || 0}); this.closest('.exercise-overlay').remove()">Open in Editor →</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
};

window.loadExerciseInEditor = function(starterCode, module, topicIndex) {
  if (module && state.lessons[module]) {
    loadTopic(module, topicIndex || 0);
    setTimeout(() => {
      if (starterCode && editor) {
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: decodeURIComponent(starterCode) } });
      }
    }, 300);
  } else {
    showView('lesson');
    setTimeout(() => {
      if (starterCode && editor) {
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: decodeURIComponent(starterCode) } });
      }
    }, 300);
  }
};

// ── Assessments View ─────────────────────────────────────────────────────────
function buildAssessmentsView() {
  const grid = document.getElementById('assessmentsGrid');
  if (!grid) return;

  const assessments = state.assessments;
  if (!assessments || !Object.keys(assessments).length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">Assessment data loading...</div>';
    return;
  }

  const levels = [
    { key: 'beginner', emoji: '🌱', title: 'Beginner Assessment', desc: 'Test your understanding of core visualization concepts and basic Python plotting.' },
    { key: 'intermediate', emoji: '🔥', title: 'Intermediate Assessment', desc: 'Covers statistical visualization, Seaborn, Plotly, and more advanced techniques.' },
    { key: 'advanced', emoji: '🚀', title: 'Advanced Assessment', desc: 'Complex chart types, performance, best practices, and real-world problem solving.' },
  ];

  grid.innerHTML = levels.map(l => {
    const data = assessments[l.key];
    if (!data) return '';
    const count = (data.questions || []).length;
    return `
      <div class="assessment-card">
        <div class="assessment-card-header">
          <div class="assessment-icon ${l.key}">${l.emoji}</div>
          <div>
            <h3>${l.title}</h3>
            <div style="font-size:11px;color:var(--text-3);margin-top:2px;">${count} questions</div>
          </div>
        </div>
        <p>${l.desc}</p>
        <div class="assessment-meta">
          <span class="tag">${count} Questions</span>
          <span class="tag">${l.key}</span>
          <span class="tag">Multiple Choice</span>
        </div>
        <button class="btn-start-quiz" onclick="startAssessment('${l.key}')">Start Quiz</button>
      </div>
    `;
  }).join('');
}

window.startAssessment = function(level) {
  const data = state.assessments[level];
  if (!data || !data.questions) return;

  const questions = data.questions;
  let currentQ = 0;
  let score = 0;
  let userAnswers = [];

  const overlay = document.createElement('div');
  overlay.className = 'quiz-overlay';
  document.body.appendChild(overlay);

  const render = () => {
    if (currentQ >= questions.length) {
      const pct = Math.round((score / questions.length) * 100);
      overlay.innerHTML = `
        <div class="quiz-modal">
          <div class="quiz-modal-header">
            <h3>Assessment Complete!</h3>
            <button class="btn-close-quiz" onclick="this.closest('.quiz-overlay').remove()">✕</button>
          </div>
          <div class="quiz-modal-body" style="text-align:center;padding:32px;">
            <div style="font-size:52px;margin-bottom:12px;">${pct >= 70 ? '🎉' : '📚'}</div>
            <div style="font-size:32px;font-weight:800;color:${pct >= 70 ? 'var(--success)' : 'var(--warning)'};">${pct}%</div>
            <div style="font-size:18px;font-weight:600;margin:8px 0;">${score} / ${questions.length} correct</div>
            <p style="font-size:13.5px;color:var(--text-2);max-width:360px;margin:0 auto 20px;">${pct >= 70 ? 'Excellent work! You have a solid understanding of this level.' : 'Good effort! Review the lesson material and try again to improve your score.'}</p>
          </div>
          <div class="quiz-modal-footer">
            <span class="quiz-score ${pct >= 70 ? 'pass' : 'fail'}">${pct >= 70 ? '✓ Passed' : '✗ Review needed'}</span>
            <div style="display:flex;gap:8px;">
              <button class="btn-retry-q" onclick="this.closest('.quiz-overlay').remove(); startAssessment('${level}')">Retry</button>
              <button class="btn-next-q" onclick="this.closest('.quiz-overlay').remove()">Done</button>
            </div>
          </div>
        </div>`;
      return;
    }

    const q = questions[currentQ];
    overlay.innerHTML = `
      <div class="quiz-modal">
        <div class="quiz-modal-header">
          <h3>${level.charAt(0).toUpperCase() + level.slice(1)} Assessment</h3>
          <button class="btn-close-quiz" onclick="this.closest('.quiz-overlay').remove()">✕</button>
        </div>
        <div class="quiz-modal-body">
          <div style="margin-bottom:16px;">
            <div class="progress-bar-wrap" style="width:100%;height:4px;"><div class="progress-bar" style="width:${(currentQ/questions.length*100).toFixed(0)}%"></div></div>
            <div style="font-size:11px;color:var(--text-3);margin-top:4px;">Question ${currentQ+1} of ${questions.length}</div>
          </div>
          <div class="quiz-question">
            <p><span class="quiz-q-num">Q${currentQ+1}</span>${escHtml(q.question)}</p>
            <div class="quiz-options">
              ${(q.options || []).map((opt, oi) => `
                <div class="quiz-option" onclick="selectAssessmentAnswer(${oi})" data-oi="${oi}">${escHtml(opt)}</div>
              `).join('')}
            </div>
          </div>
        </div>
        <div class="quiz-modal-footer">
          <span style="font-size:13px;color:var(--text-2);">Score: <strong>${score}</strong></span>
          <button id="nextQuizBtn" class="btn-next-q" disabled onclick="advanceAssessment()">Next →</button>
        </div>
      </div>`;

    window.selectAssessmentAnswer = function(optionIndex) {
      const correct = q.correctAnswer;
      const answered = overlay.querySelectorAll('.quiz-option');
      answered.forEach((el, i) => {
        el.onclick = null;
        if (i === correct) el.classList.add('correct');
        if (i === optionIndex && optionIndex !== correct) el.classList.add('wrong');
      });
      if (optionIndex === correct) score++;
      userAnswers.push(optionIndex);
      document.getElementById('nextQuizBtn').disabled = false;
    };

    window.advanceAssessment = function() {
      if (userAnswers.length === currentQ) return; // not answered yet
      currentQ++;
      render();
    };
  };

  render();
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
};

// ── Projects View ────────────────────────────────────────────────────────────
function buildProjectsView() {
  const grid = document.getElementById('projectsGrid');
  if (!grid) return;

  const projects = Array.isArray(state.projects) ? state.projects : [];
  if (!projects.length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">Project data loading...</div>';
    return;
  }

  grid.innerHTML = projects.map((proj, i) => `
    <div class="project-card">
      <div class="project-card-header">
        <div class="project-num">${i + 1}</div>
        <div>
          <h3>${escHtml(proj.title)}</h3>
          <p>${escHtml(proj.subtitle || '')}</p>
        </div>
      </div>
      <div class="project-card-body">
        <p class="project-scenario">${escHtml((proj.scenario || '').substring(0, 120))}${(proj.scenario || '').length > 120 ? '...' : ''}</p>
        <div class="project-requirements">
          <h4>Key Requirements</h4>
          <ul>${(proj.requirements || []).slice(0, 4).map(r => `<li>${escHtml(r)}</li>`).join('')}</ul>
        </div>
      </div>
      <div class="project-card-footer">
        <div class="project-tags">${(proj.tags || []).map(t => `<span class="tag">${escHtml(t)}</span>`).join('')}</div>
        <button class="btn-view-project" onclick="openProject(${i})">View Project →</button>
      </div>
    </div>
  `).join('');
}

window.openProject = function(index) {
  const projects = Array.isArray(state.projects) ? state.projects : [];
  const proj = projects[index];
  if (!proj) return;

  const overlay = document.createElement('div');
  overlay.className = 'project-overlay';
  overlay.innerHTML = `
    <div class="project-modal">
      <div class="project-modal-header">
        <div>
          <h2>${escHtml(proj.title)}</h2>
          <p>${escHtml(proj.subtitle || '')}</p>
        </div>
        <button class="btn-close-project" onclick="this.closest('.project-overlay').remove()">✕</button>
      </div>
      <div class="project-modal-body">
        <h4>Business Scenario</h4>
        <p>${escHtml(proj.scenario || '')}</p>

        <h4>Dataset</h4>
        <p>${escHtml(proj.dataset || '')}</p>

        <h4>Requirements</h4>
        <ul>${(proj.requirements || []).map(r => `<li>${escHtml(r)}</li>`).join('')}</ul>

        <h4>Solution Approach</h4>
        <p>${escHtml(proj.solution || '')}</p>

        <h4>Starter Code</h4>
        <pre>${escHtml(proj.starterCode || '')}</pre>

        <h4>Assessment Criteria</h4>
        <ul>${(proj.assessmentCriteria || []).map(c => `<li>${escHtml(c)}</li>`).join('')}</ul>

        <button class="project-load-btn" onclick="loadProjectCode('${escAttr(proj.starterCode || '')}'); this.closest('.project-overlay').remove()">
          Open in Editor →
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
};

window.loadProjectCode = function(code) {
  showView('lesson');
  setTimeout(() => {
    if (editor && code) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: decodeURIComponent(code) } });
    }
    if (!cmReady) {
      pendingCode = decodeURIComponent(code);
      initEditor();
    }
  }, 200);
};

// ── Progress ─────────────────────────────────────────────────────────────────
function markCompleted(module, topicIndex) {
  const key = `${module}_${topicIndex}`;
  state.completedTopics.add(key);
  localStorage.setItem('dvs_completed', JSON.stringify([...state.completedTopics]));
  updateProgress();

  // Update sidebar item
  const container = document.getElementById(module + '-items');
  if (container && container.children[topicIndex]) {
    container.children[topicIndex].classList.add('completed');
  }

  // Update stat
  document.getElementById('statCompleted').textContent = state.completedTopics.size;
}

function updateProgress() {
  let total = 0;
  ['matplotlib', 'seaborn', 'plotly', 'wordcloud', 'json_visualization'].forEach(m => {
    if (state.lessons[m] && state.lessons[m].topics) total += state.lessons[m].topics.length;
  });

  const completed = state.completedTopics.size;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  const bar = document.getElementById('progressBar');
  const text = document.getElementById('progressText');
  if (bar) bar.style.width = pct + '%';
  if (text) text.textContent = `${completed} / ${total}`;
}

// ── Pyodide Init ────────────────────────────────────────────────────────────
async function startPyodide() {
  const dot = document.getElementById('statusDot');
  const txt = document.getElementById('statusText');

  engine.onStatusChange = (state, message) => {
    if (dot) {
      dot.className = 'status-dot ' + state;
    }
    if (txt) txt.textContent = message;
  };

  try {
    await engine.init();
  } catch (err) {
    console.error('Pyodide init error:', err);
  }
}

// ── Utilities ────────────────────────────────────────────────────────────────
function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escAttr(str) {
  if (!str) return '';
  return encodeURIComponent(String(str));
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.style.cssText = `
    position:fixed;bottom:56px;right:16px;z-index:999;
    background:var(--surface);border:1px solid var(--border);
    border-radius:var(--radius);padding:10px 16px;
    font-size:13px;box-shadow:var(--shadow-md);
    color:var(--text);max-width:320px;
    animation:slide-up 0.2s ease;
  `;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}
