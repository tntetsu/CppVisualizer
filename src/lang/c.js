/**
 * lang/c.js — C の言語プロファイル（JSVisualizer のフロントエンドに渡す）
 *
 * JSVisualizer の src/lang/index.js の LanguageProfile の形。値の持ち方は ADR-002（memory.js）。
 * Phase 0 のスパイク：ポインタ・未初期化の値の見せ方は仮のもの（Phase 1 で画面に足すものを決める。docs/phase0-report.md）。
 */
import { cpp } from '@codemirror/lang-cpp';
import { CDebugger, ExecutionError } from '../engine/c-debugger.js';
import { CChar, UNINIT, isPtr, isVarRef } from '../engine/memory.js';
import { ptr, typeName } from '../engine/types.js';
import { messageToEnglish } from '../engine/messages-en.js';
import { localizeErrorMessage } from 'js-visualizer/src/utils/error-message.js';

/** エラーの表示欄の文字列を表示言語に合わせる（JavaVisualizer の ADR-006 と同じ仕組み） */
export function localizeCError(message, lang) {
  if (lang !== 'en') return message;
  return messageToEnglish(message) ?? localizeErrorMessage(message, lang);
}

const isArr = (v) => Array.isArray(v) && !!v.__c;
const isStructVal = (v) => v?.__type__ === 'CStruct';

/** char の書き方（'a'・'\0'・'\n'） */
function charLiteral(code) {
  const esc = { 0: '\\0', 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 39: "\\'", 92: '\\\\' };
  if (esc[code] !== undefined) return `'${esc[code]}'`;
  const c = code & 0xff;
  if (c >= 32 && c < 127) return `'${String.fromCharCode(c)}'`;
  return `'\\x${c.toString(16).padStart(2, '0')}'`;
}

/** ポインタが指す先の書き方（変数を指すとき：&x、配列の途中：→[2]） */
function pointerTarget(p) {
  const size = Math.max(p.to.size, 1);
  if (isVarRef(p.base)) return p.offset === 0 ? `&${p.base.name}` : `&${p.base.name} + ${p.offset / size}`;
  return p.offset === 0 ? '→' : `→[${p.offset / size}]`;
}

/** C の値の見せ方（JSVisualizer の ValueModel） */
export const cValueModel = {
  kind(v) {
    if (v === undefined) return 'undefined';
    if (v === null) return 'none';
    if (v === UNINIT) return 'other';
    switch (typeof v) {
      case 'boolean': return 'bool';
      case 'number':
      case 'bigint': return 'number';
      case 'function': return 'native';
    }
    if (v instanceof CChar) return 'string';
    if (v.__type__ === 'JSFunction') return 'function';
    if (isPtr(v)) return isVarRef(v.base) ? 'string' : 'object';
    if (isArr(v)) return 'sequence';
    if (isStructVal(v)) return 'object';
    return 'other';
  },
  numberValue: (v) => (v instanceof CChar ? v.code : Number(v)),
  literal(v) {
    if (v === undefined) return 'void';
    if (v === null) return 'NULL';
    if (v === UNINIT) return '?';
    if (typeof v === 'bigint') return v.toString();
    if (typeof v === 'number') return Number.isInteger(v) || !Number.isFinite(v) ? String(v) : String(v);
    if (typeof v === 'boolean') return String(v);
    if (v instanceof CChar) return charLiteral(v.code);
    if (isPtr(v)) return pointerTarget(v);
    return String(v);
  },
  entries(v) {
    if (isArr(v)) return v.map((x, i) => [i, x]);
    if (isStructVal(v)) return Object.entries(v.fields);
    if (isPtr(v)) return [[pointerTarget(v), v.base]];
    return [];
  },
  length(v) {
    if (isArr(v)) return v.length;
    if (isStructVal(v)) return Object.keys(v.fields).length;
    if (isPtr(v)) return 1;
    return 0;
  },
  label(v) {
    if (isPtr(v)) return typeName(ptr(v.to));
    const c = v.__c;
    if (!c) return 'Object';
    const freed = c.freed ? ' (freed)' : c.dead ? ' (dead)' : '';
    const where = c.region === 'heap' ? 'malloc ' : '';
    return `${where}${typeName(c.ctype)}${freed}`;
  },
  shortLabel(v) {
    if (isPtr(v)) return typeName(ptr(v.to));
    return v.__c ? typeName(v.__c.ctype) : 'Object';
  },
  brackets(v) {
    if (isPtr(v)) return ['(', ')'];
    if (isArr(v)) return ['{', '}'];   // C の配列の初期化子の書き方
    if (isStructVal(v)) return [`${typeName(v.__c.ctype)}{`, '}'];
    return ['{', '}'];
  },
  padMapping: false,
};

/**
 * C の言語プロファイルを作る。
 * @param {Object<string, {label: string, code: string}>} samples
 * @param {{ groups?: {label: string, keys: string[]}[], defaultSample?: string }} [opts]
 */
export const createCProfile = (samples, { groups, defaultSample } = {}) => ({
  id: 'c',
  name: 'C',
  Debugger: CDebugger,
  ExecutionError,
  editorExtension: () => cpp(),
  supportsInput: true,
  localizeError: localizeCError,
  inputText: {
    ja: { label: '入力（scanf で読みます。空白や改行で区切ります）', placeholder: '例：\n3\n10 20 30' },
    en: { label: 'Input (read with scanf; separate values with spaces or new lines)', placeholder: 'e.g.\n3\n10 20 30' },
  },
  samples,
  sampleGroups: groups ?? [{ label: '─ Samples ─', keys: Object.keys(samples) }],
  defaultSample: defaultSample ?? Object.keys(samples)[0],
  // switch の当てはまった case（CaseMatch）でも行を作る
  traceRowTypes: {
    enter: ['ExpressionStatement', 'IfStatement', 'SwitchStatement', 'BreakStatement', 'ContinueStatement'],
    exit:  ['VariableDeclaration', 'AssignmentExpression', 'UpdateExpression', 'ReturnStatement', 'CallExpression', 'CaseMatch'],
  },
  // 変数の宣言の型（コールスタック・メモリのビューで int x と表示する）。エンジンがフレームに持たせた表を引く
  varType: (name, frame, callStack) => (frame ? frame.varTypes?.[name] : callStack?.[0]?.globalTypes?.[name]) ?? null,
  globalScope: { hideEmpty: true },
  controlFlow: { switchCases: true },
  valueModel: cValueModel,
  // コード表示の色分け。先頭の 2 つは HTML エスケープの前に順に当てる。文字列を先にして、文字列の中の // をコメントにしない
  syntaxTokens: [
    { cls: 'tok-string',  re: /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/g },
    { cls: 'tok-comment', re: /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/g },
    { cls: 'tok-number',  re: /\b(0[xX][0-9a-fA-F]+[uUlL]*|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?[uUlLfF]*)\b/g },
    { cls: 'tok-keyword', re: /\b(int|char|short|long|unsigned|signed|float|double|void|_Bool|bool|const|static|extern|struct|union|enum|typedef|sizeof|return|if|else|while|do|for|switch|case|default|break|continue|goto|NULL|true|false)\b/g },
    { cls: 'tok-keyword', re: /(#\s*(?:include|define|ifdef|ifndef|endif|if|else|undef)\b)/g },
  ],
});
