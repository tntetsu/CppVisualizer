/**
 * serve-free.mjs — esbuild の配信のサーバーを、空いているポートで立てる（台帳 XR-010。HAR-023）
 *
 * 道具はポートを決め打ちにしていたので、ほかのリポジトリのセッション（同じ道具を写した JavaVisualizer など）が
 * 同じポートを使っていると「address already in use」で止まった。ふさがっていたら次のポートを試す。
 * 呼んだ側は、返ってきた port でページを開く（決めたポートを使わない）。
 *
 *   const { ctx, port } = await serveFree({ servedir, host: '127.0.0.1', port: 8129 });
 *   … await ctx.dispose();   // 抜ける前に必ず止める（HAR-017）
 */
import * as esbuild from 'esbuild';

export async function serveFree(options, { tries = 50 } = {}) {
  for (let i = 0; i < tries; i++) {
    const ctx = await esbuild.context({});
    try {
      const r = await ctx.serve({ ...options, port: options.port + i });
      if (i > 0) console.error(`（ポート ${options.port} がふさがっていたので、${r.port} を使います）`);
      return { ctx, ...r };
    } catch (e) {
      await ctx.dispose();
      if (!/address already in use/.test(e.message) || i === tries - 1) throw e;
    }
  }
}
