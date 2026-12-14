/**
 * lang/cpp.js — C++ の言語プロファイル（ADR-009）
 *
 * 値の見せ方・ノードの分類・ビューの設定は C と同じ（createCProfile）。違うのは、エンジンを C++ として動かすこと
 * （lang: 'cpp'）、どこも指さないポインタの書き方（nullptr）、入力欄の説明（cin）、色分けのキーワード。
 */
import { CDebugger } from '../engine/c-debugger.js';
import { getLang } from 'js-visualizer/src/i18n.js';
import { createCProfile, makeValueModel } from './c.js';

/** 画面から使うデバッガー：C++ として動かし、解放し忘れ・注意を画面の言語で知らせる */
class CppVisualizerDebugger extends CDebugger {
  constructor(source, options = {}) {
    super(source, { ...options, noticeLang: getLang(), lang: 'cpp' });
  }
}

const CPP_KEYWORDS = 'int|char|short|long|unsigned|signed|float|double|void|bool|auto|const|static|extern|struct|class|union|enum|typedef|'
  + 'sizeof|return|if|else|while|do|for|switch|case|default|break|continue|goto|new|delete|nullptr|true|false|NULL|using|namespace|'
  + 'public|private|protected|this|template|typename|try|catch|throw|virtual|operator|friend|inline';

/**
 * @param {Object<string, {label: string, code: string}>} samples
 * @param {{ groups?: {label: string, keys: string[]}[], defaultSample?: string }} [opts]
 */
export function createCppProfile(samples, opts = {}) {
  const c = createCProfile(samples, opts);
  return {
    ...c,
    id: 'cpp',
    name: 'C++',
    Debugger: CppVisualizerDebugger,
    valueModel: makeValueModel('nullptr'),   // どこも指さないポインタは nullptr と書く
    inputText: {
      ja: { label: '入力（cin で読みます。空白や改行で区切ります）', placeholder: '例：\n3\n10 20 30' },
      en: { label: 'Input (read with cin; separate values with spaces or new lines)', placeholder: 'e.g.\n3\n10 20 30' },
    },
    // スレッド（ADR-048）：作る所の言葉は std::thread（C 版は pthread_create）
    messages: {
      ja: { ...c.messages.ja, 'memoryview-flow-not-started': '{line} 行目で std::thread を作り、まだ動いていない' },
      en: { ...c.messages.en, 'memoryview-flow-not-started': 'std::thread created at line {line}, not running yet' },
    },
    syntaxTokens: c.syntaxTokens.map(t => (t.cls === 'tok-keyword' && !t.re.source.startsWith('(#')
      ? { cls: 'tok-keyword', re: new RegExp(`\\b(${CPP_KEYWORDS})\\b`, 'g') } : t)),
  };
}
