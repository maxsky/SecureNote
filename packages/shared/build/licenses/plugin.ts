// 构建时收集第三方许可声明的 Vite 插件（collect.ts 做实际的收集）。只看打包器实际打进产物的模块：
// 主构建的各个代码块、Web Worker 的构建（Worker 是单独打包的，主构建看不到它里面的模块），以及资源文件的来源。
//
// 用法：
//   const licenses = createLicenseCollector();
//   plugins: [licenses.asset('licenses.json')]   // 写成固定名字的文件（编辑页离线包，App 读）
//   plugins: [licenses.module()]                  // 虚拟模块，页面按需 import（网页、官网，文件名只有 hash）
//   worker: { plugins: () => [licenses.worker()] }
import { existsSync } from 'node:fs';
import { dirname, join, parse, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { collectLicenses, type LicenseEntry, type PackageLicense } from './collect';

/**
 * 页面里 import 的名字：`const { default: entries, packages } = await import('virtual:sn-third-party-licenses')`。
 * 默认导出是 LicenseEntry[]（同一组里全文相同的几个包合成一项，和编辑页离线包的 licenses.json 一样），
 * packages 是每个包的名字、版本、许可证（PackageLicense[]，按包名排序）。只用其中一个时，另一个由打包器摇掉
 */
export const LICENSES_MODULE = 'virtual:sn-third-party-licenses';
const RESOLVED_MODULE = `\0${LICENSES_MODULE}`;
/** 虚拟模块里先放这两个占位，渲染代码块时换成真正的列表（那时才知道哪些模块打进了产物） */
const MARKER_PREFIX = '__SN_THIRD_PARTY_';
const MARKERS = { entries: `${MARKER_PREFIX}LICENSES__`, packages: `${MARKER_PREFIX}PACKAGES__` } as const;
const markerLiteral = (marker: string) => new RegExp(`(["'\`])${marker}\\1`);

/** 样式文件抽成单独的 css，在代码块里的渲染长度是 0，也要算 */
const STYLE = /\.(?:css|scss|sass|less)(?:\?|$)/;

type Modules = Record<string, { renderedLength: number }>;

function bundledIds(modules: Modules): string[] {
    return Object.entries(modules)
        .filter(([id, info]) => info.renderedLength > 0 || STYLE.test(id))
        .map(([id]) => id);
}

/** 从 root 往上找 node_modules/<名字> */
function findPackageDir(root: string, name: string): string {
    for (let dir = root; ; dir = dirname(dir)) {
        const candidate = join(dir, 'node_modules', name);
        if (existsSync(join(candidate, 'package.json'))) return candidate;
        if (dir === parse(dir).root) throw new Error(`第三方许可声明：从 ${root} 往上找不到包 ${name}`);
    }
}

export interface LicenseCollectorOptions {
    /**
     * 不以模块形式进产物、但内容进了产物的包（例如 @nuxt/icon 把图标数据生成进代码，模块 id 不在 node_modules 里）。
     * 从 root 往上的 node_modules 里找
     */
    include?: { root: string; packages: readonly string[] };
}

export interface LicenseCollector {
    /** 放进 Worker 的构建（vite 的 worker.plugins）：记下 Worker 里打进去的模块 */
    worker(): Plugin;
    /** 主构建：把声明写成产物里一个固定名字的 JSON 文件 */
    asset(fileName: string): Plugin;
    /** 主构建：提供虚拟模块 virtual:sn-third-party-licenses，默认导出 LicenseEntry[]，具名导出 packages（PackageLicense[]） */
    module(): Plugin;
}

export function createLicenseCollector(options: LicenseCollectorOptions = {}): LicenseCollector {
    const workerModules = new Set<string>();
    const extraDirs = () =>
        (options.include?.packages ?? []).map((name) => findPackageDir(options.include!.root, name));
    const collect = (ids: Iterable<string>): { entries: LicenseEntry[]; packages: PackageLicense[] } => {
        const { entries, packages } = collectLicenses([...ids, ...workerModules], extraDirs());
        return { entries, packages: packages.map(({ name, version, license }) => ({ name, version, license })) };
    };
    // Nuxt 会为客户端和服务端各构建一次，只看浏览器加载的那一份
    const isClient = (environment: { name: string } | undefined) => !environment || environment.name === 'client';
    const reset: Pick<Plugin, 'buildStart'> = {
        buildStart() {
            // Worker 在主构建的转换阶段才打包，开始时清掉上一次的记录（开发服务器里会重复构建）
            if (isClient(this.environment)) workerModules.clear();
        },
    };

    return {
        worker: () => ({
            name: 'securenote:licenses-worker',
            apply: 'build',
            generateBundle(_options, bundle) {
                for (const output of Object.values(bundle)) {
                    if (output.type === 'chunk') for (const id of bundledIds(output.modules)) workerModules.add(id);
                }
            },
        }),

        asset: (fileName) => {
            let root = process.cwd();
            return {
                name: 'securenote:licenses-asset',
                apply: 'build',
                ...reset,
                configResolved(config) {
                    root = config.root;
                },
                generateBundle(_options, bundle) {
                    if (!isClient(this.environment)) return;
                    const ids: string[] = [];
                    for (const output of Object.values(bundle)) {
                        if (output.type === 'chunk') ids.push(...bundledIds(output.modules));
                        // 字体、图片等资源：来源文件在哪个包里（给的是相对于 root 的路径）
                        else ids.push(...output.originalFileNames.map((name) => resolve(root, name)));
                    }
                    // 收集不到（许可证不在白名单里、没有许可文本）时抛错，构建失败
                    const { entries } = collect(ids);
                    this.emitFile({ type: 'asset', fileName, source: `${JSON.stringify(entries, null, 1)}\n` });
                },
            };
        },

        module: () => {
            let serve = false;
            return {
                name: 'securenote:licenses-module',
                ...reset,
                configResolved(config) {
                    serve = config.command === 'serve';
                },
                resolveId(id) {
                    return id === LICENSES_MODULE ? RESOLVED_MODULE : null;
                },
                load(id) {
                    if (id !== RESOLVED_MODULE) return null;
                    // 开发服务器不打包，没有「打进产物的模块」可看：给空列表
                    if (serve || !isClient(this.environment)) return 'export default [];\nexport const packages = [];';
                    return `export default "${MARKERS.entries}";\nexport const packages = "${MARKERS.packages}";`;
                },
                renderChunk(code, chunk, _options, meta) {
                    if (serve || !isClient(this.environment) || !chunk.moduleIds.includes(RESOLVED_MODULE)) return null;
                    // 这时所有代码块都已渲染，文件名里的 hash 在这之后才算，换进去的内容也算在 hash 里
                    const ids = Object.values(meta.chunks).flatMap((item) => bundledIds(item.modules));
                    const lists = collect(ids);
                    // 没用到的那个导出已经被摇掉，只换还在的；一个都没换上、或者换完还剩占位，说明虚拟模块的写法变了
                    let replaced = 0;
                    let output = code;
                    for (const key of ['entries', 'packages'] as const) {
                        output = output.replace(markerLiteral(MARKERS[key]), () => {
                            replaced += 1;
                            return JSON.stringify(lists[key]);
                        });
                    }
                    if (replaced === 0 || output.includes(MARKER_PREFIX)) {
                        this.error('第三方许可声明：代码块里找不到占位（虚拟模块的写法可能变了）');
                    }
                    return { code: output, map: null };
                },
            };
        },
    };
}
