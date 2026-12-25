import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const t0 = performance.now();
const requireCjs = createRequire(import.meta.url);
const esm = await import('../../dist/index.js');
const cjs = requireCjs('../../dist/index.cjs');

const intendedValues = ['generateAdaptiveHarmony','tryGenerateAdaptiveHarmony','parseHex','ColorEngineError','COLOR_ERROR_MESSAGES','ALGORITHM_VERSION','SHADES'];
const intendedTypes = ['Shade','AdaptiveHarmonyResult','ScaleIssue','ScaleIssueCode','ScaleIssueSeverity','ParseHexResult','ParsedHex','Result','ColorError','ColorErrorCode','AdaptiveHarmonyOptions','AdaptiveHarmonyPrimary','AdaptiveHarmonyWarning','ColorEngineErrorCode','ColorEngineErrorOptions'];

const esmNames = Object.keys(esm).sort();
const cjsNames = Object.keys(cjs).sort();
const dts = readFileSync(new URL('../../dist/index.d.ts', import.meta.url), 'utf8');
const exportTypeMatch = /export type \{([^}]*)\}/.exec(dts);
const dtsTypes = exportTypeMatch ? exportTypeMatch[1].split(',').map(s=>s.trim()).filter(Boolean).sort() : [];
const dtsValues = [...dts.matchAll(/export declare (?:const|function|class) (\w+)/g)].map(m=>m[1]).sort();
const dtsAll = [...new Set([...dtsValues, ...dtsTypes])].sort();

console.log('=== ITEM 1: API CONFORMANCE ===');
console.log('ESM exports:', esmNames.join(', '));
console.log('CJS exports:', cjsNames.join(', '));
console.log('d.ts value exports:', dtsValues.join(', '));
console.log('d.ts type exports:', dtsTypes.join(', '));
console.log('d.ts all exported names:', dtsAll.join(', '));
const extraEsm = esmNames.filter(n=>!intendedValues.includes(n));
const missingEsm = intendedValues.filter(n=>!esmNames.includes(n));
const extraCjs = cjsNames.filter(n=>!intendedValues.includes(n));
const missingCjs = intendedValues.filter(n=>!cjsNames.includes(n));
const extraTypes = dtsTypes.filter(n=>!intendedTypes.includes(n));
const missingTypes = intendedTypes.filter(n=>!dtsTypes.includes(n));
console.log('EXTRA values ESM:', extraEsm.length?extraEsm.join(','):'none', '| MISSING ESM:', missingEsm.length?missingEsm.join(','):'none');
console.log('EXTRA values CJS:', extraCjs.length?extraCjs.join(','):'none', '| MISSING CJS:', missingCjs.length?missingCjs.join(','):'none');
console.log('EXTRA types d.ts:', extraTypes.length?extraTypes.join(','):'none', '| MISSING types d.ts:', missingTypes.length?missingTypes.join(','):'none');
console.log('ESM===CJS names:', JSON.stringify(esmNames)===JSON.stringify(cjsNames) ? 'YES':'NO');
console.log('validateScale exported (should be no): ESM', 'validateScale' in esm, 'CJS', 'validateScale' in cjs, 'd.ts', dts.includes('validateScale'));

const hexRe = /^#[0-9A-F]{6}$/;
const colors = ['#6750A4','#1A73E8','#FFFF00','#FFFFFF','#000000','#7D8C82','#F0F7F2','#0E1310','#000100','#FFFEFF'];
for (const c of colors) {
  const r = esm.generateAdaptiveHarmony({ primary: c });
  const topKeys = Object.keys(r).sort().join(',');
  const primKeys = Object.keys(r.primary).sort().join(',');
  const metaKeys = Object.keys(r.metadata).sort().join(',');
  const oklchKeys = Object.keys(r.primary.oklch).sort().join(',');
  const shadeKeys = Object.keys(r.shades);
  const fieldsOk = topKeys==='metadata,mode,primary,shades' && primKeys==='assignedShade,input,isAchromatic,normalized,oklch' && metaKeys==='algorithmVersion,colorSpace,warnings' && oklchKeys==='c,h,l'
    && shadeKeys.length===11 && shadeKeys.every(k=>esm.SHADES.includes(Number(k)))
    && Object.values(r.shades).every(v=>hexRe.test(v))
    && r.mode==='adaptive-harmony' && r.metadata.colorSpace==='OKLCH' && r.metadata.algorithmVersion===esm.ALGORITHM_VERSION
    && r.shades[r.primary.assignedShade]===r.primary.normalized
    && [r.primary.oklch.l,r.primary.oklch.c,r.primary.oklch.h].every(Number.isFinite)
    && Array.isArray(r.metadata.warnings);
  console.log(`\n--- ${c} fieldsOk=${fieldsOk} ---`);
  console.log(JSON.stringify(r, null, 2));
}
console.log(`\nITEM1 total time: ${((performance.now()-t0)/1000).toFixed(3)}s`);
