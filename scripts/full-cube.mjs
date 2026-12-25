import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { generateAdaptiveHarmony, SHADES } from '../dist/index.js';

const TOTAL_COLORS = 16_777_216;
const CHUNK_SIZE = 32_768; // 512 chunks total
const HEX_RE = /^#[0-9A-F]{6}$/;

function colorToHex(n) {
  return '#' + n.toString(16).toUpperCase().padStart(6, '0');
}

function isJsonSafe(val) {
  if (val === undefined) return false;
  if (typeof val === 'number') return Number.isFinite(val);
  if (val === null || typeof val === 'string' || typeof val === 'boolean') return true;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      if (!isJsonSafe(val[i])) return false;
    }
    return true;
  }
  if (typeof val === 'object') {
    for (const k of Object.keys(val)) {
      if (!isJsonSafe(val[k])) return false;
    }
    return true;
  }
  return false;
}

if (!isMainThread) {
  const hash_init = () => createHash('sha256');
  parentPort.on('message', (task) => {
    if (task === null) {
      process.exit(0);
    }
    const { chunkIdx, start, end } = task;
    const hash = hash_init();
    const warningCounts = Object.create(null);
    let throwsCount = 0;
    let badShadesCount = 0;
    let badSlotCount = 0;
    let badJsonSafeCount = 0;
    let badKeysCount = 0;
    let firstError = null;
    let scalesWithWarnings = 0;
    let totalWarnings = 0;

    for (let i = start; i < end; i++) {
      const hex = colorToHex(i);
      let result;
      try {
        result = generateAdaptiveHarmony({ primary: hex });
      } catch (err) {
        throwsCount++;
        if (!firstError)
          firstError = { hex, reason: `throw: ${err?.code ?? err?.message ?? String(err)}` };
        continue;
      }

      const keys = Object.keys(result.shades);
      const seen = new Set();
      let shadeOk = keys.length === 11;
      if (!shadeOk) {
        badKeysCount++;
        if (!firstError) firstError = { hex, reason: `expected 11 shade keys, got ${keys.length}` };
      }
      for (let s = 0; s < SHADES.length; s++) {
        const v = result.shades[SHADES[s]];
        if (typeof v !== 'string' || !HEX_RE.test(v)) {
          shadeOk = false;
          if (!firstError) firstError = { hex, reason: `invalid shade ${SHADES[s]}: ${v}` };
        } else {
          seen.add(v);
        }
      }
      if (seen.size !== 11) shadeOk = false;
      if (!shadeOk) {
        badShadesCount++;
        if (!firstError)
          firstError = { hex, reason: `expected 11 distinct valid HEX, got ${seen.size}` };
      }

      const assigned = result.primary.assignedShade;
      if (
        !SHADES.includes(assigned) ||
        result.shades[assigned] !== hex ||
        result.primary.normalized !== hex ||
        result.primary.input !== hex
      ) {
        badSlotCount++;
        if (!firstError)
          firstError = {
            hex,
            reason: `slot mismatch assigned=${assigned} shades[assigned]=${result.shades[assigned]} norm=${result.primary.normalized}`,
          };
      }

      if (!isJsonSafe(result)) {
        badJsonSafeCount++;
        if (!firstError) firstError = { hex, reason: 'JSON-unsafe value detected' };
      }

      const warnings = result.metadata.warnings;
      if (warnings.length > 0) {
        scalesWithWarnings++;
        totalWarnings += warnings.length;
        for (let w = 0; w < warnings.length; w++) {
          const code = warnings[w].code;
          warningCounts[code] = (warningCounts[code] ?? 0) + 1;
        }
      }

      hash.update(JSON.stringify(result) + '\n');
    }

    parentPort.postMessage({
      chunkIdx,
      chunkDigest: hash.digest(),
      throwsCount,
      badShadesCount,
      badSlotCount,
      badJsonSafeCount,
      badKeysCount,
      scalesWithWarnings,
      totalWarnings,
      warningCounts,
      firstError,
    });
  });
} else {
  const t0 = performance.now();
  const numWorkers = Math.max(1, Math.min(cpus().length, 12));
  const scriptPath = fileURLToPath(import.meta.url);
  const outPath = resolve(dirname(scriptPath), '../tests/acceptance/full-cube.sha256');
  const totalChunks = Math.ceil(TOTAL_COLORS / CHUNK_SIZE);

  console.log(`=== FULL-CUBE PUBLIC SWEEP (${TOTAL_COLORS.toLocaleString()} colors) ===`);
  console.log(
    `Using ${numWorkers} persistent worker threads, ${totalChunks} ordered chunks of ${CHUNK_SIZE.toLocaleString()}`,
  );
  console.log(
    'Canonical hash format: SHA-256 over 512 ordered chunk SHA-256 digests (each chunk hashes JSON.stringify(result) + "\\n" per color 0x000000..0xFFFFFF)',
  );

  const chunkResults = new Array(totalChunks);
  let nextChunk = 0;
  let completedChunks = 0;
  let flushedChunks = 0;
  const masterHash = createHash('sha256');
  const aggWarningCounts = Object.create(null);
  let totalThrows = 0;
  let totalBadShades = 0;
  let totalBadSlot = 0;
  let totalBadJsonSafe = 0;
  let totalBadKeys = 0;
  let totalScalesWithWarnings = 0;
  let totalWarnings = 0;
  let firstError = null;

  function flushReady() {
    while (flushedChunks < totalChunks && chunkResults[flushedChunks]) {
      masterHash.update(chunkResults[flushedChunks].chunkDigest);
      chunkResults[flushedChunks] = null;
      flushedChunks++;
    }
  }

  function assignWork(worker) {
    if (nextChunk < totalChunks) {
      const chunkIdx = nextChunk++;
      const start = chunkIdx * CHUNK_SIZE;
      const end = Math.min(start + CHUNK_SIZE, TOTAL_COLORS);
      worker.postMessage({ chunkIdx, start, end });
    } else {
      worker.postMessage(null);
    }
  }

  await new Promise((resolveDone, rejectDone) => {
    for (let w = 0; w < numWorkers; w++) {
      const worker = new Worker(scriptPath);
      worker.on('message', (msg) => {
        chunkResults[msg.chunkIdx] = msg;
        completedChunks++;
        totalThrows += msg.throwsCount;
        totalBadShades += msg.badShadesCount;
        totalBadSlot += msg.badSlotCount;
        totalBadJsonSafe += msg.badJsonSafeCount;
        totalBadKeys += msg.badKeysCount;
        totalScalesWithWarnings += msg.scalesWithWarnings;
        totalWarnings += msg.totalWarnings;
        for (const [k, v] of Object.entries(msg.warningCounts)) {
          aggWarningCounts[k] = (aggWarningCounts[k] ?? 0) + v;
        }
        if (msg.firstError && !firstError) firstError = msg.firstError;
        flushReady();

        if (completedChunks % 64 === 0 || completedChunks === totalChunks) {
          const doneColors = Math.min(completedChunks * CHUNK_SIZE, TOTAL_COLORS);
          const elapsed = (performance.now() - t0) / 1000;
          const rate = Math.round(doneColors / elapsed);
          const eta =
            completedChunks < totalChunks ? ((TOTAL_COLORS - doneColors) / rate).toFixed(1) : '0.0';
          console.log(
            `progress ${doneColors.toLocaleString()}/${TOTAL_COLORS.toLocaleString()} (${((doneColors / TOTAL_COLORS) * 100).toFixed(1)}%) elapsed=${elapsed.toFixed(1)}s rate=${rate.toLocaleString()}/s eta=${eta}s warnings=${totalWarnings.toLocaleString()}`,
          );
        }

        if (completedChunks === totalChunks) {
          assignWork(worker);
          resolveDone();
        } else {
          assignWork(worker);
        }
      });
      worker.on('error', rejectDone);
      assignWork(worker);
    }
  });

  flushReady();
  const digest = masterHash.digest('hex');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, digest + '\n', 'utf8');

  const elapsed = (performance.now() - t0) / 1000;
  console.log(`\n=== FULL-CUBE RESULTS ===`);
  console.log(`colors checked: ${TOTAL_COLORS.toLocaleString()}`);
  console.log(`throws: ${totalThrows}`);
  console.log(`badShades (count/distinct/HEX): ${totalBadShades}`);
  console.log(`badKeys: ${totalBadKeys}`);
  console.log(`badSlot (assignedShade/exact HEX): ${totalBadSlot}`);
  console.log(`badJsonSafe (undefined/NaN/Infinity): ${totalBadJsonSafe}`);
  console.log(`scalesWithWarnings: ${totalScalesWithWarnings.toLocaleString()}`);
  console.log(`totalWarnings: ${totalWarnings.toLocaleString()}`);
  console.log(`warningsByCode: ${JSON.stringify(aggWarningCounts)}`);
  if (firstError) console.log(`firstError: ${JSON.stringify(firstError)}`);
  console.log(
    `digest (SHA-256 over 512 ordered chunk SHA-256 digests, chunk=${CHUNK_SIZE}): ${digest}`,
  );
  console.log(`written to: ${outPath}`);
  console.log(`Full-cube total time: ${elapsed.toFixed(2)}s`);
}
