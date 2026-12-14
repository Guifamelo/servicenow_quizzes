// Página de simulados das certificações com banco revisado (CSM, HRSD).
// A página define `window.CERT` antes de carregar este arquivo:
//   id         : prefixo das chaves de sessão ('csm' | 'hrsd')
//   dataDir    : pasta com questions.json e study.json
//   historyKey : chave do histórico da certificação
// Só usa questões com gabarito confirmado (status "reviewed"); as demais
// ficam na página de estudo.
(function(){
  const CERT = window.CERT;
  let ctxRef = null;

  function bestHtml(history, mode){
    const attempts = history.filter(h => h.mode === mode);
    if(!attempts.length) return '<div class="best">Not attempted yet</div>';
    const b = attempts.reduce((best,h)=> h.pctTotal > best.pctTotal ? h : best);
    return `<div class="best">Best: <b>${b.pctTotal}%</b> (${b.score}/${b.total}) · ${new Date(b.ts).toLocaleDateString('en-US')}</div>`;
  }

  function reviewed(bank){
    return bank.filter(q=>q.status === 'reviewed');
  }

  function buildPicker(ctx){
    ctxRef = ctx;
    const {questionBank, studyMeta, history} = ctx;
    const pool = reviewed(questionBank);
    const exam = studyMeta.exam;
    const quotaText = studyMeta.domains
      .filter(d=>exam.quotas[d.code])
      .map(d=>`${escapeHtml(d.short)} ${exam.quotas[d.code]}`)
      .join(' · ');
    return `
      <div class="card mode-picker">
        <h2>Choose a practice exam mode</h2>
        <p class="intro">Practice exams only use the ${pool.length} questions whose answers are confirmed by the official documentation. The others are in the study area.</p>
        <div class="mode-list">
          <div class="mode-item featured">
            <div class="mode-info">
              <strong>Official-format exam</strong>
              <span class="count">${exam.questions} questions · ${exam.minutes} min</span>
              <div class="desc">Questions drawn per domain in the exam's proportions (${quotaText}). ${exam.minutes}-minute countdown; when it reaches zero, the exam is submitted.</div>
              ${bestHtml(history, CERT.id + '-exam')}
            </div>
            <button type="button" class="btn-start" onclick="window.__certStart('exam')">Start</button>
          </div>
          <div class="mode-item">
            <div class="mode-info">
              <strong>All questions</strong>
              <span class="count">${pool.length} questions</span>
              <div class="desc">Every reviewed question, in random order on each attempt.</div>
              ${bestHtml(history, CERT.id + '-all')}
            </div>
            <button type="button" class="btn-start" onclick="window.__certStart('all')">Start</button>
          </div>
        </div>
        <div class="btn-row" style="margin-top:16px;">
          <button class="btn-secondary" onclick="showHistory()">View history</button>
        </div>
      </div>`;
  }

  function examIds(bank, exam){
    const ids = [];
    for(const [domain, quota] of Object.entries(exam.quotas)){
      const pool = reviewed(bank).filter(q=>q.domain === domain);
      if(pool.length < quota) throw new Error('Not enough reviewed questions in domain ' + domain);
      ids.push(...shuffle(pool).slice(0, quota).map(q=>q.id));
    }
    return ids;
  }

  window.__certStart = function(kind){
    if(!ctxRef) return;
    const {questionBank, studyMeta} = ctxRef;
    const mode = CERT.id + '-' + kind;
    if(kind === 'exam'){
      try {
        startTestWithIds(mode, examIds(questionBank, studyMeta.exam), { timeLimitMs: studyMeta.exam.minutes * 60 * 1000 });
      } catch(e){ alert(e.message); }
    } else {
      startTestWithIds(mode, reviewed(questionBank).map(q=>q.id));
    }
  };

  window.QUIZ_PAGE = {
    pageId: CERT.id + '-simulados',
    sessionKey: CERT.id + '_session_simulados_v1',
    historyKey: CERT.historyKey,
    questionsUrl: CERT.dataDir + '/questions.json',
    studyUrl: CERT.dataDir + '/study.json',
    subtitle: 'Practice exams',
    loadData: async function(){ /* sem quizzes fixos */ },
    getModeLabel: function(mode){
      if(mode === CERT.id + '-exam') return 'Official-format exam';
      if(mode === CERT.id + '-all') return 'All questions';
      return null;
    },
    buildPicker: buildPicker
  };
})();
