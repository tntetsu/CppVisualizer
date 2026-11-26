/**
 * app-c.js — CVisualizer（C 版）の入口
 *
 * JSVisualizer のフロントエンド（js-visualizer/src/app.js）を、C の言語プロファイルで起動する。
 * ESM は import を順に評価するので、register-c.js（setLanguage）が app.js より先に動く。
 */
import './register-c.js';
import 'js-visualizer/src/app.js';
