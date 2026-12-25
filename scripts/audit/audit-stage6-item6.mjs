import { generateAdaptiveHarmony } from '../../dist/index.js';
console.log('=== ITEM 6: MEMORY AND CONCURRENCY ===');
console.log('node:', process.version, 'expose-gc available:', typeof globalThis.gc === 'function');
const N=1_000_000;
const hexes=[];
for (let i=0;i<N;i++){
  // deterministic pseudo-random hex without storing all? store for reuse in concurrency? use formula
  const v=(i*2654435761)>>>0;
  hexes.push('#'+[(v>>16)&255,(v>>8)&255,v&255].map(n=>n.toString(16).toUpperCase().padStart(2,'0')).join(''));
}
function heapMB(){ return process.memoryUsage().heapUsed/1048576; }
if (globalThis.gc) globalThis.gc();
console.log(`heap before: ${heapMB().toFixed(2)} MB`);
const t0=performance.now();
let sink=0;
for (const h of hexes){ const r=generateAdaptiveHarmony({primary:h}); sink+=r.primary.assignedShade; }
console.log(`1,000,000 sequential calls done sink=${sink} elapsed=${((performance.now()-t0)/1000).toFixed(2)}s heap after loop (no GC yet): ${heapMB().toFixed(2)} MB`);
if (globalThis.gc){ globalThis.gc(); globalThis.gc(); }
console.log(`heap after forced GC: ${heapMB().toFixed(2)} MB`);
console.log('rss MB:', (process.memoryUsage().rss/1048576).toFixed(2));

// concurrency: 10,000 Promise.all vs sequential
const M=10000;
const subset=hexes.slice(0,M);
const seq=subset.map(h=>JSON.stringify(generateAdaptiveHarmony({primary:h})));
const t1=performance.now();
const conc=await Promise.all(subset.map(async (h)=> JSON.stringify(generateAdaptiveHarmony({primary:h}))));
console.log(`Promise.all ${M} elapsed=${((performance.now()-t1)/1000).toFixed(3)}s identical=${JSON.stringify(seq)===JSON.stringify(conc)} mismatches=${seq.filter((x,i)=>x!==conc[i]).length}`);
console.log(`ITEM6 total time: ${((performance.now()-t0)/1000).toFixed(2)}s`);
