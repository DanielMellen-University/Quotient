# Expression lexer

`quotient_engine.lexer.lex(source)` returns an owned `Vec<Token>` on success,
or the first `LexError`. It does not construct an AST, insert implicit
multiplication, apply precedence, or evaluate anything. It emits no synthetic
end token. Empty or all-whitespace input returns an empty vector.

Each token has a kind, owned text, and a half-open UTF-8 byte span
`start..end` in the original source. Use that span for editor highlighting,
not the byte length of the normalized text. Errors give the same kind of
span, along with a stable classification and a short message. A non-ASCII
invalid character's span is its complete Unicode scalar.

- Numbers keep decimal text such as `007`, `.5`, `2.` or `1.5e-3`.
  An exponent is consumed only when it has a digit after its optional
  sign, so `2e` stays a number followed by the identifier `e`. A Unicode
  minus in a complete exponent becomes ASCII `-`. A second adjacent
  decimal point is a structured error.
- ASCII names start with a letter or underscore and can then contain digits.
  Name spelling and case are preserved. The glyphs π and √ are separate
  identifiers with text `pi` and `sqrt`; adjoining tokens are not joined.
- The Unicode operators ×, ÷, −, ≤ and ≥ have the same token kind and text
  as their ASCII equivalents, but their spans still cover the original glyph.
  Both ASCII and Unicode whitespace are skipped. Zero-width space is not
  silently discarded.

The Linux and WASM builds share this lexer; it requires no host service.
For defensive use it accepts at most 65,536 input bytes and 16,384 tokens.
The first character or token that crosses its corresponding limit is
reported with its original byte span. Run the existing engine check script
to exercise the native lexer tests and both compiled ABI smokes.
