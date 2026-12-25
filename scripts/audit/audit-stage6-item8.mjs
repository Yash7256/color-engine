import { generateAdaptiveHarmony, SHADES } from '../../dist/index.js';
const t0 = performance.now();
console.log('=== ITEM 8: RE-SEEDING (5,000 seeded random primaries) ===');
const SEED = 0x51a6e6e6;
console.log(`seed: 0x${SEED.toString(16).toUpperCase()} (${SEED})`);
function mulberry32(seed){ return function(){ seed|=0; seed=seed+0x6D2B79F5|0; let t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
const rng = mulberry32(SEED);
function hb(n){ return n.toString(16).toUpperCase().padStart(2,'0'); }
// independent OKLab conversion (Ottosson matrices, same constants as src/core/color-conversion.ts)
function hexToOklab(hex){
  const r=parseInt(hex.slice(1,3),16), g=parseInt(hex.slice(3,5),16), b=parseInt(hex.slice(5,7),16);
  const lin=(v)=>{ const s=v/255; return s<=0.04045? s/12.92 : Math.pow((s+0.055)/1.055,2.4); };
  const R=lin(r), G=lin(g), B=lin(b);
  const l=0.4122214708*R+0.5363325363*G+0.0514459929*B;
  const m=0.2119034982*R+0.6806995451*G+0.1073969566*B;
  const s=0.0883024619*R+0.2817188376*G+0.6299787005*B;
  const lp=Math.cbrt(l), mp=Math.cbrt(m), sp=Math.cbrt(s);
  return {
    L: 0.2104542553*lp+0.793617785*mp-0.0040720468*sp,
    a: 1.9779984951*lp-2.428592205*mp+0.4505937099*sp,
    b: 0.0259040371*lp+0.7827717662*mp-0.808675766*sp,
  };
}
function dist(hexA, hexB){ const A=hexToOklab(hexA), B=hexToOklab(hexB); return Math.sqrt((A.L-B.L)**2+(A.a-B.a)**2+(A.b-B.b)**2); }
const N=5000;
let equalCount=0;
const perShadeDist = Object.fromEntries(SHADES.map(s=>[s,[]]));
const examples=[];
for (let i=0;i<N;i++){
  const hex=`#${hb(Math.floor(rng()*256))}${hb(Math.floor(rng()*256))}${hb(Math.floor(rng()*256))}`;
  const orig=generateAdaptiveHarmony({primary:hex});
  for (const s of SHADES){
    const reseededHex=orig.shades[s];
    const again=generateAdaptiveHarmony({primary:reseededHex});
    if (again.primary.assignedShade===s) equalCount++;
    if (i===0 || examples.length<5 && s===orig.primary.assignedShade) { /* placeholder */ }
    for (const t of SHADES) perShadeDist[t].push(dist(orig.shades[t], again.shades[t]));
    if (s===orig.primary.assignedShade && examples.length<5){
      examples.push({i, primary:hex, slot:s, reseededHex, reseededAssigned:again.primary.assignedShade,
        origDistToReseededSlot: dist(orig.shades[s], again.shades[s])});
    }
  }
  if ((i+1)%1000===0) console.log(`progress primaries ${i+1}/${N} elapsed=${((performance.now()-t0)/1000).toFixed(1)}s`);
}
const totalPairs=N*SHADES.length;
console.log(`primaries=${N} pairs=${totalPairs} assignedShadeEqualsS=${equalCount} rate=${(equalCount/totalPairs*100).toFixed(4)}%`);
function q(arr,p){ const a=Float64Array.from(arr).sort(); return a[Math.min(a.length-1, Math.max(0,Math.ceil(p*a.length)-1))]; }
for (const s of SHADES){
  const a=perShadeDist[s];
  console.log(`shade ${s}: OKLab dist p50=${q(a,0.5).toFixed(6)} p95=${q(a,0.95).toFixed(6)} max=${Math.max(...a).toFixed(6)}`);
}
console.log('Five worked examples (slot re-seed):');
for (const ex of examples) console.log(JSON.stringify(ex));
// fuller worked examples: first 5 primaries full reseeded scale comparison for slot shade
console.log('--- full detail first example ---');
// recompute first primary deterministically
const rng2=mulberry32(SEED);
for (let k=0;k<1;k++){
  const hex=`#${hb(Math.floor(rng2()*256))}${hb(Math.floor(rng2()*256))}${hb(Math.floor(rng2()*256))}`;
  const orig=generateAdaptiveHarmony({primary:hex});
  console.log(`primary ${hex} assigned=${orig.primary.assignedShade}`);
  for (const s of SHADES){
    const again=generateAdaptiveHarmony({primary:orig.shades[s]});
    console.log(`  re-seed shades[${s}]=${orig.shades[s]} -> assigned=${again.primary.assignedShade} match=${again.primary.assignedShade===s}`);
  }
}
console.log(`ITEM8 total time: ${((performance.now()-t0)/1000).toFixed(2)}s`);
