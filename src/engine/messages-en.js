/**
 * messages-en.js — エラーメッセージの英語表示（JavaVisualizer の ADR-006 と同じ仕組み）
 *
 * エンジンは、エラーを作る場所で日本語の説明と英語の文面（gcc と同じ文面。未定義動作は AddressSanitizer などに寄せる）を
 * 対にして持つ（errors.js）。エラーを作るときに、表示する日本語のメッセージと英語のメッセージをここに登録し、
 * 画面が英語表示のとき、言語プロファイルの localizeError が引く。
 */

/** 日本語のメッセージ → 英語のメッセージ（同じ実行で作ったエラーを引く。大きくなりすぎないよう上限を置く） */
const EN = new Map();
const LIMIT = 2000;

/** 表示する日本語のメッセージに、英語のメッセージを対応させる */
export function registerEnglish(ja, en) {
  if (EN.size >= LIMIT) EN.delete(EN.keys().next().value);
  EN.set(ja, en);
}

/** 日本語のメッセージに対応する英語のメッセージ（登録がなければ null） */
export function messageToEnglish(ja) {
  return EN.get(ja) ?? null;
}
