import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const bank = JSON.parse(fs.readFileSync(path.join(root, 'questions.json'), 'utf8')).questions;
const bankIds = new Set(bank.map((q) => q.id));
const bankMap = new Map(bank.map((q) => [q.id, q]));
let failures = 0;
const fail = (...msg) => { failures++; console.error('  FALHA:', ...msg); };

console.log('=== Validação dos modos de quiz ===\n');
console.log('Quiz Completo:', bank.length, 'questões,', bankIds.size, 'IDs únicos');

if (bank.length !== bankIds.size) {
  console.error('FALHA: banco principal com IDs duplicados');
  process.exit(1);
}

const configs = ['quiz-30', 'quiz-40', 'quiz-50', 'quiz-75'];

for (const id of configs) {
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'src/data/quizzes', id + '.json'), 'utf8'));
  const unique = new Set(cfg.questionIds);
  const missing = cfg.questionIds.filter((qid) => !bankIds.has(qid));
  const expected = Number(id.split('-')[1]);

  console.log(`\n${cfg.title}:`);
  console.log('  IDs:', cfg.questionIds.length, '| únicos:', unique.size, '| esperado:', expected);
  if (cfg.questionIds.length !== expected) fail('contagem errada');
  if (unique.size !== cfg.questionIds.length) fail('IDs duplicados');
  if (missing.length) fail('IDs inexistentes', missing);
}

console.log('\n=== Pacotes de 65 (Rota C) ===');
const packs = ['pacote-1', 'pacote-2', 'pacote-3'].map((id) =>
  JSON.parse(fs.readFileSync(path.join(root, 'src/data/quizzes', id + '.json'), 'utf8')));
const seen = new Map();
for (const p of packs) {
  if (p.questionIds.length !== 65) fail(p.id, 'deve ter 65 questões, tem', p.questionIds.length);
  if (p.questionCount !== p.questionIds.length) fail(p.id, 'questionCount inconsistente');
  for (const qid of p.questionIds) {
    if (!bankIds.has(qid)) fail(p.id, 'ID inexistente', qid);
    if (seen.has(qid)) fail(qid, 'aparece em', seen.get(qid), 'e', p.id);
    seen.set(qid, p.id);
  }
  const doms = {};
  p.questionIds.forEach((qid) => { const d = bankMap.get(qid)?.domain; doms[d] = (doms[d] || 0) + 1; });
  console.log(`  ${p.id}: ${p.questionIds.length} questões |`, Object.entries(doms).map(([d, n]) => `${d} ${n}`).join(', '));
}
const uncovered = bank.filter((q) => !seen.has(q.id)).map((q) => q.id);
if (uncovered.length) fail('questões fora dos pacotes:', uncovered);
console.log('  Cobertura:', seen.size, '/', bank.length, '| sem repetição entre pacotes:', seen.size === packs.reduce((a, p) => a + p.questionIds.length, 0));

console.log('\n=== Simulação de ordem aleatória (2 tentativas quiz-30) ===');
const cfg30 = JSON.parse(fs.readFileSync(path.join(root, 'src/data/quizzes/quiz-30.json'), 'utf8'));
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const run1 = shuffle(cfg30.questionIds);
const run2 = shuffle(cfg30.questionIds);
const sameSet = run1.slice().sort().join() === cfg30.questionIds.slice().sort().join();
const sameOrder = run1.join() === run2.join();
console.log('  Mesmo conjunto de IDs:', sameSet);
console.log('  Ordem diferente entre tentativas:', !sameOrder);

// ---------------------------------------------------------------------------
// Classificação (Rota B — estudo)
// ---------------------------------------------------------------------------
console.log('\n=== Validação da classificação (src/data/study.json) ===');
const study = JSON.parse(fs.readFileSync(path.join(root, 'src/data/study.json'), 'utf8'));
const domainCodes = new Set(study.domains.map((d) => d.code));
const levelCodes = new Set(study.levels.map((l) => l.code));
const pairIds = new Set(study.pairs.map((p) => p.id));

// Fases cobrem cada domínio exatamente uma vez
const phaseDomains = study.phases.flatMap((p) => p.domains);
if (phaseDomains.length !== domainCodes.size || new Set(phaseDomains).size !== phaseDomains.length
    || phaseDomains.some((c) => !domainCodes.has(c))) {
  fail('fases não cobrem cada domínio exatamente uma vez', phaseDomains);
} else {
  console.log('  Fases:', study.phases.length, '| domínios cobertos:', phaseDomains.length);
}

const byDomain = {};
const byLevel = {};
const byPair = {};
const review = [];
const duplicates = [];

for (const q of bank) {
  if (!q.domain || !domainCodes.has(q.domain)) fail(q.id, 'domínio inválido:', q.domain);
  else byDomain[q.domain] = (byDomain[q.domain] || 0) + 1;

  if (!q.level || !levelCodes.has(q.level)) fail(q.id, 'nível inválido:', q.level);
  else byLevel[q.level] = (byLevel[q.level] || 0) + 1;

  if (!Array.isArray(q.tags) || !q.tags.length) fail(q.id, 'sem tags');
  else if (new Set(q.tags).size !== q.tags.length) fail(q.id, 'tags repetidas');

  if (q.pair !== undefined) {
    if (!pairIds.has(q.pair)) fail(q.id, 'par inexistente:', q.pair);
    else byPair[q.pair] = (byPair[q.pair] || 0) + 1;
  }

  if (q.duplicateOf !== undefined) {
    const orig = bankMap.get(q.duplicateOf);
    if (!orig) fail(q.id, 'duplicateOf aponta para ID inexistente:', q.duplicateOf);
    else {
      if (orig.duplicateOf) fail(q.id, 'cadeia de duplicatas (original também é duplicata)');
      if (!/^q2-/.test(q.id) || !/^q1-/.test(q.duplicateOf)) fail(q.id, 'duplicateOf deve estar na cópia q2-* apontando para q1-*');
      if (orig.domain !== q.domain) fail(q.id, 'domínio difere do original', orig.domain, q.domain);
      duplicates.push([q.id, q.duplicateOf]);
    }
  }

  if (q.review !== undefined) {
    if (q.review !== true) fail(q.id, 'review deve ser true quando presente');
    if (!q.reviewNote || typeof q.reviewNote !== 'string') fail(q.id, 'review sem reviewNote');
    review.push(q.id);
  } else if (q.reviewNote) {
    fail(q.id, 'reviewNote sem review: true');
  }
}

// Todo par declarado em study.json precisa ter pelo menos 2 questões
for (const p of study.pairs) {
  if ((byPair[p.id] || 0) < 2) fail('par', p.id, 'tem menos de 2 questões');
}
// Todo domínio precisa ter pelo menos 1 questão
for (const code of domainCodes) {
  if (!byDomain[code]) fail('domínio', code, 'sem questões');
}

const total = Object.values(byDomain).reduce((a, b) => a + b, 0);
console.log('  Questões com domínio válido:', total, '/', bank.length);
console.log('  Por domínio:');
for (const d of study.domains) console.log(`    ${d.code.padEnd(18)} ${String(byDomain[d.code] || 0).padStart(3)}  ${d.name}`);
console.log('  Por nível:', byLevel);
console.log('  Por par:');
for (const p of study.pairs) console.log(`    ${p.id.padEnd(28)} ${String(byPair[p.id] || 0).padStart(3)}  ${p.title}`);
console.log('  Duplicatas (' + duplicates.length + '):', duplicates.map(([a, b]) => `${a}→${b}`).join(', '));
console.log('  Sinalizadas para revisão (' + review.length + '):', review.join(', '));

if (failures) {
  console.error(`\n${failures} falha(s) encontrada(s).`);
  process.exit(1);
}
console.log('\nOK — validação concluída.');
