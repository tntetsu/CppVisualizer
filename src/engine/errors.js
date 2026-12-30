/**
 * errors.js — C のエンジンのエラー
 *
 * どのエラーも、日本語の説明（初学者向け）と英語の文面（本物の gcc の文面。gcc に対応する文面がない未定義動作は
 * AddressSanitizer などの文面に寄せる）を対にして作る（CLAUDE.md「エラーメッセージ」）。英語は messages-en.js に登録し、
 * 言語プロファイルの localizeError が引く。
 */
import { registerEnglish } from './messages-en.js';

/** 構文エラー（`@lezer/cpp` の木の誤り・式の誤り） */
export class CSyntaxError extends Error {
  /**
   * @param {string} message 日本語の説明
   * @param {{line: number, column: number}} loc
   * @param {string|null} gcc 本物の gcc の文面
   */
  constructor(message, loc, gcc = null) {
    super(`構文エラー（${loc.line}行目）: ${message}`);
    registerEnglish(this.message, `Syntax error (line ${loc.line}): ${gcc ?? message}`);
    this.name = 'SyntaxError';
    this.loc = loc;
    this.line = loc.line;
    this.column = loc.column;
    this.gcc = gcc;
  }
}

/** まだ対応していない構文 */
export class CUnsupportedError extends CSyntaxError {
  constructor(what, loc, whatEn) {
    super(`${what} はまだ対応していません`, loc, `${whatEn} ${/s$/.test(whatEn) ? 'are' : 'is'} not supported yet`);
    this.unsupported = true;
  }
}

/** 本物にはあるが、まだ対応していない名前の文面（ADR-053）：[日本語, 英語] */
export function existsMessage(what, lang, whatEn, hint = '') {
  const L = lang === 'cpp' ? 'C++' : 'C';
  return [`${what} は ${L} にはありますが、このツールはまだ対応していません${hint}`, `${whatEn} exists in ${L}, but it is not supported yet`];
}

/** コンパイルエラー（静的な検査で見つけたもの） */
export class CCompileError extends Error {
  constructor(message, loc, gcc = null) {
    super(`コンパイルエラー（${loc?.line ?? '?'}行目）: ${message}`);
    registerEnglish(this.message, `Compile error (line ${loc?.line ?? '?'}): ${gcc ?? message}`);
    this.name = 'CompileError';
    this.loc = loc;
    this.line = loc?.line;
    this.gcc = gcc;
    // 静的な検査が見つけた「まだ対応していません」（標準ライブラリのまだない関数・メソッドなど）。英語の文面はいつも
    // "… is not supported yet" の形（tests/messages-en.test.js）。ライブラリの error.type を Unsupported にする（ADR-028 決定 3）
    this.unsupported = /\bnot supported\b/.test(gcc ?? '');
  }
}

/**
 * 実行時のエラー。未定義動作（本物では結果が決まらないもの）を見つけたときと、本物でも異常終了するもの
 * （0 での割り算）。kind は種類（テストで使う）：'out-of-bounds' | 'use-after-free' | 'double-free' | 'uninit' |
 * 'null' | 'dangling' | 'overflow' | 'div-zero' | 'bad-free' | 'stack-overflow' | 'other'
 */
export class CRuntimeError extends Error {
  constructor(kind, message, loc, english) {
    super(`実行時エラー${loc ? `（${loc.line}行目）` : ''}: ${message}`);
    registerEnglish(this.message, `Runtime error${loc ? ` (line ${loc.line})` : ''}: ${english}`);
    this.name = 'RuntimeError';
    this.kind = kind;
    this.loc = loc;
    this.english = english;
  }

  /**
   * 捕まえられなかった C++ の例外（kind 'uncaught'）の、投げた型の名前と what() の文面を持たせる（ライブラリの error.type・
   * error.message が使う。ADR-028 決定 3）。画面は使わない
   * @param {string} type 型の名前（std::out_of_range・自作のクラスの名前）
   * @param {string|null} what what() の文面（ないときは null）
   */
  cpp(type, what) {
    this.cppType = type;
    this.what = what;
    return this;
  }
}

/** exit(n) の呼び出し・main の終わり（プログラムの終わり） */
export class ExitSignal {
  constructor(code) { this.code = code; }
}
