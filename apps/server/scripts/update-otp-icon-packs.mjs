// 更新验证码器图标包钉住的版本（docs/16-deployment.md）。每次发布前跑一次，有变化就和代码一起提交。
// 查两个上游的版本，发布不满 1 天的不用（依赖升级的规矩），下载下来算出大小和 SHA-256，重写 src/otp-icon-packs.ts 里的列表。
// 钉住的哈希是这里第一次下载时算的，所以先把住两处：地址只能是两个上游自己的（元数据被改了也指不到别处），
// 下载的内容要和上游另外给出的摘要对上（npm 的 dist.integrity、GitHub 附件的 digest）。
//
// 用法：node apps/server/scripts/update-otp-icon-packs.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const TARGET = resolve(import.meta.dirname, '../src/otp-icon-packs.ts');
const MIN_AGE_MS = 24 * 60 * 60 * 1000;
const oldEnough = (time) => Date.now() - Date.parse(time) >= MIN_AGE_MS;

/** 地址必须是 https、这个主机、这个路径，否则停下 */
function expectUrl(url, host, pathname) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.host !== host || parsed.pathname !== pathname || parsed.search) {
        throw new Error(`地址不对：${url}，应当是 https://${host}${pathname}`);
    }
    return url;
}

/** 按语义化版本从新到旧排（只有 x.y.z 的正式版） */
const bySemverDesc = (a, b) => {
    const [x, y] = [a, b].map((version) => version.split('.').map(Number));
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
};

async function getJson(url) {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`${url}：HTTP ${res.status}`);
    return res.json();
}

/** Simple Icons：npm 上满 1 天的最高正式版（按版本号，旧大版本后来发的补丁不算） */
async function simpleIcons() {
    const meta = await getJson('https://registry.npmjs.org/simple-icons');
    const versions = Object.keys(meta.versions)
        .filter((version) => /^\d+\.\d+\.\d+$/.test(version) && oldEnough(meta.time[version]))
        .sort(bySemverDesc);
    if (versions.length === 0) throw new Error('simple-icons：没有满 1 天的正式版');
    const version = versions[0];
    const dist = meta.versions[version].dist;
    return {
        id: 'simple-icons',
        name: 'Simple Icons',
        version,
        format: 'simple-icons',
        url: expectUrl(dist.tarball, 'registry.npmjs.org', `/simple-icons/-/simple-icons-${version}.tgz`),
        verify: (bytes) => {
            const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
            if (integrity !== dist.integrity)
                throw new Error(`simple-icons ${version}：和 npm 的 dist.integrity 对不上`);
        },
    };
}

/** aegis-icons：GitHub 上满 1 天的最新发布里的 aegis-icons.zip */
async function aegisIcons() {
    const releases = await getJson('https://api.github.com/repos/aegis-icons/aegis-icons/releases?per_page=20');
    for (const release of releases) {
        if (release.draft || release.prerelease || !oldEnough(release.published_at)) continue;
        const asset = release.assets.find((candidate) => candidate.name === 'aegis-icons.zip');
        if (!asset) continue;
        const tag = release.tag_name;
        return {
            id: 'aegis-icons',
            name: 'aegis-icons',
            version: tag,
            format: 'aegis',
            url: expectUrl(
                asset.browser_download_url,
                'github.com',
                `/aegis-icons/aegis-icons/releases/download/${encodeURIComponent(tag)}/aegis-icons.zip`,
            ),
            verify: (bytes) => {
                // GitHub 给附件算的摘要（2025 年起有；更早上传的附件没有，那时只能提示一句）
                if (!asset.digest) {
                    console.warn(`aegis-icons ${tag}：GitHub 没有给出附件的摘要，没法核对，提交前人工看一眼`);
                    return;
                }
                const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
                if (digest !== asset.digest) throw new Error(`aegis-icons ${tag}：和 GitHub 附件的 digest 对不上`);
            },
        };
    }
    throw new Error('aegis-icons：没有满 1 天、带 aegis-icons.zip 的发布');
}

async function measure({ verify, ...pack }) {
    const res = await fetch(pack.url);
    if (!res.ok) throw new Error(`${pack.url}：HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    verify(bytes);
    return { ...pack, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

const quote = (value) => `'${String(value).replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

// 顺序就是匹配的先后：aegis-icons 在前
const packs = [];
for (const find of [aegisIcons, simpleIcons]) packs.push(await measure(await find()));

const entries = packs
    .map(
        (pack) =>
            '    {\n' +
            ['id', 'name', 'version', 'format', 'url'].map((key) => `        ${key}: ${quote(pack[key])},\n`).join('') +
            `        size: ${pack.size},\n` +
            `        sha256: ${quote(pack.sha256)},\n` +
            '    },\n',
    )
    .join('');

const START = 'export const OTP_ICON_PACKS: readonly OtpIconPack[] = [\n';
const source = readFileSync(TARGET, 'utf8');
const begin = source.indexOf(START);
const end = source.indexOf('];\n', begin);
if (begin < 0 || end < 0) throw new Error(`${TARGET} 里找不到 OTP_ICON_PACKS 的列表`);
const next = source.slice(0, begin + START.length) + entries + source.slice(end);

if (next === source) {
    console.log('图标包没有新版本');
} else {
    writeFileSync(TARGET, next);
    for (const pack of packs) console.log(`${pack.id} ${pack.version}：${pack.size} 字节，${pack.sha256}`);
}
