# ServiceNow Practice Quiz

Static practice quiz for the ServiceNow CIS-DF (CMDB & CSDM), CIS-CSM (Customer Service Management) and CIS-HRSD (HR Service Delivery) certifications.

## GitHub Pages

With Pages enabled on the repository (branch `main`, folder `/`), open:

`https://guifamelo.github.io/servicenow_quizzes/`

## Local

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000/index.html`

## Structure

- CIS-DF: `cis_df_quiz.html`, `estudo.html`, `pacotes.html`; questions in `questions.json`.
- CIS-CSM: `csm_quiz.html`, `csm_estudo.html`; questions in `src/data/csm/questions.json`.
- CIS-HRSD: `hrsd_quiz.html`, `hrsd_estudo.html`; questions in `src/data/hrsd/questions.json`.
- CSM and HRSD share `src/js/cert-simulados.js` and `src/js/cert-estudo.js`, configured by `window.CERT` on each page.
- Data validation: `node scripts/validate-quizzes.mjs`
