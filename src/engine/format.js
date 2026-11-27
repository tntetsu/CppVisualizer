/**
 * format.js — printf の書式（glibc と同じ結果にする）
 *
 * 小数（%f・%e・%g）は、double の値をそのまま（2 進の値を正確に）10 進に直し、偶数への丸め（glibc と同じ）で桁をそろえる。
 * JS の toFixed は丸めの規則が違う（0.125 を %.2f にすると、glibc は 0.12、toFixed は 0.13）ので使わない。
 */

/** double を m × 2^e（m は 0 以上の BigInt）に分ける */
function decompose(x) {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x);
  const hi = dv.getUint32(0), lo = dv.getUint32(4);
  const exp = (hi >>> 20) & 0x7ff;
  let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let e;
  if (exp === 0) e = -1074;
  else { m |= 1n << 52n; e = exp - 1075; }
  return { m, e };
}

const pow10 = (n) => 10n ** BigInt(n);

/** num / den を、偶数への丸めで整数にする */
function roundDiv(num, den) {
  let q = num / den;
  const r = num % den;
  if (2n * r > den || (2n * r === den && (q & 1n))) q += 1n;
  return q;
}

/** |x| × 10^k を偶数への丸めで整数にする（k は負でもよい） */
function scaled(x, k) {
  const { m, e } = decompose(Math.abs(x));
  let num = m, den = 1n;
  if (e >= 0) num <<= BigInt(e); else den <<= BigInt(-e);
  if (k >= 0) num *= pow10(k); else den *= pow10(-k);
  return roundDiv(num, den);
}

/** |x| を小数点以下 p 桁で（符号なし） */
export function fixedDigits(x, p) {
  const s = scaled(x, p).toString().padStart(p + 1, '0');
  return p === 0 ? s : `${s.slice(0, -p)}.${s.slice(-p)}`;
}

/** |x| を指数の形で、仮数の小数点以下 p 桁に：{ digits: 'd.ddd', exp } */
export function expParts(x, p) {
  if (x === 0) return { digits: p ? `0.${'0'.repeat(p)}` : '0', exp: 0 };
  let k = Math.floor(Math.log10(Math.abs(x)));
  for (let tries = 0; tries < 4; tries++) {
    const q = scaled(x, p - k);
    if (q >= pow10(p + 1)) { k += 1; continue; }
    if (q < pow10(p)) { k -= 1; continue; }
    const s = q.toString();
    return { digits: p ? `${s[0]}.${s.slice(1)}` : s, exp: k };
  }
  throw new Error('expParts: 桁が決まりません');
}

const expText = (k) => `e${k < 0 ? '-' : '+'}${String(Math.abs(k)).padStart(2, '0')}`;

/** %g の本体（符号なし）。alt は # の指定 */
export function generalDigits(x, p, alt = false) {
  const P = p === 0 ? 1 : p;
  const { exp } = expParts(x, P - 1);
  // # のときは、末尾の 0 を残し、小数点もいつも書く（%#.0g の 90 は「90.」、1e-83 は「1.e-83」）
  const point = (t) => (alt && !t.includes('.') ? `${t}.` : t);
  let s;
  if (P > exp && exp >= -4) s = fixedDigits(x, P - 1 - exp);
  else { const e = expParts(x, P - 1); s = e.digits; if (!alt) s = stripZeros(s); return point(s) + expText(e.exp); }
  return alt ? point(s) : stripZeros(s);
}

function stripZeros(s) {
  if (!s.includes('.')) return s;
  return s.replace(/0+$/, '').replace(/\.$/, '');
}

/** 1 つの変換指定の小数の部分（符号・幅は呼び出し側） */
export function formatFloat(conv, x, prec, alt) {
  const upper = conv === conv.toUpperCase();
  let body;
  if (!Number.isFinite(x)) body = Number.isNaN(x) ? 'nan' : 'inf';
  else {
    switch (conv.toLowerCase()) {
      case 'f': body = fixedDigits(x, prec); if (alt && prec === 0) body += '.'; break;
      case 'e': { const e = expParts(x, prec); body = e.digits + (alt && prec === 0 ? '.' : '') + expText(e.exp); break; }
      case 'g': body = generalDigits(x, prec, alt); break;
    }
  }
  return upper ? body.toUpperCase() : body;
}

/**
 * 符号・幅・ゼロ埋め・左寄せをそろえる
 * @param {string} body 符号のない本体
 * @param {boolean} negative
 * @param {{minus, plus, space, zero, width}} f
 * @param {string} prefix 0x など（ゼロ埋めは prefix の後ろ）
 * @param {boolean} zeroOk ゼロ埋めしてよいか（数で、精度の指定がない整数・有限の小数）
 */
export function pad(body, negative, f, prefix = '', zeroOk = true) {
  const sign = negative ? '-' : f.plus ? '+' : f.space ? ' ' : '';
  const head = sign + prefix;
  const len = head.length + body.length;
  if (len >= f.width) return head + body;
  const fill = f.width - len;
  if (f.minus) return head + body + ' '.repeat(fill);
  if (f.zero && zeroOk) return head + '0'.repeat(fill) + body;
  return ' '.repeat(fill) + head + body;
}
