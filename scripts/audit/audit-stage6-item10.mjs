import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateAdaptiveHarmony, tryGenerateAdaptiveHarmony, parseHex } from '../../dist/index.js';

const t0=performance.now();
console.log('=== ITEM 10: DOCS ===');
const repo = resolve('.');
function blocks(file){
  const src=readFileSync(resolve(repo,file),'utf8');
  const out=[];
  const re=/```(\w*)\n([\s\S]*?)```/g; let m;
  while((m=re.exec(src))) out.push({lang:m[1], code:m[2], index:m.index});
  return {src, blocks:out};
}
const readme=blocks('README.md');
console.log(`README.md fenced blocks: ${readme.blocks.length}`);
readme.blocks.forEach((b,i)=>console.log(` README[${i}] lang=${b.lang||'(none)'} lines=${b.code.split('\n').length} first="${b.code.split('\n')[0]?.slice(0,70)}"`));

function runBlock(label, code){
  const logs=[];
  const fakeConsole={ log:(...a)=>logs.push(a.map(String).join(' ')), error:(...a)=>logs.push('ERR '+a.map(String).join(' ')) };
  const body=code.split('\n').filter(l=>!/^\s*import\s/.test(l)).join('\n');
  try{
    const fn=new Function('generateAdaptiveHarmony','tryGenerateAdaptiveHarmony','parseHex','console', body);
    fn(generateAdaptiveHarmony, tryGenerateAdaptiveHarmony, parseHex, fakeConsole);
    console.log(`${label}: EXECUTED logs=${JSON.stringify(logs)}`);
    return logs;
  }catch(e){ console.log(`${label}: FAILED ${e.constructor.name}: ${e.message}`); return null; }
}
// README runnable = ts blocks (interface block is type-only, will fail/execute as empty? interface syntax invalid JS -> report separately)
readme.blocks.forEach((b,i)=>{
  if (b.lang==='ts'){
    if (b.code.includes('interface AdaptiveHarmonyResult')) { console.log(`README[${i}] ts: TYPE-ONLY interface block, not runnable JS (skipped execution)`); return; }
    runBlock(`README[${i}] ts`, b.code);
  } else if (b.lang==='text'){
    console.log(`README[${i}] text: expected-output block "${b.code.trim().replace(/\n/g,' | ')}"`);
  } else {
    console.log(`README[${i}] lang=${b.lang}: non-ts block skipped (shell/install)`);
  }
});

// verify quick-start printed output equals text block and inline comments (already in test suite, redo here)
const qsIdx = readme.src.indexOf('## Quick start');
console.log('quickstart found at char:', qsIdx);

const algo=blocks('docs/ALGORITHM.md');
console.log(`\ndocs/ALGORITHM.md fenced blocks: ${algo.blocks.length}`);
algo.blocks.forEach((b,i)=>console.log(` ALGO[${i}] lang=${b.lang||'(none)'} first="${b.code.split('\n')[0]?.slice(0,80)}"`));
// ALGORITHM blocks are diagram/plain - none marked runnable (no ts/js runnable examples)

console.log('\n--- examples via spawn (pnpm examples equivalent) ---');
for (const f of ['examples/basic.ts','examples/error-handling.ts']){
  const r=spawnSync(process.platform==='win32'?'pnpm.cmd':'pnpm',['exec','tsx',f],{cwd:repo,encoding:'utf8',shell:process.platform==='win32'});
  console.log(`${f}: status=${r.status}\n${(r.stdout??'').trim()}${r.stderr?' STDERR:'+r.stderr.trim():''}`);
}

// exported names documented?
const docText = readme.src + '\n' + algo.src;
const expectedNames=['generateAdaptiveHarmony','tryGenerateAdaptiveHarmony','parseHex','ColorEngineError','COLOR_ERROR_MESSAGES','ALGORITHM_VERSION','SHADES','Shade','AdaptiveHarmonyResult','ScaleIssue','ScaleIssueCode','ScaleIssueSeverity','ParseHexResult','ParsedHex','Result','ColorError','ColorErrorCode','AdaptiveHarmonyOptions','AdaptiveHarmonyPrimary','AdaptiveHarmonyWarning','ColorEngineErrorCode','ColorEngineErrorOptions'];
console.log('\n--- exported-name documentation check (README+ALGORITHM) ---');
for (const n of expectedNames) console.log(`${n}: documented=${docText.includes(n)}`);
const distNames=['generateAdaptiveHarmony','tryGenerateAdaptiveHarmony','parseHex','ColorEngineError','COLOR_ERROR_MESSAGES','ALGORITHM_VERSION','SHADES'];
console.log('value exports documented:', distNames.every(n=>docText.includes(n)));

// relative links
console.log('\n--- relative links check ---');
function checkLinks(file, src){
  const re=/\[[^\]]*\]\(([^)]+)\)/g; let m; let count=0;
  while((m=re.exec(src))){
    const target=m[1].split('#')[0].trim();
    if (!target || /^https?:|^mailto:/.test(target)) { console.log(`${file}: external/anchor "${m[1]}"`); continue; }
    count++;
    const p=resolve(dirname(resolve(repo,file)), target);
    console.log(`${file}: link "${m[1]}" -> exists=${existsSync(p)}`);
  }
  // also backtick file references like `docs/ALGORITHM.md`, `scripts/...`, `tests/...`, `examples/...`
  const re2=/`((?:docs|scripts|tests|examples|src)\/[^`\s]+)`/g;
  const seen=new Set();
  while((m=re2.exec(src))){
    const target=m[1].replace(/:.*$/,'');
    if (seen.has(target)) continue; seen.add(target);
    console.log(`${file}: backtick-ref "${target}" -> exists=${existsSync(resolve(repo,target))}`);
  }
  console.log(`${file}: markdown relative link count=${count}`);
}
checkLinks('README.md', readme.src);
checkLinks('docs/ALGORITHM.md', algo.src);
// JSDoc examples in dist/index.d.ts
console.log('\n--- JSDoc @example count in dist/index.d.ts ---');
const dts=readFileSync(resolve(repo,'dist/index.d.ts'),'utf8');
console.log('@example occurrences:', (dts.match(/@example/g)??[]).length);
console.log(`ITEM10 total time: ${((performance.now()-t0)/1000).toFixed(2)}s`);
