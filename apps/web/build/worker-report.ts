// 把每个 Web Worker 的产物文件名和它的源文件对上，写到一个文件里。
//
// 产物的文件名只有 hash（见 nuxt.config.ts），看不出哪个是口令派生的 Worker、哪个是 Markdown 预览的。
// 端到端测试要分辨它们（例如「用 Passkey 解锁时没有起口令派生的 Worker」），就查这份清单。
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import type { Plugin } from 'vite';

/** 键是产物的文件名（例如 "_nuxt/abc123.js"），值是源文件名去掉扩展名（例如 "kdf.worker"、"preview-worker"）。 */
export type WorkerReport = Record<string, string>;

/** 放进主构建：开始时清掉上一次的清单。 */
export function workerReportReset(outputFile: string): Plugin {
    return {
        name: 'securenote:worker-report-reset',
        apply: 'build',
        buildStart() {
            if (this.environment && this.environment.name !== 'client') return;
            rmSync(outputFile, { force: true });
        },
    };
}

/** 放进 Worker 的构建：每个 Worker 构建完把自己的那一条加进清单。 */
export function workerReport(outputFile: string): Plugin {
    return {
        name: 'securenote:worker-report',
        apply: 'build',
        generateBundle(_options, bundle) {
            const report: WorkerReport = existsSync(outputFile)
                ? (JSON.parse(readFileSync(outputFile, 'utf8')) as WorkerReport)
                : {};
            for (const [fileName, output] of Object.entries(bundle)) {
                if (output.type !== 'chunk' || !output.isEntry || !output.facadeModuleId) continue;
                report[fileName] = basename(output.facadeModuleId.split('?')[0]!).replace(/\.[cm]?[jt]s$/, '');
            }
            mkdirSync(dirname(outputFile), { recursive: true });
            writeFileSync(outputFile, `${JSON.stringify(report, null, 2)}\n`);
        },
    };
}
