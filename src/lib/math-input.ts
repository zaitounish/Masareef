export function normalizeMathDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/[,٬]/g, "")
    .replace(/×/g, "*")
    .replace(/÷/g, "/");
}

export function hasMathOperators(input: string): boolean {
  return /[+\-*/()]/.test(normalizeMathDigits(input));
}

export function evaluateMathExpression(input: string): number | null {
  const s = normalizeMathDigits(input).trim();
  if (!s || s.length > 120) return null;
  if (/[^0-9.+\-*/()\s]/.test(s)) return null;

  let pos = 0;
  let depth = 0;

  function skipWs() {
    while (pos < s.length && /\s/.test(s[pos])) pos++;
  }

  function parseFactor(): number | null {
    skipWs();
    if (pos >= s.length) return null;

    const ch = s[pos];
    if (ch === "+" || ch === "-") {
      if (depth >= 16) return null;
      pos++;
      depth++;
      const inner = parseFactor();
      depth--;
      if (inner === null) return null;
      return ch === "-" ? -inner : inner;
    }

    if (ch === "(") {
      if (depth >= 16) return null;
      pos++;
      depth++;
      const inner = parseExpr();
      depth--;
      skipWs();
      if (inner === null || s[pos] !== ")") return null;
      pos++;
      return inner;
    }

    const match = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(s.slice(pos));
    if (!match) return null;
    const value = Number(match[0]);
    if (!Number.isFinite(value)) return null;
    pos += match[0].length;
    return value;
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = s[pos];
      if (op !== "*" && op !== "/") break;
      pos++;
      const right = parseFactor();
      if (right === null) return null;
      if (op === "/") {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
      if (!Number.isFinite(left)) return null;
    }
    return left;
  }

  function parseExpr(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = s[pos];
      if (op !== "+" && op !== "-") break;
      pos++;
      const right = parseTerm();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
      if (!Number.isFinite(left)) return null;
    }
    return left;
  }

  const result = parseExpr();
  skipWs();
  if (result === null || pos !== s.length || !Number.isFinite(result)) {
    return null;
  }
  const rounded = Math.round(result * 100) / 100;
  if (!Number.isFinite(rounded) || rounded <= 0 || rounded > 999999999999.99) {
    return null;
  }
  return rounded;
}
