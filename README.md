# ServiceNow Practice Quiz

Quiz estático para as certificações ServiceNow CIS-DF (CMDB & CSDM), CIS-CSM (Customer Service Management) e CIS-HRSD (HR Service Delivery).

## GitHub Pages

Após ativar Pages no repositório (branch `main`, pasta `/`), acesse:

`https://guifamelo.github.io/quiz_cis_df/`

## Local

```bash
python3 -m http.server 8000
```

Abra `http://localhost:8000/index.html`

## Estrutura

- CIS-DF: `cis_df_quiz.html`, `estudo.html`, `pacotes.html`; questões em `questions.json`.
- CIS-CSM: `csm_quiz.html`, `csm_estudo.html`; questões em `src/data/csm/questions.json`.
- CIS-HRSD: `hrsd_quiz.html`, `hrsd_estudo.html`; questões em `src/data/hrsd/questions.json`.
- CSM e HRSD compartilham `src/js/cert-simulados.js` e `src/js/cert-estudo.js`, configurados por `window.CERT` em cada página.
- Validação dos dados: `node scripts/validate-quizzes.mjs`
