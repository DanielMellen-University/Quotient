// Shared synthetic corpus for the typed native parser and published WASM ABI.
import assert from "node:assert/strict";

export const CASE_COUNT = 5_000;
export const CORPUS_SEED = 0x51a7c0de;

function seeded(seed) {
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff, "seed must be a u32");
  let state = seed;
  return () => (state = (Math.imul(1_664_525, state) + 1_013_904_223) >>> 0);
}

const ok = (input, statements = 1) => ({ input, expected: { statements } });
const err = (input, kind, start, end) => ({ input, expected: { kind, start, end } });
const unsupportedGlyphs = ["α", "𝑥", "🙂"];
const mathGlyphs = ["≤", "≥", "×", "÷", "−"];
const families = [
  ["arithmetic", (n, m) => ok(`(${n}+x)*${m}`)],
  ["missing-operand", (n, m) => err(`${n}+*${m}`, "UnexpectedToken", n.length + 1, n.length + 2)],
  ["matrix", (n, m) => ok(`[[${n},${m}],[0,1]]`)],
  ["statement-list", (n, m) => ok(`${n}, ${m}`, 2)],
  ["unicode-math", (n, m) => ok(`${n} ${mathGlyphs[Number(m) % mathGlyphs.length]} ${m}`)],
  ["unicode-invalid", (n, m) => {
    const glyph = unsupportedGlyphs[Number(m) % unsupportedGlyphs.length];
    const prefix = `${n} + `;
    return err(prefix + glyph, "Lexical", prefix.length, prefix.length + Buffer.byteLength(glyph));
  }],
  ["nested-valid", (n, m) => {
    const depth = 1 + Number(m) % 30;
    return ok("(".repeat(depth) + n + ")".repeat(depth));
  }],
  ["nested-limit", (n, m) => {
    const depth = 34 + Number(m) % 17;
    return err("(".repeat(depth) + n + ")".repeat(depth), "DepthLimit", 32, 33);
  }],
  ["unclosed", (n, m) => {
    const depth = 1 + Number(m) % 24;
    return err("(".repeat(depth) + n + ")".repeat(depth - 1), "UnclosedDelimiter", 0, 1);
  }],
  ["literal-limit", (n) => {
    const input = `1e${n}`;
    return err(input, "NumberLimit", 0, input.length);
  }],
];

export function parserCorpus(seed = CORPUS_SEED) {
  const next = seeded(seed);
  return Array.from({ length: CASE_COUNT }, (_, index) => {
    const [family, example] = families[index % families.length];
    const n = String(10_000 + index);
    const m = String(1 + (next() >>> 12) % 97);
    return { index, family, ...example(n, m) };
  });
}
