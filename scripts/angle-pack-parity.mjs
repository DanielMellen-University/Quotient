// QT-146: compare angle-mode requests across the shipped WASM modules.
import assert from "node:assert/strict";
import { openEngine } from "../engine/tests/wasm-client.mjs";

function client(bytes) {
  return openEngine(bytes);
}

function required(c, request) {
  const response = c.call(request);
  assert.equal(response.ok, true, JSON.stringify(request) + " -> " + JSON.stringify(response));
  return response;
}

function same(a, b, request, check = true) {
  const first = check ? required(a, request) : a.call(request);
  const second = b.call(request);
  assert.deepEqual(first, second, JSON.stringify(request));
  return first;
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-9, label + ": expected " + expected + ", got " + actual);
}

function batch(bytes, source, xs, angle) {
  const ex = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports;
  if (ex.__wasm_call_ctors) ex.__wasm_call_ctors();
  assert.equal(typeof ex.quotient_eval_batch_angle, "function");
  const allocations = [];
  const alloc = (size, alignment) => {
    const p = ex.blood_alloc(size, alignment) >>> 0;
    allocations.push([p, size]);
    return p;
  };
  try {
    const expr = new TextEncoder().encode(source);
    const ep = alloc(Math.max(expr.length, 1), 1);
    new Uint8Array(ex.memory.buffer).set(expr, ep);
    const xp = alloc(xs.length * 8, 8);
    new Float64Array(ex.memory.buffer, xp, xs.length).set(xs);
    const op = alloc(xs.length * 8, 8);
    const rc = angle === undefined
      ? ex.quotient_eval_batch(ep, expr.length, xp, xs.length, op)
      : ex.quotient_eval_batch_angle(ep, expr.length, xp, xs.length, op, angle);
    const values = rc === 0 ? Array.from(new Float64Array(ex.memory.buffer.slice(op, op + xs.length * 8))) : [];
    return { rc, values };
  } finally {
    for (const [p, size] of allocations) ex.blood_free(p, size);
  }
}

function equalValues(a, b, label) {
  assert.equal(a.rc, b.rc, label);
  assert.equal(a.values.length, b.values.length, label);
  a.values.forEach((v, i) => {
    assert.ok(Object.is(v, b.values[i]) || (Number.isNaN(v) && Number.isNaN(b.values[i])), label + " at " + i);
  });
}

export function checkCoreAngles(coreBytes, engineBytes) {
  const core = client(coreBytes), engine = client(engineBytes);
  const encoded = (op, value) => ({ v: 1, op, input: JSON.stringify(value) });
  let count = 0;
  for (const expression of ["sin(30)", "cos(60)", "tan(45)", "asin(0.5)", "acos(0.5)", "atan(1)",
    "csc(30)", "sec(60)", "cot(45)", "sinh(1)", "cosh(1)", "tanh(1)", "asinh(1)",
    "sin(30°)", "tan(90)"]) {
    for (const angleMode of [undefined, "rad", "deg"]) {
      const input = angleMode === undefined ? { expression } : { expression, angleMode };
      const response = same(core, engine, encoded("evaluate", input), false);
      count++;
      if (response.ok && expression.startsWith("sin(30°")) near(response.result.value, 0.5, expression);
    }
    const bare = same(core, engine, { v: 1, op: "evaluate", input: expression }, false);
    if (!expression.includes("°")) assert.deepEqual(core.call(encoded("evaluate", { expression })), bare, expression + " default");
  }
  const evaluate = (expression, angleMode, bindings = {}) =>
    same(core, engine, encoded("evaluate", { expression, angleMode, bindings })).result.value;
  near(evaluate("sin(30)", "deg"), 0.5, "sin degrees");
  near(evaluate("asin(0.5)", "deg"), 30, "asin degrees");
  near(evaluate("sin(30)", "rad"), Math.sin(30), "sin radians");
  near(evaluate("asin(0.5)", "rad"), Math.asin(0.5), "asin radians");
  near(evaluate("sin(a)", "deg", { a: 30 }), 0.5, "bound degrees");
  for (const f of ["sinh", "cosh", "tanh"]) near(evaluate(f + "(1)", "deg"), Math[f](1), f);
  near(evaluate("sin(30°)", "rad"), 0.5, "explicit degrees in radians");
  near(evaluate("sin(30°)", "deg"), 0.5, "explicit degrees in degrees");
  for (const field of ["options", "args"]) {
    for (const angleMode of ["rad", "deg"]) {
      const response = required(core, { v: 2, op: "core.evaluate", input: "sin(30)", [field]: { angleMode } });
      near(response.result.value, angleMode === "deg" ? 0.5 : Math.sin(30), "v2 " + field);
      count++;
    }
  }
  const xs = [0, 30, 45, 60, 180];
  for (const expression of ["sin(x)", "cos(x)", "asin(x / 180)", "sinh(x / 30)", "sin(x°)"]) {
    const results = {};
    for (const angleMode of [undefined, "rad", "deg"]) {
      const input = { expression, xs };
      if (angleMode) input.angleMode = angleMode;
      results[angleMode ?? "default"] = same(core, engine, encoded("eval_batch", input));
      count++;
    }
    assert.deepEqual(results.default, results.rad, expression + " default batch");
    const binaries = {};
    for (const angle of [undefined, 0, 1, 2]) {
      const a = batch(coreBytes, expression, xs, angle), b = batch(engineBytes, expression, xs, angle);
      equalValues(a, b, expression + " binary " + angle);
      binaries[angle ?? "default"] = a;
      count++;
    }
    if (!expression.includes("°")) equalValues(binaries.default, binaries[0], expression + " default binary");
    assert.equal(binaries[0].rc, 0, expression);
    assert.equal(binaries[1].rc, 0, expression);
    assert.equal(binaries[2].rc, -1, "invalid binary angle mode");
    for (const [angle, mode] of [[0, "rad"], [1, "deg"]]) {
      binaries[angle].values.forEach((v, i) => near(v, results[mode].result.values[i], expression + " " + mode));
    }
  }
  for (const request of [
    encoded("evaluate", { expression: "sin(30)", angleMode: "grad" }),
    encoded("evaluate", { expression: "sin(30)", angleMode: 1 }),
    encoded("eval_batch", { expression: "sin(x)", xs: [0], angleMode: "grad" }),
    { v: 2, op: "core.evaluate", input: JSON.stringify({ expression: "sin(30)", angleMode: "rad" }), options: { angleMode: "deg" } },
  ]) {
    assert.equal(core.call(request).ok, false, JSON.stringify(request));
    count++;
  }
  console.log("core pack angle modes: " + count + " wire and binary checks passed");
}

const curves = [
  ["plot_explicit", "y = sin(x)"],
  ["plot_explicit", "y = {x < 3: sin(x), cos(x)}"],
  ["plot_implicit", "y + sin(x) = 0"],
  ["plot_parametric", "(cos(t), sin(t))"],
  ["plot_polar", "r = sin(theta)"],
  ["plot_inequality", "y < sin(x)"],
  ["find_roots", "y = sin(x * 20)"],
  ["find_extrema", "y = cos(x * 20)"],
];

function graphV1(op, input, angleMode) {
  if (angleMode === undefined) return { v: 1, op, input };
  const legacy = op === "plot_inequality" || op === "find_extrema";
  const object = typeof input === "string" ? { [legacy ? "expr" : "expression"]: input } : { ...input };
  object[legacy ? "mode" : "angleMode"] = angleMode;
  return { v: 1, op, input: legacy || op === "plot_polar" ? JSON.stringify(object) : object };
}

export function checkGraphAngles(graphBytes, engineBytes) {
  const graph = client(graphBytes), engine = client(engineBytes);
  let count = 0;
  for (const [op, expression] of curves) {
    const piecewise = expression.includes("{");
    const check = request => {
      count++;
      if (piecewise) {
        required(engine, request);
        return required(graph, request);
      }
      return same(graph, engine, request);
    };
    const base = check(graphV1(op, expression));
    const rad = check(graphV1(op, expression, "rad"));
    const deg = check(graphV1(op, expression, "deg"));
    assert.deepEqual(rad, base, op + " default radians: " + expression);
    assert.notDeepEqual(deg, rad, op + " degrees: " + expression);
    for (const field of ["options", "args"]) {
      for (const angleMode of ["rad", "deg"]) {
        const response = required(graph, { v: 2, op: "graph2d." + op, input: expression, [field]: { angleMode } });
        count++;
        const { kind, ...result } = response.result;
        const expected = angleMode === "deg" ? deg.result : rad.result;
        if (expected && Object.hasOwn(expected, "kind")) result.kind = kind;
        assert.deepEqual(result, expected,
          "v2 " + field + " " + op + " " + angleMode);
      }
    }
  }
  const parametric = (range, mode) => same(graph, engine, graphV1("plot_parametric",
    { expression: "(cos(t), sin(t))", ...range }, mode)).result;
  assert.deepEqual(parametric({}, "deg"), parametric({ tMin: 0, tMax: 360 }, "deg"));
  count += 2;

  for (const mode of ["rad", "deg"]) {
    const marked = same(graph, engine, graphV1("plot_explicit", "y = sin(30°)", mode));
    const equivalent = same(graph, engine, graphV1("plot_explicit", mode === "deg" ? "y = sin(30)" : "y = sin(30 * pi / 180)", mode));
    assert.deepEqual(marked.result, equivalent.result, "explicit degree sign in " + mode);
    count += 2;
  }

  const poi = { expressions: [{ id: "a", expression: "y = sin(x)" }], xMin: 10, xMax: 350 };
  const points = same(graph, engine, graphV1("poi", poi, "deg")).result.points;
  near(points.find(p => p.kind === "root")?.x, 180, "degree root point of interest");
  assert.deepEqual(same(graph, engine, graphV1("poi", poi)), same(graph, engine, graphV1("poi", poi, "rad")));
  count += 3;

  for (const [op, expression] of curves.filter(([, e]) => !e.includes("{"))) {
    const request = graphV1(op, expression, "grad");
    assert.equal(graph.call(request).ok, false, JSON.stringify(request));
    assert.equal(engine.call(request).ok, false, JSON.stringify(request));
    const v2 = { v: 2, op: "graph2d." + op, input: expression, options: { angleMode: "grad" } };
    assert.equal(graph.call(v2).ok, false, JSON.stringify(v2));
    count += 2;
  }
  console.log("graph2d pack angle modes: " + count + " wire checks passed");
}
