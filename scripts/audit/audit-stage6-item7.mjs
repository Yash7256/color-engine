'use strict';
import { generateAdaptiveHarmony, SHADES } from '../../dist/index.js';

const t0 = performance.now();
console.log('=== ITEM 7: IMMUTABILITY AND ISOLATION ===');
const r = generateAdaptiveHarmony({ primary: '#6750A4' });
function deepFrozen(v, seen=new Set()){
  if (v===null || typeof v!=='object') return true;
  if (seen.has(v)) return true; seen.add(v);
  if (!Object.isFrozen(v)) return false;
  return Object.values(v).every(x=>deepFrozen(x, seen));
}
console.log('deepFrozen:', deepFrozen(r));
console.log('frozen root/primary/oklch/shades/metadata/warnings:', Object.isFrozen(r), Object.isFrozen(r.primary), Object.isFrozen(r.primary.oklch), Object.isFrozen(r.shades), Object.isFrozen(r.metadata), Object.isFrozen(r.metadata.warnings));

function tryMutate(label, fn){
  let threw=false, msg='';
  try { fn(); } catch(e){ threw=true; msg=`${e.constructor.name}: ${e.message}`; }
  console.log(`mutate ${label}: threw=${threw} ${msg}`);
  return threw;
}
// strict mode enforced at module level via 'use strict' above (ESM is strict anyway)
tryMutate('result.shades[500]=...', ()=>{ r.shades[500]='#000000'; });
tryMutate('result.primary.assignedShade=50', ()=>{ r.primary.assignedShade=50; });
tryMutate('result.primary.oklch.l=0', ()=>{ r.primary.oklch.l=0; });
tryMutate('result.metadata.warnings.push(...)', ()=>{ r.metadata.warnings.push({code:'X',message:'y'}); });
tryMutate('delete result.shades[50]', ()=>{ delete r.shades[50]; });
tryMutate('result.mode=...', ()=>{ r.mode='x'; });
tryMutate('add new prop result.extra=1', ()=>{ r.extra=1; });
console.log('after attempts shades[500]=', r.shades[500], 'assigned=', r.primary.assignedShade, 'warnings.len=', r.metadata.warnings.length);

const r2 = generateAdaptiveHarmony({ primary:'#6750A4' });
console.log('two calls distinct objects:', r!==r2, r.primary!==r2.primary, r.shades!==r2.shades, r.metadata!==r2.metadata, r.primary.oklch!==r2.primary.oklch);
console.log('two calls equal JSON:', JSON.stringify(r)===JSON.stringify(r2));
const r3 = generateAdaptiveHarmony({ primary:'#6750A4' });
console.log('later call unchanged after mutation attempts:', JSON.stringify(r3)===JSON.stringify(r2));

// warning-bearing color: use a known warning example if available; probe few seeds for one with warnings
let warnResult=null, warnColor=null;
for (let i=0;i<20000 && !warnResult;i++){
  const hex='#'+[i%256,(i*7)%256,(i*13)%256].map(n=>n.toString(16).toUpperCase().padStart(2,'0')).join('');
  const cand = generateAdaptiveHarmony({primary:hex});
  if (cand.metadata.warnings.length>0){ warnResult=cand; warnColor=hex; }
}
console.log('warning example color:', warnColor, 'warnings:', warnResult?JSON.stringify(warnResult.metadata.warnings):'none found');
if (warnResult){
  console.log('warning[0] frozen:', Object.isFrozen(warnResult.metadata.warnings[0]));
  tryMutate('warnings[0].code=...', ()=>{ warnResult.metadata.warnings[0].code='X'; });
  tryMutate('warnings[0].message=...', ()=>{ warnResult.metadata.warnings[0].message='x'; });
  tryMutate('warnings.length=0', ()=>{ warnResult.metadata.warnings.length=0; });
  console.log('warning after attempts:', JSON.stringify(warnResult.metadata.warnings[0]));
}

const cloned = structuredClone(r);
console.log('structuredClone equal JSON:', JSON.stringify(cloned)===JSON.stringify(r), 'clone frozen (expected false):', Object.isFrozen(cloned));
const jsonRound = JSON.parse(JSON.stringify(r));
console.log('JSON roundtrip equal:', JSON.stringify(jsonRound)===JSON.stringify(r));

// Prototype pollution fuzz
const protoBeforeObj = Object.prototype.polluted;
const protoBeforeKeys = Object.keys(Object.prototype).length;
const arrayProtoBefore = Array.prototype.polluted;
const payloads = [
  JSON.parse('{"primary":"#6750A4","__proto__":{"polluted":"yes"}}'),
  JSON.parse('{"__proto__":{"primary":"#6750A4"}}'),
  JSON.parse('{"primary":"#6750A4","constructor":{"prototype":{"polluted":"yes"}}}'),
  JSON.parse('{"constructor":{"prototype":{"polluted":"yes"}}}'),
  { primary:'#6750A4', ['__proto__']:{ polluted:'yes' } },
  JSON.parse('{"primary":{"__proto__":{"polluted":"yes"}}}'),
  JSON.parse('{"primary":"#6750A4","prototype":{"polluted":"yes"}}'),
];
for (const [i,p] of payloads.entries()){
  let code=null, ok=false;
  try { generateAdaptiveHarmony(p); ok=true; } catch(e){ code=e.code; }
  console.log(`payload[${i}] ok=${ok} code=${code} Object.prototype.polluted=${Object.prototype.polluted}`);
}
console.log('Object.prototype.polluted after:', Object.prototype.polluted, '(before:', protoBeforeObj, ') ownKeys count before/after:', protoBeforeKeys, Object.keys(Object.prototype).length);
console.log('Array.prototype.polluted after:', Array.prototype.polluted, '(before:', arrayProtoBefore, ')');
console.log('({}).polluted:', ({}).polluted, '[].polluted:', [].polluted);
console.log(`ITEM7 total time: ${((performance.now()-t0)/1000).toFixed(3)}s`);
