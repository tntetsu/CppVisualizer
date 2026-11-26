/**
 * register-c.js — JSVisualizer のフロントエンドに C の言語プロファイルを登録する
 *
 * app-c.js より先に評価されるよう、入口で最初に import する。
 * virtual:c-samples はビルド（scripts/build.mjs）が samples/c/*.c から作る。
 */
import { setLanguage } from 'js-visualizer/src/lang/index.js';
import { createCProfile } from './lang/c.js';
import { SAMPLES, SAMPLE_GROUPS, DEFAULT_SAMPLE } from 'virtual:c-samples';

setLanguage(createCProfile(SAMPLES, { groups: SAMPLE_GROUPS, defaultSample: DEFAULT_SAMPLE }));
