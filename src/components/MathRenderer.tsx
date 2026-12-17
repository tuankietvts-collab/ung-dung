import React, { useMemo } from 'react';
import { InlineMath, BlockMath } from 'react-katex';
import 'katex/dist/katex.min.css';

export { InlineMath, BlockMath };

export interface MathRendererProps {
  content: string;
  className?: string;
  block?: boolean;
}

const UNIT_FRACTION_REGEX = /^(?:k?m|c?m|mm|rad|g|kg|mg|l|ml|v|kv|a|ma|j|kj|n|w|kw|h|p|s|mol|lít|lit)\/(?:s|h|ph|phút|min|m|m\^2|m\^3|cm\^2|cm\^3|mol|l|lít|kg|g)$/i;

function restoreMangledControlChars(str: string): string {
  return str
    .replace(/\x0c(?=rac\b|loat\b|actor\b|oot\b)/gi, '\\f')
    .replace(/\x08(?=ar\b|eta\b|inom\b|oldsymbol\b|matrix\b|ullet\b|ox\b|ig\b)/gi, '\\b')
    .replace(/\x0d(?=ight\b|ho\b|angle\b)/gi, '\\r')
    .replace(/\t(?=ext\b|heta\b|imes\b|an\b|au\b|riangle\b|ilde\b|op\b|o\b)/gi, '\\t');
}

function findMatchingOpen(str: string, closeIdx: number, openChar: string, closeChar: string): number {
  let depth = 0;
  for (let i = closeIdx; i >= 0; i--) {
    const ch = str[i];
    if (ch === closeChar) depth++;
    else if (ch === openChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findMatchingClose(str: string, openIdx: number, openChar: string, closeChar: string): number {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    const ch = str[i];
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function convertSqrtCalls(expr: string): string {
  let out = expr;
  const regex = /(^|[^\\a-zA-Z])sqrt\s*\(/g;
  let guard = 0;
  while (guard++ < 30) {
    regex.lastIndex = 0;
    const m = regex.exec(out);
    if (!m) break;
    const openIdx = out.indexOf('(', m.index + m[1].length);
    const closeIdx = findMatchingClose(out, openIdx, '(', ')');
    if (closeIdx === -1) break;
    const inner = out.slice(openIdx + 1, closeIdx);
    out = out.slice(0, m.index + m[1].length) + `\\sqrt{${inner}}` + out.slice(closeIdx + 1);
  }
  return out;
}

function parseLeftOperand(expr: string, slashIdx: number): { start: number; content: string; isParenGroup: boolean } | null {
  let end = slashIdx - 1;
  while (end >= 0 && expr[end] === ' ') end--;
  if (end < 0) return null;

  if (expr[end] === ')') {
    const openIdx = findMatchingOpen(expr, end, '(', ')');
    if (openIdx === -1) return null;
    // Check if attached to a function name or \left(
    let prefixStart = openIdx;
    const before = expr.slice(0, openIdx);
    const leftCmdMatch = before.match(/\\left\s*$/);
    if (leftCmdMatch) {
      prefixStart = openIdx - leftCmdMatch[0].length;
      const fnMatch = expr.slice(0, prefixStart).match(/(?:\\[a-zA-Z]+|[a-zA-Z])+\s*$/);
      if (fnMatch) {
        prefixStart -= fnMatch[0].length;
        return { start: prefixStart, content: expr.slice(prefixStart, end + 1), isParenGroup: false };
      }
      return { start: prefixStart, content: expr.slice(openIdx + 1, end).trim(), isParenGroup: true };
    }
    const fnMatch = before.match(/(?:\\[a-zA-Z]+|[a-zA-Z])\s*$/);
    // Only treat as function call if followed directly by identifier letters like f(x), sin(x), not + (a+b) or = (a+b)
    if (fnMatch && /[a-zA-Z]$/.test(before.trimEnd())) {
      prefixStart = openIdx - fnMatch[0].length;
      return { start: prefixStart, content: expr.slice(prefixStart, end + 1), isParenGroup: false };
    }
    return { start: openIdx, content: expr.slice(openIdx + 1, end).trim(), isParenGroup: true };
  }

  // Walk backwards across a single product/atom term: digits, vars, \cmd, ^{...}, _{...}
  let idx = end;
  let moved = false;
  while (idx >= 0) {
    const ch = expr[idx];
    if (ch === '}') {
      const openBrace = findMatchingOpen(expr, idx, '{', '}');
      if (openBrace === -1) break;
      idx = openBrace - 1;
      moved = true;
      continue;
    }
    if (ch === ' ') {
      // Allow spaces only between tokens inside the same term? Stop at space so `x + a/b` only takes `a`.
      break;
    }
    if (/[a-zA-Z0-9._^']/.test(ch)) {
      idx--;
      moved = true;
      continue;
    }
    if (ch === '\\') {
      idx--;
      moved = true;
      continue;
    }
    break;
  }

  // Include a preceding backslash for a command like \pi, \Delta
  const start = idx + 1;
  if (!moved || start > end) return null;
  const rawToken = expr.slice(start, end + 1).trim();
  if (!rawToken || /^[-+=<>~]$/.test(rawToken)) return null;
  return { start, content: rawToken, isParenGroup: false };
}

function parseRightOperand(expr: string, slashIdx: number): { end: number; content: string } | null {
  let start = slashIdx + 1;
  while (start < expr.length && expr[start] === ' ') start++;
  if (start >= expr.length) return null;

  // Handle \left( ... \right)
  if (expr.slice(start).startsWith('\\left(')) {
    const parenOpen = start + 5;
    let depth = 0;
    for (let i = parenOpen; i < expr.length; i++) {
      if (expr[i] === '(') depth++;
      else if (expr[i] === ')') {
        depth--;
        if (depth === 0) {
          const inner = expr.slice(parenOpen + 1, i).replace(/\\right\s*$/, '').trim();
          return { end: i, content: inner };
        }
      }
    }
  }

  if (expr[start] === '(') {
    const closeIdx = findMatchingClose(expr, start, '(', ')');
    if (closeIdx === -1) return null;
    // Check if raised to a power like (x+1)^2
    if (expr[closeIdx + 1] === '^' || expr[closeIdx + 1] === '_') {
      let idx = closeIdx + 1;
      while (idx < expr.length) {
        if (expr[idx] === '{') {
          const c = findMatchingClose(expr, idx, '{', '}');
          if (c === -1) break;
          idx = c + 1;
          continue;
        }
        if (/[a-zA-Z0-9._^+-]/.test(expr[idx])) {
          idx++;
          continue;
        }
        break;
      }
      return { end: idx - 1, content: expr.slice(start, idx) };
    }
    return { end: closeIdx, content: expr.slice(start + 1, closeIdx).trim() };
  }

  // Walk forward across a single product/atom term: optional \cmd, vars, digits, ^{...}, _{...}, fn(x)
  let idx = start;
  let moved = false;
  while (idx < expr.length) {
    const ch = expr[idx];
    if (ch === '\\') {
      idx++;
      while (idx < expr.length && /[a-zA-Z]/.test(expr[idx])) idx++;
      moved = true;
      continue;
    }
    if (ch === '{') {
      const closeBrace = findMatchingClose(expr, idx, '{', '}');
      if (closeBrace === -1) break;
      idx = closeBrace + 1;
      moved = true;
      continue;
    }
    if (ch === '(' && moved) {
      // Attached call like sin(x) or f(x)
      const closeParen = findMatchingClose(expr, idx, '(', ')');
      if (closeParen !== -1) {
        idx = closeParen + 1;
        moved = true;
        continue;
      }
      break;
    }
    if (/[a-zA-Z0-9._^']/.test(ch)) {
      idx++;
      moved = true;
      continue;
    }
    break;
  }

  const end = idx - 1;
  if (!moved || end < start) return null;
  const rawToken = expr.slice(start, end + 1).trim();
  if (!rawToken) return null;
  return { end, content: rawToken };
}

function convertSlashFractions(expr: string, fracCmd: '\\dfrac' | '\\frac' = '\\dfrac'): string {
  // 1. Protect \text{...}, \mathrm{...}, \operatorname{...}, \textbf{...}, \textit{...}, \begin{...}...\end{...}, ^{...}, _{...}
  const protectedChunks: string[] = [];
  let work = expr;

  // Mask \begin{...}...\end{...}
  work = work.replace(/\\begin\{([a-zA-Z*]+)\}[\s\S]*?\\end\{\1\}/g, (match) => {
    const key = `@@PROT_${protectedChunks.length}@@`;
    protectedChunks.push(match);
    return key;
  });

  // Mask \text{...}, \mathrm{...}, \operatorname{...}, \textbf{...}, \textit{...}
  const textCmdRegex = /\\(?:text|mathrm|operatorname|textbf|textit)\s*\{/g;
  let guard = 0;
  while (guard++ < 40) {
    textCmdRegex.lastIndex = 0;
    const m = textCmdRegex.exec(work);
    if (!m) break;
    const openBrace = work.indexOf('{', m.index);
    const closeBrace = findMatchingClose(work, openBrace, '{', '}');
    if (closeBrace === -1) break;
    const full = work.slice(m.index, closeBrace + 1);
    const key = `@@PROT_${protectedChunks.length}@@`;
    protectedChunks.push(full);
    work = work.slice(0, m.index) + key + work.slice(closeBrace + 1);
  }

  // Mask ^{...} and _{...}, converting simple slash fractions inside them to small \frac{}{}
  const scriptRegex = /([\^_])\s*\{/g;
  guard = 0;
  while (guard++ < 60) {
    scriptRegex.lastIndex = 0;
    const m = scriptRegex.exec(work);
    if (!m) break;
    const openBrace = work.indexOf('{', m.index);
    const closeBrace = findMatchingClose(work, openBrace, '{', '}');
    if (closeBrace === -1) break;
    const inner = work.slice(openBrace + 1, closeBrace);
    const normalizedInner = inner.includes('/') ? convertSlashFractions(inner, '\\frac') : inner;
    const key = `@@PROT_${protectedChunks.length}@@`;
    protectedChunks.push(`${m[1]}{${normalizedInner}}`);
    work = work.slice(0, m.index) + key + work.slice(closeBrace + 1);
  }

  // 2. Replace A / B with fracCmd{A}{B}
  let scanFrom = 0;
  let safety = 0;
  while (safety++ < 40) {
    const slashIdx = work.indexOf('/', scanFrom);
    if (slashIdx === -1) break;

    if (work[slashIdx - 1] === '\\' || work[slashIdx + 1] === '\\' || work[slashIdx + 1] === '/') {
      scanFrom = slashIdx + 1;
      continue;
    }

    const left = parseLeftOperand(work, slashIdx);
    const right = parseRightOperand(work, slashIdx);
    if (!left || !right) {
      scanFrom = slashIdx + 1;
      continue;
    }

    const pair = `${left.content.replace(/\s+/g, '')}/${right.content.replace(/\s+/g, '')}`;
    if (UNIT_FRACTION_REGEX.test(pair)) {
      scanFrom = slashIdx + 1;
      continue;
    }

    // Ignore placeholder artifacts
    if (left.content.includes('@@PROT_') && !left.isParenGroup && right.content.includes('@@PROT_')) {
      scanFrom = slashIdx + 1;
      continue;
    }

    const replacement = `${fracCmd}{${left.content}}{${right.content}}`;
    work = work.slice(0, left.start) + replacement + work.slice(right.end + 1);
    scanFrom = left.start + replacement.length;
  }

  // Restore protected chunks (reverse order in case any chunk contains an earlier placeholder)
  for (let i = protectedChunks.length - 1; i >= 0; i--) {
    work = work.split(`@@PROT_${i}@@`).join(protectedChunks[i]);
  }
  return work;
}

function upgradeTopLevelFrac(expr: string): string {
  // Upgrade \frac{...}{...} -> \dfrac{...}{...} ONLY outside ^{...}, _{...}, \text{...}, and nested \frac arguments
  let out = '';
  let i = 0;
  while (i < expr.length) {
    if ((expr[i] === '^' || expr[i] === '_') && expr[i + 1] === '{') {
      const close = findMatchingClose(expr, i + 1, '{', '}');
      if (close !== -1) {
        out += expr.slice(i, close + 1);
        i = close + 1;
        continue;
      }
    }
    const skipMatch = expr.slice(i).match(/^\\(?:text|mathrm|operatorname|textbf|textit)\s*\{/);
    if (skipMatch) {
      const open = expr.indexOf('{', i);
      const close = findMatchingClose(expr, open, '{', '}');
      if (close !== -1) {
        out += expr.slice(i, close + 1);
        i = close + 1;
        continue;
      }
    }
    if (expr.startsWith('\\frac', i) && !/[a-zA-Z]/.test(expr[i + 5] || '')) {
      let j = i + 5;
      while (j < expr.length && expr[j] === ' ') j++;
      if (expr[j] === '{') {
        const close1 = findMatchingClose(expr, j, '{', '}');
        if (close1 !== -1) {
          let k = close1 + 1;
          while (k < expr.length && expr[k] === ' ') k++;
          if (expr[k] === '{') {
            const close2 = findMatchingClose(expr, k, '{', '}');
            if (close2 !== -1) {
              out += `\\dfrac${expr.slice(j, close2 + 1)}`;
              i = close2 + 1;
              continue;
            }
          }
        }
      }
    }
    out += expr[i];
    i++;
  }
  return out;
}

/**
 * Normalizes text and math expressions:
 * 1. Fixes common corrupted LaTeX like `(a e 0)` -> `$(a \ne 0)$`
 * 2. Fixes glued words without spaces around parentheses, brackets and dollar signs
 * 3. Wraps unwrapped LaTeX commands and standalone math symbols in `$...$`
 * 4. Ensures proper space between Vietnamese text and math formulas
 */
function preprocessText(raw: string): string {
  if (!raw) return '';

  let text = restoreMangledControlChars(String(raw));

  // 0. Bỏ triệt để bảng biến thiên và bảng xét dấu dạng array thô trong câu hỏi
  // vì đã có component QuestionVisual (VariationTable) chuyên trách hiển thị ở phía dưới.
  text = text.replace(
    /(?:\$\$|\\\[|\$)?\s*\\*begin\{(?:array|matrix|tabular)\}[\s\S]*?\\*end\{(?:array|matrix|tabular)\}\s*(?:\$\$|\\\]|\$)?/gi,
    (match) => {
      if (
        /searrow|nearrow|downarrow|uparrow/i.test(match) ||
        (/x/i.test(match) && /[yf]['(]/i.test(match)) ||
        /f'\s*\(/i.test(match) ||
        /y'\s*&/i.test(match) ||
        /\+\s*&\s*0\s*&\s*-\s*&/i.test(match)
      ) {
        return '';
      }
      return match;
    }
  );

  // 1. Fix broken `(a e 0)` or `a e 0` -> `$(a \ne 0)$`
  text = text.replace(/\(\s*a\s+[e\u2208\u2260\\]+\s*0\s*\)/gi, () => '$(a \\ne 0)$');
  text = text.replace(/\(\s*a\s*e\s*0\s*\)/gi, () => '$(a \\ne 0)$');
  text = text.replace(/a\s+e\s+0(?=\s|[)cđ\.,;:])/gi, 'a \\ne 0');
  text = text.replace(/\(\s*a\s*\\?ne\s*0\s*\)/gi, () => '$(a \\ne 0)$');
  text = text.replace(/\(\s*a\s*\\?neq\s*0\s*\)/gi, () => '$(a \\ne 0)$');

  // 2. Comprehensive Vietnamese glued words fix
  text = text.replace(/cóđồthịđi/gi, ' có đồ thị đi ');
  text = text.replace(/cóđồthị/gi, ' có đồ thị ');
  text = text.replace(/đồthịđi/gi, ' đồ thị đi ');
  text = text.replace(/điqua/gi, ' đi qua ');
  text = text.replace(/hàmsố/gi, ' hàm số ');
  text = text.replace(/đồngbiến/gi, ' đồng biến ');
  text = text.replace(/nghịchbiến/gi, ' nghịch biến ');
  text = text.replace(/cựcđại/gi, ' cực đại ');
  text = text.replace(/cựctiểu/gi, ' cực tiểu ');
  text = text.replace(/tiệmcận/gi, ' tiệm cận ');
  text = text.replace(/tiệmcậnđứng/gi, ' tiệm cận đứng ');
  text = text.replace(/tiệmcậnngang/gi, ' tiệm cận ngang ');
  text = text.replace(/bảngbiếnthiên/gi, ' bảng biến thiên ');
  text = text.replace(/bảngxétdấu/gi, ' bảng xét dấu ');
  text = text.replace(/phânthức/gi, ' phân thức ');
  text = text.replace(/tậpxácđịnh/gi, ' tập xác định ');
  text = text.replace(/tậpnghiệm/gi, ' tập nghiệm ');
  text = text.replace(/giátrị/gi, ' giá trị ');
  text = text.replace(/lớnnhất/gi, ' lớn nhất ');
  text = text.replace(/nhỏnhất/gi, ' nhỏ nhất ');
  text = text.replace(/phươngtrình/gi, ' phương trình ');
  text = text.replace(/bấtphươngtrình/gi, ' bất phương trình ');
  text = text.replace(/mệnhđề/gi, ' mệnh đề ');
  text = text.replace(/trắcnghiệm/gi, ' trắc nghiệm ');
  text = text.replace(/tựluận/gi, ' tự luận ');
  text = text.replace(/trảlờingắn/gi, ' trả lời ngắn ');

  // 3. Normalize standard LaTeX delimiters before plain-text pass
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_, math) => `$$${math}$$`);
  text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_, math) => `$${math}$`);

  // 4. Only on plain-text segments (outside $$...$$, $...$, \begin{...}...\end{...}):
  // wrap unwrapped LaTeX commands, math slash expressions like (a+b)/2 or 3n/4, and Unicode math symbols
  const mathSplitter = /(\$\$[\s\S]+?\$\$|\$[\s\S]+?\$|\\*begin\{(?:array|matrix|tabular|pmatrix|vmatrix|cases|aligned)\}[\s\S]+?\\*end\{(?:array|matrix|tabular|pmatrix|vmatrix|cases|aligned)\})/gi;
  const segments = text.split(mathSplitter);
  text = segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg; // Already delimited math or environment

      let plain = seg;
      // Combining macron like x̄ -> $\bar{x}$
      plain = plain.replace(/([a-zA-Z])\u0304/g, (_, ch) => `$\\bar{${ch}}$`);

      // Wrap unwrapped LaTeX fraction/root/accent commands
      plain = plain.replace(
        /(\\(?:d?frac|tfrac)\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}|\\(?:sqrt|bar|overline|vec|overrightarrow|widehat)\s*\{[^{}]*\})/g,
        (m) => `$${m}$`
      );

      // Wrap clear parenthesized math fractions outside $: e.g. (a + b)/2, (x - 1)/(x + 1)
      plain = plain.replace(
        /\(([^()\n]{1,40})\)\s*\/\s*(?:\(([^()\n]{1,40})\)|(\d+|[a-zA-Z](?:_[a-zA-Z0-9]+)?(?:\^[0-9]+)?))/g,
        (full, num, denParen, denAtom) => {
          const den = denParen ?? denAtom;
          // Skip ordinary Vietnamese prose in parentheses like "(hoặc câu)/2"
          if (/[\u00C0-\u024F\u1EA0-\u1EF9]/.test(num) || /[\u00C0-\u024F\u1EA0-\u1EF9]/.test(den)) {
            return full;
          }
          return `$\\dfrac{${num.trim()}}{${den.trim()}}$`;
        }
      );

      // Wrap clear math variable/digit slash fractions outside $: e.g. 3n/4, n/4, n/2 (avoid Vietnamese text, dates, units)
      plain = plain.replace(
        /(^|[\s(=,;:])(\d*[a-z](?:_[a-z0-9]+)?)\s*\/\s*(\d+)(?=$|[\s).,;:?!])/g,
        (_, lead, num, den) => `${lead}$\\dfrac{${num}}{${den}}$`
      );

      // Wrap standalone unwrapped LaTeX symbol commands
      plain = plain.replace(
        /(\\(?:le|leq|ge|geq|ne|neq|approx|pm|mp|infty|times|cdot|in|notin|subset|subseteq|cup|cap|emptyset|forall|exists|Rightarrow|Leftrightarrow|to|pi|Delta|alpha|beta|gamma|theta|varphi|omega|lambda|sigma|mu|sum|int)\b)/g,
        (m) => `$${m}$`
      );

      // Wrap isolated Unicode math operators/symbols so they render crisply in KaTeX serif
      plain = plain.replace(/([≤≥≠≈±∞∈∉⊂⊆∪∩∅∀∃⇒⇔→])/g, (sym) => `$${sym}$`);

      return plain;
    })
    .join('');

  // 5. Insert space between closing delimiters and Vietnamese words
  text = text.replace(/\$([^\$]+)\$([a-zA-Z\u00C0-\u024F\u1EA0-\u1EF9])/gu, (_, math, word) => `$${math}$ ${word}`);
  text = text.replace(/([a-zA-Z\u00C0-\u024F\u1EA0-\u1EF9])\$([^\$]+)\$/gu, (_, word, math) => `${word} $${math}$`);
  text = text.replace(/\)(?=[a-zA-Z\u00C0-\u024F\u1EA0-\u1EF9])/gu, ') ');
  text = text.replace(/([a-zA-Z\u00C0-\u024F\u1EA0-\u1EF9])\(/gu, (_, word) => `${word} (`);
  text = text.replace(/\}(?=[a-zA-Z\u00C0-\u024F\u1EA0-\u1EF9])/gu, '} ');

  // 6. Clean extra spaces
  text = text.replace(/[ \t]{2,}/g, ' ');

  return text;
}

/**
 * Sanitizes math formulas for standard KaTeX rendering:
 * - Restores control chars & replaces Unicode/ASCII math operators with KaTeX commands
 * - Converts slash fractions (`n/4`, `3n/4`, `(a+b)/2`) into true vertical LaTeX `\dfrac{...}{...}`
 * - Preserves `\dfrac` crisp vertical rendering at top level
 */
function sanitizeFormula(raw: string): string {
  if (!raw) return '';
  let expr = restoreMangledControlChars(raw).trim();

  // Combining macron inside math: x̄ -> \bar{x}
  expr = expr.replace(/([a-zA-Z])\u0304/g, '\\bar{$1}');

  // Replace Unicode math characters with clean KaTeX LaTeX equivalents
  const unicodeMap: Array<[RegExp, string]> = [
    [/≤/g, '\\le '],
    [/≥/g, '\\ge '],
    [/≠/g, '\\ne '],
    [/≈/g, '\\approx '],
    [/±/g, '\\pm '],
    [/×/g, '\\times '],
    [/÷/g, '\\div '],
    [/∞/g, '\\infty '],
    [/∈/g, '\\in '],
    [/∉/g, '\\notin '],
    [/⊆/g, '\\subseteq '],
    [/⊂/g, '\\subset '],
    [/∪/g, '\\cup '],
    [/∩/g, '\\cap '],
    [/∅/g, '\\emptyset '],
    [/∀/g, '\\forall '],
    [/∃/g, '\\exists '],
    [/⇔/g, '\\Leftrightarrow '],
    [/⇒/g, '\\Rightarrow '],
    [/→/g, '\\to '],
    [/°/g, '^{\\circ}'],
    [/π/g, '\\pi '],
    [/α/g, '\\alpha '],
    [/β/g, '\\beta '],
    [/γ/g, '\\gamma '],
    [/Δ/g, '\\Delta '],
    [/δ/g, '\\delta '],
    [/θ/g, '\\theta '],
    [/φ/g, '\\varphi '],
    [/ω/g, '\\omega '],
    [/λ/g, '\\lambda '],
    [/μ/g, '\\mu '],
    [/σ/g, '\\sigma '],
    [/∑/g, '\\sum '],
    [/∫/g, '\\int '],
    [/·/g, '\\cdot '],
    [/²/g, '^2'],
    [/³/g, '^3'],
  ];
  for (const [re, rep] of unicodeMap) {
    expr = expr.replace(re, rep);
  }

  // Replace ASCII math operators cleanly
  expr = expr
    .replace(/<=>|<->/g, '\\Leftrightarrow ')
    .replace(/=>/g, '\\Rightarrow ')
    .replace(/->/g, '\\to ')
    .replace(/<=/g, '\\le ')
    .replace(/>=/g, '\\ge ')
    .replace(/!=|<>/g, '\\ne ')
    .replace(/\+\/-|\+-/g, '\\pm ')
    .replace(/~=/g, '\\approx ');

  // Convert sqrt(...) to \sqrt{...}
  expr = convertSqrtCalls(expr);

  // Convert slash fractions (`n/4`, `3n/4`, `(a+b)/2`, etc.) into vertical LaTeX fractions
  if (expr.includes('/')) {
    expr = convertSlashFractions(expr, '\\dfrac');
  }

  // Upgrade top-level \frac to crisp \dfrac (outside superscripts/subscripts/nested fractions)
  if (expr.includes('\\frac')) {
    expr = upgradeTopLevelFrac(expr);
  }

  return expr.replace(/\s+/g, ' ').trim();
}

function isStatsRowOrHeaderLabel(label: string): boolean {
  const clean = label.replace(/[\$\\{}]/g, '').toLowerCase();
  return /tần\s*số|nhóm|giá\s*trị\s*đại\s*diện|tích\s*lũy|tần\s*suất|cf_?i|n_?i|c_?i|số\s*học\s*sinh|số\s*người|số\s*cây|số\s*ngày|số\s*lần|lớp/i.test(
    clean
  );
}

function isExtraStatsMetricLabel(label: string): boolean {
  const clean = label.replace(/[\$\\{}]/g, '').toLowerCase();
  return (
    /giá\s*trị\s*đại\s*diện|đại\s*diện|tần\s*số\s*tích\s*lũy|tích\s*lũy|tần\s*suất|cf_?i|\bc_i\b|số\s*trung\s*bình|trung\s*vị|nhóm\s*chứa\s*mốt|mốt\s*của\s*mẫu|độ\s*lệch\s*chuẩn|\\bar\{?x\}?|m_e|m_o|\bmode\b/i.test(
      clean
    ) && !/tần\s*số(?!\s*tích\s*lũy)/i.test(clean)
  );
}

/**
 * Cleans a statistics/grouped-frequency table so ONLY Group ("Nhóm") and Frequency ("Tần số")
 * remain—removing "Giá trị đại diện", "Tần số tích lũy", "(Nhóm Mốt)", and summary metrics.
 * Supports both vertical (columns = Nhóm, Tần số) and horizontal (rows = Nhóm, Tần số) layouts.
 */
function filterStatisticsTableRows(rows: string[][]): string[][] {
  if (rows.length < 2) return rows;

  const headerJoined = rows[0].join(' ').toLowerCase();
  const firstColJoined = rows.map((r) => r[0] || '').join(' ').toLowerCase();
  const hasVariationMarkers = /x\s*&|f'\s*\(|y'\s*&|searrow|nearrow|downarrow|uparrow/i.test(
    `${headerJoined} ${firstColJoined}`
  );
  if (hasVariationMarkers) return rows;

  const isVerticalStats = isStatsRowOrHeaderLabel(headerJoined) && !/\[.*?;.*?\)/i.test(rows[0].slice(1).join(' '));
  const isHorizontalStats =
    !isVerticalStats &&
    (isStatsRowOrHeaderLabel(rows[0][0] || '') ||
      isStatsRowOrHeaderLabel(rows[1]?.[0] || '') ||
      rows.slice(0, 2).some((r) => r.slice(1).some((c) => /\[\s*-?\d+(?:[.,]\d+)?\s*[;,]\s*-?\d+(?:[.,]\d+)?\s*[\)\]]/.test(c))));

  if (!isVerticalStats && !isHorizontalStats) return rows;

  const cleanCell = (cell: string) =>
    cell
      .replace(/\(\s*(?:nhóm\s*(?:chứa\s*)?mốt|mốt)\s*\)/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

  if (isHorizontalStats) {
    // Keep Group row (row 0) and Frequency row(s), drop Giá trị đại diện / Tần số tích lũy / summary rows
    const keptRows = rows.filter((row, rIdx) => {
      if (rIdx === 0) return true;
      const firstCell = row[0] || '';
      if (isExtraStatsMetricLabel(firstCell)) return false;
      return true;
    });
    const safeRows = keptRows.length >= 2 ? keptRows : rows.slice(0, 2);
    // Drop trailing "Tổng" / "Cộng" column if present
    const lastColHeader = (safeRows[0][safeRows[0].length - 1] || '').replace(/[\$\\{}]/g, '').toLowerCase();
    const dropLastCol = /\btổng\b|\bcộng\b|\bn\s*=|\btotal\b/i.test(lastColHeader) && safeRows[0].length > 3;

    return safeRows.map((row) =>
      (dropLastCol ? row.slice(0, -1) : row).map(cleanCell)
    );
  }

  // Vertical stats table
  const dropColIndices = new Set<number>();
  rows[0].forEach((cell, idx) => {
    if (isExtraStatsMetricLabel(cell)) {
      dropColIndices.add(idx);
    }
  });

  // Never drop all columns; preserve at least 2 columns
  if (rows[0].length - dropColIndices.size < 2) {
    dropColIndices.clear();
  }

  const cleanedRows = rows
    .filter((row, rIdx) => {
      if (rIdx === 0) return true;
      const firstCell = (row[0] || '').replace(/[\$\\{}]/g, '').toLowerCase();
      const joined = row.join(' ').toLowerCase();
      if (/^\s*(?:tổng|tổng\s*số|cộng)\b/i.test(firstCell)) return false;
      if (/số\s*trung\s*bình|trung\s*vị|nhóm\s*chứa\s*mốt|mốt\s*của\s*mẫu|độ\s*lệch\s*chuẩn|\\bar\{?x\}?|m_e|m_o/i.test(joined)) {
        return false;
      }
      return true;
    })
    .map((row) => row.filter((_, cIdx) => !dropColIndices.has(cIdx)).map(cleanCell))
    .filter((row) => row.length > 0);

  return cleanedRows.length >= 2 ? cleanedRows : rows.map((row) => row.map(cleanCell));
}

/**
 * Renders an array environment (Bảng xét dấu / Bảng biến thiên / Bảng thống kê) as a crisp,
 * bordered Vietnamese High School (SGK GDPT 2018) table.
 */
interface TableProps {
  arrayCode: string;
}

const LatexArrayTable: React.FC<TableProps> = ({ arrayCode }) => {
  const parsedTable = useMemo(() => {
    try {
      let code = arrayCode.trim();
      code = code.replace(/^\$\$|\$\$$/g, '').replace(/^\$|\$$/g, '').trim();

      const beginMatch = code.match(/\\*begin\{(?:array|matrix|tabular|cases|pmatrix|vmatrix)\}/i);
      const endMatch = code.match(/\\*end\{(?:array|matrix|tabular|cases|pmatrix|vmatrix)\}/i);

      let innerContent = code;
      if (beginMatch && beginMatch.index !== undefined && endMatch && endMatch.index !== undefined && endMatch.index > beginMatch.index) {
        let startIdx = beginMatch.index + beginMatch[0].length;
        while (startIdx < endMatch.index && /\s/.test(code[startIdx])) startIdx++;
        if (code[startIdx] === '[') {
          const closeBracket = findMatchingClose(code, startIdx, '[', ']');
          if (closeBracket !== -1) {
            startIdx = closeBracket + 1;
            while (startIdx < endMatch.index && /\s/.test(code[startIdx])) startIdx++;
          }
        }
        if (code[startIdx] === '{') {
          const closeBrace = findMatchingClose(code, startIdx, '{', '}');
          if (closeBrace !== -1) {
            startIdx = closeBrace + 1;
          }
        }
        innerContent = code.slice(startIdx, endMatch.index);
      }

      innerContent = innerContent
        .replace(/\\cr\b/gi, '\\\\')
        .replace(/\\newline\b/gi, '\\\\')
        .replace(/\\hline/gi, '')
        .replace(/\\cline\{[^}]*\}/gi, '')
        .replace(/\\\\\[[^\]]*\]/gi, '\\\\');

      const rawRows = innerContent
        .split(/\\\\/)
        .map((r) => r.trim())
        .filter((r) => r.length > 0 && !/^\\hline$/.test(r));

      if (rawRows.length === 0) return null;

      const rows: string[][] = [];
      for (const rawRow of rawRows) {
        const cleaned = rawRow.replace(/\\hline/g, '').trim();
        if (!cleaned) continue;
        const cells = cleaned.split('&').map((c) => c.trim());
        rows.push(cells);
      }

      if (rows.length < 1) return null;
      return filterStatisticsTableRows(rows);
    } catch (e) {
      console.warn('Could not parse LaTeX array to table:', e);
      return null;
    }
  }, [arrayCode]);

  if (parsedTable && parsedTable.length >= 1) {
    const isSignTable = parsedTable.length === 2;
    const isVariationTable = parsedTable.length >= 3;

    const firstCell = (parsedTable[0]?.[0] || '').replace(/[\$\\{}]/g, '').trim().toLowerCase();
    const secondCell = (parsedTable[1]?.[0] || '').replace(/[\$\\{}]/g, '').trim().toLowerCase();
    const hasArrows = parsedTable.some((row) =>
      row.some((cell) => /\\?(?:searrow|nearrow|downarrow|uparrow)\b/i.test(cell))
    );
    const isStatsTable =
      isStatsRowOrHeaderLabel(parsedTable[0]?.[0] || '') ||
      isStatsRowOrHeaderLabel(parsedTable[1]?.[0] || '') ||
      parsedTable[0]?.slice(1).some((c) => /\[\s*-?\d+(?:[.,]\d+)?\s*[;,]\s*-?\d+(?:[.,]\d+)?\s*[\)\]]/.test(c));

    const isDerivativeLabel = /^(?:f'\s*\(|y'|g'\s*\(|h'\s*\()/i.test(secondCell);
    const isFuncValueLabel = /^(?:y|f\s*\(|g\s*\(|h\s*\()/i.test(secondCell);
    const isVarAxis = firstCell === 'x' || firstCell === 't' || firstCell === 'u';
    const isMathTable =
      !isStatsTable &&
      (hasArrows ||
        isDerivativeLabel ||
        (isVarAxis && (isFuncValueLabel || parsedTable.length >= 3)));

    if (isMathTable && (isVariationTable || isSignTable)) {
      return null;
    }

    return (
      <div className="my-3 max-w-2xl mx-auto overflow-x-auto rounded-xl border border-slate-700 bg-white shadow-2xs">
        <table className="w-full text-center border-collapse text-base font-sans select-text">
          <tbody>
            {parsedTable.map((row, rIdx) => {
              const isFirstRow = rIdx === 0;
              const isLastRow = rIdx === parsedTable.length - 1;
              const isYRow = isVariationTable && rIdx === 2;

              return (
                <tr
                  key={rIdx}
                  className={`border-b ${isLastRow ? 'border-none' : 'border-slate-300'} ${
                    isFirstRow ? 'bg-slate-50/90 font-bold border-b-2 border-slate-700' : 'bg-white'
                  }`}
                >
                  {row.map((cell, cIdx) => {
                    const isFirstCol = cIdx === 0;
                    const cellClean = cell.replace(/\$/g, '').trim();

                    const isDownArrow =
                      cell.includes('\\searrow') ||
                      cell.includes('searrow') ||
                      cell.includes('\\downarrow') ||
                      cell.includes('downarrow');
                    const isUpArrow =
                      cell.includes('\\nearrow') ||
                      cell.includes('nearrow') ||
                      cell.includes('\\uparrow') ||
                      cell.includes('uparrow');
                    const isDoubleBar =
                      cell === '||' ||
                      cell.includes('\\parallel') ||
                      cell === '|' ||
                      cell === '|||';
                    const isPlus = cellClean === '+' || cellClean === '$+$';
                    const isMinus = cellClean === '-' || cellClean === '$-$' || cellClean === '−';
                    const isZero = cellClean === '0' || cellClean === '$0$';

                    return (
                      <td
                        key={cIdx}
                        className={`p-2.5 sm:p-3.5 ${
                          isFirstCol
                            ? 'font-semibold border-r-2 border-slate-700 bg-slate-100/90 text-slate-900 min-w-[60px]'
                            : 'border-r border-slate-200 last:border-r-0 font-medium'
                        } ${isYRow ? 'py-4' : ''}`}
                      >
                        {isDownArrow ? (
                          <div className="flex items-center justify-center text-rose-600 font-black py-1" title="Giảm / Nghịch biến">
                            <svg className="w-6 h-6 text-slate-800" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                              <line x1="6" y1="6" x2="18" y2="18" />
                              <polyline points="9 18 18 18 18 9" />
                            </svg>
                          </div>
                        ) : isUpArrow ? (
                          <div className="flex items-center justify-center text-emerald-600 font-black py-1" title="Tăng / Đồng biến">
                            <svg className="w-6 h-6 text-slate-800" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                              <line x1="6" y1="18" x2="18" y2="6" />
                              <polyline points="9 6 18 6 18 15" />
                            </svg>
                          </div>
                        ) : isDoubleBar ? (
                          <div className="flex items-center justify-center" title="Điểm không xác định">
                            <span className="inline-block border-l-2 border-r-2 border-slate-800 h-8 w-2 align-middle mx-auto" />
                          </div>
                        ) : isPlus ? (
                          <span className="font-black text-slate-900 text-lg">+</span>
                        ) : isMinus ? (
                          <span className="font-black text-slate-900 text-lg">−</span>
                        ) : isZero ? (
                          <span className="font-bold text-slate-800 text-base">0</span>
                        ) : cellClean ? (
                          <span className={`inline-block font-medium ${isFirstRow || isFirstCol ? 'font-bold text-slate-900' : 'text-slate-800'}`}>
                            <MathRenderer content={cell} />
                          </span>
                        ) : (
                          <span>&nbsp;</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  if (/searrow|nearrow|downarrow|uparrow/i.test(arrayCode) || (/x/i.test(arrayCode) && /[yf]['(]/i.test(arrayCode))) {
    return null;
  }

  const formula = arrayCode
    .replace(/^\$\$|\$\$$/g, '')
    .replace(/^\$|\$$/g, '')
    .replace(/\\*begin\{array\}\s*\{[^}]*\}/gi, '')
    .replace(/\\*end\{array\}/gi, '')
    .trim();

  return (
    <div className="my-3 text-center overflow-x-auto p-3 bg-slate-50/80 rounded-xl border border-slate-300">
      <SafeInlineMath math={formula} />
    </div>
  );
};

/**
 * Renders Markdown pipe tables (`| ... |`) as crisp bordered tables,
 * applying statistics table simplification when applicable.
 */
const MarkdownTable: React.FC<{ blockText: string }> = ({ blockText }) => {
  const rows = useMemo(() => {
    const lines = blockText
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('|') && l.endsWith('|'));

    const parsed: string[][] = [];
    for (const line of lines) {
      if (/^\|[\s:]*-{2,}[\s|:-]*\|$/.test(line)) continue; // Skip separator row (single or multi-column)
      const cells = line
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      if (cells.length > 0) parsed.push(cells);
    }
    return filterStatisticsTableRows(parsed);
  }, [blockText]);

  if (rows.length < 2) {
    return <span className="whitespace-pre-line">{blockText}</span>;
  }

  return (
    <div className="my-3 max-w-xl mx-auto overflow-x-auto rounded-xl border border-slate-300 bg-white shadow-2xs">
      <table className="w-full text-center border-collapse text-xs sm:text-sm font-sans">
        <thead className="bg-slate-100 font-bold text-slate-800 border-b border-slate-300">
          <tr>
            {rows[0].map((cell, idx) => (
              <th key={idx} className="py-2 px-3 border-r border-slate-300 last:border-r-0">
                <MathRenderer content={cell} className="text-xs sm:text-sm" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {rows.slice(1).map((row, rIdx) => (
            <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
              {row.map((cell, cIdx) => (
                <td key={cIdx} className="py-2 px-3 border-r border-slate-200 last:border-r-0 font-medium text-slate-800">
                  <MathRenderer content={cell} className="text-xs sm:text-sm" />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/**
 * Safe wrapper for InlineMath to prevent KaTeX fatal errors from crashing the page
 */
const SafeInlineMath: React.FC<{ math: string }> = ({ math }) => {
  const sanitized = useMemo(() => sanitizeFormula(math), [math]);

  try {
    return <InlineMath math={sanitized} />;
  } catch (e) {
    console.warn('KaTeX inline render error:', e, math);
    return <span className="font-serif italic">{math}</span>;
  }
};

/**
 * Safe wrapper for BlockMath to prevent KaTeX fatal errors
 */
const SafeBlockMath: React.FC<{ math: string }> = ({ math }) => {
  const sanitized = useMemo(() => sanitizeFormula(math), [math]);

  try {
    return <BlockMath math={sanitized} />;
  } catch (e) {
    console.warn('KaTeX block render error:', e, math);
    return <div className="text-center font-serif italic my-2">{math}</div>;
  }
};

export const MathRenderer: React.FC<MathRendererProps> = ({
  content,
  className = '',
  block = false,
}) => {
  const processed = useMemo(() => preprocessText(content), [content]);

  // Split into (ordered so multi-line tables & environments match before inline $...$ inside cells):
  // 1. Markdown tables (multi-column pipe tables)
  // 2. Raw environments without dollar signs: `\begin{array}...\end{array}`, etc.
  // 3. Block Math: `$$...$$`
  // 4. Inline Math: `$...$`
  const tokenRegex =
    /((?:^|\n)[ \t]*\|[^\n]+\|\s*\r?\n[ \t]*\|[\s:]*-{2,}[\s|:-]*\|(?:\s*\r?\n[ \t]*\|[^\n]+\|)*|\\*begin\{(?:array|matrix|tabular|pmatrix|vmatrix|cases|aligned)\}[\s\S]+?\\*end\{(?:array|matrix|tabular|pmatrix|vmatrix|cases|aligned)\}|\$\$[\s\S]+?\$\$|\$[\s\S]+?\$)/gi;

  const parts = processed.split(tokenRegex);

  return (
    <span
      className={`math-renderer-root text-base sm:text-lg leading-relaxed text-slate-900 ${
        block ? 'block my-2 overflow-x-auto overflow-y-hidden py-1 text-center' : 'inline'
      } ${className}`}
    >
      {parts.map((part, index) => {
        if (!part) return null;

        // Markdown pipe table
        if (/^\|[^\n]+\|\s*\r?\n\s*\|[\s:]*-{2,}[\s|:-]*\|/.test(part.trim())) {
          return <MarkdownTable key={index} blockText={part} />;
        }

        // Raw or wrapped \begin{array}...\end{array} or \begin{matrix}
        if (/begin\{(?:array|tabular)\}/i.test(part) || (/begin\{matrix\}/i.test(part) && (part.includes('&') || part.includes('\\\\')))) {
          return <LatexArrayTable key={index} arrayCode={part} />;
        }

        // Block Math $$...$$
        if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
          const inner = part.slice(2, -2).trim();
          if (/begin\{(?:array|tabular)\}/i.test(inner)) {
            return <LatexArrayTable key={index} arrayCode={inner} />;
          }
          return (
            <span key={index} className="block my-2.5 text-center overflow-x-auto overflow-y-hidden py-1">
              <SafeBlockMath math={inner} />
            </span>
          );
        }

        // Inline Math $...$
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          const inner = part.slice(1, -1).trim();
          if (/begin\{(?:array|tabular)\}/i.test(inner)) {
            return <LatexArrayTable key={index} arrayCode={inner} />;
          }
          return (
            <span key={index} className="inline align-baseline mx-0.5 font-normal">
              <SafeInlineMath math={inner} />
            </span>
          );
        }

        // Raw environment like \begin{matrix}...\end{matrix} or \begin{cases}...\end{cases}
        if (/^\\*begin\{/i.test(part) && /\\*end\{/i.test(part)) {
          return (
            <span key={index} className="block my-2 text-center overflow-x-auto overflow-y-hidden py-1">
              <SafeBlockMath math={part.trim()} />
            </span>
          );
        }

        // Plain text with line breaks
        if (part.includes('\n')) {
          const lines = part.split('\n');
          return (
            <React.Fragment key={index}>
              {lines.map((line, lIdx) => (
                <React.Fragment key={lIdx}>
                  {line}
                  {lIdx < lines.length - 1 && <br />}
                </React.Fragment>
              ))}
            </React.Fragment>
          );
        }

        return <React.Fragment key={index}>{part}</React.Fragment>;
      })}
    </span>
  );
};

export default MathRenderer;
