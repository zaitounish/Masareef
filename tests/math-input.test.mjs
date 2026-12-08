import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const {
  normalizeMathDigits,
  hasMathOperators,
  evaluateMathExpression,
} = load("../src/lib/math-input.ts");

test("normalizeMathDigits converts Arabic-Indic, Persian, Arabic decimal, thousands, and ×/÷", () => {
  assert.equal(normalizeMathDigits("١٢٣٫٤٥"), "123.45");
  assert.equal(normalizeMathDigits("۵۰×۲÷۴"), "50*2/4");
  assert.equal(normalizeMathDigits("1,250٬50 + ٥٠"), "125050 + 50");
});

test("hasMathOperators detects operators after digit/operator normalization", () => {
  assert.equal(hasMathOperators("50+25"), true);
  assert.equal(hasMathOperators("٥٠×٢"), true);
  assert.equal(hasMathOperators("100÷4"), true);
  assert.equal(hasMathOperators("(10)"), true);
  assert.equal(hasMathOperators("123.45"), false);
  assert.equal(hasMathOperators("١٢٣٫٤٥"), false);
});

test("evaluateMathExpression handles precedence, parens, unary signs, rounding, and localized digits", () => {
  assert.equal(evaluateMathExpression("50+25"), 75);
  assert.equal(evaluateMathExpression("10 + 5 * 2"), 20);
  assert.equal(evaluateMathExpression("(10 + 5) * 2"), 30);
  assert.equal(evaluateMathExpression("((20 + 5) * 2 - 10) / 4"), 10);
  assert.equal(evaluateMathExpression("+50 - -25"), 75);
  assert.equal(evaluateMathExpression("-(10 - 30)"), 20);
  assert.equal(evaluateMathExpression("١٠٠ ÷ ٣"), 33.33);
  assert.equal(evaluateMathExpression("٥٠٫٥ × ٢"), 101);
  assert.equal(evaluateMathExpression("۴۵ + ۱۵"), 60);
  assert.equal(evaluateMathExpression("42.5"), 42.5);
});

test("evaluateMathExpression rejects invalid, unsafe, deep, long, div-by-zero, <= 0, and overflow inputs", () => {
  assert.equal(evaluateMathExpression(""), null);
  assert.equal(evaluateMathExpression("   "), null);
  assert.equal(evaluateMathExpression("abc"), null);
  assert.equal(evaluateMathExpression("process.exit(1)"), null);
  assert.equal(evaluateMathExpression("10 / 0"), null);
  assert.equal(evaluateMathExpression("10 / (5 - 5)"), null);
  assert.equal(evaluateMathExpression("0"), null);
  assert.equal(evaluateMathExpression("10 - 10"), null);
  assert.equal(evaluateMathExpression("10 - 25"), null);
  assert.equal(evaluateMathExpression("1000000000000"), null);
  assert.equal(evaluateMathExpression("1+".repeat(60) + "1"), null); // > 120 chars
  assert.equal(
    evaluateMathExpression("(".repeat(17) + "5" + ")".repeat(17)),
    null,
  ); // depth > 16
  assert.equal(
    evaluateMathExpression("(".repeat(16) + "5" + ")".repeat(16)),
    5,
  );
  assert.equal(evaluateMathExpression("10 +"), null);
  assert.equal(evaluateMathExpression("(10 + 5"), null);
});
