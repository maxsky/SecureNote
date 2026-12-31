// 部署：构建前端 → 记下数据库的 Time Travel 书签 → 数据库迁移 → 部署 Worker。
//
// 迁移和部署的先后有讲究（docs/16-deployment.md 第 6.2 节）：
// - 平时升级：先迁移，再部署。这样新代码生效时表结构已经就绪。
// - 首次部署：数据库是在第一次 `wrangler deploy` 时自动创建的，此前执行迁移会因为找不到数据库而失败。
//   所以首次要反过来：先部署（顺带创建数据库），再迁移。
// 本脚本自动区分这两种情况。
//
// 附件存储（R2）的绑定也由本脚本决定带不带，规则见下面「R2」一节和 docs/16-deployment.md 第 2.2 节。
// 自己的设置写在部署配置里，用 --config 指定，叠加在 wrangler.jsonc 上（scripts/deploy-config.mjs，第 2.3 节）。
//
// 用法：node scripts/deploy.mjs [--config <部署配置>] [--no-r2] [传给 wrangler 的其它参数]
//   --config <文件>      自己的部署配置，例如 deploy/production.jsonc。也可以用 -c <文件>
//   SECURENOTE_CONFIG    同上（在 Workers Builds 里用这个构建变量指定）
//   --no-r2              这次不带 R2。线上的版本带着 R2 绑定时，要加它才肯部署
//   SECURENOTE_R2=true   一定带 R2（在 Workers Builds 里用这个构建变量打开）；=false 等同于 --no-r2
//   --r2-location <区域> 存储桶的区域：weur、eeur、apac、oc、wnam、enam。本脚本替你带 R2 时必须指定，
//                        存储桶叫 securenote-files-<区域>，不存在就在那个区域建好。设了它就等于要带 R2
//   SECURENOTE_R2_LOCATION  同上（Workers Builds 的构建变量）
//   --d1-location <区域> 数据库还不存在时建在哪个区域，可选。不指定时由 Cloudflare 按发起创建的位置决定
//                        （Workers Builds 里是构建机附近）。建错了可以删掉数据库重新部署
//   SECURENOTE_D1_LOCATION  同上
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BUILD_ENV, currentBuild, defineArgs } from './build-id.mjs';
import { CONFIG_ENV, loadDeployConfig, takeConfigArg } from './deploy-config.mjs';
import {
    bucketBinding,
    bucketRegionArgs,
    chooseBucket,
    D1_LOCATION_ENV,
    databaseBinding,
    LOCATIONS,
    R2_LOCATION_ENV,
    regionOf,
    takeLocationArgs,
    withDatabaseId,
} from './location.mjs';
import { declaresR2, withR2 } from './r2-binding.mjs';

const root = resolve(import.meta.dirname, '..');
const NO_R2_FLAG = '--no-r2';
const noR2Flag = process.argv.includes(NO_R2_FLAG);
/** 在 Workers Builds 里（「Deploy to Cloudflare」按钮和连接仓库的自动部署都是）：它会设置 WORKERS_CI=1 */
const inWorkersBuilds = process.env.WORKERS_CI === '1';
// Workers Builds 里如果构建命令已经构建过前端，就不再构建一遍
const prebuilt = inWorkersBuilds && existsSync(resolve(root, 'apps/web/.output/public/index.html'));
const skipBuild = process.env.SECURENOTE_SKIP_BUILD === '1' || prebuilt;
// 构建号（scripts/build-id.mjs）：网页和 Worker 用同一个。前端不是这里构建的时候不知道它带没带，两边都不带，
// 免得版本对不上、打开网页就提示刷新
const build = skipBuild ? null : currentBuild(root);
if (build) {
    process.env[BUILD_ENV] = build;
    console.log(`Build: ${build}`);
}

/** 运行一条命令。capture 为真时收集输出（同时原样打印），用来判断失败的原因。 */
function run(command, { capture = false } = {}) {
    console.log(`\n$ ${command}`);
    const result = spawnSync(command, {
        cwd: root,
        shell: true,
        encoding: 'utf8',
        stdio: capture ? ['inherit', 'pipe', 'pipe'] : 'inherit',
    });
    if (capture) {
        process.stdout.write(result.stdout ?? '');
        process.stderr.write(result.stderr ?? '');
    }
    return { ok: result.status === 0, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

/** 安静地运行一条命令，不打印输出 */
function quiet(command) {
    const result = spawnSync(command, { cwd: root, shell: true, encoding: 'utf8' });
    const stdout = result.stdout ?? '';
    return { ok: result.status === 0, stdout, output: `${stdout}${result.stderr ?? ''}` };
}

function must(command) {
    if (!run(command).ok) {
        console.error(`\nDeploy aborted: command failed: ${command}`);
        process.exit(1);
    }
}

function abort(message) {
    console.error(`\nDeploy aborted. The Worker was not updated.\n${message}`);
    process.exit(1);
}

const lastLines = (output) => output.trim().split('\n').slice(-5).join('\n');

// ---------------------------------------------------------------- 配置
//
// 这次用的配置：wrangler.jsonc，叠加上部署配置（给了的话），再按下面 R2 一节的决定加上 R2 绑定。
// 和 wrangler.jsonc 不一样时写成仓库根目录的 .wrangler.deploy.json（里面的相对路径不用改），每条 wrangler 命令都带上它：
// 部署配置可以改 Worker 和数据库的名字，查线上的版本、迁移、部署都要按改过的来。

let configChoice;
/** 数据库、存储桶的区域，没有指定时是 null（scripts/location.mjs） */
let d1Location;
let r2Location;
try {
    const locations = takeLocationArgs(
        process.argv.slice(2).filter((arg) => arg !== NO_R2_FLAG),
        process.env,
    );
    d1Location = locations.d1;
    r2Location = locations.r2;
    configChoice = takeConfigArg(locations.rest, process.env);
} catch (error) {
    abort(error instanceof Error ? error.message : String(error));
}
const extraArgs = configChoice.rest;
let loaded;
try {
    loaded = await loadDeployConfig(root, configChoice.path);
} catch (error) {
    abort(`Could not use the deploy config: ${error instanceof Error ? error.message : String(error)}`);
}
if (configChoice.path) {
    const from = process.argv.slice(2).some((arg) => arg === '-c' || arg.startsWith('--config'))
        ? '--config'
        : CONFIG_ENV;
    console.log(
        `\nUsing the deploy config ${configChoice.path} (from ${from}) on top of wrangler.jsonc. ` +
            `It sets: ${loaded.overridden.join(', ') || 'nothing'}.`,
    );
}

const DEPLOY_CONFIG = '.wrangler.deploy.json';
/** 现在 wrangler 命令要带的配置参数 */
let configArgs = [];
let temporaryConfig = null;
process.on('exit', () => {
    if (temporaryConfig) rmSync(temporaryConfig, { force: true });
});

/** 用这份配置运行之后的 wrangler 命令。和 wrangler.jsonc 一样时不用带参数 */
function useConfig(config) {
    if (config === loaded.base) {
        configArgs = [];
        return;
    }
    temporaryConfig = resolve(root, DEPLOY_CONFIG);
    writeFileSync(temporaryConfig, `${JSON.stringify(config, null, 4)}\n`);
    configArgs = ['-c', DEPLOY_CONFIG];
}

const wrangler = (args, extra = extraArgs) => `yarn wrangler ${args} ${[...configArgs, ...extra].join(' ')}`.trim();

// ---------------------------------------------------------------- R2
//
// wrangler.jsonc 默认不带 R2 绑定（原因见 scripts/r2-binding.mjs）。这里决定这次带不带：
// 1. 配置里自己写了 r2_buckets（通常在部署配置里）：照用，不替它决定。
// 2. --no-r2 或 SECURENOTE_R2=false：不带。SECURENOTE_R2=true（或设了存储桶的区域）：带，先确认账号能用 R2。
// 3. 在 Workers Builds 里，两样都没设：按没开通处理，不带。
// 4. 在自己的电脑上：问一下账号，开通了 R2 就带上；没开通（或者令牌没有 R2 的权限）就不带。
//    别的错误（比如网络）中止部署，不拿一次偶然的失败当成「没开通」。
// 带的时候必须指定存储桶的区域，桶名是 securenote-files-<区域>（scripts/location.mjs）。线上的版本绑着别的桶时警告：
// 换过去之后，旧桶里的附件和备份在实例里就看不到了。
// 决定不带、又不是明确要求不带的时候，先看一眼线上正在跑的版本：它带着 R2 绑定就中止，
// 免得已经在用附件的实例丢掉绑定。确认要去掉的话加 --no-r2 再部署。

/** SECURENOTE_R2 的值：true、false，没设置时是 null。没设置、但指定了存储桶的区域时算 true */
function explicitChoice() {
    const value = (process.env.SECURENOTE_R2 ?? '').trim().toLowerCase();
    if (value === '') return r2Location ? true : null;
    if (['1', 'true', 'yes', 'on'].includes(value)) return true;
    if (['0', 'false', 'no', 'off'].includes(value)) return false;
    abort(`Unrecognized SECURENOTE_R2 value: ${value}. Use true to include R2, false to leave it out.`);
}

/** 账号能不能用 R2。能用时返回 null；不能时返回原因；别的错误中止部署 */
function r2Unavailable() {
    // 不打印输出：里面是账号下全部存储桶的名字
    const result = quiet(wrangler('r2 bucket list'));
    if (result.ok) return null;
    if (/code:\s*10042|enable R2/i.test(result.output)) return 'R2 is not enabled on this account';
    if (/code:\s*(10000|9109)|Authentication error|Unauthorized|not authorized|permission/i.test(result.output)) {
        return 'the deploy token has no R2 permission';
    }
    abort(`Could not query R2:\n${lastLines(result.output)}`);
}

/** wrangler 的 --json 输出前后可能夹着别的字，只取最外层的 JSON 对象 */
const parseJson = (text) => JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));

/** 线上正在跑的版本绑着的存储桶名（FILES）。没有 R2 绑定、Worker 还不存在（第一次部署）时是 null */
function liveBucket() {
    const status = quiet(wrangler('deployments status --json'));
    if (!status.ok) {
        if (/code:\s*10007/.test(status.output)) return null;
        abort(`Could not read the live deployment to check its R2 binding:\n${lastLines(status.output)}`);
    }
    const versions = (parseJson(status.stdout).versions ?? []).filter((version) => version.percentage > 0);
    for (const { version_id: id } of versions) {
        const view = quiet(wrangler(`versions view ${id} --json`));
        if (!view.ok) abort(`Could not read the bindings of live version ${id}:\n${lastLines(view.output)}`);
        const binding = (parseJson(view.stdout).resources?.bindings ?? []).find(
            (entry) => entry.type === 'r2_bucket' && entry.name === 'FILES',
        );
        if (binding) return binding.bucket_name ?? '(unknown)';
    }
    return null;
}

const BUILD_VARIABLE_PLACE = "the Worker's Settings → Build → Variables and secrets";

// 查 R2 和线上的版本时，就要按部署配置改过的 Worker 名字来
useConfig(loaded.config);
const rawConfig = loaded.config;
const choice = explicitChoice();
/** 不带 R2 是不是明确要求的（明确要求时不再检查线上的绑定） */
const confirmedWithout = noR2Flag || choice === false;
/** 这次带不带 R2：true、false，或者 'config'（配置文件里自己写了） */
let useR2;
if (declaresR2(rawConfig)) {
    console.log('\nThe config declares r2_buckets: deploying it as is.');
    useR2 = 'config';
} else if (confirmedWithout) {
    console.log(`\nLeaving R2 out, as requested.${r2Location ? ` (${R2_LOCATION_ENV} is ignored.)` : ''}`);
    useR2 = false;
} else if (choice === true) {
    const reason = r2Unavailable();
    const asked = process.env.SECURENOTE_R2 ? 'SECURENOTE_R2=true' : 'A bucket location';
    if (reason)
        abort(`${asked} is set, but ${reason}. Enable R2 (or use a token with R2 permission) and deploy again.`);
    useR2 = true;
} else if (inWorkersBuilds) {
    console.log(
        `\nDeploying in Workers Builds without SECURENOTE_R2 or ${R2_LOCATION_ENV}: assuming R2 is not enabled, so attachment storage is left out.`,
    );
    useR2 = false;
} else {
    const reason = r2Unavailable();
    if (reason) console.log(`\n${reason[0].toUpperCase()}${reason.slice(1)}: deploying without attachment storage.`);
    useR2 = reason === null;
}

/** 这次用的存储桶名（本脚本替你带 R2 时），以及线上的版本原来绑着的桶 */
let bucketName = null;
if (useR2 === true) {
    if (!r2Location) {
        abort(
            'Attachment storage (R2) would be included, so choose the region of its bucket: ' +
                (inWorkersBuilds
                    ? `add ${R2_LOCATION_ENV} in ${BUILD_VARIABLE_PLACE}`
                    : `deploy with --r2-location <region>, or set ${R2_LOCATION_ENV}`) +
                ` (${Object.keys(LOCATIONS).join(', ')}). The bucket is named securenote-files-<region> and created there if missing. ` +
                (inWorkersBuilds ? '' : `To deploy without attachments, use ${NO_R2_FLAG}.`),
        );
    }
    const picked = chooseBucket({ r2Location, liveBucket: liveBucket() });
    bucketName = picked.bucket;
    if (picked.switchFrom) {
        console.warn(
            `\nWarning: the live version stores attachments in bucket ${picked.switchFrom}; this deploy switches to ${bucketName}.\n` +
                `Attachments and backups in ${picked.switchFrom} will not show up in the app any more (the files stay in that bucket). ` +
                'Fine for an instance without attachments; otherwise copy the files over first, or keep the old bucket by declaring it ' +
                'in your deploy config (r2_buckets, docs/16-deployment.md §2.4).',
        );
    }
}

if (useR2 === false && !confirmedWithout && liveBucket()) {
    abort(
        'The live version has an R2 binding and this deploy would remove it: attachments and scheduled backups would pause (files and records stay).\n' +
            (inWorkersBuilds
                ? `To keep it, add ${R2_LOCATION_ENV} (the region of the bucket) in ${BUILD_VARIABLE_PLACE} and deploy again. To remove it on purpose, set SECURENOTE_R2=false.`
                : `To remove it on purpose, deploy with ${NO_R2_FLAG}: yarn deploy ${NO_R2_FLAG}`),
    );
}

/** 定下这次部署用的配置。首次部署时脚本自己建了数据库，会再调用一次，把数据库的 id 写进去 */
function applyConfig(config) {
    if (inWorkersBuilds && config !== loaded.base) {
        // Workers Builds 里的代码是一次性的克隆：直接改写 wrangler.jsonc。这样即使部署命令之后又跑了一遍
        // `npx wrangler deploy`（比如把 yarn deploy 填进了构建命令、部署命令留着默认值），用的也还是这份配置
        writeFileSync(resolve(root, 'wrangler.jsonc'), `${JSON.stringify(config, null, 4)}\n`);
        if (temporaryConfig) rmSync(temporaryConfig, { force: true });
        temporaryConfig = null;
        configArgs = [];
    } else {
        useConfig(config);
    }
}

let finalConfig = useR2 === true ? withR2(rawConfig, bucketName) : rawConfig;
applyConfig(finalConfig);
if (useR2 === true) {
    console.log(`Deploying with attachment storage (R2 bucket ${bucketName}).`);
} else if (useR2 === false) {
    console.log(
        'To use attachments later, enter R2 access keys under Settings → Attachment storage (no redeploy needed), ' +
            (inWorkersBuilds
                ? `or add ${R2_LOCATION_ENV} in ${BUILD_VARIABLE_PLACE} and deploy again.`
                : 'or enable R2 and run yarn deploy --r2-location <region>.'),
    );
}
/** 存储桶所在的区域，ensureBucket 核对过之后才有。不带 R2、读不到时是 null */
let bucketRegion = null;
// 配置可能在首次部署时再变一次（写进新建的数据库 id），所以命令现拼
const deploy = () => must(wrangler('deploy', [...extraArgs, ...defineArgs(build), ...bucketRegionArgs(bucketRegion)]));
const migrateCommand = () => wrangler('d1 migrations apply DB --remote');
const BOOKMARK = wrangler('d1 time-travel info DB');

// ---------------------------------------------------------------- 区域
//
// 数据库：指定了区域时，不存在就由这里先在那个区域建好；没指定时照旧由 wrangler 部署时自动创建。
// 存储桶：这次带 R2 时，不存在就由这里在指定的区域建好（替你带 R2 时区域是必填的；配置里自己写了桶名、
// 桶又不存在时也要求指定），不交给 wrangler 自动创建。已经存在的都不动，只打印它在哪个区域（scripts/location.mjs）。

const where = (hint) => `${hint} (${LOCATIONS[hint]})`;
const database = databaseBinding(finalConfig);
const jurisdictionArg = (binding) => (binding?.jurisdiction ? ` --jurisdiction ${binding.jurisdiction}` : '');

/** 数据库的信息（`wrangler d1 info --json`），读不到时是 null */
function readDatabase() {
    const result = quiet(wrangler(`d1 info ${database.database_name} --json`, []));
    if (!result.ok) return null;
    try {
        return parseJson(result.stdout);
    } catch {
        return null;
    }
}

/**
 * 数据库已经存在：把它的 id 写进这次的配置，打印它所在的区域；和指定的不一样时提醒建好之后改不了。
 * 写 id 是因为配置里只有名字时，wrangler 会先沿用线上版本绑着的那个数据库，要去查它的信息：
 * 那个数据库删掉了（比如删了重建、换区域）的话部署会出错（错误码 7404）。读不到信息时照旧交给 wrangler
 */
function useExistingDatabase() {
    const info = readDatabase();
    if (info?.uuid) {
        finalConfig = withDatabaseId(finalConfig, info.uuid);
        applyConfig(finalConfig);
    }
    const region = regionOf(info);
    if (!region) return;
    if (!d1Location || region.toLowerCase() === d1Location) {
        console.log(`\nDatabase ${database.database_name} is in ${region}.`);
    } else {
        console.log(
            `\nNote: database ${database.database_name} already exists in ${region}, not ${where(d1Location)}. ` +
                'The location only applies when the database is created ' +
                '(to move it, delete the database and deploy again, see https://securenote.maxsky.cc/help/deploy/).',
        );
    }
}

/** 首次部署、指定了数据库的区域：在那个区域建好数据库，把它的 id 写进这次的配置 */
function createDatabase() {
    console.log(
        `\nThe database does not exist yet, so this is the first deploy: creating it in ${where(d1Location)} first.`,
    );
    must(
        wrangler(
            `d1 create ${database.database_name} --location ${d1Location}${jurisdictionArg(database)} --update-config=false`,
            [],
        ),
    );
    const info = readDatabase();
    if (!info?.uuid)
        abort(`Created database ${database.database_name} but could not read its id. Run yarn deploy again.`);
    finalConfig = withDatabaseId(finalConfig, info.uuid);
    applyConfig(finalConfig);
}

/** 存储桶在不在、在哪个区域（大写，读不到时是 null）。别的错误中止部署 */
function readBucket(bucket, j) {
    const info = quiet(wrangler(`r2 bucket info ${bucket.bucket_name}${j} --json`, []));
    if (!info.ok) {
        if (/10006|does not exist|not found/i.test(info.output)) return { exists: false, region: null };
        abort(`Could not check bucket ${bucket.bucket_name}:\n${lastLines(info.output)}`);
    }
    try {
        return { exists: true, region: String(parseJson(info.stdout).location ?? '').toUpperCase() || null };
    } catch {
        return { exists: true, region: null };
    }
}

/**
 * 这次带 R2：存储桶不存在就在指定的区域建好，没指定区域就中止；已经存在的打印它所在的区域。
 * R2 的规矩：同名的存储桶删掉重建，用的是最初那个桶的区域，提示不起作用。所以建好之后核对一遍，
 * 核对到的区域记在 bucketRegion 里，部署时交给 Worker
 */
function ensureBucket() {
    const bucket = bucketBinding(finalConfig);
    if (!bucket?.bucket_name) return;
    const j = bucket.jurisdiction ? ` -J ${bucket.jurisdiction}` : '';
    const before = readBucket(bucket, j);
    if (!before.exists) {
        if (!r2Location) {
            abort(
                `Bucket ${bucket.bucket_name} does not exist. Choose the region to create it in with --r2-location <region> ` +
                    `or ${R2_LOCATION_ENV} (${Object.keys(LOCATIONS).join(', ')}).`,
            );
        }
        console.log(`\nBucket ${bucket.bucket_name} does not exist yet: creating it in ${where(r2Location)}.`);
        must(wrangler(`r2 bucket create ${bucket.bucket_name} --location ${r2Location}${j} --update-config=false`, []));
    }
    const { region } = before.exists ? before : readBucket(bucket, j);
    bucketRegion = region;
    if (!region) return;
    if (!r2Location || region.toLowerCase() === r2Location) {
        console.log(`\nBucket ${bucket.bucket_name} is in ${region}.`);
    } else if (before.exists) {
        console.log(
            `\nNote: bucket ${bucket.bucket_name} already exists in ${region}, not ${where(r2Location)}. ` +
                'The location only applies when the bucket is created.',
        );
    } else {
        console.log(
            `\nNote: bucket ${bucket.bucket_name} was created in ${region}, not ${where(r2Location)}: ` +
                'R2 gives a recreated bucket the location of the first bucket that had this name.',
        );
    }
}

if (prebuilt) console.log('\nThe web app was already built by the build command; skipping the build.');
if (!skipBuild) must('yarn build:web');

// 迁移之前记下数据库当前的 Time Travel 书签，打印在部署日志里：迁移把数据弄坏了时，可以据此恢复到迁移之前
// （docs/16-deployment.md 第 6.2、8.3 节）。拿不到不影响部署：首次部署时数据库还不存在
const bookmark = run(BOOKMARK, { capture: true });
console.log(
    bookmark.ok
        ? '\nAbove is the bookmark from before the migration. If the migration goes wrong, restore the database to it (docs/16-deployment.md §8.3).'
        : '\nNo pre-migration bookmark (expected on the first deploy, when the database does not exist yet). Continuing.',
);

const migration = run(migrateCommand(), { capture: true });
if (migration.ok) {
    useExistingDatabase();
    ensureBucket();
    deploy();
} else if (/Couldn't find a D1 DB/i.test(migration.output) && d1Location) {
    // 先建数据库、迁移，再部署：新代码生效时表已经就绪
    createDatabase();
    must(migrateCommand());
    ensureBucket();
    deploy();
} else if (/Couldn't find a D1 DB/i.test(migration.output)) {
    console.log(
        '\nThe database does not exist yet, so this is the first deploy: deploying first (which creates it), then migrating.\n' +
            `The database will be created near where this deploy runs. To choose its region, set ${D1_LOCATION_ENV} ` +
            `(${Object.keys(LOCATIONS).join(', ')}); to move it later, delete the database and deploy again.`,
    );
    ensureBucket();
    deploy();
    must(migrateCommand());
} else {
    console.error('\nDeploy aborted: the database migration failed. The Worker was not updated.');
    process.exit(1);
}

console.log('\nDeploy complete.');
