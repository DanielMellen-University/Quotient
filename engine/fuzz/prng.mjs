// Deterministic seeded PRNG helpers for Quotient parser and ABI fuzzing.

export const DEFAULT_FUZZ_SEED = 0x5154_0105;

export function createRng(seed = DEFAULT_FUZZ_SEED) {
  let state = seed >>> 0;
  function nextU32() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }
  function nextFloat() {
    return nextU32() / 4294967296;
  }
  function randInt(lo, hi) {
    return lo + (nextU32() % (hi - lo + 1));
  }
  function pick(items) {
    return items[nextU32() % items.length];
  }
  function chance(probability) {
    return nextFloat() < probability;
  }
  return { nextU32, nextFloat, randInt, pick, chance };
}

export function hexToBytes(hex) {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length % 2 !== 0) {
    throw new Error("hex string must have even length");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes, maxBytes = 48) {
  const slice = bytes.subarray(0, Math.min(bytes.length, maxBytes));
  return Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join("");
}
