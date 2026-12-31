// 「同步上游版本」工作流（.github/workflows/sync-upstream.yml，docs/16-deployment.md 第 6.1 节）。node --test scripts/
//
// 从工作流文件里取出那段脚本原样运行，上游和部署者的仓库是临时目录里的裸仓库：git 的 insteadOf 把 https 地址指过去，不联网。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';

const ROOT = resolve(import.meta.dirname, '..');
const WORKFLOW = '.github/workflows/sync-upstream.yml';
const WORKFLOW_TEXT = readFileSync(join(ROOT, WORKFLOW), 'utf8');
/** 合并时最容易撞上的两个文件用仓库里真的那份：字段挪到容易冲突的位置时，这里的用例会失败 */
const PACKAGE_TEXT = readFileSync(join(ROOT, 'package.json'), 'utf8');
const WRANGLER_TEXT = readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8');

const DATABASE_ID = '00000000-1111-2222-3333-444444444444';
const NAME = 'my-notes';
/**
 * GitHub 对默认令牌的检查，按严格的那种来：逐个看新推的提交，改过 .github/workflows 的就拒绝。
 * 按钮建的仓库每次运行工作流时都装上
 */
const STRICT_HOOK = `#!/bin/sh
while read -r _ new _; do
    for commit in $(git rev-list "$new" --not --all); do
        if [ -n "$(git diff-tree --root -m -r --name-only --no-commit-id "$commit" -- .github/workflows)" ]; then
            echo "refusing to allow a GitHub App to create or update workflow without workflows permission"
            exit 1
        fi
    done
done
`;
const OWN_WORKFLOW = '.github/workflows/mine.yml';

const sandbox = mkdtempSync(join(tmpdir(), 'sn-sync-'));
after(() => rmSync(sandbox, { recursive: true, force: true }));

/** 取出工作流里唯一一段 `run: |` 的内容，去掉缩进 */
function workflowScript() {
    const lines = WORKFLOW_TEXT.split('\n');
    const starts = lines.flatMap((line, index) => (/^\s+run: \|$/.test(line) ? [index] : []));
    assert.equal(starts.length, 1, 'the workflow should have exactly one script');
    const indent = lines[starts[0]].search(/\S/) + 2;
    const body = [];
    for (const line of lines.slice(starts[0] + 1)) {
        if (line.trim() !== '' && line.search(/\S/) < indent) break;
        body.push(line.slice(indent));
    }
    return body.join('\n');
}

const SCRIPT = join(sandbox, 'sync.sh');
writeFileSync(SCRIPT, workflowScript());

/** 一套互不相干的上游和部署者的仓库 */
function world() {
    const dir = mkdtempSync(join(sandbox, 'case-'));
    const upstreamBare = join(dir, 'upstream.git');
    const originBare = join(dir, 'origin.git');
    const config = join(dir, 'gitconfig');
    writeFileSync(
        config,
        [
            '[user]\n\tname = Test\n\temail = test@example.com',
            '[init]\n\tdefaultBranch = master',
            '[commit]\n\tgpgSign = false',
            '[advice]\n\tdetachedHead = false',
            `[url "${upstreamBare}"]\n\tinsteadOf = https://github.com/maxsky/SecureNote.git`,
            '',
        ].join('\n'),
    );
    // 只带 PATH：不受本机的 git 配置（签名、钩子）和外层 git 命令的环境变量影响
    const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' };

    const git = (cwd, ...args) => {
        const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
        assert.equal(result.status, 0, `git ${args.join(' ')}\n${result.stderr}`);
        return result.stdout.trim();
    };
    const repo = (path) => ({
        path,
        env,
        git: (...args) => git(path, ...args),
        read: (file) => readFileSync(join(path, file), 'utf8'),
        /** 写入（null 是删除）并提交 */
        commit(message, files) {
            for (const [file, content] of Object.entries(files)) {
                const target = join(path, file);
                if (content === null) {
                    rmSync(target);
                } else {
                    mkdirSync(dirname(target), { recursive: true });
                    writeFileSync(target, content);
                }
            }
            git(path, 'add', '-A');
            git(path, 'commit', '-q', '--allow-empty', '-m', message);
            return git(path, 'rev-parse', 'HEAD');
        },
    });

    git(dir, 'init', '-q', '--bare', upstreamBare);
    git(dir, 'init', '-q', join(dir, 'upstream'));
    const upstream = repo(join(dir, 'upstream'));
    upstream.git('remote', 'add', 'origin', upstreamBare);
    upstream.commit('init', {
        'README.md': 'early draft\n',
        'package.json': PACKAGE_TEXT,
        'wrangler.jsonc': WRANGLER_TEXT,
    });
    upstream.commit('SecureNote 1.1.0', {
        'README.md': Array.from({ length: 12 }, (_, i) => `line ${i + 1}\n`).join(''),
        'apps/server/src/index.ts': 'export default 1;\n',
        'yarn.lock': 'lock 1\n',
        '.yarnrc.yml': 'nodeLinker: node-modules\n',
        '.github/workflows/server.yml': 'name: Server\non: push\n',
        [WORKFLOW]: WORKFLOW_TEXT,
        ...versionFiles('1.1.0'),
    });
    upstream.git('tag', '-a', '-m', '1.1.0', 'v1.1.0');

    const origin = {
        /** 远端分支上的某个文件；没有时是 null */
        read(file, ref) {
            const result = spawnSync('git', ['show', `${ref}:${file}`], { cwd: originBare, env, encoding: 'utf8' });
            return result.status === 0 ? result.stdout : null;
        },
        files: (ref) => git(originBare, 'ls-tree', '-r', '--name-only', ref).split('\n'),
        head: (ref) => git(originBare, 'rev-parse', ref),
        git: (...args) => git(originBare, ...args),
        has: (commit) => spawnSync('git', ['cat-file', '-e', commit], { cwd: originBare, env }).status === 0,
    };

    let strict = false;
    return {
        upstream,
        origin,
        publish: (branch = 'master') => upstream.git('push', '-q', '--tags', 'origin', ...new Set(['master', branch])),

        /** 上游发一个版本 */
        release(version, files = {}) {
            const commit = upstream.commit(`SecureNote ${version}`, { ...versionFiles(version), ...files });
            upstream.git('tag', '-a', '-m', version, `v${version}`);
            upstream.git('push', '-q', '--tags', 'origin', 'master');
            return commit;
        },

        /** 「Deploy to Cloudflare」按钮建的仓库：上游某个提交的拷贝，一个提交、分支 main，改法照实际建出来的 */
        button(ref = 'master') {
            const path = join(dir, 'button');
            git(dir, 'clone', '-q', upstreamBare, path);
            git(path, 'checkout', '-q', ref);
            rmSync(join(path, '.git'), { recursive: true });
            rmSync(join(path, '.github'), { recursive: true });
            git(dir, 'init', '-q', '-b', 'main', path);
            const user = repo(path);
            user.commit('source repo import', {
                'package.json': renamed(user.read('package.json')),
                'wrangler.jsonc': withDatabase(renamed(user.read('wrangler.jsonc'))),
            });
            git(dir, 'clone', '-q', '--bare', path, originBare);
            user.git('remote', 'add', 'origin', originBare);
            user.git('fetch', '-q', 'origin');
            user.git('branch', '-q', '--set-upstream-to=origin/main');
            strict = true;
            return user;
        },

        /** fork 出来的仓库：和上游有共同的历史，分支 master */
        fork(ref = 'v1.1.0') {
            const path = join(dir, 'fork');
            git(dir, 'clone', '-q', upstreamBare, path);
            git(path, 'reset', '-q', '--hard', ref);
            git(dir, 'clone', '-q', '--bare', path, originBare);
            git(originBare, 'update-ref', 'refs/heads/master', git(path, 'rev-parse', 'HEAD'));
            git(path, 'remote', 'set-url', 'origin', originBare);
            return repo(path);
        },

        /** 像工作流那样：检出部署者的分支，运行脚本 */
        sync(branch, extra = {}, checked = strict) {
            const hook = join(originBare, 'hooks', 'pre-receive');
            if (checked) {
                mkdirSync(dirname(hook), { recursive: true });
                writeFileSync(hook, STRICT_HOOK);
                chmodSync(hook, 0o755);
            }
            const work = mkdtempSync(join(dir, 'run-'));
            const summary = join(work, 'summary.md');
            git(work, 'clone', '-q', '--branch', branch, originBare, 'repo');
            const result = spawnSync('bash', ['-e', SCRIPT], {
                cwd: join(work, 'repo'),
                encoding: 'utf8',
                env: {
                    ...env,
                    UPSTREAM: 'maxsky/SecureNote',
                    INCLUDE_RC: 'false',
                    BRANCH: branch,
                    HAS_SYNC_TOKEN: 'false',
                    GITHUB_REPOSITORY: 'someone/my-notes',
                    GITHUB_STEP_SUMMARY: summary,
                    RUNNER_TEMP: work,
                    ...extra,
                },
            });
            rmSync(hook, { force: true });
            return {
                status: result.status,
                output: `${result.stdout}${result.stderr}`,
                summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '',
            };
        },
    };
}

function versionFiles(version) {
    return {
        'package.json': replaced(PACKAGE_TEXT, /"version": "[^"]+"/, `"version": "${version}"`),
        'apps/server/src/version.ts': `export const VERSION = '${version}';\n`,
    };
}

function replaced(text, from, to) {
    assert.notEqual(
        typeof from === 'string' ? text.indexOf(from) : text.search(from),
        -1,
        `nothing to replace: ${from}`,
    );
    return text.replace(from, to);
}

const renamed = (text) => replaced(text, '\n    "name": "securenote"', `\n    "name": "${NAME}"`);
/** 按钮把 database_id 接在这一项最后一个字段的同一行 */
const withDatabase = (text) =>
    replaced(text, /("migrations_pattern": "[^"]+",)(?=\n\s+\},)/, `$1"database_id": "${DATABASE_ID}",`);

const merged = (result, tag) => {
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, new RegExp(`Merged ${tag} into`));
    assert.match(result.summary, new RegExp(`Merged .${tag}. into`));
};
const upToDate = (result, tag) => {
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, new RegExp(`Already up to date: \\S+ contains ${tag}\\.`));
};

/**
 * 按钮建的仓库升级一次：只多了一个普通的提交，唯一的父提交是原来的分支头，说明里记着上游的提交，
 * 上游的提交一个也没有带过去
 */
function upgrade(w, version) {
    const before = w.origin.head('main');
    const result = w.sync('main');
    merged(result, `v${version}`);
    assertUpgraded(w.origin, version);
    assert.equal(w.origin.git('log', '-1', '--format=%P', 'main'), before);
    assert.equal(
        w.origin.git('log', '-1', '--format=%B', 'main'),
        `chore: upgrade to upstream release v${version}\n\nUpstream-Commit: ${w.upstream.git('rev-parse', `v${version}^{commit}`)}`,
    );
    for (const commit of w.upstream.git('rev-list', '--all').split('\n')) assert.ok(!w.origin.has(commit), commit);
    return result;
}

/** 按钮建的仓库升级之后：版本号升了，自己的名字和数据库还在 */
function assertUpgraded(origin, version) {
    const manifest = JSON.parse(origin.read('package.json', 'main'));
    assert.equal(manifest.version, version);
    assert.equal(manifest.name, NAME);
    assert.equal(origin.read('apps/server/src/version.ts', 'main'), `export const VERSION = '${version}';\n`);
    const wrangler = origin.read('wrangler.jsonc', 'main');
    assert.ok(wrangler.includes(`\n    "name": "${NAME}"`));
    assert.ok(wrangler.includes(`"database_id": "${DATABASE_ID}"`));
}

/** 跑一次，要求失败，并且远端没有变 */
function assertStopped(w, branch, message, extra) {
    const before = w.origin.head(branch);
    const result = w.sync(branch, extra);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, message);
    assert.equal(w.origin.head(branch), before, 'the remote must not change');
    return result;
}

test('输入只经环境变量进脚本；没有写进别的文件的依赖', () => {
    const script = readFileSync(SCRIPT, 'utf8');
    assert.ok(!script.includes('${{'));
    assert.ok(!script.includes('scripts/'));
    assert.match(WORKFLOW_TEXT, /^on:\n {2}workflow_dispatch:\n(?! {2}\w)/m);
});

test('按钮建的仓库：连着升级三次，每次只推一个普通的提交', () => {
    const w = world();
    w.publish();
    const user = w.button();
    const imported = w.origin.head('main');
    upToDate(w.sync('main'), 'v1.1.0');
    assert.equal(w.origin.head('main'), imported);

    // 部署者把工作流放进来，再加上自己的部署配置
    user.commit('add files', { [WORKFLOW]: WORKFLOW_TEXT, 'deploy/production.jsonc': '{ "name": "mine" }\n' });
    user.git('push', '-q', 'origin', 'main');

    w.release('1.2.0', { 'yarn.lock': 'lock 2\n', 'apps/server/src/new.ts': 'export {};\n' });
    const first = upgrade(w, '1.2.0');
    assert.ok(
        first.output.includes(`Upgrading from upstream commit ${w.upstream.git('rev-parse', 'v1.1.0^{commit}')}`),
    );
    assert.equal(w.origin.read('yarn.lock', 'main'), 'lock 2\n');
    assert.equal(w.origin.read('apps/server/src/new.ts', 'main'), 'export {};\n');

    const upgraded = w.origin.head('main');
    upToDate(w.sync('main'), 'v1.2.0');
    assert.equal(w.origin.head('main'), upgraded);

    // 两次升级之间部署者又提交过
    user.git('pull', '-q', '--ff-only');
    user.commit('note', { 'NOTES.md': 'mine\n' });
    user.git('push', '-q', 'origin', 'main');
    w.release('1.3.0', { 'yarn.lock': 'lock 3\n', 'apps/server/src/new.ts': null });
    const second = upgrade(w, '1.3.0');
    assert.ok(
        second.output.includes(`Upgrading from upstream commit ${w.upstream.git('rev-parse', 'v1.2.0^{commit}')}`),
    );
    assert.equal(w.origin.read('yarn.lock', 'main'), 'lock 3\n');
    assert.equal(w.origin.read('apps/server/src/new.ts', 'main'), null);

    w.release('1.4.0', { 'yarn.lock': 'lock 4\n' });
    upgrade(w, '1.4.0');
    assert.equal(w.origin.read('yarn.lock', 'main'), 'lock 4\n');
    assert.equal(w.origin.read('deploy/production.jsonc', 'main'), '{ "name": "mine" }\n');
    assert.equal(w.origin.read('NOTES.md', 'main'), 'mine\n');
    assert.equal(w.origin.read(WORKFLOW, 'main'), WORKFLOW_TEXT);
});

for (const [from, title] of [
    ['release', '取自 release 分支'],
    ['master', '取自默认分支'],
]) {
    test(`${title}、比最新的标签新：没有新版本时已经是最新，出了新版本能合并`, () => {
        const w = world();
        if (from === 'release') w.upstream.git('checkout', '-q', '-b', 'release');
        const source = w.upstream.commit('chore(site): manifest', { 'apps/site/manifest.json': '{ "v": "1.1.0" }\n' });
        w.publish(from);
        w.button(source);
        const imported = w.origin.head('main');

        const same = w.sync('main');
        upToDate(same, 'v1.1.0');
        assert.equal(w.origin.head('main'), imported);

        if (from === 'release') {
            w.upstream.git('checkout', '-q', 'master');
            w.upstream.git('merge', '-q', '--ff-only', 'release');
        }
        w.release('1.1.1', { 'apps/site/manifest.json': '{ "v": "1.1.1" }\n' });
        assert.ok(upgrade(w, '1.1.1').output.includes(`Upgrading from upstream commit ${source}`));
        assert.equal(w.origin.read('apps/site/manifest.json', 'main'), '{ "v": "1.1.1" }\n');
    });
}

test('只在 release 分支上的提交也找得到；上游的别的分支不算', () => {
    for (const [branch, found] of [
        ['release', true],
        ['dev', false],
    ]) {
        const w = world();
        w.upstream.git('checkout', '-q', '-b', branch);
        w.upstream.commit('only here', { 'only-here.txt': 'x\n' });
        w.publish(branch);
        w.button(`origin/${branch}`);
        w.upstream.git('checkout', '-q', 'master');
        w.release('1.2.0');
        if (found) {
            upgrade(w, '1.2.0');
            assert.equal(w.origin.read('only-here.txt', 'main'), 'x\n');
        } else {
            assertStopped(w, 'main', /no common history/);
        }
    }
});

test('几个提交只差 wrangler.jsonc 时接到真正的那个：接错会丢掉上游的改动，或者平白冲突', () => {
    const date = /"compatibility_date": "[^"]+"/;
    const dated = (value) => replaced(WRANGLER_TEXT, date, `"compatibility_date": "${value}"`);
    for (const source of ['v1.1.0', 'master']) {
        const w = world();
        // 除了按钮会改的那三样，这两个提交的内容相同
        w.upstream.commit('bump compatibility date', { 'wrangler.jsonc': dated('2030-01-01') });
        w.publish();
        w.button(source === 'master' ? 'origin/master' : source);
        w.release('1.2.0', source === 'master' ? { 'wrangler.jsonc': dated('2031-01-01') } : {});
        upgrade(w, '1.2.0');
        const expected = source === 'master' ? '2031-01-01' : '2030-01-01';
        assert.ok(w.origin.read('wrangler.jsonc', 'main').includes(`"compatibility_date": "${expected}"`));
    }
});

test('上游对 wrangler.jsonc、package.json 的常见改动不和按钮的改动冲突', () => {
    const w = world();
    w.publish();
    w.button();
    let wrangler = WRANGLER_TEXT;
    wrangler = replaced(
        wrangler,
        /"compatibility_date": "[^"]+",/,
        '"compatibility_date": "2030-01-01",\n    "compatibility_flags": ["nodejs_compat"],',
    );
    wrangler = replaced(wrangler, '"binding": "DB",', '"binding": "DB",\n            "remote": false,');
    wrangler = replaced(wrangler, /(\n {8}\},\n {4}\],\n)/, '$1\n    "vars": { "ADDED": "1" },\n');
    wrangler = replaced(wrangler, '// SecureNote 的 Worker 配置。', '// 改过的说明。');
    const manifest = replaced(versionFiles('1.2.0')['package.json'], '"scripts": {', '"scripts": {\n        "x": "y",');
    w.release('1.2.0', { 'wrangler.jsonc': wrangler, 'package.json': manifest });
    upgrade(w, '1.2.0');
    assert.equal(w.origin.read('wrangler.jsonc', 'main'), withDatabase(renamed(wrangler)));
    assert.equal(w.origin.read('package.json', 'main'), renamed(manifest));
});

test('部署者改过的文件：不冲突的留着，冲突时停下、什么都不推', () => {
    const w = world();
    w.publish();
    const user = w.button();
    user.commit('edit', { 'README.md': replaced(user.read('README.md'), 'line 2\n', 'my line\n') });
    user.git('push', '-q', 'origin', 'main');
    w.release('1.2.0', { 'README.md': replaced(w.upstream.read('README.md'), 'line 10\n', 'upstream line\n') });
    upgrade(w, '1.2.0');
    assert.match(w.origin.read('README.md', 'main'), /my line\n[\s\S]*upstream line\n/);

    // 第二次升级时同一行两边都改了
    w.release('1.3.0', { 'README.md': replaced(w.upstream.read('README.md'), 'line 2\n', 'theirs\n') });
    const stopped = assertStopped(w, 'main', /conflicts with changes in this repository/);
    assert.match(stopped.output, /Conflicting files:\n {2}README\.md\n/);
});

test('第一次升级就冲突：什么都不推，提示里有起点', () => {
    const w = world();
    w.publish();
    const user = w.button();
    user.commit('edit', { 'yarn.lock': 'mine\n' });
    user.git('push', '-q', 'origin', 'main');
    w.release('1.2.0', { 'yarn.lock': 'lock 2\n' });
    const stopped = assertStopped(w, 'main', /conflicts with changes/);
    assert.match(stopped.output, /Conflicting files:\n {2}yarn\.lock\n/);
    assert.ok(
        stopped.output.includes(`starting from upstream commit ${w.upstream.git('rev-parse', 'v1.1.0^{commit}')} `),
    );
});

test('按钮建的仓库的 .github 一直用自己那份，上游改工作流时不用 SYNC_TOKEN', () => {
    const own = `${WORKFLOW_TEXT}# mine\n`;
    for (const files of [{}, { [WORKFLOW]: own, [OWN_WORKFLOW]: 'name: Mine\n' }]) {
        const w = world();
        w.publish();
        const user = w.button();
        user.commit('own workflows', files);
        user.git('push', '-q', 'origin', 'main');
        const expected = Object.keys(files).sort();
        const github = () => w.origin.files('main').filter((file) => file.startsWith('.github/'));

        // 改、删、加，还有把 .github 里的文件挪到外面
        w.release('1.2.0', {
            [WORKFLOW]: `${WORKFLOW_TEXT}# upstream\n`,
            '.github/workflows/server.yml': null,
            'ci/server.yml': 'name: Server\non: push\n',
            '.github/dependabot.yml': 'version: 2\n',
        });
        upgrade(w, '1.2.0');
        assert.deepEqual(github(), expected);
        assert.equal(w.origin.read('ci/server.yml', 'main'), 'name: Server\non: push\n');

        w.release('1.3.0', { [WORKFLOW]: `${WORKFLOW_TEXT}# again\n`, [OWN_WORKFLOW]: 'name: Theirs\n' });
        upgrade(w, '1.3.0');
        assert.deepEqual(github(), expected);
        for (const [file, content] of Object.entries(files)) assert.equal(w.origin.read(file, 'main'), content);
    }
});

/** 照帮助里「在电脑上升级」给按钮仓库的那几条命令做，冲突的文件换成 resolved */
function upgradeOnComputer(w, user, start, version, resolved) {
    const git = (...args) => spawnSync('git', args, { cwd: user.path, env: user.env, encoding: 'utf8' });
    user.git('pull', '-q', '--ff-only');
    git('remote', 'add', 'upstream', 'https://github.com/maxsky/SecureNote.git');
    user.git('fetch', '-q', 'upstream', '--tags');
    const patch = '.git/upgrade.patch';
    user.git('diff', '--binary', `--output=${patch}`, start, `v${version}`, '--', '.', ':(exclude).github');
    const applied = git('apply', '--3way', patch);
    assert.equal(applied.status, 1, applied.stderr);
    const conflicts = user.git('diff', '--name-only', '--diff-filter=U').split('\n');
    assert.deepEqual(conflicts, Object.keys(resolved));
    for (const [file, content] of Object.entries(resolved)) writeFileSync(join(user.path, file), content);
    user.git('add', '-A');
    const sha = user.git('rev-parse', `v${version}^{commit}`);
    user.git('commit', '-q', '-m', `chore: upgrade to upstream release v${version}`, '-m', `Upstream-Commit: ${sha}`);
    user.git('push', '-q');
}

test('冲突之后照帮助在电脑上升级，下一次又能用工作流', () => {
    const w = world();
    w.publish();
    const user = w.button();
    user.commit('edit', { 'yarn.lock': 'mine\n', [WORKFLOW]: WORKFLOW_TEXT });
    user.git('push', '-q', 'origin', 'main');
    w.release('1.2.0', {
        'yarn.lock': 'lock 2\n',
        'apps/server/src/new.ts': 'export {};\n',
        '.github/workflows/server.yml': 'name: Server 2\n',
    });
    const start = assertStopped(w, 'main', /conflicts/).output.match(/starting from upstream commit ([0-9a-f]{40})/)[1];
    upgradeOnComputer(w, user, start, '1.2.0', { 'yarn.lock': 'mine 2\n' });
    assertUpgraded(w.origin, '1.2.0');
    assert.equal(w.origin.read('apps/server/src/new.ts', 'main'), 'export {};\n');
    assert.equal(w.origin.read('.github/workflows/server.yml', 'main'), null);
    upToDate(w.sync('main'), 'v1.2.0');

    w.release('1.3.0', { 'README.md': 'new\n' });
    upgrade(w, '1.3.0');
    assert.equal(w.origin.read('yarn.lock', 'main'), 'mine 2\n');
});

test('升级的提交被 revert 之后：再运行会重新升级，出了新版本就直接升到新版本', () => {
    for (const next of ['1.2.0', '1.3.0']) {
        const w = world();
        w.publish();
        const user = w.button();
        w.release('1.2.0', { 'yarn.lock': 'lock 2\n', 'apps/server/src/new.ts': 'export {};\n' });
        upgrade(w, '1.2.0');
        user.git('pull', '-q', '--ff-only');
        user.git('revert', '--no-edit', 'HEAD');
        user.git('push', '-q');
        assertUpgraded(w.origin, '1.1.0');

        if (next !== '1.2.0') w.release(next);
        const again = upgrade(w, next);
        assert.ok(
            again.output.includes(`Upgrading from upstream commit ${w.upstream.git('rev-parse', 'v1.1.0^{commit}')}`),
        );
        assert.equal(w.origin.read('yarn.lock', 'main'), 'lock 2\n');
        assert.equal(w.origin.read('apps/server/src/new.ts', 'main'), 'export {};\n');
    }
});

test('撤回又被撤回的升级照算', () => {
    const w = world();
    w.publish();
    const user = w.button();
    w.release('1.2.0');
    upgrade(w, '1.2.0');
    user.git('pull', '-q', '--ff-only');
    user.git('revert', '--no-edit', 'HEAD');
    user.git('revert', '--no-edit', 'HEAD');
    user.git('push', '-q');
    upToDate(w.sync('main'), 'v1.2.0');
    w.release('1.3.0');
    upgrade(w, '1.3.0');
});

test('记下的上游提交不在上游的历史里时当没有：重新记一次，内容不变，之后照常升级', () => {
    for (const forged of ['0'.repeat(40), 'dev']) {
        const w = world();
        w.publish();
        const user = w.button();
        w.release('1.2.0', { 'yarn.lock': 'lock 2\n' });
        upgrade(w, '1.2.0');
        let sha = forged;
        if (forged === 'dev') {
            // 上游别的分支上的提交：存在，但不在认的那几处
            w.upstream.git('checkout', '-q', '-b', 'dev');
            sha = w.upstream.commit('not reviewed', { 'dev.txt': 'x\n' });
            w.publish('dev');
            w.upstream.git('checkout', '-q', 'master');
        }
        user.git('pull', '-q', '--ff-only');
        const message = user.git('log', '-1', '--format=%B').replace(/[0-9a-f]{40}/, sha);
        user.git('commit', '-q', '--amend', '-m', message);
        user.git('push', '-q', '--force');
        const tree = w.origin.git('rev-parse', 'main^{tree}');

        upgrade(w, '1.2.0');
        assert.equal(w.origin.git('rev-parse', 'main^{tree}'), tree);
        w.release('1.3.0', { 'yarn.lock': 'lock 3\n' });
        upgrade(w, '1.3.0');
        assert.equal(w.origin.read('yarn.lock', 'main'), 'lock 3\n');
    }
});

test('部署者在电脑上接过上游的历史：从共同祖先合并；工作流又升级过就用新的那个', () => {
    const w = world();
    w.publish();
    const user = w.button();
    user.git('remote', 'add', 'upstream', 'https://github.com/maxsky/SecureNote.git');
    user.git('fetch', '-q', 'upstream', '--tags');
    user.git('merge', '-q', '-s', 'ours', '--allow-unrelated-histories', '-m', 'link', 'v1.1.0');
    user.git('push', '-q');
    upToDate(w.sync('main'), 'v1.1.0');

    for (const [from, version] of [
        ['1.1.0', '1.2.0'],
        ['1.2.0', '1.3.0'],
    ]) {
        const release = w.release(version, { 'yarn.lock': `lock ${version}\n`, [OWN_WORKFLOW]: `# ${version}\n` });
        const before = w.origin.head('main');
        const result = w.sync('main');
        merged(result, `v${version}`);
        assert.ok(
            result.output.includes(
                `Upgrading from upstream commit ${w.upstream.git('rev-parse', `v${from}^{commit}`)}`,
            ),
        );
        assertUpgraded(w.origin, version);
        assert.equal(w.origin.git('log', '-1', '--format=%P', 'main'), before);
        assert.ok(!w.origin.has(release));
        assert.equal(w.origin.read(OWN_WORKFLOW, 'main'), null);
    }

    // 又在电脑上合并了一次：共同祖先比记下的新
    w.release('1.4.0');
    user.git('pull', '-q', '--ff-only');
    user.git('fetch', '-q', 'upstream', '--tags');
    user.git('merge', '-q', '-s', 'ours', '-m', 'link again', 'v1.4.0');
    user.git('push', '-q');
    upToDate(w.sync('main'), 'v1.4.0');
});

test('逐个提交检查的钩子确实会拒绝带着工作流改动的推送', () => {
    const w = world();
    w.publish();
    w.fork();
    w.release('1.2.0', { '.github/workflows/server.yml': 'name: Server 2\n' });
    const before = w.origin.head('master');
    const result = w.sync('master', { HAS_SYNC_TOKEN: 'true' }, true);
    assert.notEqual(result.status, 0);
    assert.match(result.output, /refusing to allow a GitHub App/);
    assert.equal(w.origin.head('master'), before);
});

test('没有共同历史、又找不到对应的提交时停下', () => {
    const w = world();
    w.publish();
    const user = w.button();
    // 第一个提交里就改了别的文件
    user.commit('edit', { 'README.md': 'something else\n' });
    user.git('commit', '-q', '--amend', '--allow-empty', '-m', 'x');
    const tree = user.git('rev-parse', 'HEAD^{tree}');
    const orphan = user.git('commit-tree', tree, '-m', 'import');
    user.git('push', '-q', '--force', 'origin', `${orphan}:refs/heads/main`);
    w.release('1.2.0');
    assertStopped(w, 'main', /no common history.*help\/upgrade/);
});

test('fork：正常合并，已经是最新时什么都不做', () => {
    const w = world();
    w.publish();
    const user = w.fork();
    user.commit('config', { 'deploy/production.jsonc': '{}\n' });
    user.git('push', '-q', 'origin', 'master');
    const before = w.origin.head('master');
    upToDate(w.sync('master'), 'v1.1.0');
    assert.equal(w.origin.head('master'), before);

    const release = w.release('1.2.0');
    w.upstream.commit('unreleased', { 'unreleased.txt': 'x\n' });
    w.publish();
    merged(w.sync('master'), 'v1.2.0');
    assert.equal(w.origin.git('rev-parse', 'master^1'), before);
    assert.equal(w.origin.git('rev-parse', 'master^2'), release);
    assert.equal(JSON.parse(w.origin.read('package.json', 'master')).version, '1.2.0');
    assert.equal(w.origin.read('deploy/production.jsonc', 'master'), '{}\n');
    assert.equal(w.origin.read('unreleased.txt', 'master'), null);
});

test('fork：有冲突时停下，列出文件', () => {
    const w = world();
    w.publish();
    const user = w.fork();
    user.commit('edit', { 'yarn.lock': 'mine\n' });
    user.git('push', '-q', 'origin', 'master');
    w.release('1.2.0', { 'yarn.lock': 'lock 2\n' });
    assert.match(assertStopped(w, 'master', /conflicts with changes/).output, /Conflicting files:\n {2}yarn\.lock\n/);
});

test('fork：上游改了工作流，没有 SYNC_TOKEN 时停下，有时推上去', () => {
    const w = world();
    w.publish();
    w.fork();
    w.release('1.2.0', { '.github/workflows/server.yml': 'name: Server 2\n' });
    assertStopped(w, 'master', /v1\.2\.0 changes files under \.github\/workflows.*SYNC_TOKEN/);
    merged(w.sync('master', { HAS_SYNC_TOKEN: 'true' }), 'v1.2.0');
    assert.equal(w.origin.read('.github/workflows/server.yml', 'master'), 'name: Server 2\n');
});

test('预发布版本只在勾选时接受，同号的正式版排在它后面', () => {
    const w = world();
    w.publish();
    w.fork();
    w.release('1.2.0-beta.1');
    w.release('1.2.0-rc.1');
    upToDate(w.sync('master'), 'v1.1.0');
    merged(w.sync('master', { INCLUDE_RC: 'true' }), 'v1.2.0-rc.1');
    w.release('1.2.0');
    merged(w.sync('master', { INCLUDE_RC: 'true' }), 'v1.2.0');
});

test('上游自己身上不做事；上游的名字不合法、没有发布标签时停下', () => {
    const w = world();
    w.upstream.git('tag', '-d', 'v1.1.0');
    w.upstream.git('tag', 'v-next');
    w.publish();
    w.fork('master');
    const before = w.origin.head('master');
    const self = w.sync('master', { GITHUB_REPOSITORY: 'MaxSky/securenote' });
    assert.equal(self.status, 0, self.output);
    assert.match(self.output, /is the upstream itself/);
    assert.equal(w.origin.head('master'), before);
    assertStopped(w, 'master', /must look like owner\/name/, { UPSTREAM: 'a/b; touch x' });
    assertStopped(w, 'master', /No release tag found/);
});
