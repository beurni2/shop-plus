#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { DEFAULT_ROOTS, countScannedFiles, scanForPatterns, walkFiles } from './scan.mjs';

/**
 * CI gate: no-ml-libs stubs (B+I-11, Ten Laws #5).
 * The canonical pipeline is deterministic + on-device: no generative
 * alteration, no model cutout/segmentation/classification, no server-side
 * per-image inference, no AI-derived facts — enforced here as (a) a banned
 * ML/generative/inference dependency list over every workspace package.json
 * and (b) a banned import scan over source. Deterministic image libs are not
 * on the list; models are.
 */
const BANNED_LIBS = [
  'tensorflow',
  '@tensorflow',
  'onnx',
  'torch',
  'pytorch',
  'mediapipe',
  '@mediapipe',
  'ml5',
  'brain.js',
  '@xenova',
  '@huggingface',
  'openai',
  '@anthropic-ai',
  'replicate',
  'cohere',
  'diffusers',
  'stable-diffusion',
  'face-api',
  'opencv',
  'deepface',
  'clarifai',
];

const args = process.argv.slice(2);
const roots = args.length > 0 ? args : DEFAULT_ROOTS;
if (countScannedFiles(roots) === 0) {
  console.error(`no-ml-libs ERROR — no scannable files under ${roots.join(', ')}; refusing to pass on an empty scan`);
  process.exit(2);
}
const problems = [];

/* The ROOT manifest sits under no product root, so a run that covers the
   whole product reads it as well (the same test scan.mjs uses for its layout
   check); a fixture run reads exactly what it names. */
const wholeProduct = args.length === 0 || DEFAULT_ROOTS.every((r) => roots.includes(r));
const manifestRoots = wholeProduct ? ['package.json', ...roots] : roots;

// (a) dependency scan over the root manifest and the workspace package manifests
for (const root of manifestRoots) {
  for (const file of walkFiles(root)) {
    if (!file.endsWith('package.json')) continue;
    let manifest;
    try {
      manifest = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    const depNames = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
    ];
    for (const dep of depNames) {
      for (const banned of BANNED_LIBS) {
        if (dep.toLowerCase().includes(banned)) {
          problems.push(`${file}: banned ML/inference dependency "${dep}" (matches "${banned}")`);
        }
      }
    }
  }
}

// (b) import scan over source
const importPatterns = BANNED_LIBS.map((lib) => ({
  name: `import:${lib}`,
  regex: new RegExp(`(from\\s+|require\\(|import\\()\\s*['"\`][^'"\`]*${lib.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'),
}));
for (const hit of scanForPatterns(roots, importPatterns)) {
  problems.push(`${hit.file}:${hit.lineNo} [${hit.pattern}] ${hit.line}`);
}

if (problems.length === 0) {
  console.log(`no-ml-libs OK — no ML/generative/inference dependency or import in ${roots.join(', ')} (SP-I11 deterministic only — no learned ranking, no generative)`);
  process.exit(0);
}
console.error(`no-ml-libs FAILED (SP-I11 deterministic only — no learned ranking, no generative) — ${problems.length} problem(s):`);
for (const p of problems) console.error(`  ${p}`);
process.exit(1);
