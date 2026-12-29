// 编辑页的标题框和服务端之间：输入、保存，以及别处的修改到了时标题框换不换（docs/14-web-client.md 第 5.2 节）。
// 不依赖 Vue：编辑页（useNoteEditorPane.ts）和双端联合测试里的 Web 一侧（apps/mobile/tool/joint/web-ops.ts）共用。
//
// 私密笔记本改标题之前先拉一次（vault-space.ts 的 refreshBeforeMetaWrite），拉到的常常是自己上一次写入的回声，
// 里面是这次保存之前的标题。2026-12-06 查出编辑页把它当成别处的修改写回了标题框：列表是新标题，标题框退回旧的，
// 用户接着输入，下一次保存就把服务端的标题存成残缺的（D44）。两道防线：
// - 拉到的一行不比手里的新（序号不大于手里的），整行都不要：自己刚写的回声，或慢的请求带回来的旧行；
// - 这篇的标题还在保存途中时，拉到的标题不写进标题框（别处的置顶、移动让序号变大时，拉到的行里还是保存前的标题）。
import type { Note } from '@securenote/api-contract';

export interface NoteTitleDeps {
    /** 编辑页上这篇笔记现在的元数据；离开了是 null，或者已经是另一篇 */
    note(): Note | null;
    /** 标题框现在的值 */
    read(): string;
    /** 改标题框 */
    write(value: string): void;
    /** 把标题存到服务端，返回存好之后的元数据 */
    save(id: string, title: string): Promise<Note>;
    /** 存好了，编辑页还在这一篇时调用 */
    saved(note: Note): void;
    /** 没存上 */
    failed(error: unknown): void;
}

export class NoteTitle {
    private dirty = false;
    /** 还没有结果的保存，按笔记数：换了一篇之后，上一篇的保存还在途中也不影响这一篇 */
    private readonly saving = new Map<string, number>();

    constructor(private readonly deps: NoteTitleDeps) {}

    /** 标题框里有没存上的输入 */
    get pending(): boolean {
        return this.dirty;
    }

    /** 用户在标题框里输入 */
    input(value: string): void {
        this.deps.write(value);
        this.dirty = true;
    }

    /** 不再保存这次的输入（换一篇、上锁时留进草稿、放弃） */
    reset(): void {
        this.dirty = false;
    }

    /** 把标题框里的存上；没有输入、和现在的标题一样时什么都不做 */
    async flush(): Promise<void> {
        const current = this.deps.note();
        if (!this.dirty || !current) return;
        this.dirty = false;
        const sending = this.deps.read();
        if (sending === current.title) return;
        const id = current.id;
        this.saving.set(id, (this.saving.get(id) ?? 0) + 1);
        try {
            const result = await this.deps.save(id, sending);
            if (this.deps.note()?.id === id) this.deps.saved(result);
        } catch (error) {
            // 还在这一篇时仍算没存上：之后离开这篇、页面转到后台或接着输入时再存
            if (this.deps.note()?.id === id) this.dirty = true;
            this.deps.failed(error);
        } finally {
            const left = (this.saving.get(id) ?? 1) - 1;
            if (left > 0) this.saving.set(id, left);
            else this.saving.delete(id);
        }
    }

    /** 拉到的这一行比编辑页手里的新：不新的整行都不要 */
    isNewer(remote: Note): boolean {
        const current = this.deps.note();
        return current !== null && remote.id === current.id && remote.change_seq > current.change_seq;
    }

    /** 别处改了标题：标题框里没有没存上的输入、这篇的标题也不在保存途中时，换成拉到的标题 */
    takeRemote(remote: Note): void {
        if (this.dirty || this.saving.has(remote.id)) return;
        this.deps.write(remote.title);
    }
}
