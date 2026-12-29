// 双端联合测试里的 Web 一侧（docs/17-testing.md、D44）：在 Node 里跑 Web 自己的代码，由 App 一侧的测试
// （packages/sn_store/test/joint/）启动：
//
//   node --import tsx apps/mobile/tool/joint/web-side.ts --base http://localhost:8791
//
// 协议：标准输入每行一条命令 {"id":1,"cmd":"createNote","args":{…}}，标准输出每行一个结果
// {"id":1,"ok":true,"result":…}；失败时 {"id":1,"ok":false,"error":{"code":"…","message":"…"}}，code 是接口的错误码，
// 程序自己出错时是 internal。命令一条一条做。准备好之后先输出一行 {"ready":true}。日志写到标准错误。
import { createInterface } from 'node:readline';
import { installWebEnvironment } from './web-env';

const argv = process.argv.slice(2);
const baseIndex = argv.indexOf('--base');
const base = baseIndex >= 0 ? argv[baseIndex + 1] : undefined;
if (!base) {
    console.error('[web-side] missing --base <instance url>');
    process.exit(2);
}
// 先装好环境，再导入 Web 的模块（接口客户端在导入时就建好了）
installWebEnvironment(base);
const { WebSide, errorCode } = await import('./web-ops');
const web = new WebSide();

type Args = Record<string, unknown>;
type Space = 'normal' | 'vault';
const space = (args: Args): Space => (args.space === 'vault' ? 'vault' : 'normal');
const text = (args: Args, key: string): string => String(args[key] ?? '');
const id = (args: Args, key = 'id'): string => text(args, key);
const nullableId = (args: Args, key: string): string | null => (args[key] == null ? null : String(args[key]));

const commands: Record<string, (args: Args) => Promise<unknown>> = {
    login: () => web.login(),
    vaultCreate: (a) => web.vaultCreate(text(a, 'password')),
    vaultUnlock: (a) => web.vaultUnlock(text(a, 'password')),
    vaultLock: () => web.vaultLock(),
    pull: (a) => web.pull(space(a)),
    createFolder: (a) => web.createFolder(space(a), text(a, 'name'), nullableId(a, 'parentId')),
    renameFolder: (a) => web.renameFolder(space(a), id(a), text(a, 'name')),
    moveFolder: (a) => web.moveFolder(space(a), id(a), nullableId(a, 'parentId')),
    trashFolder: (a) => web.trashFolder(space(a), id(a)),
    createNote: (a) => web.createNote(space(a), nullableId(a, 'folderId'), text(a, 'title'), text(a, 'markdown')),
    open: (a) => web.open(space(a), id(a)),
    editContent: (a) =>
        web.editContent(
            space(a),
            id(a),
            text(a, 'markdown'),
            a.choice === 'copy' || a.choice === 'discard' ? a.choice : 'overwrite',
        ),
    setTitle: (a) => web.setTitle(space(a), id(a), text(a, 'title')),
    moveNote: (a) => web.moveNote(space(a), id(a), nullableId(a, 'folderId')),
    pinNote: (a) => web.pinNote(space(a), id(a), a.pinned === true),
    trashNote: (a) => web.trashNote(space(a), id(a)),
    restore: (a) => web.restore(space(a), a.type === 'folder' ? 'folder' : 'note', id(a)),
    purge: (a) => web.purge(space(a), a.type === 'folder' ? 'folder' : 'note', id(a)),
    snapshot: (a) => web.snapshot(space(a)),
};

const reply = (message: object): void => void process.stdout.write(`${JSON.stringify(message)}\n`);

reply({ ready: true });
for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    let requestId: unknown = null;
    try {
        const message = JSON.parse(line) as { id: unknown; cmd: string; args?: Args };
        requestId = message.id;
        const handler = commands[message.cmd];
        if (!handler) throw new Error(`unknown command ${message.cmd}`);
        reply({ id: requestId, ok: true, result: (await handler(message.args ?? {})) ?? null });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (errorCode(error) === 'internal') console.error('[web-side]', error);
        reply({ id: requestId, ok: false, error: { code: errorCode(error), message } });
    }
}
