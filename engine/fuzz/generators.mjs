// Seeded adversarial input generators covering parser and JSON ABI surfaces.
import { createRng, DEFAULT_FUZZ_SEED } from "./prng.mjs";

export const ABI_OPS = [
  "parse", "format", "classify", "version",
  "auto", "simplify", "expand", "factor", "solve", "system", "inequality",
  "diff", "integrate", "definite_integral", "limit", "series", "tangent", "critical_points", "ode",
  "plot_explicit", "plot_parametric", "plot_inequality", "plot_implicit",
  "find_roots", "plot_polar", "poi", "find_extrema",
  "solve_linear", "solve_quadratic", "record_steps",
];

const ALL_OPS_WITH_BAD = [
  ...ABI_OPS,
  "", "unknown_op", "PARSE", "auto\u0000", "diff\n", "a".repeat(80),
];

const ATOMS = [
  "x", "y", "z", "t", "theta", "r", "pi", "e", "i",
  "0", "1", "2", "3", "42", "99999999999999999999",
  "1e308", "1e309", "1e-324", "1e-400", "0.00000000000000001",
];
const BINARY_OPS = ["+", "-", "*", "/", "^", "=", "<", ">", "<=", ">=", "!=", ",", ";", "|", ":"];
const UNARY_OPS = ["+", "-", "!", "~", "'"];
const FUNCS = [
  "sin", "cos", "tan", "ln", "log", "log_2", "log_10", "exp", "sqrt", "abs",
  "diff", "int", "lim", "taylor", "maclaurin", "ode", "f",
];
const UNICODE_TOKENS = [
  "\u0000", "\u0001", "\u0007", "\u0008", "\u000b", "\u000c", "\u001b", "\u007f",
  "\u00a0", "\u200b", "\u202e", "\ufeff",
  "\u03c0", "\u03b8", "\u221e", "\u221a", "\u00b2", "\u00d7", "\u00f7",
  "\u2212", "\u2264", "\u2265", "\u2260", "\ud83d\ude00", "x\u0301",
  "\u00b7", "\u22c5", "\u00b0", "\u00b3", "\u207b", "\u03b1", "\u03c9", "\u0393", "\u03a9",
  "\u222b", "\u2211", "\u2208", "\u222a", "\u00ac", "\u2192", "\u21d2", "\u230a", "\u2309", "\u2032", "\u2033",
];

const encoder = new TextEncoder();

function genDeepNested(rng, idx) {
  const depth = [24, 32, 33, 40, 64, 128, 256][idx % 7];
  const style = idx % 8;
  if (style === 0) return "(".repeat(depth) + "x" + ")".repeat(depth);
  if (style === 1) return "(".repeat(depth) + "x + 1";
  if (style === 2) return "[".repeat(depth) + "1" + "]".repeat(depth);
  if (style === 3) return "sin(".repeat(depth) + "x" + ")".repeat(depth);
  if (style === 4) return "-".repeat(depth) + "x";
  if (style === 5) return "{".repeat(depth) + "x>0" + "}".repeat(depth);
  if (style === 6) return "([".repeat(depth >> 1) + "x" + "])".repeat(depth >> 1);
  return "f(".repeat(depth) + "1,2" + ")".repeat(rng.randInt(0, depth));
}

function genGiantExponent(rng, idx) {
  const fixed = [
    "2^999999999",
    "x^(10^1000)",
    "(x+1)^99999",
    "(x+y+z)^500",
    "2^2^2^2^2^2^2^2",
    "x^x^x^x^x^x^x",
    "1e999999",
    "1e-999999",
    "1e+2147483648",
    "1e-2147483648",
    "9".repeat(200) + "^" + "9".repeat(200),
    "0^0^0^0",
    "(-1)^(1/999999999)",
    "x^9223372036854775807",
    "x^-9223372036854775808",
    "(2x^999999 + 1)^999999",
  ];
  if (idx < fixed.length) return fixed[idx];
  const base = rng.pick(["2", "x", "(x+1)", "(x^2-1)", "0", "-1", "10", "e", "pi"]);
  const exp = rng.pick(["99999999", "10^500", "2^2^2^2^2", "1e500", "-99999999", "99999/3", "0", "x^99999"]);
  return base + "^" + exp;
}

function genOperatorChain(rng) {
  const len = rng.randInt(3, 64);
  let out = "";
  for (let k = 0; k < len; k += 1) {
    const r = rng.nextFloat();
    if (r < 0.55) out += rng.pick(BINARY_OPS);
    else if (r < 0.75) out += rng.pick(UNARY_OPS);
    else if (r < 0.9) out += rng.pick(ATOMS);
    else out += rng.pick(FUNCS) + "(";
    if (rng.chance(0.2)) out += " ";
  }
  return out;
}

function genExtremeNumber(rng, idx) {
  const fixed = [
    "0", "-0", "0.0", ".0", "0.", "..", "1..2", "1e", "1e+", "1e-", "1e+-2",
    "9223372036854775807", "-9223372036854775808", "18446744073709551615", "18446744073709551616",
    "1.7976931348623157e308", "1.7976931348623157e309", "5e-324", "1e-325",
    "NaN", "Infinity", "-Infinity", "inf", "-inf",
    "9".repeat(127), "9".repeat(128), "9".repeat(129), "9".repeat(512),
    "0." + "0".repeat(300) + "1",
    "1" + "0".repeat(400),
  ];
  if (idx < fixed.length) return fixed[idx];
  const digits = rng.randInt(1, 180);
  let s = rng.chance(0.5) ? "-" : "";
  for (let k = 0; k < digits; k += 1) s += String(rng.randInt(0, 9));
  if (rng.chance(0.4)) s += "." + "9".repeat(rng.randInt(0, 32));
  if (rng.chance(0.5)) s += rng.pick(["e", "E"]) + rng.pick(["", "+", "-"]) + String(rng.randInt(0, 999999));
  return s;
}

function genControlUnicode(rng) {
  const len = rng.randInt(1, 24);
  let s = "";
  for (let k = 0; k < len; k += 1) {
    const r = rng.nextFloat();
    if (r < 0.5) s += rng.pick(UNICODE_TOKENS);
    else if (r < 0.8) s += rng.pick(ATOMS);
    else s += rng.pick(["int_0^1(", "d/dx(", "y'=x; y(1)", ",,", ";;", "->"]);
  }
  return s;
}

function genEmptyOrHuge(rng, idx) {
  const fixed = [
    "", " ", "\t\n\r", "x".repeat(8191), "x".repeat(8192), "x".repeat(8193),
    "1+".repeat(512) + "1", "1+".repeat(1024) + "1", "(".repeat(4096),
  ];
  if (idx < fixed.length) return fixed[idx];
  const kind = idx % 4;
  if (kind === 0) return " ".repeat(rng.randInt(0, 64));
  if (kind === 1) return "x".repeat(rng.randInt(8180, 8220));
  if (kind === 2) return "a+".repeat(rng.randInt(500, 600)) + "1";
  return ",".repeat(rng.randInt(1, 40));
}

function genInvalidUtf8Bytes(rng, idx) {
  const fixed = [
    new Uint8Array([0x80]),
    new Uint8Array([0xc0, 0xaf]),
    new Uint8Array([0xe0, 0x80, 0xaf]),
    new Uint8Array([0xed, 0xa0, 0x80]),
    new Uint8Array([0xf4, 0x90, 0x80, 0x80]),
    new Uint8Array([0x00]),
    new Uint8Array([0x7b, 0x00, 0x7d]),
    new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d]),
    new Uint8Array([
      0x7b, 0x22, 0x76, 0x22, 0x3a, 0x31, 0x2c, 0x22, 0x6f, 0x70, 0x22, 0x3a,
      0x22, 0x70, 0x61, 0x72, 0x73, 0x65, 0x22, 0x2c, 0x22, 0x69, 0x6e, 0x70,
      0x75, 0x74, 0x22, 0x3a, 0x22, 0xff, 0xfe, 0x22, 0x7d,
    ]),
  ];
  if (idx < fixed.length) return fixed[idx];
  const len = rng.randInt(1, 160);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) out[i] = rng.randInt(0, 255);
  return out;
}

function genMalformedJsonBytes(rng, idx) {
  const fixed = [
    "", " ", "{", "}", "[]", "null", "true", "123", '"hello"',
    '{"v":1}', '{"v":1,"op":"parse"}', '{"v":1,"op":"parse","input":"x"',
    '{"v":1,"op":"parse","input":"x"} trailing',
    '{"v":1,"op":"parse","input":"\\uD800"}',
    '{"v":1,"op":"parse","input":"\\uDC00"}',
    '{"v":1,"op":"parse","input":"\\uD800\\u0041"}',
    '{"v":1,"op":"parse","input":"\\u123"}',
    '{"v":1,"op":"parse","input":"\\x41"}',
    '{"v":999999999999999999999999999,"op":"parse","input":"x"}',
    '{"v":-1,"op":"parse","input":"x"}',
    '{"v":"1","op":"parse","input":"x"}',
    '{"v":1,"op":"poi","input":' + "{".repeat(400) + "}".repeat(400) + "}",
    '{"v":1,"op":"poi","input":' + "[".repeat(400) + "]".repeat(400) + "}",
    '{"v":1,"op":"record_steps","input":' + "[".repeat(300) + "]".repeat(300) + "}",
    '{"v":1,"op":"parse","input":"' + "x".repeat(32770) + '"}',
  ];
  if (idx < fixed.length) return encoder.encode(fixed[idx]);
  const op = rng.pick(ALL_OPS_WITH_BAD);
  const valid = JSON.stringify({ v: 1, op, input: genOperatorChain(rng) });
  const bytes = encoder.encode(valid);
  if (rng.chance(0.4)) {
    return bytes.subarray(0, rng.randInt(0, bytes.length));
  }
  const mutated = new Uint8Array(bytes);
  const flips = rng.randInt(1, 5);
  for (let f = 0; f < flips; f += 1) {
    mutated[rng.randInt(0, mutated.length - 1)] = rng.randInt(0, 255);
  }
  return mutated;
}

function genStructuredObjectBytes(rng, idx) {
  const kind = idx % 6;
  if (kind === 0) {
    return encoder.encode(JSON.stringify({
      v: 1,
      op: "plot_explicit",
      input: { expressions: [genOperatorChain(rng), "x^2"], x_min: -1e308, x_max: 1e308, samples: rng.pick([0, -1, 1, 999999]) },
    }));
  }
  if (kind === 1) {
    return encoder.encode(JSON.stringify({
      v: 1,
      op: "plot_parametric",
      input: { expression: "(" + genControlUnicode(rng) + ", sin(t))", t_min: 0, t_max: 6.28 },
    }));
  }
  if (kind === 2) {
    return encoder.encode(JSON.stringify({
      v: 1,
      op: "plot_implicit",
      input: { expression: "x^2 + y^2 = 1", x_min: -10, x_max: 10, y_min: -10, y_max: 10, grid: rng.pick([0, 1, 999999]) },
    }));
  }
  if (kind === 3) {
    return encoder.encode(JSON.stringify({
      v: 1,
      op: "find_roots",
      input: { expression: genGiantExponent(rng, idx), x_min: -10, x_max: 10 },
    }));
  }
  if (kind === 4) {
    return encoder.encode(JSON.stringify({
      v: 1,
      op: "poi",
      input: { curves: [{ id: "a", expression: "x^2" }, { id: "b", expression: genControlUnicode(rng) }], x_min: -10, x_max: 10 },
    }));
  }
  return encoder.encode(JSON.stringify({
    v: 1,
    op: "record_steps",
    input: JSON.stringify([["group", "a"], ["step", "x", "x"], ["end"]]),
  }));
}

export function* generateFuzzCases(count = 25000, seed = DEFAULT_FUZZ_SEED) {
  const rng = createRng(seed);
  const familyCounts = {
    deep_nested: 0,
    giant_exponent: 0,
    operator_chain: 0,
    extreme_number: 0,
    control_unicode: 0,
    empty_huge: 0,
    invalid_utf8: 0,
    malformed_json: 0,
    structured_object: 0,
  };
  const families = Object.keys(familyCounts);
  for (let index = 0; index < count; index += 1) {
    const family = families[index % families.length];
    const famIdx = familyCounts[family]++;
    let bytes;
    let label;
    if (family === "invalid_utf8") {
      bytes = genInvalidUtf8Bytes(rng, famIdx);
      label = `raw_utf8 len=${bytes.length}`;
    } else if (family === "malformed_json") {
      bytes = genMalformedJsonBytes(rng, famIdx);
      label = `malformed_json len=${bytes.length}`;
    } else if (family === "structured_object") {
      bytes = genStructuredObjectBytes(rng, famIdx);
      label = `structured_object #${famIdx}`;
    } else {
      const op = ALL_OPS_WITH_BAD[index % ALL_OPS_WITH_BAD.length];
      let input;
      if (family === "deep_nested") input = genDeepNested(rng, famIdx);
      else if (family === "giant_exponent") input = genGiantExponent(rng, famIdx);
      else if (family === "operator_chain") input = genOperatorChain(rng);
      else if (family === "extreme_number") input = genExtremeNumber(rng, famIdx);
      else if (family === "control_unicode") input = genControlUnicode(rng);
      else input = genEmptyOrHuge(rng, famIdx);
      bytes = encoder.encode(JSON.stringify({ v: 1, op, input }));
      label = `${op}:${input.slice(0, 64)}`;
    }
    yield { index, family, bytes, label };
  }
}
