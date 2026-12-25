import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { chromium, firefox, webkit } from 'playwright-core';
import { generateAdaptiveHarmony } from '../dist/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

// Deterministic seed for 20,000 random colors
const SEED = 0x57a6e6c4;

const FULL_CUBE_COLORS = 16_777_216;
const FULL_CUBE_CHUNK_SIZE = 32_768;
const ENGINE_TYPES = { chromium, firefox, webkit };

function parseFlagValue(name, fallback) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg === undefined ? fallback : arg.slice(prefix.length);
}

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexByte(n) {
  return n.toString(16).toUpperCase().padStart(2, '0');
}

function buildInputList() {
  const inputs = [];
  // 1. Every 3rd RGB value: 0,3,6,...,255 (86^3 = 636,056)
  for (let r = 0; r <= 255; r += 3) {
    const rb = hexByte(r);
    for (let g = 0; g <= 255; g += 3) {
      const gb = hexByte(g);
      for (let b = 0; b <= 255; b += 3) {
        inputs.push('#' + rb + gb + hexByte(b));
      }
    }
  }
  const gridCount = inputs.length;

  // 2. 106 golden fixtures
  const golden = JSON.parse(
    readFileSync(resolve(repoRoot, 'tests/regression/golden.json'), 'utf8'),
  );
  const goldenInputs = golden.fixtures.map((f) => f.input);
  for (const hex of goldenInputs) inputs.push(hex);

  // 3. 20,000 seeded random colors
  const rng = mulberry32(SEED);
  const randCount = 20_000;
  for (let i = 0; i < randCount; i++) {
    const r = Math.floor(rng() * 256);
    const g = Math.floor(rng() * 256);
    const b = Math.floor(rng() * 256);
    inputs.push('#' + hexByte(r) + hexByte(g) + hexByte(b));
  }

  return { inputs, gridCount, goldenCount: goldenInputs.length, randCount };
}

function computeDigestNode(inputs) {
  const t0 = performance.now();
  const hash = createHash('sha256');
  const chunkDigests = [];
  let chunkHash = createHash('sha256');
  const CHUNK = 10_000;
  for (let i = 0; i < inputs.length; i++) {
    const line = JSON.stringify(generateAdaptiveHarmony({ primary: inputs[i] })) + '\n';
    hash.update(line);
    chunkHash.update(line);
    if ((i + 1) % 100_000 === 0) {
      console.log(`Node progress ${(i + 1).toLocaleString()}/${inputs.length.toLocaleString()}`);
    }
    if ((i + 1) % CHUNK === 0 || i === inputs.length - 1) {
      chunkDigests.push(chunkHash.digest('hex'));
      chunkHash = createHash('sha256');
    }
  }
  return {
    digest: hash.digest('hex'),
    chunkDigests,
    elapsedMs: performance.now() - t0,
  };
}

// Pure-JS SHA-256 (FIPS 180-4) or WebCrypto crypto.subtle.digest for browsers.
// Using incremental chunking + final WebCrypto SHA-256 works cleanly in Chromium, Firefox, WebKit!
// Wait: browsers' crypto.subtle.digest only takes a single buffer (no streaming),
// OR we can bundle a tiny pure-JS streaming SHA-256 in the browser page! That gives the exact same
// flat streaming SHA-256 digest as Node's crypto.createHash('sha256') with O(1) memory!
const BROWSER_SHA256_SRC = `
function createSha256() {
  const K = new Uint32Array([
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ]);
  let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a,h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19;
  const buf = new Uint8Array(64);
  const w = new Uint32Array(64);
  let bufLen = 0;
  let totalBytes = 0;
  const enc = new TextEncoder();

  function compress() {
    for (let i = 0; i < 16; i++) {
      const o = i * 4;
      w[i] = (buf[o] << 24) | (buf[o+1] << 16) | (buf[o+2] << 8) | buf[o+3];
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i-15], y = w[i-2];
      const s0 = ((x>>>7)|(x<<25)) ^ ((x>>>18)|(x<<14)) ^ (x>>>3);
      const s1 = ((y>>>17)|(y<<15)) ^ ((y>>>19)|(y<<13)) ^ (y>>>10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
    }
    let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e>>>6)|(e<<26)) ^ ((e>>>11)|(e<<21)) ^ ((e>>>25)|(e<<7));
      const ch = (e & f) ^ ((~e) & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a>>>2)|(a<<30)) ^ ((a>>>13)|(a<<19)) ^ ((a>>>22)|(a<<10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h=g; g=f; f=e; e=(d + t1)>>>0; d=c; c=b; b=a; a=(t1 + t2)>>>0;
    }
    h0=(h0+a)>>>0; h1=(h1+b)>>>0; h2=(h2+c)>>>0; h3=(h3+d)>>>0;
    h4=(h4+e)>>>0; h5=(h5+f)>>>0; h6=(h6+g)>>>0; h7=(h7+h)>>>0;
  }

  function updateBytes(bytes) {
    totalBytes += bytes.length;
    let i = 0;
    if (bufLen > 0) {
      const take = Math.min(64 - bufLen, bytes.length);
      buf.set(bytes.subarray(0, take), bufLen);
      bufLen += take;
      i += take;
      if (bufLen === 64) { compress(); bufLen = 0; }
    }
    while (i + 64 <= bytes.length) {
      buf.set(bytes.subarray(i, i + 64), 0);
      compress();
      i += 64;
    }
    if (i < bytes.length) {
      buf.set(bytes.subarray(i), 0);
      bufLen = bytes.length - i;
    }
  }

  return {
    update(str) { updateBytes(enc.encode(str)); },
    digest() {
      const bitLen = totalBytes * 8;
      const pad = new Uint8Array(((bufLen < 56) ? (56 - bufLen) : (120 - bufLen)) + 8);
      pad[0] = 0x80;
      const hi = Math.floor(bitLen / 0x100000000);
      const lo = bitLen >>> 0;
      const o = pad.length - 8;
      pad[o]=(hi>>>24)&255; pad[o+1]=(hi>>>16)&255; pad[o+2]=(hi>>>8)&255; pad[o+3]=hi&255;
      pad[o+4]=(lo>>>24)&255; pad[o+5]=(lo>>>16)&255; pad[o+6]=(lo>>>8)&255; pad[o+7]=lo&255;
      updateBytes(pad);
      return [h0,h1,h2,h3,h4,h5,h6,h7].map(v => v.toString(16).padStart(8,'0')).join('');
    }
  };
}
`;

/**
 * Full-cube mode (--full-cube): discrete-output digest over all 16,777,216
 * colors in Chromium (or the requested engines) using parallel pages.
 * Each page hashes fixed 32,768-color chunks with WebCrypto; the master
 * digest is SHA-256 over the 512 ordered chunk digests — exactly the
 * format of tests/acceptance/full-cube.sha256 produced by
 * scripts/full-cube.mjs in Node.
 */
async function runFullCube(tAll) {
  const engineNames = parseFlagValue('engines', 'chromium').split(',').filter(Boolean);
  const pageCount = Number.parseInt(parseFlagValue('pages', '8'), 10);
  const nodeDigest = readFileSync(
    resolve(repoRoot, 'tests/acceptance/full-cube.sha256'),
    'utf8',
  ).trim();
  console.log('=== CROSS-ENGINE FULL CUBE ===');
  console.log(`Node digest (tests/acceptance/full-cube.sha256): ${nodeDigest}`);
  console.log(
    `Engines: ${engineNames.join(', ')}; parallel pages per engine: ${pageCount}; ` +
      `${FULL_CUBE_COLORS.toLocaleString()} colors in ${FULL_CUBE_CHUNK_SIZE.toLocaleString()}-color chunks`,
  );

  const bundleCode = readFileSync(resolve(repoRoot, 'dist/index.js'), 'utf8');
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Full-Cube Cross-Engine</title></head>
<body>
<script type="module">
import { generateAdaptiveHarmony } from '/dist/index.js';
window.__runFullCubeRange = async function(start, end, chunkSize) {
  function colHex(n) { return '#' + n.toString(16).toUpperCase().padStart(6, '0'); }
  const digests = [];
  for (let chunkStart = start; chunkStart < end; chunkStart += chunkSize) {
    const chunkEnd = Math.min(chunkStart + chunkSize, end);
    let text = '';
    for (let i = chunkStart; i < chunkEnd; i++) {
      text += JSON.stringify(generateAdaptiveHarmony({ primary: colHex(i) })) + '\\n';
    }
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    digests.push([...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''));
  }
  return digests;
};
window.__ready = true;
</script>
</body>
</html>`;

  const server = createServer((req, res) => {
    if (req.url === '/dist/index.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(bundleCode);
    } else {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const url = `http://127.0.0.1:${server.address().port}/`;

  const totalChunks = Math.ceil(FULL_CUBE_COLORS / FULL_CUBE_CHUNK_SIZE);
  const groupChunks = 8;
  const groupCount = Math.ceil(totalChunks / groupChunks);
  let failures = 0;

  for (const name of engineNames) {
    const type = ENGINE_TYPES[name];
    if (type === undefined) {
      console.log(`${name}: UNKNOWN ENGINE (expected chromium, firefox, or webkit)`);
      failures += 1;
      continue;
    }
    console.log(`Launching ${name} with ${pageCount} parallel pages...`);
    let browser;
    const started = performance.now();
    try {
      browser = await type.launch({ headless: true });
      const version = browser.version();
      const pages = [];
      for (let p = 0; p < pageCount; p += 1) {
        const page = await browser.newPage();
        await page.goto(url, { waitUntil: 'load' });
        await page.waitForFunction(() => window.__ready === true);
        pages.push(page);
      }
      const groupDigests = new Array(groupCount);
      let nextGroup = 0;
      let completedGroups = 0;
      await Promise.all(
        pages.map(async (page) => {
          for (;;) {
            const group = nextGroup;
            nextGroup += 1;
            if (group >= groupCount) {
              return;
            }
            const start = group * groupChunks * FULL_CUBE_CHUNK_SIZE;
            const end = Math.min(start + groupChunks * FULL_CUBE_CHUNK_SIZE, FULL_CUBE_COLORS);
            groupDigests[group] = await page.evaluate(
              ([s, e, cs]) => window.__runFullCubeRange(s, e, cs),
              [start, end, FULL_CUBE_CHUNK_SIZE],
            );
            completedGroups += 1;
            const doneColors = Math.min(
              completedGroups * groupChunks * FULL_CUBE_CHUNK_SIZE,
              FULL_CUBE_COLORS,
            );
            console.log(
              `${name} progress ${doneColors.toLocaleString()}/${FULL_CUBE_COLORS.toLocaleString()} ` +
                `(${((doneColors / FULL_CUBE_COLORS) * 100).toFixed(1)}%) elapsed=${((performance.now() - started) / 1000).toFixed(1)}s`,
            );
          }
        }),
      );
      const master = createHash('sha256');
      for (const digests of groupDigests) {
        for (const hex of digests) {
          master.update(Buffer.from(hex, 'hex'));
        }
      }
      const digest = master.digest('hex');
      const match = digest === nodeDigest;
      console.log(
        `${name} (${version}): full-cube sha256=${digest} match=${match} ` +
          `elapsed=${((performance.now() - started) / 1000).toFixed(2)}s`,
      );
      if (!match) {
        failures += 1;
      }
    } catch (err) {
      failures += 1;
      console.log(`${name}: FAILED (${err.message})`);
    } finally {
      if (browser !== undefined) {
        await browser.close();
      }
    }
  }

  server.close();
  console.log(
    `Cross-engine full-cube total time: ${((performance.now() - tAll) / 1000).toFixed(2)}s`,
  );
  if (failures > 0) {
    process.exit(1);
  }
}

async function main() {
  const tAll = performance.now();
  if (process.argv.includes('--full-cube')) {
    await runFullCube(tAll);
    return;
  }

  console.log('=== CROSS-ENGINE DETERMINISM ===');
  console.log(`Seed: 0x${SEED.toString(16).toUpperCase()} (${SEED})`);
  console.log(`Node version: ${process.version}`);

  const { inputs, gridCount, goldenCount, randCount } = buildInputList();
  console.log(
    `Total inputs: ${inputs.length.toLocaleString()} (grid=${gridCount.toLocaleString()}, golden=${goldenCount}, rand=${randCount.toLocaleString()})`,
  );

  // Self-test our browser SHA-256 matches Node on sample strings before launching browsers
  const fnTest = new Function(`${BROWSER_SHA256_SRC}; return createSha256;`);
  const bs = fnTest()();
  bs.update('hello world\n');
  bs.update('test 1234567890');
  const ns = createHash('sha256').update('hello world\n').update('test 1234567890').digest('hex');
  if (bs.digest() !== ns) {
    throw new Error('Browser SHA-256 self-test failed!');
  }
  console.log('Pure-JS SHA-256 self-test: PASS');

  console.log('Running Node sweep...');
  const nodeRes = computeDigestNode(inputs);
  console.log(
    `Node (${process.version}): sha256=${nodeRes.digest} elapsed=${(nodeRes.elapsedMs / 1000).toFixed(2)}s`,
  );

  // Start lightweight HTTP server serving dist/index.js and harness HTML
  const bundleCode = readFileSync(resolve(repoRoot, 'dist/index.js'), 'utf8');
  const goldenJson = JSON.parse(
    readFileSync(resolve(repoRoot, 'tests/regression/golden.json'), 'utf8'),
  ).fixtures.map((f) => f.input);

  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Cross-Engine Audit</title></head>
<body>
<script type="module">
import { generateAdaptiveHarmony } from '/dist/index.js';
${BROWSER_SHA256_SRC}
window.__runSweep = function(seed, goldenInputs, randCount, collectPerf) {
  function mulberry32(s) {
    return function () {
      s |= 0; s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hb(n) { return n.toString(16).toUpperCase().padStart(2, '0'); }
  const inputs = [];
  for (let r = 0; r <= 255; r += 3) {
    const rb = hb(r);
    for (let g = 0; g <= 255; g += 3) {
      const gb = hb(g);
      for (let b = 0; b <= 255; b += 3) {
        inputs.push('#' + rb + gb + hb(b));
      }
    }
  }
  for (let i = 0; i < goldenInputs.length; i++) inputs.push(goldenInputs[i]);
  const rng = mulberry32(seed);
  for (let i = 0; i < randCount; i++) {
    inputs.push('#' + hb(Math.floor(rng()*256)) + hb(Math.floor(rng()*256)) + hb(Math.floor(rng()*256)));
  }

  const t0 = performance.now();
  const h = createSha256();
  const chunkDigests = [];
  let ch = createSha256();
  const CHUNK = 10000;
  for (let i = 0; i < inputs.length; i++) {
    const line = JSON.stringify(generateAdaptiveHarmony({ primary: inputs[i] })) + '\\n';
    h.update(line);
    ch.update(line);
    if ((i + 1) % CHUNK === 0 || i === inputs.length - 1) {
      chunkDigests.push(ch.digest());
      ch = createSha256();
    }
  }
  const sweepMs = performance.now() - t0;

  let perf = null;
  if (collectPerf) {
    // Warm up 1,000 calls, then time 20,000 calls individually
    for (let i = 0; i < 1000; i++) generateAdaptiveHarmony({ primary: inputs[i] });
    const samples = new Array(20000);
    for (let i = 0; i < 20000; i++) {
      const p0 = performance.now();
      generateAdaptiveHarmony({ primary: inputs[(i * 31) % inputs.length] });
      samples[i] = performance.now() - p0;
    }
    samples.sort((a, b) => a - b);
    perf = {
      count: samples.length,
      min: samples[0],
      p50: samples[Math.floor(samples.length * 0.5)],
      p95: samples[Math.floor(samples.length * 0.95)],
      p99: samples[Math.floor(samples.length * 0.99)],
      max: samples[samples.length - 1],
    };
  }
  return { count: inputs.length, digest: h.digest(), chunkDigests, sweepMs, perf };
};
window.__diffRange = function(seed, goldenInputs, randCount, start, end) {
  function mulberry32(s) {
    return function () {
      s |= 0; s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hb(n) { return n.toString(16).toUpperCase().padStart(2, '0'); }
  const inputs = [];
  for (let r = 0; r <= 255; r += 3) {
    const rb = hb(r);
    for (let g = 0; g <= 255; g += 3) {
      const gb = hb(g);
      for (let b = 0; b <= 255; b += 3) {
        inputs.push('#' + rb + gb + hb(b));
      }
    }
  }
  for (let i = 0; i < goldenInputs.length; i++) inputs.push(goldenInputs[i]);
  const rng = mulberry32(seed);
  for (let i = 0; i < randCount; i++) {
    inputs.push('#' + hb(Math.floor(rng()*256)) + hb(Math.floor(rng()*256)) + hb(Math.floor(rng()*256)));
  }
  const out = [];
  for (let i = start; i < end; i++) {
    out.push({ input: inputs[i], json: JSON.stringify(generateAdaptiveHarmony({ primary: inputs[i] })) });
  }
  return out;
};
window.__ready = true;
</script>
</body>
</html>`;

  const server = createServer((req, res) => {
    if (req.url === '/dist/index.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(bundleCode);
    } else {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/`;

  const results = [
    {
      engine: `Node ${process.version}`,
      digest: nodeRes.digest,
      chunkDigests: nodeRes.chunkDigests,
      elapsedMs: nodeRes.elapsedMs,
    },
  ];
  const requestedEngines = parseFlagValue('engines', 'chromium,firefox,webkit')
    .split(',')
    .filter(Boolean);
  const engines = requestedEngines.map((name) => ({
    name,
    type: ENGINE_TYPES[name],
    collectPerf: name === 'chromium',
  }));
  for (const eng of engines) {
    if (eng.type === undefined) {
      throw new Error(`Unknown engine "${eng.name}" (expected chromium, firefox, or webkit)`);
    }
  }

  for (const eng of engines) {
    console.log(`Launching ${eng.name}...`);
    let browser;
    try {
      browser = await eng.type.launch({ headless: true });
      const version = browser.version();
      const page = await browser.newPage();
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__ready === true);
      const t0 = performance.now();
      const out = await page.evaluate(
        ([s, g, rc, cp]) => window.__runSweep(s, g, rc, cp),
        [SEED, goldenJson, randCount, eng.collectPerf],
      );
      console.log(
        `${eng.name} (${version}): count=${out.count.toLocaleString()} sha256=${out.digest} elapsed=${(out.sweepMs / 1000).toFixed(2)}s (wall=${((performance.now() - t0) / 1000).toFixed(2)}s)`,
      );
      if (out.perf) {
        console.log(
          `${eng.name} per-call timing (${out.perf.count} calls after 1000 warmup): min=${out.perf.min.toFixed(4)}ms p50=${out.perf.p50.toFixed(4)}ms p95=${out.perf.p95.toFixed(4)}ms p99=${out.perf.p99.toFixed(4)}ms max=${out.perf.max.toFixed(4)}ms`,
        );
      }

      const match = out.digest === nodeRes.digest;
      console.log(`${eng.name} === Node: ${match}`);
      if (!match) {
        const diffChunks = [];
        for (let c = 0; c < nodeRes.chunkDigests.length; c++) {
          if (nodeRes.chunkDigests[c] !== out.chunkDigests[c]) diffChunks.push(c);
        }
        console.log(
          `${eng.name} differing chunks (${diffChunks.length}/${nodeRes.chunkDigests.length}): ${diffChunks.slice(0, 20).join(',')}`,
        );
        const diffs = [];
        for (const c of diffChunks) {
          if (diffs.length >= 50) break;
          const start = c * 10_000;
          const end = Math.min(start + 10_000, inputs.length);
          const browserRows = await page.evaluate(
            ([s, g, rc, st, en]) => window.__diffRange(s, g, rc, st, en),
            [SEED, goldenJson, randCount, start, end],
          );
          for (let k = 0; k < browserRows.length; k++) {
            const idx = start + k;
            const nodeJson = JSON.stringify(generateAdaptiveHarmony({ primary: inputs[idx] }));
            if (nodeJson !== browserRows[k].json) {
              diffs.push({
                index: idx,
                input: inputs[idx],
                node: nodeJson,
                browser: browserRows[k].json,
              });
              if (diffs.length >= 50) break;
            }
          }
        }
        console.log(`Found ${diffs.length} differing colors (capped at 50) for ${eng.name}:`);
        for (const d of diffs) {
          console.log(`  [${d.index}] ${d.input}`);
          console.log(`    node:    ${d.node}`);
          console.log(`    ${eng.name}: ${d.browser}`);
        }
      }
      results.push({ engine: `${eng.name} ${version}`, digest: out.digest, match });
    } catch (err) {
      console.log(`${eng.name}: FAILED (${err.message})`);
      results.push({ engine: eng.name, digest: null, error: err.message });
    } finally {
      if (browser) await browser.close();
    }
  }

  server.close();
  console.log('\n=== CROSS-ENGINE SUMMARY ===');
  for (const r of results) {
    console.log(`  ${r.engine}: ${r.digest ?? `ERROR: ${r.error}`}`);
  }
  console.log(`Cross-engine total time: ${((performance.now() - tAll) / 1000).toFixed(2)}s`);
  const allMatch = results.every((r) => r.digest !== null && r.match !== false);
  if (!allMatch) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
