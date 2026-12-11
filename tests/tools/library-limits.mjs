/**
 * library-limits.mjs — Known Limitations の数え上げ（ADR-028 決定 10）。本物の gcc・g++・gdb から標準ライブラリの名前を取り出し、
 * エンジンが「使える」「まだ対応していません と言う」「宣言されていない と言う（エンジンの抜け）」のどれかに振り分ける
 *
 *   node tests/tools/library-limits.mjs extract    # gcc・g++・gdb から名前を取り出し、振り分けて tests/library-limits.json に書く（手元だけ）
 *   node tests/tools/library-limits.mjs classify   # 名前はそのままで、今のエンジンで振り分け直す（gcc は要らない）
 *
 * - C：C17 の標準ヘッダー 29 個を 1 つずつ gcc -std=c17 -aux-info で読み、宣言された関数の名前を取り出す（空のファイルにもある名前と、
 *   _ で始まる名前は除く。2 つのヘッダーにある名前は、先に読んだほうに入れる）
 * - C++：std::string・std::vector<int>・std::map<int, int> のメンバー関数を、g++ -g で作ったプログラムの gdb の ptype で取り出す
 *   （DWARF に出ないテンプレートのメンバー emplace_back などは、手で足す）。<algorithm> などの関数と、教材で使うヘッダーは
 *   手で写した一覧を g++ でコンパイルできることで確かめる
 * - 振り分けは、エンジンに小さなプログラム（NAME();・v.NAME();・#include <h>）を渡して、返る文面で決める（エンジンの内部の表を読まない）
 *
 * tests/library.test.js が、振り分けが tests/library-limits.json と同じこと（エンジンが変わったら classify で書き直す）と、
 * 「宣言されていない」と言う名前が docs/library.md の Known Limitations に載っていることを確かめる。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as C from '../../src/lib/c-interpreter.js';
import * as Cpp from '../../src/lib/cpp-interpreter.js';

const ROOT = resolve(new URL('../..', import.meta.url).pathname);
export const LIMITS_FILE = join(ROOT, 'tests/library-limits.json');

/** C17 の標準ヘッダー（29 個） */
export const C17_HEADERS = ['assert.h', 'complex.h', 'ctype.h', 'errno.h', 'fenv.h', 'float.h', 'inttypes.h', 'iso646.h', 'limits.h', 'locale.h',
  'math.h', 'setjmp.h', 'signal.h', 'stdalign.h', 'stdarg.h', 'stdatomic.h', 'stdbool.h', 'stddef.h', 'stdint.h', 'stdio.h', 'stdlib.h',
  'stdnoreturn.h', 'string.h', 'tgmath.h', 'threads.h', 'time.h', 'uchar.h', 'wchar.h', 'wctype.h'];

/** 教材で使う C++ のヘッダー（手で写した一覧。g++ でコンパイルできることを確かめる） */
export const CPP_HEADERS = ['iostream', 'string', 'vector', 'map', 'algorithm', 'utility', 'stdexcept', 'exception', 'set', 'queue', 'stack',
  'unordered_map', 'unordered_set', 'deque', 'list', 'array', 'tuple', 'functional', 'memory', 'sstream', 'fstream', 'iomanip', 'numeric',
  'cmath', 'cstdio', 'cstdlib', 'cstring', 'climits', 'cstdint', 'cctype', 'ctime', 'random', 'chrono', 'thread', 'limits', 'cassert', 'bitset'];

/** <algorithm>・<numeric>・<utility>・<string> の関数で、教材で使うもの（手で写した一覧。g++ でコンパイルできることを確かめる） */
export const CPP_FUNCTIONS = {
  algorithm: ['sort', 'stable_sort', 'reverse', 'max', 'min', 'swap', 'find', 'count', 'max_element', 'min_element', 'binary_search',
    'lower_bound', 'upper_bound', 'fill', 'copy', 'unique', 'next_permutation', 'count_if', 'find_if', 'all_of', 'any_of', 'for_each', 'transform', 'remove'],
  numeric: ['accumulate', 'iota', 'gcd', 'lcm'],
  string: ['to_string', 'stoi', 'stod', 'stol', 'stoll', 'getline'],
  utility: ['make_pair', 'move'],
};

/** gdb の ptype に出ないテンプレートのメンバー（手で足す） */
const TEMPLATE_MEMBERS = { vector: ['emplace_back', 'emplace'], map: ['emplace', 'try_emplace', 'insert_or_assign'], string: [] };

const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });

/** gcc -aux-info で、ヘッダーを読んだときに宣言される関数の名前 */
function cNames(dir, header) {
  const src = join(dir, 'h.c');
  writeFileSync(src, header ? `#include <${header}>\n` : '\n');
  const aux = join(dir, 'h.aux');
  sh('gcc', ['-std=c17', '-aux-info', aux, '-c', src, '-o', join(dir, 'h.o')]);
  const names = new Set();
  for (const l of readFileSync(aux, 'utf8').split('\n')) {
    const m = l.match(/^\/\* \S+ \*\/ .*?\b([A-Za-z_]\w*) \(/);
    if (m && !m[1].startsWith('_')) names.add(m[1]);
  }
  return names;
}

/** gdb の ptype で、クラスのメンバー関数の名前（_ で始まるもの・演算子・コンストラクター・デストラクターを除く） */
function cppMembers(binary, type, ctor) {
  const out = sh('gdb', ['-batch', '-nx', '-ex', `ptype ${type}`, binary]);
  const names = new Set();
  for (const l of out.split('\n')) {
    if (!l.includes('(') || /^\s*(typedef|private|protected)/.test(l)) continue;
    for (const m of l.matchAll(/(?:^|[\s*&])(~?[A-Za-z_]\w*)\(/g)) {
      const n = m[1];
      if (!n.startsWith('_') && !n.startsWith('~') && n !== ctor && n !== 'operator') names.add(n);
    }
  }
  return [...names].sort();
}

/** 本物から名前を取り出す（gcc・g++・gdb が要る） */
export function extract() {
  const dir = mkdtempSync(join(tmpdir(), 'cppi-limits-'));
  try {
    const base = cNames(dir, null);
    const seen = new Set(base);
    const cFunctions = {};
    for (const h of C17_HEADERS) {
      const names = [...cNames(dir, h)].filter(n => !seen.has(n)).sort();
      names.forEach(n => seen.add(n));
      cFunctions[h] = names;
    }
    const prog = join(dir, 'p.cpp');
    writeFileSync(prog, '#include <string>\n#include <vector>\n#include <map>\nint main() { std::string s; std::vector<int> v; std::map<int, int> m;\n'
      + '  return (int)s.size() + (int)v.size() + (int)m.size(); }\n');
    sh('g++', ['-g', '-O0', prog, '-o', join(dir, 'p')]);
    const members = {
      string: cppMembers(join(dir, 'p'), 'std::__cxx11::basic_string<char, std::char_traits<char>, std::allocator<char> >', 'basic_string'),
      vector: cppMembers(join(dir, 'p'), 'std::vector<int, std::allocator<int> >', 'vector'),
      map: cppMembers(join(dir, 'p'), 'std::map<int, int, std::less<int>, std::allocator<std::pair<int const, int> > >', 'map'),
    };
    for (const [k, extra] of Object.entries(TEMPLATE_MEMBERS)) members[k] = [...new Set([...members[k], ...extra])].sort();
    // 手で写した一覧が本物にあることを確かめる（ヘッダーごとにコンパイル・関数は名前を参照するだけ）
    for (const h of CPP_HEADERS) {
      writeFileSync(prog, `#include <${h}>\nint main() { return 0; }\n`);
      sh('g++', ['-std=gnu++17', '-fsyntax-only', prog]);
    }
    for (const [h, fns] of Object.entries(CPP_FUNCTIONS)) {
      // 関数テンプレートの名前を参照できるかは引数の形で変わるので、using で名前があることだけを確かめる
      writeFileSync(prog, `#include <${h}>\n${fns.map(f => `using std::${f};`).join('\n')}\nint main() { return 0; }\n`);
      sh('g++', ['-std=gnu++17', '-fsyntax-only', prog]);
    }
    return {
      gcc: sh('gcc', ['-dumpfullversion']).trim(),
      c: { headers: C17_HEADERS, functions: cFunctions },
      cpp: { headers: CPP_HEADERS, members, functions: CPP_FUNCTIONS },
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** エンジンの答えの文面から振り分ける */
function kindOf(r) {
  if (r.status === 'ok' || r.status === 'runtime-error' || r.status === 'step-limit') return 'supported';
  if (r.status === 'internal-error') return 'internal-error';
  const m = r.error.message;
  if (r.error.type === 'Unsupported' || /not supported/.test(m)) return 'unsupported';
  if (/undeclared|implicit declaration|was not declared|has no member|is not a member/.test(m)) return 'undeclared';
  return 'supported';   // 引数の数・型の誤り（関数はある）
}

/**
 * 今のエンジンで振り分ける（gcc は要らない）
 * @param {object} names extract() の結果
 */
export function classify(names) {
  const out = { c: { headers: {}, functions: {} }, cpp: { headers: {}, members: {}, functions: {} } };
  for (const h of names.c.headers) {
    const r = C.run(`#include <${h}>\nint main(void) { return 0; }\n`);
    const headerOk = r.status === 'ok';
    out.c.headers[h] = headerOk ? 'supported' : kindOf(r);
    if (!headerOk) continue;   // ヘッダーごと扱えないなら、関数は数えない（ヘッダーの行に入る）
    const groups = { supported: [], unsupported: [], undeclared: [], 'internal-error': [] };
    for (const f of names.c.functions[h]) {
      groups[kindOf(C.run(`#include <${h}>\nint main(void) {\n    ${f}();\n    return 0;\n}\n`))].push(f);
    }
    out.c.functions[h] = groups;
  }
  for (const h of names.cpp.headers) out.cpp.headers[h] = kindOf(Cpp.run(`#include <${h}>\nint main() { return 0; }\n`));
  const decl = { string: 'string x;', vector: 'vector<int> x;', map: 'map<int, int> x;' };
  for (const [cls, ms] of Object.entries(names.cpp.members)) {
    const groups = { supported: [], unsupported: [], undeclared: [], 'internal-error': [] };
    for (const m of ms) {
      groups[kindOf(Cpp.run(`#include <string>\n#include <vector>\n#include <map>\nusing namespace std;\nint main() {\n    ${decl[cls]}\n    x.${m}();\n    return 0;\n}\n`))].push(m);
    }
    out.cpp.members[cls] = groups;
  }
  for (const [h, fns] of Object.entries(names.cpp.functions)) {
    const groups = { supported: [], unsupported: [], undeclared: [], 'internal-error': [] };
    for (const f of fns) {
      groups[kindOf(Cpp.run(`#include <${h}>\n#include <vector>\nusing namespace std;\nint main() {\n    ${f}();\n    return 0;\n}\n`))].push(f);
    }
    out.cpp.functions[h] = groups;
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const cmd = process.argv[2];
  if (cmd === 'extract') {
    const names = extract();
    writeFileSync(LIMITS_FILE, JSON.stringify({ names, classified: classify(names) }, null, 1) + '\n');
  } else if (cmd === 'classify') {
    const { names } = JSON.parse(readFileSync(LIMITS_FILE, 'utf8'));
    writeFileSync(LIMITS_FILE, JSON.stringify({ names, classified: classify(names) }, null, 1) + '\n');
  } else {
    console.error('使い方：node tests/tools/library-limits.mjs extract | classify');
    process.exit(2);
  }
  const { classified } = JSON.parse(readFileSync(LIMITS_FILE, 'utf8'));
  const count = (o) => Object.values(o).reduce((a, g) => { for (const [k, v] of Object.entries(g)) a[k] = (a[k] ?? 0) + v.length; return a; }, {});
  console.log('C のヘッダー：', Object.entries(classified.c.headers).filter(([, v]) => v !== 'supported').map(([k, v]) => `${k}=${v}`).join(' '));
  console.log('C の関数：', JSON.stringify(count(classified.c.functions)));
  console.log('C++ のヘッダー：', Object.entries(classified.cpp.headers).filter(([, v]) => v !== 'supported').map(([k]) => k).join(' '));
  console.log('C++ のメンバー：', JSON.stringify(count(classified.cpp.members)), ' 関数：', JSON.stringify(count(classified.cpp.functions)));
}
