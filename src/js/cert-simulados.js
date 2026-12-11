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
    if(!attempts.length) return '<div class="best">Nunca feito</div>';
    const b = attempts.reduce((best,h)=> h.pctTotal > best.pctTotal ? h : best);
    return `<div class="best">Melhor: <b>${b.pctTotal}%</b> (${b.score}/${b.total}) · ${new Date(b.ts).toLocaleDateString('pt-BR')}</div>`;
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
        <h2>Escolha o modo de simulado</h2>
        <p class="intro">Os simulados usam só as ${pool.length} questões com gabarito confirmado na documentação oficial. As demais ficam na área de estudo.</p>
        <div class="mode-list">
          <div class="mode-item featured">
            <div class="mode-info">
              <strong>Exame no formato oficial</strong>
              <span class="count">${exam.questions} questões · ${exam.minutes} min</span>
              <div class="desc">Questões sorteadas por domínio na proporção do exame (${quotaText}). Contagem regressiva de ${exam.minutes} minutos; ao zerar, o exame é entregue.</div>
              ${bestHtml(history, CERT.id + '-exam')}
            </div>
            <button type="button" class="btn-start" onclick="window.__certStart('exam')">Iniciar</button>
          </div>
          <div class="mode-item">
            <div class="mode-info">
              <strong>Todas as questões</strong>
              <span class="count">${pool.length} questões</span>
              <div class="desc">Todas as questões revisadas, em ordem aleatória a cada tentativa.</div>
              ${bestHtml(history, CERT.id + '-all')}
            </div>
            <button type="button" class="btn-start" onclick="window.__certStart('all')">Iniciar</button>
          </div>
        </div>
        <div class="btn-row" style="margin-top:16px;">
          <button class="btn-secondary" onclick="showHistory()">Ver histórico</button>
        </div>
      </div>`;
  }

  function examIds(bank, exam){
    const ids = [];
    for(const [domain, quota] of Object.entries(exam.quotas)){
      const pool = reviewed(bank).filter(q=>q.domain === domain);
      if(pool.length < quota) throw new Error('Questões revisadas insuficientes no domínio ' + domain);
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
    subtitle: 'Simulados',
    loadData: async function(){ /* sem quizzes fixos */ },
    getModeLabel: function(mode){
      if(mode === CERT.id + '-exam') return 'Exame no formato oficial';
      if(mode === CERT.id + '-all') return 'Todas as questões';
      return null;
    },
    buildPicker: buildPicker
  };
})();
