/**
 * unreleased.mjs — インタープリター単体（ADR-028）の、Release に出していない変更の知らせ（npm run doctor が使う。
 * PyVisualizer の library-plan.md 7.1 節の 3）
 */
/**
 * 前の Release（タグ cpp-interpreter-v*）の後に、配布物の中身が変わったかの知らせ
 * @param {(args: string[]) => string|null} gitRun git を呼ぶ（引数を受け取り、出力か、失敗なら null を返す。テストで差し替える）
 */
export function unreleasedNote(gitRun) {
  const tags = (gitRun(['tag', '-l', 'cpp-interpreter-v*', '--sort=-v:refname']) ?? '').split('\n').filter(Boolean);
  if (!tags.length) return 'まだ Release を出していない（node scripts/build-lib.mjs --release。docs/library.md）';
  const last = tags[0];
  const changed = (gitRun(['diff', '--name-only', last, 'HEAD', '--', 'src/engine', 'src/lib']) ?? '').split('\n').filter(Boolean);
  const coreAt = (ref) => gitRun(['show', `${ref}:.github/workflows/ci.yml`])?.match(/INTERP_CORE_REF:\s*(\S+)/)?.[1];
  const coreChanged = coreAt(last) !== coreAt('HEAD');
  if (!changed.length && !coreChanged) return `前の Release ${last} の後、配布物の中身は変わっていない`;
  return `前の Release ${last} の後に、Release に出していない変更がある（${[...(changed.length ? [`${changed.length} 個のファイル`] : []), ...(coreChanged ? ['共通コアのタグ'] : [])].join('・')}）。`
    + '出すなら node scripts/compare-lib-release.mjs で違いを見て、版を上げる（docs/library.md）';
}
