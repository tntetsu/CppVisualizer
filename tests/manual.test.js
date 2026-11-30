/**
 * manual.test.js — マニュアル（manual/c/・manual/cpp/ の manual.html・manual.en.html）の形のテスト
 *
 * - 本文が参照する画像が、すべてあること（撮り直しの漏れ・名前の書き違い）
 * - 撮った画像が、どちらの言語の本文からも参照されていること（使わない画像を残さない）
 * - ページの中のリンク（#…）の行き先があること
 * - 日本語版と英語版で、節（id）と画像の並びが同じこと（片方だけ直した、を見つける）
 * - サンプルの数の記述が、そのサイトの samples.json と合っていること
 * - C++ 版から C 版へのリンク（c/・c/manual.html）の行き先が、ビルドしたサイトにあること
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { SITES, readSamples } from '../scripts/build.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const PAGES = { ja: 'manual.html', en: 'manual.en.html' };

const images = (html) => [...html.matchAll(/<img src="([^"]+)"/g)].map(m => m[1]);
const ids = (html) => [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);

for (const site of SITES.filter(s => s.manual)) {
  const DIR = join(ROOT, site.manual);
  const read = (lang) => readFileSync(join(DIR, PAGES[lang]), 'utf8');

  for (const lang of ['ja', 'en']) {
    test(`マニュアル（${site.id}・${lang}）：画像がすべてあり、自分の言語の画像を使う`, () => {
      const srcs = images(read(lang));
      assert.ok(srcs.length > 0);
      for (const src of srcs) {
        assert.match(src, new RegExp(`^manual/${lang}/[\\w-]+\\.png$`), src);
        assert.ok(existsSync(join(DIR, src.replace(/^manual\//, ''))), `${src} がありません`);
      }
    });

    test(`マニュアル（${site.id}・${lang}）：ページの中のリンクの行き先がある`, () => {
      const html = read(lang);
      const have = new Set(ids(html));
      for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(have.has(id), `#${id} がありません`);
    });

    test(`マニュアル（${site.id}・${lang}）：撮った画像はすべて本文から使われている`, () => {
      const used = new Set(images(read(lang)).map(s => s.split('/').pop()));
      for (const f of readdirSync(join(DIR, lang))) assert.ok(used.has(f), `${lang}/${f} は使われていません`);
    });

    test(`マニュアル（${site.id}・${lang}）：サイトの中の別のページへのリンクの行き先がある`, () => {
      // マニュアルはサイトの出力先（site.out）に置かれる。行き先は、どれかのサイトの出力先の直下の、ビルドが作るページ
      for (const [, href] of read(lang).matchAll(/href="((?!https?:|#)[^"]+)"/g)) {
        const target = resolve(site.out, href.endsWith('/') ? `${href}index.html` : href);
        const where = SITES.find(s => dirname(target) === s.out);
        assert.ok(where, `${href} の行き先のサイトがありません`);
        const file = basename(target);
        assert.ok(file === 'index.html' || (where.manual && Object.values(PAGES).includes(file)), `${href} はビルドが作るページではありません`);
      }
    });
  }

  test(`マニュアル（${site.id}）：日本語版と英語版で、節と画像の並びが同じ`, () => {
    const ja = read('ja'), en = read('en');
    assert.deepEqual(ids(en), ids(ja));
    assert.deepEqual(images(en).map(s => s.split('/').pop()), images(ja).map(s => s.split('/').pop()));
  });

  // 片方の版だけ直し忘れる（HAR-019）：表の行ごとに、書いたコード（<code>…</code>）の並びが同じ
  test(`マニュアル（${site.id}）：日本語版と英語版で、使える範囲の表の各行に書いたコードが同じ`, () => {
    const rows = (html) => {
      const i = html.indexOf('<section id="code">'), j = html.indexOf('</section>', i);
      return [...html.slice(i, j).matchAll(/<tr><td>(?:(?!<\/tr>)[\s\S])*?<\/tr>/g)].map(m => [...m[0].matchAll(/<code>(.*?)<\/code>/g)].map(c => c[1]).join(' '));
    };
    assert.deepEqual(rows(read('en')), rows(read('ja')));
  });

  test(`マニュアル（${site.id}）：サンプルの数が samples.json と合っている`, () => {
    const n = readSamples(site).samples.length;
    assert.match(read('ja'), new RegExp(`${n}種類のサンプルコード`));
    assert.match(read('en'), new RegExp(`one of ${n} sample programs`));
  });
}

test('マニュアル：C 版と C++ 版の両方にある', () => {
  assert.deepEqual(SITES.filter(s => s.manual).map(s => s.id).sort(), ['c', 'cpp']);
});
