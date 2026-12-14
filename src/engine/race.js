/**
 * race.js — データ競合（ADR-048 ★2 案 a。JavaVisualizer の src/engine/race.js（GoVisualizer の race.js の写し）を写したもの）
 *
 * 本物の ThreadSanitizer と同じ考え方で、「先に起きた」（happens-before）の関係をベクトル時計でたどる。
 * スレッドごとに時計（スレッドの番号 → 数）を持ち、同期で時計を渡す：
 * - std::thread を作る：作った側の時計を、作られた側が受け継ぐ（fork）
 * - join()：終わったスレッドが置いた時計を受け取る
 * - mutex：unlock で置き（release）、lock で受け取る（acquire）
 * - atomic の操作：置いて、受け取る（memory_order の指定は扱わない。いつも seq_cst）
 *
 * 場所（変数・配列の要素・構造体のフィールド）ごとに、最後の書き込みと、スレッドごとの最後の読み込みを持つ。
 * 片方が書き込みで、時計で「先に起きた」と言えない別のスレッドの読み書きの組を、データ競合として知らせる（C++ では
 * 未定義動作なので、知らせを受けた側が止める）。たまたま時間が重ならなかった組も見つける（TSan と同じ）。
 * 2 つ目のスレッドを作るまでは追わない
 */

/** @typedef {Map<number, number>} VC */

const join = (into, from) => {
  if (from) for (const [k, v] of from) if ((into.get(k) ?? 0) < v) into.set(k, v);
  return into;
};

export class RaceDetector {
  /** 2 つ目のスレッドができたら true */
  on = false;
  /** @type {WeakMap<object, VC>} スレッド → 時計 */
  #clocks = new WeakMap();
  /** @type {WeakMap<object, { s: VC, r: VC }>} 同期の相手（mutex・終わったスレッド・atomic）→ 置かれた時計 */
  #syncs = new WeakMap();
  /** @type {WeakMap<object, Map<any, object>>} 場所（変数のスコープ・箱）→ 鍵（変数の名前・箱の中の場所）→ 影 */
  #shadow = new WeakMap();

  /** @param {(race: object) => void} report 見つけた候補を渡す先（記録のイベント） */
  constructor(report) { this.report = report; }

  #vc(g) {
    let c = this.#clocks.get(g);
    if (!c) this.#clocks.set(g, c = new Map([[g.id, 1]]));
    return c;
  }

  /** std::thread を作った：child は parent の時計を受け継ぐ */
  fork(parent, child) {
    this.on = true;
    const pc = this.#vc(parent);
    this.#clocks.set(child, new Map(pc).set(child.id, 1));
    pc.set(parent.id, pc.get(parent.id) + 1);
  }

  #sync(o) {
    let s = this.#syncs.get(o);
    if (!s) this.#syncs.set(o, s = { s: new Map() });
    return s;
  }

  /** g の時計を o に置く */
  release(g, o) {
    if (!this.on || !o) return;
    const c = this.#vc(g);
    join(this.#sync(o).s, c);
    c.set(g.id, c.get(g.id) + 1);
  }

  /** o に置かれた時計を g が受け取る */
  acquire(g, o) {
    if (!this.on || !o) return;
    const s = this.#syncs.get(o);
    if (s) join(this.#vc(g), s.s);
  }

  /**
   * 読み書き。holder と key で場所を決める（変数ならスコープと名前、箱の中なら箱と、その中の場所の名前）
   * @param {object} g 今のスレッド
   * @param {boolean} write
   * @param {{ line: number, column?: number }} loc
   * @param {string} name 画面に出す場所の名前
   */
  access(g, holder, key, write, loc, name) {
    if (!this.on || !holder || typeof holder !== 'object') return;
    let m = this.#shadow.get(holder);
    if (!m) this.#shadow.set(holder, m = new Map());
    let sh = m.get(key);
    if (!sh) m.set(key, sh = { w: null, r: new Map(), reported: false });
    const c = this.#vc(g);
    const now = { g: g.id, c: c.get(g.id), loc, write };
    const hb = (a) => a.g === g.id || a.c <= (c.get(a.g) ?? 0);
    if (!sh.reported) {
      let prev = sh.w && !hb(sh.w) ? sh.w : null;
      if (!prev && write) for (const a of sh.r.values()) if (!hb(a)) { prev = a; break; }
      if (prev) {
        sh.reported = true;
        this.report({
          name, write, line: loc?.line ?? 0, loc: loc ?? null, flow: g.id,
          prev: { write: prev.write, line: prev.loc?.line ?? 0, loc: prev.loc ?? null, flow: prev.g },
        });
      }
    }
    if (write) { sh.w = now; sh.r.clear(); } else sh.r.set(g.id, now);
  }
}
