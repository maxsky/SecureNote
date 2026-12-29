// 把每个客户端代码块由哪些包的代码组成写到一个文件里。
//
// 端到端测试用它判断「桌面加载的脚本里有没有 Vant、移动加载的脚本里有没有 Naive UI」：
// 数据来自打包器本身，不靠在产物里搜字符串来猜（docs/14-web-client.md 第 3.3 节）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Plugin } from 'vite';

export interface ChunkReportEntry {
    /** 这个代码块里各个包的代码量（字节，压缩前）。应用自己的代码记在 "(app)" 下 */
    packages: Record<string, number>;
}

/** 键是产物的文件名（相对于客户端输出目录，例如 "_nuxt/abc123.js"）。 */
export type ChunkReport = Record<string, ChunkReportEntry>;

const PACKAGE_PATTERN = /node_modules\/((?:@[^/]+\/)?[^/]+)/g;

function packageOf(moduleId: string): string {
    const normalized = moduleId.replaceAll('\\', '/').replaceAll('\0', '');
    // 取最后一段 node_modules，嵌套安装的包按它自己的名字算
    const matches = [...normalized.matchAll(PACKAGE_PATTERN)];
    return matches.at(-1)?.[1] ?? '(app)';
}

export function chunkReport(outputFile: string): Plugin {
    return {
        name: 'securenote:chunk-report',
        apply: 'build',
        generateBundle(_options, bundle) {
            // Nuxt 会为客户端和服务端各构建一次，这里只关心浏览器实际加载的那一份
            if (this.environment && this.environment.name !== 'client') return;
            const report: ChunkReport = {};
            for (const [fileName, output] of Object.entries(bundle)) {
                if (output.type !== 'chunk') continue;
                const packages: Record<string, number> = {};
                for (const [moduleId, info] of Object.entries(output.modules)) {
                    if (!info.renderedLength) continue;
                    const name = packageOf(moduleId);
                    packages[name] = (packages[name] ?? 0) + info.renderedLength;
                }
                report[fileName] = { packages };
            }
            mkdirSync(dirname(outputFile), { recursive: true });
            writeFileSync(outputFile, `${JSON.stringify(report, null, 2)}\n`);
        },
    };
}
