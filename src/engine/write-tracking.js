/**
 * write-tracking.js — 書き込みの追跡の、C で足した所だけ（ADR-017。台帳 XR-019・XR-030）
 *
 * 書き込みを数えて外側のフレームの写しを作らずに済ませる仕組み（TrackingRecorder・TrackedMap・noteHeapWrite）は、
 * 共通コア（js-interpreter/core の write-tracking.js。JSInterpreter の ADR-019）にある。仕組みと評価器の約束はそちらの先頭と、
 * GoVisualizer の docs/write-tracking-core-plan.md。ここには C で足した 3 つだけを置く（同じ 7 節）：
 *
 * 1. 関数の中の static の変数のスコープは、同じ関数の再帰のすべての段から見える。そのスコープへの書き込みは、
 *    中身の書き換えと同じに数える（コアの TrackedMap の shared。使う所は interpreter.js）
 * 2. 書き込みのない物の写しの使い回し（CachingSeen）：正の写しを記録してから書き込みが一度もない物は、写し直さない。
 *    書き込みの通し番号（writeEpoch）を、中身の書き換えと、参照（CRef）が指しうる変数への代入で進める
 * 3. 一度も写していない箱の中身の書き換えは数えない（作ったばかりの箱に値を入れる所。連結リストを作るループなど）
 *
 * **評価器の約束**：見えている物の中身を書き換えたら、必ず noteHeapWrite() を呼ぶ（C ではほとんどの書き込みが memory.js の
 * locate の set と assignAggregate を通るので、そこで呼ぶ。それ以外の書き換えは interpreter.js・builtins.js の各所で呼ぶ）。
 * 守れているかは、追跡あり・なしのトレースを比べるテストで確かめる（tests/write-tracking.test.js）。
 */
import {
  TrackingRecorder as CoreTrackingRecorder,
  FlowRecorder as CoreFlowRecorder,
  TrackedMap as CoreTrackedMap,
  noteHeapWrite as coreNoteHeapWrite,
} from 'js-interpreter/core';

/** 書き込み（中身の書き換えと、参照が指しうる変数への代入）の通し番号。写しの使い回し（CachingSeen）が、記録してから書き込みがないかを見る */
let writeEpoch = 0;

/** 一度でも写した物（元の物）。一度も写していない物の中身の書き換えは、どの写しにも影響しない */
const recorded = new WeakSet();

/**
 * 配列・構造体・map などの中身を書き換えた（評価器が呼ぶ）。
 * block：書き換えた所を含む、確保した箱の一番上（ポインタ・参照はいつも箱の一番上を指すので、中の物だけが写されていることはない）。
 * その箱を一度も写していなければ数えない
 */
export function noteHeapWrite(block = null) {
  if (block !== null && !recorded.has(block)) return;
  writeEpoch++;
  coreNoteHeapWrite();
}

/**
 * スコープの変数の表（コアの TrackedMap に、書き込みの通し番号を足す）。
 * 通し番号を進めるのは、参照（CRef）が指しうる変数（スコープの refs に場所がある変数）への書き込みだけ。
 * 参照の写しは参照先の今の値を持つが、ポインタの写しは場所だけを持つので、ほかの変数への代入では物の写しは変わらない
 */
export class TrackedMap extends CoreTrackedMap {
  noteWrite(k) {
    if (k === undefined || this.owner?.refs?.has(k)) writeEpoch++;
    super.noteWrite(k);
  }
}

/**
 * 写すときの対応表（元の物 → 写し）。正の写し（SnapshotSharer の canon）を記録してから書き込みが一度もない物は、
 * 写し直さずに正の写しを返す（大きな物を、イベントごとにたどらない。台帳 XR-019 の「大きな物」）。
 * 正の写しで済ませた物は、表の中身（for … of）には入らない（SnapshotSharer.share は新しく作った写しだけを見る）
 */
class CachingSeen extends Map {
  constructor(canon, stamps) { super(); this.canon = canon; this.stamps = stamps; }
  #cached(k) { return this.stamps.get(k) === writeEpoch ? this.canon.get(k) : undefined; }
  has(k) { return super.has(k) || this.#cached(k) !== undefined; }
  get(k) { return super.has(k) ? super.get(k) : this.#cached(k); }
}

/**
 * コアの記録器（TrackingRecorder か、それを継ぐ FlowRecorder）に、写しの使い回し（CachingSeen）と、一度でも写した物の印付けを足す
 */
const withCaching = (Base) => class extends Base {
  /** 元の物 → 正の写しを記録したときの書き込みの通し番号（CachingSeen） */
  #stamps = new WeakMap();

  createSeen() { return new CachingSeen(this.sharer.canon, this.#stamps); }

  /** 新しく写した物の正の写しは、今の書き込みの通し番号の時点のもの */
  afterSnapshot(seen) {
    for (const live of seen.keys()) { this.#stamps.set(live, writeEpoch); recorded.add(live); }
  }
};

export const TrackingRecorder = withCaching(CoreTrackingRecorder);

/**
 * スレッド（ADR-048）：実行の流れを複数持つ記録器（共通コアの FlowRecorder）に、同じものを足す。
 * 流れを足さない（スレッドを使わない）プログラムのトレースは、TrackingRecorder と同じ
 */
export const FlowTrackingRecorder = withCaching(CoreFlowRecorder);
