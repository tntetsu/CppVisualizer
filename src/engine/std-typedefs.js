/**
 * 標準のヘッダーが定める型の別名（size_t・ptrdiff_t・<stdint.h> の int32_t など。ADR-041）。
 *
 * - 型は x86-64 の gcc・glibc と同じ（size_t は unsigned long、int64_t は long、int8_t は signed char）
 * - どのヘッダーを含めるとどの名前が使えるかは、gcc 13（-std=c17）・g++ 13（-std=c++17）で調べた表のとおり。
 *   C++ では、ヘッダーが別のヘッダーを含むので、<iostream> だけで int32_t が使える（std::int32_t は <cstdint> だけ）。
 *   表が本物と同じであることは tests/std-typedefs.test.js が gcc・g++ と比べる
 * - @lezer/cpp は size_t・int32_t などを int と同じ組み込みの型の語と読む（ptrdiff_t・int_fast32_t などは名前）。
 *   どちらも、ここで登録した typedef の名前として引く
 */
import { T } from './types.js';

const W = [8, 16, 32, 64];
const SIGNED = { 8: T.schar, 16: T.short, 32: T.int, 64: T.long };
const UNSIGNED = { 8: T.uchar, 16: T.ushort, 32: T.uint, 64: T.ulong };

/** 名前 → 型 */
export const STD_TYPEDEF_TYPES = new Map([
  ['size_t', T.ulong], ['ptrdiff_t', T.long],
  ...W.map(w => [`int${w}_t`, SIGNED[w]]), ...W.map(w => [`uint${w}_t`, UNSIGNED[w]]),
  ['intptr_t', T.long], ['uintptr_t', T.ulong], ['intmax_t', T.long], ['uintmax_t', T.ulong],
  ...W.map(w => [`int_least${w}_t`, SIGNED[w]]), ...W.map(w => [`uint_least${w}_t`, UNSIGNED[w]]),
  // glibc の x86-64 では、int_fast16_t・int_fast32_t も long
  ...W.map(w => [`int_fast${w}_t`, w === 8 ? T.schar : T.long]), ...W.map(w => [`uint_fast${w}_t`, w === 8 ? T.uchar : T.ulong]),
]);

const S = ['size_t'];
const SP = ['size_t', 'ptrdiff_t'];
const SPI = [...SP, ...W.map(w => `int${w}_t`)];   // <sys/types.h> から来る符号付きの 4 つ
const SI = ['size_t', ...W.map(w => `int${w}_t`)];
const STDINT = [...STD_TYPEDEF_TYPES.keys()].filter(n => n !== 'size_t' && n !== 'ptrdiff_t');

/** C：ヘッダー → 使える名前 */
const C_TABLE = {
  'stdio.h': S, 'stdlib.h': S, 'string.h': S, 'time.h': S, 'stddef.h': SP, 'stdint.h': STDINT,
  'pthread.h': S, 'unistd.h': S,   // スレッドの段階 3（ADR-048 の追記）。<stdatomic.h> は何も定めない（gcc 13 で調べた）
};
/** C++：ヘッダー → 名前空間の外（::）で使える名前 */
const CPP_TABLE = {
  iostream: SPI, string: SPI, stdexcept: SPI, functional: SPI, iterator: SPI,
  iomanip: SPI, sstream: SPI,   // ADR-052（g++ 13 で調べた）
  vector: SP, map: SP, exception: SP, queue: SP, stack: SP, set: SP, unordered_map: SP, unordered_set: SP, deque: SP, cstddef: SP, 'stddef.h': SP,
  algorithm: SI, cstdlib: SI, cmath: SI, 'stdlib.h': SI, 'math.h': SI,
  cstdio: S, cstring: S, ctime: S, 'stdio.h': S, 'string.h': S, 'time.h': S,
  cstdint: STDINT, 'stdint.h': STDINT,
  memory: [...SP, ...STDINT],   // <memory> は <stdint.h> を含む（std:: の名前は含まない）
  // スレッド（ADR-048）：g++ 13 で調べたもの
  thread: [...S, ...STDINT], chrono: [...S, ...STDINT], mutex: [...SP, ...STDINT], atomic: STDINT,
  condition_variable: [...SP, ...STDINT], future: [...SPI, ...STDINT], system_error: SPI,   // 段階 2
};
/** C++：ヘッダー → std:: で使える名前（C の名前のヘッダーは、別のヘッダーを含む stdlib.h・math.h だけ） */
const CPP_STD_TABLE = { 'stdlib.h': SP, 'math.h': SP, cstdint: [...SP, ...STDINT], thread: [...SP, ...STDINT], chrono: [...SP, ...STDINT], mutex: [...SP, ...STDINT],
  condition_variable: [...SP, ...STDINT], future: [...SP, ...STDINT] };
const CPP_STD_DEFAULT = SP;

/** std:: で書ける名前（ほかの名前は、型として引かない） */
export const STD_TYPEDEF_NAMES = new Set(STD_TYPEDEF_TYPES.keys());

/** #include <header> で使えるようになる名前（[名前空間の外の名前, std:: の名前]） */
export function headerTypedefs(lang, header) {
  if (lang !== 'cpp') return [C_TABLE[header] ?? [], []];
  const std = CPP_STD_TABLE[header] ?? (header.endsWith('.h') ? [] : CPP_STD_DEFAULT);
  return [CPP_TABLE[header] ?? [], std];
}

/** <stdint.h>（C++ は <cstdint> も）のマクロ（値の字句。glibc と同じ） */
export const STDINT_MACROS = (() => {
  const L_MIN = '(-9223372036854775807L - 1)', L_MAX = '(9223372036854775807L)', UL_MAX = '(18446744073709551615UL)';
  const sMin = { 8: '(-128)', 16: '(-32767 - 1)', 32: '(-2147483647 - 1)', 64: L_MIN };
  const sMax = { 8: '(127)', 16: '(32767)', 32: '(2147483647)', 64: L_MAX };
  const uMax = { 8: '(255)', 16: '(65535)', 32: '(4294967295U)', 64: UL_MAX };
  const m = {};
  for (const w of W) {
    for (const kind of ['', 'LEAST']) {
      const p = kind ? `_${kind}${w}` : `${w}`;
      m[`INT${p}_MIN`] = sMin[w]; m[`INT${p}_MAX`] = sMax[w]; m[`UINT${p}_MAX`] = uMax[w];
    }
    m[`INT_FAST${w}_MIN`] = w === 8 ? sMin[8] : L_MIN;
    m[`INT_FAST${w}_MAX`] = w === 8 ? sMax[8] : L_MAX;
    m[`UINT_FAST${w}_MAX`] = w === 8 ? uMax[8] : UL_MAX;
  }
  Object.assign(m, {
    INTPTR_MIN: L_MIN, INTPTR_MAX: L_MAX, UINTPTR_MAX: UL_MAX, INTMAX_MIN: L_MIN, INTMAX_MAX: L_MAX, UINTMAX_MAX: UL_MAX,
    PTRDIFF_MIN: L_MIN, PTRDIFF_MAX: L_MAX, SIZE_MAX: UL_MAX,
  });
  return m;
})();
