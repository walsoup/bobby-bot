const MATH_FUNCTION_ALLOWLIST = Object.freeze({
  abs: Math.abs,
  acos: Math.acos,
  asin: Math.asin,
  atan: Math.atan,
  atan2: Math.atan2,
  cbrt: Math.cbrt,
  ceil: Math.ceil,
  cos: Math.cos,
  exp: Math.exp,
  floor: Math.floor,
  hypot: Math.hypot,
  log: Math.log,
  log10: Math.log10,
  log2: Math.log2,
  max: Math.max,
  min: Math.min,
  pow: Math.pow,
  round: Math.round,
  sign: Math.sign,
  sin: Math.sin,
  sqrt: Math.sqrt,
  tan: Math.tan,
  trunc: Math.trunc
});

const MATH_CONSTANT_ALLOWLIST = Object.freeze({
  PI: Math.PI,
  E: Math.E
});

function mathForbiddenError() {
  const err = new Error('Forbidden keyword or pattern in math expression.');
  err.isForbiddenMath = true;
  return err;
}

function tokenizeMathExpression(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const rest = expr.slice(i);

    const numberMatch = rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
    if (numberMatch && /[\d.]/.test(ch)) {
      const value = Number(numberMatch[0]);
      if (!Number.isFinite(value)) throw new Error(`Number "${numberMatch[0]}" is out of range.`);
      tokens.push({ type: 'number', value });
      i += numberMatch[0].length;
      continue;
    }

    const identMatch = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (identMatch) {
      tokens.push({ type: 'identifier', value: identMatch[0] });
      i += identMatch[0].length;
      continue;
    }

    if (rest.startsWith('**')) {
      tokens.push({ type: 'operator', value: '**' });
      i += 2;
      continue;
    }
    if ('+-*/%^(),.'.includes(ch)) {
      tokens.push({ type: ch === '(' || ch === ')' || ch === ',' || ch === '.' ? 'punctuation' : 'operator', value: ch });
      i++;
      continue;
    }

    throw mathForbiddenError();
  }
  tokens.push({ type: 'eof', value: null });
  return tokens;
}

export function safeEvaluateMath(expression) {
  const MAX_DEPTH = 32;
  const MAX_EXPONENT = 10000;
  try {
    const expr = String(expression ?? '').trim();
    if (!expr) {
      return { ok: false, error: 'Math evaluation failed: Expression is empty.' };
    }
    if (expr.length > 300) {
      return { ok: false, error: 'Math evaluation failed: Expression exceeds maximum length of 300 characters.' };
    }

    const tokens = tokenizeMathExpression(expr);
    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];
    const isOperator = (value) => peek().type === 'operator' && peek().value === value;
    const isPunctuation = (value) => peek().type === 'punctuation' && peek().value === value;

    function assertDepth(depth) {
      if (depth > MAX_DEPTH) throw new Error('Expression exceeds maximum depth of 32.');
    }

    function parseExpression(depth) {
      return parseAdditive(depth);
    }

    function parseAdditive(depth) {
      assertDepth(depth);
      let value = parseMultiplicative(depth);
      while (isOperator('+') || isOperator('-')) {
        const op = consume().value;
        const rhs = parseMultiplicative(depth);
        value = op === '+' ? value + rhs : value - rhs;
      }
      return value;
    }

    function parseMultiplicative(depth) {
      assertDepth(depth);
      let value = parseUnary(depth);
      while (isOperator('*') || isOperator('/') || isOperator('%')) {
        const op = consume().value;
        const rhs = parseUnary(depth);
        if (op === '*') value = value * rhs;
        else if (op === '/') value = value / rhs;
        else value = value % rhs;
      }
      return value;
    }

    function parsePower(depth) {
      assertDepth(depth);
      const base = parsePrimary(depth + 1);
      if (isOperator('**') || isOperator('^')) {
        consume();
        const exponent = parseUnary(depth + 1);
        if (!Number.isFinite(exponent) || Math.abs(exponent) > MAX_EXPONENT) {
          throw new Error('Exponent is too large.');
        }
        return base ** exponent;
      }
      return base;
    }

    function parseUnary(depth) {
      assertDepth(depth);
      if (isOperator('+') || isOperator('-')) {
        const op = consume().value;
        const value = parseUnary(depth + 1);
        return op === '-' ? -value : value;
      }
      return parsePower(depth);
    }

    function parseArgumentList(depth) {
      assertDepth(depth);
      if (!isPunctuation('(')) throw mathForbiddenError();
      consume();
      const args = [];
      if (isPunctuation(')')) {
        consume();
        return args;
      }
      for (;;) {
        args.push(parseExpression(depth + 1));
        if (isPunctuation(',')) {
          consume();
          continue;
        }
        break;
      }
      if (!isPunctuation(')')) throw new Error('Expected ")" in function call.');
      consume();
      return args;
    }

    function parsePrimary(depth) {
      assertDepth(depth);
      const token = peek();

      if (token.type === 'number') {
        consume();
        return token.value;
      }

      if (isPunctuation('(')) {
        consume();
        const value = parseExpression(depth + 1);
        if (!isPunctuation(')')) throw new Error('Expected ")".');
        consume();
        return value;
      }

      if (token.type === 'identifier') {
        const name = token.value;

        if (name === 'Math') {
          consume();
          if (!isPunctuation('.')) throw mathForbiddenError();
          consume();
          const member = peek();
          if (member.type !== 'identifier') throw mathForbiddenError();
          consume();
          if (Object.prototype.hasOwnProperty.call(MATH_CONSTANT_ALLOWLIST, member.value) && !isPunctuation('(')) {
            return MATH_CONSTANT_ALLOWLIST[member.value];
          }
          if (!Object.prototype.hasOwnProperty.call(MATH_FUNCTION_ALLOWLIST, member.value)) {
            throw mathForbiddenError();
          }
          const args = parseArgumentList(depth + 1);
          return MATH_FUNCTION_ALLOWLIST[member.value](...args);
        }

        if (Object.prototype.hasOwnProperty.call(MATH_CONSTANT_ALLOWLIST, name)) {
          consume();
          if (isPunctuation('(') || isPunctuation('.')) throw mathForbiddenError();
          return MATH_CONSTANT_ALLOWLIST[name];
        }

        if (Object.prototype.hasOwnProperty.call(MATH_FUNCTION_ALLOWLIST, name)) {
          consume();
          const args = parseArgumentList(depth + 1);
          return MATH_FUNCTION_ALLOWLIST[name](...args);
        }

        throw mathForbiddenError();
      }

      if (token.type === 'eof') throw new Error('Unexpected end of expression.');
      throw new Error(`Unexpected token "${token.value}".`);
    }

    const result = parseExpression(0);
    if (peek().type !== 'eof') {
      throw new Error(`Unexpected token "${peek().value}".`);
    }
    if (typeof result !== 'number' || !Number.isFinite(result)) {
      return { ok: false, error: 'Math evaluation failed: Result is not a finite number.' };
    }

    return {
      ok: true,
      expression: expr,
      result: String(result)
    };
  } catch (err) {
    if (err?.isForbiddenMath) {
      return { ok: false, error: 'Forbidden keyword or pattern in math expression.' };
    }
    return { ok: false, error: `Math evaluation failed: ${err?.message || 'unknown error'}` };
  }
}
