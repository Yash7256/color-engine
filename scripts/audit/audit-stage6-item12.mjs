import { generateAdaptiveHarmony, tryGenerateAdaptiveHarmony, parseHex, ColorEngineError } from '../../dist/index.js';
console.log('=== ITEM 12: SECURITY TIMING ===');
function timed(label, fn){
  const t0=performance.now();
  let res, err=null;
  try { res=fn(); } catch(e){ err=e; }
  const dt=performance.now()-t0;
  const desc = err? `${err.constructor.name} code=${err.code??'-'} parseCode=${err.parseCode??'-'} msgLen=${(err.message??'').length}` :
    (res && typeof res==='object' && 'ok' in res ? `ok=${res.ok}${res.ok?'':` code=${res.error?.code} parseCode=${res.error?.parseCode}`}` : `returned ${typeof res}`);
  console.log(`${label}: ${dt.toFixed(3)} ms -> ${desc}`);
  return dt;
}
for (const size of [1_000_000, 10_000_000]){
  const big = '#'+'A'.repeat(size);
  const bigNoHash = 'A'.repeat(size);
  const bigPrimary = '#'+'G'.repeat(size);
  console.log(`--- string length ~${size.toLocaleString('en-US')} ---`);
  timed(`generateAdaptiveHarmony({primary: 1MB-string})`, ()=>generateAdaptiveHarmony({primary:big}));
  timed(`generateAdaptiveHarmony(1MB-string-as-options)`, ()=>generateAdaptiveHarmony(big));
  timed(`generateAdaptiveHarmony({primary: 1MB-no-hash})`, ()=>generateAdaptiveHarmony({primary:bigNoHash}));
  timed(`generateAdaptiveHarmony({primary: 1MB-bad-chars})`, ()=>generateAdaptiveHarmony({primary:bigPrimary}));
  timed(`parseHex(1MB-string)`, ()=>parseHex(big));
  timed(`parseHex(1MB-no-hash)`, ()=>parseHex(bigNoHash));
  timed(`tryGenerateAdaptiveHarmony({primary: 1MB-string})`, ()=>tryGenerateAdaptiveHarmony({primary:big}));
}
// deeply nested option objects depth 10,000
function nested(depth, leaf){
  let o=leaf;
  for (let i=0;i<depth;i++) o={ primary:o };
  return o;
}
function nestedChain(depth){
  let o={ primary:'#6750A4' };
  for (let i=0;i<depth;i++) o={ next:o };
  return o;
}
console.log('--- deeply nested depth=10,000 ---');
timed('generate({primary:{primary:{...}}}) depth10000', ()=>generateAdaptiveHarmony(nested(10000,'#6750A4')));
timed('generate(nested {next:{next:...}}) depth10000', ()=>generateAdaptiveHarmony(nestedChain(10000)));
timed('tryGenerate(nested primary) depth10000', ()=>tryGenerateAdaptiveHarmony(nested(10000,'#6750A4')));
timed('parseHex(nested object as input)', ()=>parseHex(nested(10000,'#6750A4')));
timed('generate({primary: nested object})', ()=>generateAdaptiveHarmony({primary:nested(10000,'#6750A4')}));
// deep array
const deepArr = (()=>{ let a=['#6750A4']; for(let i=0;i<10000;i++) a=[a]; return a; })();
timed('generate(deep array depth10000)', ()=>generateAdaptiveHarmony(deepArr));
timed('generate({primary: deep array})', ()=>generateAdaptiveHarmony({primary:deepArr}));
console.log('ITEM12 done (no stack overflow if all lines printed)');
