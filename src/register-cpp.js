/**
 * register-cpp.js — JSVisualizer のフロントエンドに C++ の言語プロファイルを登録する（ADR-009）
 *
 * app-cpp.js より先に評価されるよう、入口で最初に import する。
 * virtual:c-samples はビルド（scripts/build.mjs）が、サイトのサンプル（samples/cpp/*.cpp）から作る。
 */
import { setLanguage } from 'js-visualizer/src/lang/index.js';
import { createCppProfile } from './lang/cpp.js';
import { SAMPLES, SAMPLE_GROUPS, DEFAULT_SAMPLE } from 'virtual:c-samples';

setLanguage(createCppProfile(SAMPLES, { groups: SAMPLE_GROUPS, defaultSample: DEFAULT_SAMPLE }));
