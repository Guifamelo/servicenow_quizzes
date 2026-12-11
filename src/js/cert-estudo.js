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
      label: 'Não confirmadas',
      intro: 'Questões cuja resposta é apenas sugerida: a documentação oficial não a confirma por completo. Elas não entram nos simulados. Estude-as com cautela e leia o aviso que aparece junto da resposta.'
    },
    historicas: {
      status: 'legacy',
      label: 'Históricas',
      intro: 'Questões sobre funcionalidades antigas ou descontinuadas. A resposta descreve o comportamento antigo; o produto atual pode ser diferente. Elas não entram nos simulados.'
    },
    emaberto: {
      status: 'open',
      label: 'Em aberto',
      readOnly: true,
      intro: 'Questões que circulam nos simulados, mas para as quais nenhuma alternativa foi confirmada pela documentação oficial. Não valem como quiz: leia o enunciado, o motivo da dúvida e consulte os links oficiais.'
    }
  };

  function bestHtml(history, mode){
    const attempts = history.filter(h => h.mode === mode);
    if(!attempts.length) return '<div class="best">Nunca feito</div>';
    const b = attempts.reduce((best,h)=> h.pctTotal > best.pctTotal ? h : best);
    return `<div class="best">Melhor: <b>${b.pctTotal}%</b> (${b.score}/${b.total}) · ${new Date(b.ts).toLocaleDateString('pt-BR')}</div>`;
  }

  function reviewedWhere(bank, fn){
    return bank.filter(q=>q.status === 'reviewed' && fn(q));
  }

  function officialDomains(studyMeta){
    return studyMeta.domains.filter(d=>!d.extra);
  }

  function tabsHtml(bank){
    const tabs = [['dominios','Domínios do exame'], ['temas','Temas']];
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
    let html = '<p class="intro">Os domínios do exame, com o peso de cada um na prova. Comece pelos de maior peso. A ordem das questões muda a cada tentativa.</p><div class="mode-list">';
    officialDomains(studyMeta).forEach(d=>{
      const count = reviewedWhere(questionBank, q=>q.domain === d.code).length;
      const mode = 'domain:' + d.code;
      html += `
        <div class="mode-item">
          <div class="mode-info">
            <strong>${escapeHtml(d.name)}</strong>
            <span class="count">${count} questões · ${d.weight}% do exame</span>
            ${bestHtml(history, mode)}
          </div>
          <button type="button" class="btn-start" onclick="window.__studyStart('${mode}')">Iniciar</button>
        </div>`;
    });
    return html + '</div>';
  }

  function temasHtml(ctx){
    const {questionBank, studyMeta, history} = ctx;
    let html = '<p class="intro">Assuntos menores dentro de cada domínio, para revisar um tema específico de cada vez.</p>';
    officialDomains(studyMeta).forEach(d=>{
      html += `<div class="phase"><div class="phase-title">${escapeHtml(d.name)} · ${d.weight}%</div><div class="mode-list">`;
      studyMeta.themes.filter(t=>t.domain === d.code).forEach(t=>{
        const count = reviewedWhere(questionBank, q=>q.theme === t.id).length;
        const mode = 'theme:' + t.id;
        html += `
          <div class="mode-item">
            <div class="mode-info">
              <strong>${escapeHtml(t.title)}</strong>
              <span class="count">${count} questões</span>
              ${bestHtml(history, mode)}
            </div>
            <button type="button" class="btn-start" onclick="window.__studyStart('${mode}')" ${count?'':'disabled'}>Iniciar</button>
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
      <div class="answer-note"><b>Por que está em aberto:</b> ${escapeHtml(q.explanation)}</div>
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
    html += `<div class="btn-row" style="margin-bottom:6px;"><button class="btn-primary" onclick="window.__studyStart('${cfg.status}')" ${list.length?'':'disabled'}>Praticar ${escapeHtml(cfg.label.toLowerCase())} (${list.length})</button></div>`;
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
        <h2>Estudo por tema</h2>
        ${tabsHtml(ctx.questionBank)}
        <div class="study-section">${body}</div>
        <div class="btn-row" style="margin-top:16px;">
          <button class="btn-secondary" onclick="showHistory()">Ver histórico</button>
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
    subtitle: 'Estudo por tema',
    loadData: async function(){ /* sem quizzes fixos */ },
    getModeLabel: function(mode){
      if(mode === 'unconfirmed') return 'Não confirmadas';
      if(mode === 'legacy') return 'Históricas';
      if(mode === CERT.id + '-exam') return 'Exame no formato oficial';
      if(mode === CERT.id + '-all') return 'Todas as questões';
      if(String(mode).startsWith('theme:')){
        const t = (studyMeta.themes || []).find(x=>x.id === mode.slice(6));
        return 'Tema: ' + (t ? t.title : mode.slice(6));
      }
      return null;
    },
    buildPicker: buildPicker
  };
})();
