// diff-speed entry driver: the harness runs `node /bot/main.ts` (node22). It reads
// /input/cases.json (a JSON array of {id, input}), answers the whole set, and
// writes /output/answers.json: a JSON array of the answers, one per case and in
// the cases' order. Outside a container MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR
// stand in for /input and /output.
//
// Fast path: the whole set is handed to ./solve.wasm (AssemblyScript, one solve()
// call does the JSON structure parse, string decode, line split, interning,
// prefix/suffix trim, anchor guide, banded Myers and patch format, byte-in/byte-out),
// which is ~3x faster than the JS fallback. Any WASM failure (missing file,
// instantiate error, non-zero solve status, trap) falls back to run() from
// ./solve.js (the exact banded JS Myers, fully verified) — the entry never fails
// to produce an answer because the WASM path broke. Both paths are byte-identical
// to the vendor oracle on the full verification suite (see work/verification.md).

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

// V8's incremental marking off, set before solve.js is imported so all of its work runs under it.
setFlagsFromString('--no-incremental-marking');

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const inputBytes = readFileSync(join(INPUT_DIR, 'cases.json'));

/** Run the whole set through the WASM module; returns the answers bytes (a JSON array). */
async function runWasm(input: Buffer): Promise<Buffer> {
  const wasmBytes = readFileSync(new URL('./solve.wasm', import.meta.url));
  const { instance } = await WebAssembly.instantiate(wasmBytes, {
    env: {
      abort() {
        throw new Error('wasm abort');
      },
    },
  });
  const ex = instance.exports as {
    memory: WebAssembly.Memory;
    allocBytes: (n: number) => number;
    solve: (ptr: number, len: number) => number;
    outPtr: () => number;
    outLen: () => number;
    status: () => number;
  };
  const ptr = ex.allocBytes(input.length);
  new Uint8Array(ex.memory.buffer).set(input, ptr);
  const rc = ex.solve(ptr, input.length);
  if (rc !== 0) throw new Error(`wasm solve rc=${rc} status=${ex.status()}`);
  return Buffer.from(new Uint8Array(ex.memory.buffer).subarray(ex.outPtr(), ex.outPtr() + ex.outLen()));
}

let out: Buffer;
try {
  out = await runWasm(inputBytes);
} catch {
  // Fall back to the exact JS solver (same answers, slower).
  const { run } = (await import(new URL('./solve.js', import.meta.url).href)) as {
    run: (input: unknown) => unknown;
  };
  const cases = JSON.parse(inputBytes.toString('utf8')) as { id: string; input: unknown }[];
  const answers: unknown[] = [];
  for (const c of cases) answers.push(run(c.input));
  out = Buffer.from(JSON.stringify(answers));
}

writeFileSync(join(OUTPUT_DIR, 'answers.json'), out);
