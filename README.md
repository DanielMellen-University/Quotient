# Quotient

Quotient is a step-by-step equation solver and a graphing calculator in one app. Type an equation in the Solve tab and get the answer with every step explained, then send it to the Graph tab with the solutions already pinned. Click a curve in the Graph tab to get its derivative, integral, roots, or extrema, with the working shown. Everything runs locally in the browser or as a native Linux desktop app, with no server, no account, and no paywalled steps.

**Live demo: [danielmellen-university.github.io/Quotient](https://danielmellen-university.github.io/Quotient/)**

![Solving a quadratic step by step, then graphing it with the roots pinned](docs/media/demo-solve-to-graph.gif)

The whole app is written in one language, [Blood](https://blood-lang.org): a symbolic and numeric math engine, a custom math typesetter, and a GPU-rendered UI. The same source builds the browser version (WebAssembly) and the Linux desktop version.

## Features

### Solve

- **Symbolic computer algebra:** simplify, expand, and factor expressions, including rational expressions, radicals, and trigonometric identities, with exact fractions instead of rounded decimals.
- **Algebra:** linear, quadratic, polynomial, rational, radical, trigonometric, exponential, and logarithmic equations.
- **Calculus:** derivatives (including higher-order, partial, and implicit derivatives), indefinite and definite integrals, limits, Taylor series, tangent lines, and critical points.
- **Differential equations:** first-order separable and linear ODEs, with optional initial conditions.
- **Linear algebra:** systems of linear and nonlinear equations, plus matrix addition, multiplication, transpose, determinant, inverse, and row reduction from a typed literal or a grid editor.
- **Inequalities:** solved symbolically and shown on a number line with open and closed endpoints.
- **Step-by-step explanations:** each solve records its steps in plain English, shown as typeset step cards.
- **Verification:** answers are checked by substitution or by comparing the result with the original expression, and antiderivatives are checked by differentiating them.
- **Answer controls:** switch between exact and decimal answers, and copy the result as plain text or LaTeX.
