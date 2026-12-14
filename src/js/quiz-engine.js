// Motor compartilhado do quiz. Cada página define `window.QUIZ_PAGE` antes de
// carregar este arquivo para personalizar o seletor de modos:
//   pageId      : identificador da página ('simulados' | 'estudo')
//   sessionKey  : chave do localStorage para a sessão em andamento
//   buildPicker : (ctx) => html da tela inicial (opcional; padrão = 5 simulados)
//   getModeLabel: (modeId) => rótulo legível (opcional)
//   loadData    : async () => carrega dados extras (opcional; padrão = quizzes fixos)
//   quizFiles   : nomes dos quizzes fixos em src/data/quizzes/ (padrão = 30/40/50/75)
//   questionsUrl: banco de questões (padrão = questions.json do CIS-DF)
//   studyUrl    : metadados de domínios (padrão = src/data/study.json)
//   historyKey  : chave do histórico, separada por certificação
const PAGE = window.QUIZ_PAGE || {};
const HISTORY_KEY = PAGE.historyKey || 'cisdf_quiz_history_v2';
const SESSION_KEY = PAGE.sessionKey || 'cisdf_session_v1';
const QUESTIONS_URL = PAGE.questionsUrl || 'questions.json';
const STUDY_URL = PAGE.studyUrl || 'src/data/study.json';
const MAX_HISTORY = 15;
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

let questionBank = [];
let quizConfigs = [];
let studyMeta = { domains: [], phases: [], pairs: [], levels: [] };
let questions = [];
let current = 0;
let score = 0;
let answered = [];
let correctFlags = [];
let selections = [];

let sessionState = 'idle'; // idle | running | stopped | finished
let sessionMode = 'full'; // full | wrong-only
let timerInterval = null;
let timerStartedAt = null;
let timerElapsedMs = 0;
let timeLimitMs = 0; // 0 = sem limite (cronômetro crescente)
let historySaved = false;

const quizArea = document.getElementById('quizArea');
const resultsArea = document.getElementById('resultsArea');

async function loadQuestions(){
  try {
    const res = await fetch(QUESTIONS_URL, {cache:'no-cache'});
    if(!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    questionBank = data.questions || [];
    validateFullQuestionBank();
    await loadStudyMeta();
    if(typeof PAGE.loadData === 'function') await PAGE.loadData();
    else await loadQuizConfigs();
    if(data.meta){
      document.querySelector('header h1').textContent = data.meta.title;
      const sub = document.querySelector('header .sub');
      if(sub) sub.textContent = PAGE.subtitle || data.meta.subtitle || 'CMDB & CSDM';
    }
    const saved = readSavedSession();
    if(saved) showResumePrompt(saved);
    else showIdleScreen();
    updateHeaderControls();
  } catch(e){
    quizArea.innerHTML = '<div class="card load-error"><p><strong>Could not load the quiz data.</strong></p><p>' + escapeHtml(e.message || String(e)) + '</p><p>Open the quiz through a local server:</p><p><code>python3 -m http.server</code></p></div>';
  }
}

function validateFullQuestionBank(){
  const ids = questionBank.map(q=>q.id);
  const unique = new Set(ids);
  if(ids.length !== unique.size){
    throw new Error('The question bank contains duplicate IDs.');
  }
}

async function loadStudyMeta(){
  const res = await fetch(STUDY_URL, {cache:'no-cache'});
  if(!res.ok) throw new Error('Could not load study.json');
  studyMeta = await res.json();
  const codes = new Set(studyMeta.domains.map(d=>d.code));
  const missing = questionBank.filter(q=>!codes.has(q.domain));
  if(missing.length){
    throw new Error('Questions without a valid domain: ' + missing.slice(0,3).map(q=>q.id).join(', '));
  }
}

function getDomainName(code){
  const d = studyMeta.domains.find(x=>x.code === code);
  return d ? d.name : code;
}

// Monta a lista de questões a partir de IDs (mantém a ordem recebida).
function questionsFromIds(ids){
  const bankMap = new Map(questionBank.map(q=>[q.id, q]));
  return ids.map(id=>bankMap.get(id)).filter(Boolean);
}

// Ponto de entrada genérico usado pela página de estudo.
// opts.timeLimitMs: limite de tempo do teste (contagem regressiva; entrega ao zerar).
function startTestWithIds(modeId, ids, opts){
  const list = questionsFromIds(ids);
  if(!list.length){
    alert('No questions available for this mode.');
    return;
  }
  startTest(modeId, list, opts);
}

async function loadQuizConfigs(){
  const files = PAGE.quizFiles || ['quiz-30','quiz-40','quiz-50','quiz-75'];
  const bankIds = new Set(questionBank.map(q=>q.id));
  quizConfigs = [];
  for(const file of files){
    const res = await fetch('src/data/quizzes/' + file + '.json', {cache:'no-cache'});
    if(!res.ok) throw new Error('Could not load ' + file + '.json');
    const cfg = await res.json();
    validateQuizConfig(cfg, bankIds);
    quizConfigs.push(cfg);
  }
}

function validateQuizConfig(cfg, bankIds){
  if(!cfg || !cfg.id || !cfg.title || !Array.isArray(cfg.questionIds)){
    throw new Error('Invalid configuration: ' + (cfg && cfg.id ? cfg.id : 'unknown'));
  }
  const unique = new Set(cfg.questionIds);
  if(unique.size !== cfg.questionIds.length){
    throw new Error(cfg.id + ' contains duplicate IDs.');
  }
  const missing = cfg.questionIds.filter(id=>!bankIds.has(id));
  if(missing.length){
    throw new Error(cfg.id + ' references missing IDs: ' + missing.slice(0,3).join(', '));
  }
  if(cfg.questionCount && cfg.questionCount !== cfg.questionIds.length){
    throw new Error(cfg.id + ' has an inconsistent questionCount.');
  }
}

// Rótulo legível para qualquer modo (desta página ou de outra, via histórico).
function getModeLabelFor(mode){
  if(mode === 'wrong-only') return 'Wrong answers only';
  if(mode === 'full') return 'Full Quiz';
  const cfg = quizConfigs.find(c=>c.id === mode);
  if(cfg) return cfg.title;
  if(typeof PAGE.getModeLabel === 'function'){
    const custom = PAGE.getModeLabel(mode);
    if(custom) return custom;
  }
  // Modos da página de estudo, resolvidos pelo metadado compartilhado.
  const [kind, value] = String(mode).split(':');
  if(kind === 'domain') return 'Domain: ' + getDomainName(value);
  if(kind === 'pair'){
    const p = studyMeta.pairs.find(x=>x.id === value);
    return 'Pair: ' + (p ? p.title : value);
  }
  if(kind === 'level'){
    const l = studyMeta.levels.find(x=>x.code === value);
    return 'Level: ' + (l ? l.name : value);
  }
  if(kind === 'tag') return 'Tag: ' + (mode.slice(4));
  return mode;
}

function getModeLabel(){
  return getModeLabelFor(sessionMode);
}

function buildModePickerHtml(){
  let html = `
    <div class="card mode-picker">
      <h2>Choose a quiz mode</h2>
      <p class="intro">Select the set of questions you want to practice. In the partial modes the questions are always the same; only the order changes on each attempt.</p>
      <div class="mode-list">
        <div class="mode-item featured">
          <div class="mode-info">
            <strong>Full Quiz</strong>
            <span class="count">${questionBank.length} questions</span>
            <div class="desc">Every question in the bank, in random order on each attempt.</div>
          </div>
          <button type="button" class="btn-start" onclick="startTestFromConfig('full')">Start</button>
        </div>`;
  quizConfigs.forEach(cfg=>{
    html += `
        <div class="mode-item">
          <div class="mode-info">
            <strong>${escapeHtml(cfg.title)}</strong>
            <span class="count">${cfg.questionIds.length} questions</span>
            <div class="desc">${escapeHtml(cfg.description || '')}</div>
          </div>
          <button type="button" class="btn-start" onclick="startTestFromConfig('${escapeAttr(cfg.id)}')">Start</button>
        </div>`;
  });
  html += `
      </div>
      <div class="btn-row" style="margin-top:16px;">
        <button class="btn-secondary" onclick="showHistory()">View history</button>
      </div>
    </div>`;
  return html;
}

function showIdleScreen(){
  sessionState = 'idle';
  historySaved = false;
  clearSession();
  stopTimer();
  timerElapsedMs = 0;
  timeLimitMs = 0;
  updateTimerDisplay();
  quizArea.style.display = 'block';
  resultsArea.style.display = 'none';
  quizArea.innerHTML = typeof PAGE.buildPicker === 'function'
    ? PAGE.buildPicker({ questionBank, studyMeta, quizConfigs, history: getHistory() })
    : buildModePickerHtml();
  document.getElementById('qNumLabel').textContent = '0';
  document.getElementById('qTotalLabel').textContent = questionBank.length;
  document.getElementById('scoreLabel').textContent = '0';
  document.getElementById('progressBar').style.width = '0%';
}

function startTestFromConfig(configId){
  if(configId === 'full'){
    startTest('full');
    return;
  }
  const cfg = quizConfigs.find(c=>c.id === configId);
  if(!cfg) return;
  const bankMap = new Map(questionBank.map(q=>[q.id, q]));
  const questionList = cfg.questionIds.map(id=>bankMap.get(id));
  startTest(configId, questionList);
}

function startTest(mode, questionList, opts){
  if(!questionBank.length) return;
  stopTimer();
  sessionState = 'running';
  sessionMode = mode || 'full';
  timeLimitMs = (opts && opts.timeLimitMs) || 0;
  historySaved = false;

  if(questionList && questionList.length){
    questions = shuffle(questionList.slice());
  } else {
    questions = shuffle(questionBank.slice());
    if(questions.length !== questionBank.length){
      console.error('Full Quiz: unexpected count', questions.length, questionBank.length);
    }
  }

  current = 0;
  score = 0;
  answered = new Array(questions.length).fill(false);
  correctFlags = new Array(questions.length).fill(false);
  selections = new Array(questions.length).fill(null);
  timerStartedAt = Date.now();
  timerElapsedMs = 0;
  startTimer();

  quizArea.style.display = 'block';
  resultsArea.style.display = 'none';
  document.getElementById('qTotalLabel').textContent = questions.length;
  updateHeaderControls();
  goTo(0);
  saveSession();
}

function getCurrentElapsedMs(){
  if(sessionState === 'running' && timerStartedAt){
    return Date.now() - timerStartedAt;
  }
  return timerElapsedMs;
}

function saveSession(){
  if(sessionState !== 'running' || !questions.length) return;
  try {
    const data = {
      version: 1,
      savedAt: Date.now(),
      sessionState: 'running',
      sessionMode,
      timerElapsedMs: getCurrentElapsedMs(),
      timeLimitMs,
      current,
      score,
      questionIds: questions.map(q=>q.id),
      answered,
      correctFlags,
      selections,
      historySaved
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(data));
  } catch(e){ /* storage full or private mode */ }
}

function clearSession(){
  localStorage.removeItem(SESSION_KEY);
}

function readSavedSession(){
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if(!raw) return null;
    const data = JSON.parse(raw);
    if(!data || data.version !== 1 || data.sessionState !== 'running') return null;
    if(Date.now() - data.savedAt > SESSION_MAX_AGE_MS){
      clearSession();
      return null;
    }
    if(!Array.isArray(data.questionIds) || !data.questionIds.length) return null;
    const bankIds = new Set(questionBank.map(q=>q.id));
    if(!data.questionIds.every(id=>bankIds.has(id))){
      clearSession();
      return null;
    }
    const n = data.questionIds.length;
    if(data.answered.length !== n || data.correctFlags.length !== n || data.selections.length !== n){
      clearSession();
      return null;
    }
    return data;
  } catch(e){
    clearSession();
    return null;
  }
}

function showResumePrompt(saved){
  sessionState = 'idle';
  stopTimer();
  const awayMs = Date.now() - saved.savedAt;
  const totalMs = saved.timerElapsedMs + awayMs;
  const answeredCount = saved.answered.filter(Boolean).length;
  quizArea.style.display = 'block';
  resultsArea.style.display = 'none';
  quizArea.innerHTML = `
    <div class="card start-screen">
      <h2 style="margin-top:0;font-size:18px;">Test in progress</h2>
      <p style="color:var(--muted);line-height:1.6;">
        Saved on ${new Date(saved.savedAt).toLocaleString('en-US')}<br>
        Mode: <strong>${escapeHtml(getModeLabelFor(saved.sessionMode))}</strong><br>
        Question <strong>${saved.current + 1}</strong> / ${saved.questionIds.length}<br>
        Answered: <strong>${answeredCount}</strong> · Correct: <strong>${saved.score}</strong><br>
        ${saved.timeLimitMs
          ? (totalMs >= saved.timeLimitMs
              ? '<strong>The exam time is up.</strong> If you continue, the exam will be submitted.'
              : `Time remaining: <strong>${formatDuration(saved.timeLimitMs - totalMs)}</strong>`)
          : `Time: <strong>${formatDuration(totalMs)}</strong>`}
      </p>
      <div class="btn-row" style="justify-content:center;">
        <button class="btn-primary" onclick="restoreSession()">Continue test</button>
        <button class="btn-secondary" onclick="discardSavedSession()">Discard and start over</button>
      </div>
    </div>`;
  document.getElementById('qNumLabel').textContent = saved.current + 1;
  document.getElementById('qTotalLabel').textContent = saved.questionIds.length;
  document.getElementById('scoreLabel').textContent = saved.score;
  document.getElementById('progressBar').style.width = saved.questionIds.length
    ? Math.round((answeredCount / saved.questionIds.length) * 100) + '%'
    : '0%';
  window.__pendingSession = saved;
}

function restoreSession(){
  const saved = window.__pendingSession || readSavedSession();
  if(!saved) { showIdleScreen(); updateHeaderControls(); return; }
  window.__pendingSession = null;

  const bankMap = new Map(questionBank.map(q=>[q.id, q]));
  questions = saved.questionIds.map(id=>bankMap.get(id));
  sessionState = 'running';
  sessionMode = saved.sessionMode || 'full';
  timeLimitMs = saved.timeLimitMs || 0;
  historySaved = !!saved.historySaved;
  current = saved.current;
  score = saved.score;
  answered = saved.answered.slice();
  correctFlags = saved.correctFlags.slice();
  selections = saved.selections.slice();

  const awayMs = Date.now() - saved.savedAt;
  const totalElapsed = saved.timerElapsedMs + awayMs;
  timerStartedAt = Date.now() - totalElapsed;
  timerElapsedMs = totalElapsed;
  startTimer();

  quizArea.style.display = 'block';
  resultsArea.style.display = 'none';
  document.getElementById('qTotalLabel').textContent = questions.length;
  updateHeaderControls();
  if(timeLimitMs && totalElapsed >= timeLimitMs){
    finishByTimeLimit();
    return;
  }
  goTo(current);
  saveSession();
}

function discardSavedSession(){
  window.__pendingSession = null;
  clearSession();
  showIdleScreen();
  updateHeaderControls();
}

function retryWrongOnly(){
  const wrongQs = questions.filter((q,i)=> answered[i] && !correctFlags[i]);
  if(!wrongQs.length){
    alert('No wrong answers to retry.');
    return;
  }
  startTest('wrong-only', wrongQs);
}

function stopTest(){
  if(sessionState !== 'running') return;
  if(!confirm('End the test now?')) return;
  stopTimer();
  sessionState = 'stopped';
  clearSession();
  saveAttemptHistory();
  updateHeaderControls();
  showPostTestNotice('Test ended. Generate the report to see your performance.');
}

function finishTestNaturally(){
  if(sessionState !== 'running') return;
  stopTimer();
  sessionState = 'finished';
  clearSession();
  saveAttemptHistory();
  updateHeaderControls();
  showPostTestNotice('Test completed! Generate the report to see your performance.');
}

function finishByTimeLimit(){
  if(sessionState !== 'running') return;
  stopTimer();
  timerElapsedMs = timeLimitMs;
  updateTimerDisplay();
  sessionState = 'finished';
  clearSession();
  saveAttemptHistory();
  updateHeaderControls();
  showPostTestNotice('Time is up! The exam was submitted. Unanswered questions count as wrong in the total.');
}

function showPostTestNotice(message){
  quizArea.style.display = 'block';
  resultsArea.style.display = 'none';
  const stats = computeStats();
  quizArea.innerHTML = `
    <div class="card start-screen">
      <p>${escapeHtml(message)}</p>
      <p style="color:var(--muted);font-size:14px;">
        Time: <strong>${formatDuration(timerElapsedMs)}</strong><br>
        Answered: <strong>${stats.answeredCount}</strong> / ${stats.total}<br>
        Correct: <strong>${stats.score}</strong>
      </p>
      <div class="btn-row" style="justify-content:center;">
        <button class="btn-primary" onclick="generateReport()">Generate report</button>
        ${stats.wrongItems.length ? '<button class="btn-secondary" onclick="retryWrongOnly()">Wrong answers only</button>' : ''}
        <button class="btn-secondary" onclick="showIdleScreen(); updateHeaderControls();">New test</button>
      </div>
    </div>`;
}

function computeStats(){
  const total = questions.length;
  const answeredCount = answered.filter(Boolean).length;
  const wrongItems = [];
  questions.forEach((q,i)=>{
    if(answered[i] && !correctFlags[i]){
      wrongItems.push({q,i,selection:selections[i]});
    }
  });
  const pctAnswered = answeredCount > 0 ? Math.round((score / answeredCount) * 100) : 0;
  const pctTotal = total > 0 ? Math.round((score / total) * 100) : 0;
  return {total, answeredCount, score, wrongItems, pctAnswered, pctTotal, byDomain: computeByDomain()};
}

// Desempenho por domínio para as questões deste teste.
function computeByDomain(){
  const map = {};
  questions.forEach((q,i)=>{
    const code = q.domain || 'sem-dominio';
    if(!map[code]) map[code] = { code, total:0, answered:0, correct:0 };
    map[code].total++;
    if(answered[i]){
      map[code].answered++;
      if(correctFlags[i]) map[code].correct++;
    }
  });
  const order = studyMeta.domains.map(d=>d.code);
  return Object.values(map)
    .map(d=>({ ...d, pct: d.answered ? Math.round((d.correct / d.answered) * 100) : null }))
    .sort((a,b)=>order.indexOf(a.code) - order.indexOf(b.code));
}

function buildDomainTableHtml(byDomain){
  if(!byDomain || !byDomain.length) return '';
  let rows = '';
  byDomain.forEach(d=>{
    const pctText = d.pct === null ? '—' : d.pct + '%';
    const cls = d.pct === null ? '' : (d.pct >= 70 ? 'good' : (d.pct >= 50 ? 'mid' : 'bad'));
    rows += `<tr>
      <td>${escapeHtml(getDomainName(d.code))}</td>
      <td class="num">${d.correct}/${d.answered}</td>
      <td class="num">${d.total}</td>
      <td class="num pct ${cls}">${pctText}</td>
    </tr>`;
  });
  return `
    <h3 style="text-align:left;font-size:16px;margin:18px 0 8px;">Score by domain</h3>
    <table class="domain-table">
      <thead><tr><th>Domain</th><th class="num">Correct</th><th class="num">In test</th><th class="num">%</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function generateReport(){
  if(sessionState !== 'stopped' && sessionState !== 'finished') return;
  if(!historySaved) saveAttemptHistory();

  const stats = computeStats();
  quizArea.style.display = 'none';
  resultsArea.style.display = 'block';

  let wrongHtml = '';
  if(!stats.wrongItems.length){
    wrongHtml = '<p style="color:var(--sn-green);font-weight:600;">No wrong answers among the questions you answered.</p>';
  } else {
    stats.wrongItems.forEach(({q,i,selection})=>{
      wrongHtml += `<div class="review-item bad">
        <div class="qn">Question ${i+1}</div>
        <div>${escapeHtml(q.text.split('\n')[0])}</div>
        <div class="ans">${escapeHtml(formatUserAnswer(q, selection))}</div>
      </div>`;
    });
  }

  resultsArea.innerHTML = `
    <div class="card results">
      <h2>Test report</h2>
      <div class="report-meta">
        ${new Date().toLocaleString('en-US')} · Time: ${formatDuration(timerElapsedMs)}<br>
        Mode: ${escapeHtml(getModeLabel())} ·
        Answered: ${stats.answeredCount} / ${stats.total} · Correct: ${stats.score}
      </div>
      <div class="score-grid">
        <div class="score-box">
          <div class="pct">${stats.pctAnswered}%</div>
          <div class="lbl">Of answered questions<br>${stats.score} / ${stats.answeredCount} correct</div>
        </div>
        <div class="score-box">
          <div class="pct">${stats.pctTotal}%</div>
          <div class="lbl">Of all questions<br>${stats.score} / ${stats.total} correct</div>
        </div>
      </div>
      <div class="btn-row" style="justify-content:center;margin-bottom:20px;">
        ${stats.wrongItems.length ? '<button class="btn-primary" onclick="retryWrongOnly()">Retry wrong answers</button>' : ''}
        <button class="btn-secondary" onclick="window.print()">Print</button>
        <button class="btn-secondary" onclick="showIdleScreen(); updateHeaderControls();">New test</button>
      </div>
      ${buildDomainTableHtml(stats.byDomain)}
      <h3 style="text-align:left;font-size:16px;margin:18px 0 10px;">Wrong answers (${stats.wrongItems.length})</h3>
      <div style="text-align:left;">${wrongHtml}</div>
    </div>`;

  updateHeaderControls();
}

function formatUserAnswer(q, selection){
  if(!selection) return 'No answer recorded.';
  if(q.type === 'match'){
    return 'Incorrect matching answers.';
  }
  const labels = selection.map(l=>{
    const opt = q.options.find(o=>o.l === l);
    return opt ? (l + '. ' + opt.t) : l;
  });
  const correctText = q.options.filter(o=>q.correct.includes(o.l)).map(o=>o.l+'. '+o.t).join(' | ');
  return 'Your answer: ' + labels.join(' | ') + ' · Correct: ' + correctText;
}

function saveAttemptHistory(){
  if(historySaved || (sessionState !== 'stopped' && sessionState !== 'finished')) return;
  const stats = computeStats();
  const entry = {
    ts: Date.now(),
    durationMs: timerElapsedMs,
    page: PAGE.pageId || 'simulados',
    mode: sessionMode,
    modeLabel: getModeLabel(),
    state: sessionState,
    total: stats.total,
    answered: stats.answeredCount,
    score: stats.score,
    pctAnswered: stats.pctAnswered,
    pctTotal: stats.pctTotal,
    wrongIds: stats.wrongItems.map(x=>x.q.id),
    byDomain: stats.byDomain.map(d=>({ code:d.code, total:d.total, answered:d.answered, correct:d.correct, pct:d.pct }))
  };
  let hist = getHistory();
  hist.unshift(entry);
  if(hist.length > MAX_HISTORY) hist = hist.slice(0, MAX_HISTORY);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(hist));
  historySaved = true;
}

function getHistory(){
  try{
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  }catch(e){ return []; }
}

function showHistory(){
  const hist = getHistory();
  quizArea.style.display = 'block';
  resultsArea.style.display = 'none';

  let listHtml = '';
  if(!hist.length){
    listHtml = '<div class="history-empty">No attempts recorded yet.</div>';
  } else {
    hist.forEach((a,i)=>{
      const date = new Date(a.ts).toLocaleString('en-US');
      // Rótulos antigos foram gravados em português; o rótulo atual do modo tem prioridade.
      const modeLabel = getModeLabelFor(a.mode);
      const label = modeLabel !== a.mode ? modeLabel : (a.modeLabel || a.mode);
      listHtml += `<div class="history-item">
        <strong>#${i+1}</strong> · ${date}<br>
        Time: ${formatDuration(a.durationMs)} ·
        ${escapeHtml(label)} ·
        ${a.score}/${a.total} correct<br>
        <strong>${a.pctAnswered}%</strong> of answered ·
        <strong>${a.pctTotal}%</strong> of total ·
        ${a.wrongIds.length} wrong
      </div>`;
    });
  }

  quizArea.innerHTML = `
    <div class="card">
      <h2 style="margin-top:0;font-size:18px;">History (last ${MAX_HISTORY})</h2>
      ${listHtml}
      <div class="btn-row" style="margin-top:16px;">
        <button class="btn-secondary" onclick="showIdleScreen(); updateHeaderControls();">Back</button>
        ${hist.length ? '<button class="btn-danger" onclick="clearHistory()">Clear history</button>' : ''}
      </div>
    </div>`;
}

function clearHistory(){
  if(!confirm('Clear the entire history?')) return;
  localStorage.removeItem(HISTORY_KEY);
  showHistory();
}

function startTimer(){
  if(timerInterval){
    clearInterval(timerInterval);
    timerInterval = null;
  }
  updateTimerDisplay();
  timerInterval = setInterval(()=>{
    if(!timerStartedAt) return;
    timerElapsedMs = Date.now() - timerStartedAt;
    updateTimerDisplay();
    if(timeLimitMs && timerElapsedMs >= timeLimitMs) finishByTimeLimit();
  }, 1000);
}

function stopTimer(){
  if(timerInterval){
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if(timerStartedAt){
    timerElapsedMs = Date.now() - timerStartedAt;
    timerStartedAt = null;
  }
  updateTimerDisplay();
}

function updateTimerDisplay(){
  const el = document.getElementById('timerDisplay');
  if(timeLimitMs){
    const left = Math.max(0, timeLimitMs - timerElapsedMs);
    // Arredonda para cima para não mostrar 00:00:00 com tempo ainda restante.
    el.textContent = formatDuration(Math.ceil(left / 1000) * 1000);
    el.classList.toggle('low', left <= 5 * 60 * 1000);
  } else {
    el.textContent = formatDuration(timerElapsedMs);
    el.classList.remove('low');
  }
}

function formatDuration(ms){
  if(!Number.isFinite(ms) || ms < 0) ms = 0;
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return String(hours).padStart(2,'0') + ':' +
         String(minutes).padStart(2,'0') + ':' +
         String(seconds).padStart(2,'0');
}

function updateHeaderControls(){
  const running = sessionState === 'running';
  const postTest = sessionState === 'stopped' || sessionState === 'finished';
  const stats = postTest || running ? computeStats() : {wrongItems:[]};

  document.getElementById('startTestBtn').classList.toggle('hidden', running || postTest);
  document.getElementById('stopTestBtn').classList.toggle('hidden', !running);
  document.getElementById('reportBtn').classList.toggle('hidden', !postTest);
  document.getElementById('retryWrongBtn').classList.toggle('hidden', !postTest || !stats.wrongItems.length);
  document.getElementById('historyBtn').classList.toggle('hidden', running);
}

function initTheme(){
  const saved = localStorage.getItem('cisdf-theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved === 'dark' ? 'dark' : 'light');
  updateThemeButton();
}

function toggleTheme(){
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const next = isDark ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('cisdf-theme', next);
  updateThemeButton();
}

function updateThemeButton(){
  const btn = document.getElementById('themeToggle');
  if(!btn) return;
  btn.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? '☀️ Light' : '🌙 Dark';
}

function shuffle(arr){
  const a = arr.slice();
  for(let i=a.length-1;i>0;i--){
    const j = Math.floor(Math.random()*(i+1));
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}

function isSessionLocked(){
  return sessionState === 'stopped' || sessionState === 'finished';
}

function renderQuestion(idx){
  if(isSessionLocked()) return;

  const q = questions[idx];
  document.getElementById('qNumLabel').textContent = idx+1;
  document.getElementById('scoreLabel').textContent = score;
  updateProgressBar();

  let html = '<div class="card">';
  html += `<div class="qmeta">Question ${idx+1} of ${questions.length}${sessionMode === 'wrong-only' ? ' · wrong answers only' : ''}${q.type==='multi' ? ' · select ' + q.correct.length + ' options' : ''}${q.type==='match' ? ' · matching' : ''}</div>`;
  html += `<div class="qtext">${escapeHtml(q.text)}</div>`;

  if(q.type==='single'){
    html += '<div class="instruction">Choose 1 option</div>';
    q.options.forEach(opt=>{
      html += `<div class="option" data-letter="${opt.l}" onclick="selectSingle(${idx},'${opt.l}')">
        <div class="letter">${opt.l}</div><div>${escapeHtml(opt.t)}</div></div>`;
    });
  } else if(q.type==='multi'){
    html += `<div class="instruction">Choose ${q.correct.length} options</div>`;
    q.options.forEach(opt=>{
      html += `<div class="option multi" data-letter="${opt.l}" onclick="selectMulti(${idx},'${opt.l}')">
        <div class="letter">${opt.l}</div><div>${escapeHtml(opt.t)}</div></div>`;
    });
  } else if(q.type==='match'){
    html += '<div class="instruction">Match each item to its description</div>';
    const allDescs = shuffle(q.pairs.map(p=>p.desc).concat(q.distractors||[]));
    if(!selections[idx]) selections[idx] = new Array(q.pairs.length).fill('');
    q.pairs.forEach((p, pi)=>{
      html += `<div class="match-row" id="row-${idx}-${pi}"><div class="item">${escapeHtml(p.item)}</div>
        <select id="sel-${idx}-${pi}" onchange="selectMatch(${idx},${pi},this.value)">
          <option value="">-- choose a description --</option>`;
      allDescs.forEach(d=>{
        const chosen = selections[idx][pi]===d ? 'selected' : '';
        html += `<option value="${escapeAttr(d)}" ${chosen}>${escapeHtml(d)}</option>`;
      });
      html += `</select></div>`;
    });
  }

  html += '<div id="feedbackArea"></div>';
  html += '<div class="btn-row">';
  if(!answered[idx]){
    html += `<button class="btn-primary" id="submitBtn" onclick="submitAnswer(${idx})" disabled>Check answer</button>`;
  } else if(idx < questions.length-1){
    html += `<button class="btn-primary" onclick="goTo(${idx+1})">Next question →</button>`;
  } else {
    html += `<button class="btn-primary" onclick="finishTestNaturally()">Finish test</button>`;
  }
  if(idx>0){
    html += `<button class="btn-secondary" onclick="goTo(${idx-1})">← Back</button>`;
  }
  html += '</div>';

  html += '<div class="jump">';
  for(let i=0;i<questions.length;i++){
    let cls = '';
    if(i===idx) cls='current';
    else if(answered[i]) cls = correctFlags[i] ? 'correct' : 'wrong';
    html += `<button class="${cls}" onclick="goTo(${i})">${i+1}</button>`;
  }
  html += '</div></div>';

  quizArea.innerHTML = html;

  if(answered[idx]){
    renderFeedback(idx);
    lockOptions(idx);
  } else {
    restorePendingSelection(idx);
  }
}

function restorePendingSelection(idx){
  const q = questions[idx];
  const sel = selections[idx];
  if(!sel) return;
  const submitBtn = document.getElementById('submitBtn');
  if(q.type === 'single'){
    if(sel[0]){
      const el = document.querySelector(`#quizArea .option[data-letter="${sel[0]}"]`);
      if(el) el.classList.add('selected');
      if(submitBtn) submitBtn.disabled = false;
    }
  } else if(q.type === 'multi'){
    sel.forEach(letter=>{
      const el = document.querySelector(`#quizArea .option[data-letter="${letter}"]`);
      if(el) el.classList.add('selected');
    });
    if(submitBtn) submitBtn.disabled = sel.length !== q.correct.length;
  } else if(q.type === 'match'){
    const allFilled = sel.every(v=>v && v.length>0);
    if(submitBtn) submitBtn.disabled = !allFilled;
  }
}

function updateProgressBar(){
  const doneCount = answered.filter(Boolean).length;
  document.getElementById('progressBar').style.width = questions.length
    ? Math.round((doneCount / questions.length) * 100) + '%'
    : '0%';
}

function selectSingle(idx, letter){
  if(answered[idx] || isSessionLocked()) return;
  selections[idx] = [letter];
  document.querySelectorAll('#quizArea .option').forEach(el=>el.classList.remove('selected'));
  document.querySelector(`#quizArea .option[data-letter="${letter}"]`).classList.add('selected');
  document.getElementById('submitBtn').disabled = false;
  saveSession();
}

function selectMulti(idx, letter){
  if(answered[idx] || isSessionLocked()) return;
  const q = questions[idx];
  if(!selections[idx]) selections[idx] = [];
  const pos = selections[idx].indexOf(letter);
  const el = document.querySelector(`#quizArea .option[data-letter="${letter}"]`);
  if(pos>=0){
    selections[idx].splice(pos,1);
    el.classList.remove('selected');
  } else {
    if(selections[idx].length >= q.correct.length){
      const oldest = selections[idx].shift();
      const oldEl = document.querySelector(`#quizArea .option[data-letter="${oldest}"]`);
      if(oldEl) oldEl.classList.remove('selected');
    }
    selections[idx].push(letter);
    el.classList.add('selected');
  }
  document.getElementById('submitBtn').disabled = selections[idx].length !== q.correct.length;
  saveSession();
}

function selectMatch(idx, pairIndex, value){
  if(answered[idx] || isSessionLocked()) return;
  selections[idx][pairIndex] = value;
  const allFilled = selections[idx].every(v=>v && v.length>0);
  document.getElementById('submitBtn').disabled = !allFilled;
  saveSession();
}

function submitAnswer(idx){
  if(answered[idx] || isSessionLocked()) return;
  const q = questions[idx];
  answered[idx] = true;
  let isCorrect = false;

  if(q.type==='single'){
    isCorrect = selections[idx][0] === q.correct[0];
  } else if(q.type==='multi'){
    const sel = selections[idx].slice().sort();
    const cor = q.correct.slice().sort();
    isCorrect = sel.length===cor.length && sel.every((v,i)=>v===cor[i]);
  } else if(q.type==='match'){
    isCorrect = q.pairs.every((p,pi)=>selections[idx][pi]===p.desc);
  }

  correctFlags[idx] = isCorrect;
  if(isCorrect) score++;
  document.getElementById('scoreLabel').textContent = score;
  updateProgressBar();
  lockOptions(idx);
  renderFeedback(idx);
  refreshJump();

  const submitBtn = document.getElementById('submitBtn');
  if(submitBtn){
    if(idx < questions.length-1){
      submitBtn.outerHTML = `<button class="btn-primary" onclick="goTo(${idx+1})">Next question →</button>`;
    } else {
      submitBtn.outerHTML = `<button class="btn-primary" onclick="finishTestNaturally()">Finish test</button>`;
    }
  }
  saveSession();
}

function lockOptions(idx){
  const q = questions[idx];
  if(q.type==='single' || q.type==='multi'){
    document.querySelectorAll('#quizArea .option').forEach(el=>{
      el.classList.add('disabled');
      el.onclick = null;
      const letter = el.getAttribute('data-letter');
      if(q.correct.includes(letter)) el.classList.add('correct');
      else if(selections[idx] && selections[idx].includes(letter)) el.classList.add('incorrect');
    });
  } else if(q.type==='match'){
    q.pairs.forEach((p,pi)=>{
      const sel = document.getElementById(`sel-${idx}-${pi}`);
      const row = document.getElementById(`row-${idx}-${pi}`);
      if(sel){
        sel.disabled = true;
        row.classList.add(selections[idx][pi]===p.desc ? 'correct' : 'incorrect');
      }
    });
  }
}

function renderFeedback(idx){
  const q = questions[idx];
  const isCorrect = correctFlags[idx];
  let html = `<div class="feedback ${isCorrect?'right':'wrong'}">`;
  html += `<div class="verdict ${isCorrect?'right-text':'wrong-text'}">${isCorrect ? '✓ Correct' : '✗ Not quite'}</div>`;
  if(q.type!=='match'){
    const correctText = q.options.filter(o=>q.correct.includes(o.l)).map(o=>o.l+'. '+o.t).join(' | ');
    html += `<div><b>Correct answer:</b> ${escapeHtml(correctText)}</div>`;
  }
  if(q.answerNote) html += `<div class="answer-note">${escapeHtml(q.answerNote)}</div>`;
  if(q.explanation) html += `<div style="margin-top:8px;">${escapeHtml(q.explanation)}</div>`;
  if(q.analogy) html += `<div class="analogy"><b>Think of it this way:</b> ${escapeHtml(q.analogy)}</div>`;
  html += buildDocsHtml(q.docs);
  html += '</div>';
  document.getElementById('feedbackArea').innerHTML = html;
}

// Links de documentação oficial; só aceita URLs https.
function buildDocsHtml(docs){
  if(!Array.isArray(docs)) return '';
  const links = docs
    .filter(d=>d && typeof d.url === 'string' && /^https:\/\//.test(d.url))
    .map(d=>`<a href="${escapeAttr(d.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(d.title || d.url)}</a>`);
  if(!links.length) return '';
  return `<div class="docs-links"><b>Official documentation:</b> ${links.join(' · ')}</div>`;
}

function refreshJump(){
  document.querySelectorAll('.jump button').forEach((btn,i)=>{
    if(i===current) btn.className = 'current';
    else if(answered[i]) btn.className = correctFlags[i] ? 'correct' : 'wrong';
    else btn.className = '';
  });
}

function goTo(idx){
  if(isSessionLocked()) return;
  current = idx;
  renderQuestion(idx);
  saveSession();
}

function escapeHtml(str){
  if(!str) return '';
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
}
function escapeAttr(str){
  return str.replace(/&/g,'&amp;').replace(/"/g,'&quot;');
}

window.addEventListener('pagehide', ()=>{
  if(sessionState === 'running') saveSession();
});
document.addEventListener('visibilitychange', ()=>{
  if(document.visibilityState === 'hidden' && sessionState === 'running') saveSession();
});

initTheme();
loadQuestions();
