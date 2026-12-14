// Página de estudo por tema das certificações com banco revisado (CSM, HRSD).
// A página define `window.CERT` antes de carregar este arquivo (ver cert-simulados.js).
// Os modos por domínio e por tema usam só as questões revisadas. As não confirmadas
// e as históricas têm abas próprias, com aviso; as em aberto são só para leitura.
(function(){
  const CERT = window.CERT;
  let activeTab = 'dominios';
  let ctxRef = null;

  const STATUS_TABS = {
    naoconfirmadas: {
      status: 'unconfirmed',
      label: 'Unconfirmed',
      intro: 'Questions whose answer is only suggested: the official documentation does not fully confirm it. They are not used in practice exams. Study them carefully and read the note shown with the answer.'
    },
    historicas: {
      status: 'legacy',
      label: 'Legacy',
      intro: 'Questions about older or deprecated features. The answer describes the old behavior; the current product may differ. They are not used in practice exams.'
    },
    emaberto: {
      status: 'open',
      label: 'Open',
      readOnly: true,
      intro: 'Questions found in mock exams for which no option is confirmed by the official documentation. They are not scored: read the question, why it is unresolved, and the official links.'
    }
  };

  function bestHtml(history, mode){
    const attempts = history.filter(h => h.mode === mode);
    if(!attempts.length) return '<div class="best">Not attempted yet</div>';
    const b = attempts.reduce((best,h)=> h.pctTotal > best.pctTotal ? h : best);
    return `<div class="best">Best: <b>${b.pctTotal}%</b> (${b.score}/${b.total}) · ${new Date(b.ts).toLocaleDateString('en-US')}</div>`;
  }

  function reviewedWhere(bank, fn){
    return bank.filter(q=>q.status === 'reviewed' && fn(q));
  }

  function officialDomains(studyMeta){
    return studyMeta.domains.filter(d=>!d.extra);
  }

  function tabsHtml(bank){
    const tabs = [['dominios','Exam domains'], ['temas','Themes']];
    for(const [id, cfg] of Object.entries(STATUS_TABS)){
      const n = bank.filter(q=>q.status === cfg.status).length;
      if(n) tabs.push([id, `${cfg.label} (${n})`]);
    }
    return '<div class="study-tabs">' + tabs.map(([id,label])=>
      `<button type="button" class="${activeTab===id?'active':''}" onclick="window.__studySetTab('${id}')">${label}</button>`
    ).join('') + '</div>';
  }

  function dominiosHtml(ctx){
    const {questionBank, studyMeta, history} = ctx;
    let html = '<p class="intro">The exam domains, with the weight of each one. Start with the heaviest. The question order changes on each attempt.</p><div class="mode-list">';
    officialDomains(studyMeta).forEach(d=>{
      const count = reviewedWhere(questionBank, q=>q.domain === d.code).length;
      const mode = 'domain:' + d.code;
      html += `
        <div class="mode-item">
          <div class="mode-info">
            <strong>${escapeHtml(d.name)}</strong>
            <span class="count">${count} questions · ${d.weight}% of the exam</span>
            ${bestHtml(history, mode)}
          </div>
          <button type="button" class="btn-start" onclick="window.__studyStart('${mode}')">Start</button>
        </div>`;
    });
    return html + '</div>';
  }

  function temasHtml(ctx){
    const {questionBank, studyMeta, history} = ctx;
    let html = '<p class="intro">Smaller topics within each domain, to review one theme at a time.</p>';
    officialDomains(studyMeta).forEach(d=>{
      html += `<div class="phase"><div class="phase-title">${escapeHtml(d.name)} · ${d.weight}%</div><div class="mode-list">`;
      studyMeta.themes.filter(t=>t.domain === d.code).forEach(t=>{
        const count = reviewedWhere(questionBank, q=>q.theme === t.id).length;
        const mode = 'theme:' + t.id;
        html += `
          <div class="mode-item">
            <div class="mode-info">
              <strong>${escapeHtml(t.title)}</strong>
              <span class="count">${count} questions</span>
              ${bestHtml(history, mode)}
            </div>
            <button type="button" class="btn-start" onclick="window.__studyStart('${mode}')" ${count?'':'disabled'}>Start</button>
          </div>`;
      });
      html += '</div></div>';
    });
    return html;
  }

  function itemMeta(q, studyMeta){
    const d = studyMeta.domains.find(x=>x.code === q.domain);
    return `${escapeHtml(q.id)} <span class="meta">· ${escapeHtml(d ? d.short : q.domain)} · ${escapeHtml(q.topic || '')}</span>`;
  }

  function readOnlyItemHtml(q, studyMeta){
    const options = q.options.map(o=>`<li><b>${escapeHtml(o.l)}.</b> ${escapeHtml(o.t)}</li>`).join('');
    return `<details class="review-item open-item">
      <summary><div class="qn">${itemMeta(q, studyMeta)}</div><div>${escapeHtml(q.text)}</div></summary>
      <ul class="open-options">${options}</ul>
      <div class="answer-note"><b>Why it is open:</b> ${escapeHtml(q.explanation)}</div>
      ${buildDocsHtml(q.docs)}
    </details>`;
  }

  function statusHtml(ctx, cfg){
    const {questionBank, studyMeta, history} = ctx;
    const list = questionBank.filter(q=>q.status === cfg.status);
    let html = `<p class="intro">${escapeHtml(cfg.intro)}</p>`;
    if(cfg.readOnly){
      return html + list.map(q=>readOnlyItemHtml(q, studyMeta)).join('');
    }
    html += `<div class="btn-row" style="margin-bottom:6px;"><button class="btn-primary" onclick="window.__studyStart('${cfg.status}')" ${list.length?'':'disabled'}>Practice ${escapeHtml(cfg.label.toLowerCase())} questions (${list.length})</button></div>`;
    html += bestHtml(history, cfg.status).replace('class="best"', 'class="best" style="margin-bottom:12px;font-size:12px;color:var(--muted);"');
    list.forEach(q=>{
      html += `<div class="review-item">
        <div class="qn">${itemMeta(q, studyMeta)}</div>
        <div>${escapeHtml(q.text)}</div>
      </div>`;
    });
    return html;
  }

  function buildPicker(ctx){
    ctxRef = ctx;
    let body = '';
    if(activeTab === 'dominios') body = dominiosHtml(ctx);
    else if(activeTab === 'temas') body = temasHtml(ctx);
    else body = statusHtml(ctx, STATUS_TABS[activeTab]);
    return `
      <div class="card mode-picker">
        <h2>Study by theme</h2>
        ${tabsHtml(ctx.questionBank)}
        <div class="study-section">${body}</div>
        <div class="btn-row" style="margin-top:16px;">
          <button class="btn-secondary" onclick="showHistory()">View history</button>
        </div>
      </div>`;
  }

  window.__studySetTab = function(tab){
    activeTab = tab;
    if(ctxRef) document.getElementById('quizArea').innerHTML = buildPicker(ctxRef);
  };

  window.__studyStart = function(mode){
    const bank = ctxRef ? ctxRef.questionBank : [];
    const sep = mode.indexOf(':');
    const kind = sep < 0 ? mode : mode.slice(0, sep);
    const value = sep < 0 ? null : mode.slice(sep + 1);
    let list = [];
    if(kind === 'domain') list = reviewedWhere(bank, q=>q.domain === value);
    else if(kind === 'theme') list = reviewedWhere(bank, q=>q.theme === value);
    else if(kind === 'unconfirmed' || kind === 'legacy') list = bank.filter(q=>q.status === kind);
    startTestWithIds(mode, list.map(q=>q.id)); // o motor embaralha a ordem em startTest()
  };

  window.QUIZ_PAGE = {
    pageId: CERT.id + '-estudo',
    sessionKey: CERT.id + '_session_estudo_v1',
    historyKey: CERT.historyKey,
    questionsUrl: CERT.dataDir + '/questions.json',
    studyUrl: CERT.dataDir + '/study.json',
    subtitle: 'Study by theme',
    loadData: async function(){ /* sem quizzes fixos */ },
    getModeLabel: function(mode){
      if(mode === 'unconfirmed') return 'Unconfirmed';
      if(mode === 'legacy') return 'Legacy';
      if(mode === CERT.id + '-exam') return 'Official-format exam';
      if(mode === CERT.id + '-all') return 'All questions';
      if(String(mode).startsWith('theme:')){
        const t = (studyMeta.themes || []).find(x=>x.id === mode.slice(6));
        return 'Theme: ' + (t ? t.title : mode.slice(6));
      }
      return null;
    },
    buildPicker: buildPicker
  };
})();
