import { generateAdaptiveHarmony, tryGenerateAdaptiveHarmony, ColorEngineError } from '../../dist/index.js';

function outcome(options) {
  try { const r = generateAdaptiveHarmony(options); return `OK assigned=${r.primary.assignedShade} shades500=${r.shades[500]}`; }
  catch (e) { return e instanceof ColorEngineError ? `THROW ${e.code}${e.parseCode?` parseCode=${e.parseCode}`:''} msg="${e.message.slice(0,90)}"` : `THROW NON-ColorEngineError ${e}`; }
}
class Foo { constructor(){ this.primary='#6750A4'; } }
const frozenObj = Object.freeze({ primary:'#6750A4' });
const sealedObj = Object.seal({ primary:'#6750A4' });
const nullProto = Object.assign(Object.create(null), { primary:'#6750A4' });
const throwingGetter = { get primary(){ throw new Error('getter boom'); } };
const proxyThrow = new Proxy({ primary:'#6750A4' }, { ownKeys(){ throw new Error('ownKeys boom'); } });
const proxyGetThrow = new Proxy({ primary:'#6750A4' }, { get(){ throw new Error('get boom'); } });
const protoPayload = JSON.parse('{"primary":"#6750A4","__proto__":{"polluted":true}}');
const ctorPayload = JSON.parse('{"primary":"#6750A4","constructor":{"prototype":{"polluted":true}}}');
const protoOnly = JSON.parse('{"__proto__":{"primary":"#6750A4"}}');

const rows = [
  ['valid object {primary:#6750A4}', { primary:'#6750A4' }],
  ['#RGB {primary:#f60}', { primary:'#f60' }],
  ['lowercase {primary:#6750a4}', { primary:'#6750a4' }],
  ['uppercase {primary:#6750A4}', { primary:'#6750A4' }],
  ['null', null],
  ['undefined (no arg value)', undefined],
  ['array [#6750A4]', ['#6750A4']],
  ['empty array', []],
  ['string "#6750A4"', '#6750A4'],
  ['number 42', 42],
  ['boolean true', true],
  ['bigint 10n', 10n],
  ['symbol', Symbol('x')],
  ['function', () => '#6750A4'],
  ['Date', new Date(0)],
  ['Map', new Map([['primary','#6750A4']])],
  ['Set', new Set(['#6750A4'])],
  ['class instance Foo{primary set in ctor}', new Foo()],
  ['extra keys {primary,extra:1}', { primary:'#6750A4', extra:1 }],
  ['missing primary {}', {}],
  ['missing primary {other}', { other:'#6750A4' }],
  ['primary=undefined', { primary:undefined }],
  ['primary=null', { primary:null }],
  ['primary=number 123', { primary:123 }],
  ['primary=boolean true', { primary:true }],
  ['primary=object {}', { primary:{} }],
  ['primary=array []', { primary:[] }],
  ['primary=symbol', { primary:Symbol('p') }],
  ['primary=bigint 5n', { primary:5n }],
  ['primary=function', { primary:()=> '#6750A4' }],
  ['primary=Date', { primary:new Date(0) }],
  ['__proto__ extra key (JSON)', protoPayload],
  ['constructor extra key (JSON)', ctorPayload],
  ['__proto__ only (JSON)', protoOnly],
  ['"__proto__" as sole key via computed', { ['__proto__']: '#6750A4' }],
  ['throwing getter', throwingGetter],
  ['proxy throwing ownKeys', proxyThrow],
  ['proxy throwing get', proxyGetThrow],
  ['frozen {primary}', frozenObj],
  ['sealed {primary}', sealedObj],
  ['null-prototype {primary}', nullProto],
  ['inherited primary', Object.create({ primary:'#6750A4' })],
  ['symbol extra key', { primary:'#6750A4', [Symbol('e')]:1 }],
  ['non-enum extra key', Object.defineProperty({ primary:'#6750A4' }, 'hidden', { value:1 })],
  ['empty string primary', { primary:'' }],
  ['no-hash primary', { primary:'6750A4' }],
  ['bad chars primary', { primary:'#GGGGGG' }],
  ['7-digit primary', { primary:'#6750A40' }],
  ['whitespace primary', { primary:' #6750A4 ' }],
];
console.log('=== ITEM 2: CONTRACT MATRIX ===');
console.log('| Form | Outcome |');
console.log('|---|---|');
for (const [label, opt] of rows) console.log(`| ${label} | ${outcome(opt)} |`);

// 1,000,000 seeded mixed inputs: agreement generate vs try
function mulberry32(seed){ return function(){ seed|=0; seed=seed+0x6D2B79F5|0; let t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
const SEED = 0x6a1f0b6d;
const rng = mulberry32(SEED);
function hexByte(n){ return n.toString(16).toUpperCase().padStart(2,'0'); }
function randHex(){ return `#${hexByte(Math.floor(rng()*256))}${hexByte(Math.floor(rng()*256))}${hexByte(Math.floor(rng()*256))}`; }
function garbage(len){ const a='0123456789abcdefgGhHzZ \n\t#'; let s=''; for(let i=0;i<len;i++) s+=a.charAt(Math.floor(rng()*a.length)); return s; }
function makeMixed(){
  const kind = Math.floor(rng()*19); const hex = randHex();
  switch(kind){
    case 0: return null; case 1: return undefined; case 2: return Math.floor(rng()*1e9)-5e8; case 3: return rng()<0.5;
    case 4: return rng()<0.6?hex:garbage(Math.floor(rng()*80)); case 5: return Symbol('primary'); case 6: return BigInt(Math.floor(rng()*1000));
    case 7: return ()=>hex; case 8: return rng()<0.5?[]:[hex,1]; case 9: return rng()<0.5?new Date(0):new Map([['primary',hex]]);
    case 10: return {}; case 11: return { other:hex }; case 12: return { primary:hex, extra:Math.floor(rng()*100) };
    case 13: return { primary:[null,undefined,123,true,{},[],Symbol('p')][Math.floor(rng()*7)] };
    case 14: return { primary:undefined };
    case 15: return { primary:[hex.slice(1),`#${hex.slice(1,5)}`,`#${hex.slice(1)}00`,`#${garbage(6)}`,` ${hex}`,`#${garbage(64)}`][Math.floor(rng()*6)] };
    case 16: return rng()<0.5?Object.freeze({primary:hex}):Object.assign(Object.create(null),{primary:hex});
    case 17: return { get primary(){ throw new Error('getter boom'); } };
    default: return new Proxy({ primary:hex }, { ownKeys(){ throw new Error('ownKeys boom'); } });
  }
}
const TRIALS = 1_000_000;
let disagreements=0, okCount=0, errCount=0, nonColor=0; const codes={};
const t0=performance.now();
for (let i=0;i<TRIALS;i++){
  const opt = makeMixed();
  let genOk=false, genCode=null, genIsColor=false;
  try { generateAdaptiveHarmony(opt); genOk=true; } catch(e){ genIsColor = e instanceof ColorEngineError; genCode = e?.code ?? null; if(!genIsColor) nonColor++; }
  let tryOk=null, tryCode=null, tryThrew=false;
  try { const t=tryGenerateAdaptiveHarmony(opt); tryOk=t.ok; if(!t.ok) tryCode=t.error?.code ?? null; } catch { tryThrew=true; }
  if (genOk) okCount++; else { errCount++; codes[genCode]=(codes[genCode]??0)+1; }
  if (tryThrew || tryOk!==genOk || (!genOk && tryCode!==genCode)) { disagreements++; if(disagreements<=5) console.log('DISAGREE at',i,'genOk',genOk,genCode,'tryOk',tryOk,tryCode,'tryThrew',tryThrew); }
  if ((i+1)%250000===0) console.log(`progress ${(i+1).toLocaleString()}/${TRIALS.toLocaleString()} elapsed=${((performance.now()-t0)/1000).toFixed(1)}s disagreements=${disagreements}`);
}
console.log(`Seed: 0x${SEED.toString(16).toUpperCase()} trials=${TRIALS} ok=${okCount} errors=${errCount} codes=${JSON.stringify(codes)} nonColorEngine=${nonColor} disagreements=${disagreements} tryThrew(not counted above separately)`);
console.log(`ITEM2 total time: ${((performance.now()-t0)/1000).toFixed(2)}s`);
