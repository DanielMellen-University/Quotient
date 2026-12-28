# Changelog

All notable changes to Quotient are recorded here.

## 1.0.0 (December 27, 2026)

First release. Quotient is a step-by-step equation solver and a graphing
calculator in one app, written in Blood. It runs in the browser as
WebAssembly and as a native Linux desktop app. The highlights below follow
the six phases of the project.

### Core engine and parsing

- Exact arithmetic on arbitrary-size integers and reduced rational
  numbers, so symbolic results stay as fractions instead of rounded
  decimals.
- A math lexer with source spans and Unicode normalization, a bounded
  recursive expression tree, and a Pratt parser that handles operator
  precedence, implicit multiplication, and precise syntax errors.
- A typed engine API, plus a versioned JSON interface over a standalone
  WebAssembly module for tests and other tools.
- A fast floating-point evaluator with variable bindings, constants, and
  elementary functions.
- Custom user-defined functions such as `f(x) = ...`, with a guard
  against recursive definitions.
