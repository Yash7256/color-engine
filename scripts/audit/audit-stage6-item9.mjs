import { generateAdaptiveHarmony, SHADES } from '../../dist/index.js';
const t0 = performance.now();
console.log('=== ITEM 9: WARNINGS over every-3rd-RGB sweep (636,056) ===');
function hb(n){ return n.toString(16).toUpperCase().padStart(2,'0'); }
let count=0, totalWarnings=0, scalesWithWarnings=0;
const byCode={}; const examples={};
let invalidShade=0, unreadable=0, missingFields=0;
let exceptions=0;
for (let r=0;r<256;r+=3) for (let g=0;g<256;g+=3) for (let b=0;b<256;b+=3){
  const hex=`#${hb(r)}${hb(g)}${hb(b)}`; count++;
  let res;
  try { res=generateAdaptiveHarmony({primary:hex}); } catch { exceptions++; continue; }
  const w=res.metadata.warnings;
  if (w.length) scalesWithWarnings++;
  for (const warn of w){
    totalWarnings++;
    byCode[warn.code]=(byCode[warn.code]??0)+1;
    if (!examples[warn.code]) examples[warn.code]={ primary:hex, assignedShade:res.primary.assignedShade, warning:warn, shadeHex: warn.shade!==undefined?res.shades[warn.shade]:undefined };
    if (warn.shade!==undefined && !SHADES.includes(warn.shade)) invalidShade++;
    if (typeof warn.message!=='string' || warn.message.trim().length<10 || /[\u0000-\u001F]/.test(warn.message)) unreadable++;
    if (typeof warn.code!=='string' || typeof warn.message!=='string') missingFields++;
    const extraKeys = Object.keys(warn).filter(k=>!['code','shade','message'].includes(k));
    if (extraKeys.length) missingFields++;
  }
  if (count%200000===0) console.log(`progress ${count}/636056 elapsed=${((performance.now()-t0)/1000).toFixed(1)}s warnings=${totalWarnings}`);
}
console.log(`count=${count} exceptions=${exceptions} scalesWithWarnings=${scalesWithWarnings} totalWarnings=${totalWarnings}`);
console.log('byCode:', JSON.stringify(byCode));
console.log('invalidShade:', invalidShade, 'unreadableMessages:', unreadable, 'missing/extraFields:', missingFields);
for (const [code,ex] of Object.entries(examples)) console.log(`EXAMPLE ${code}: primary=${ex.primary} assigned=${ex.assignedShade} shade=${ex.warning.shade} shadeHex=${ex.shadeHex} message="${ex.warning.message}"`);
console.log(`ITEM9 total time: ${((performance.now()-t0)/1000).toFixed(2)}s`);
