// 手机上「返回先关掉盖在上面的那一层」（D49）的流程：压记录、返回时关、别的原因关掉时把记录退掉、跳过留下的旧记录。
// 浏览器的历史用一个假的代替：一串记录和当前的位置，后退时同步发出 popstate。
import { describe, expect, it } from 'vitest';
import { createLayerHistory, type LayerHistory } from '../app/features/shell/core/layer-history';

interface Entry {
    path: string;
    mark: string | null;
}

/** 假的浏览器历史。地址换了以后旧的标记不算（真实的实现比地址） */
class FakeBrowser {
    entries: Entry[] = [{ path: '/notes/a', mark: null }];
    index = 0;
    /** 后退时浏览器没有动静（等不到 popstate） */
    stuck = false;
    pushes = 0;
    layers!: LayerHistory;

    get current(): Entry {
        return this.entries[this.index]!;
    }

    readonly port = {
        currentMark: (): string | null => this.current.mark,
        push: async (mark: string): Promise<boolean> => {
            await Promise.resolve();
            this.pushes++;
            this.navigate(this.current.path, mark);
            return true;
        },
        back: async (steps: number): Promise<boolean> => {
            if (this.stuck) return false;
            await Promise.resolve();
            this.go(-steps);
            return true;
        },
    };

    /** 换一个地址（路由的 push），或者压一条带标记的 */
    navigate(path: string, mark: string | null = null): void {
        this.entries = this.entries.slice(0, this.index + 1);
        this.entries.push({ path, mark });
        this.index++;
    }

    /** 浏览器的后退（负数）、前进：位置变了，发出 popstate */
    go(delta: number): void {
        const next = Math.min(this.entries.length - 1, Math.max(0, this.index + delta));
        if (next === this.index) return;
        this.index = next;
        this.layers.popped();
    }

    /** 刷新：历史不变，页面上的东西从头来 */
    reload(): LayerHistory {
        return this.start();
    }

    start(): LayerHistory {
        let count = 0;
        const session = Math.random().toString(36).slice(2, 6);
        this.layers = createLayerHistory(this.port, () => `${session}-${++count}`);
        return this.layers;
    }
}

/** 一层：开着没有、被返回关掉过几次 */
function layer() {
    const state = { open: false, closedByBack: 0 };
    return {
        state,
        close: () => {
            state.open = false;
            state.closedByBack++;
        },
    };
}

function setup() {
    const browser = new FakeBrowser();
    const layers = browser.start();
    return { browser, layers };
}

describe('createLayerHistory', () => {
    it('打开时压一条同一地址的记录；返回时关掉它，留在这一页', async () => {
        const { browser, layers } = setup();
        const reading = layer();
        layers.opened(reading.close);
        await layers.settled();
        expect(browser.entries).toHaveLength(2);
        expect(browser.index).toBe(1);
        expect(browser.current.path).toBe('/notes/a');

        browser.go(-1);
        await layers.settled();
        expect(reading.state.closedByBack).toBe(1);
        expect(browser.index).toBe(0);
        expect(browser.current.path).toBe('/notes/a');
    });

    it('用按钮关掉：把压的那条退掉，不留多余的后退步', async () => {
        const { browser, layers } = setup();
        const ticket = layers.opened(() => undefined);
        await layers.settled();
        layers.closed(ticket);
        await layers.settled();
        expect(browser.index).toBe(0);
        // 被返回关掉的才调 close：自己关的不再调
        expect(browser.pushes).toBe(1);
    });

    it('叠着开（全屏阅读里再开目录）：返回一次关上面的，再返回关下面的', async () => {
        const { browser, layers } = setup();
        const reading = layer();
        const outline = layer();
        layers.opened(reading.close);
        layers.opened(outline.close);
        await layers.settled();
        expect(browser.index).toBe(2);

        browser.go(-1);
        await layers.settled();
        expect(outline.state.closedByBack).toBe(1);
        expect(reading.state.closedByBack).toBe(0);
        browser.go(-1);
        await layers.settled();
        expect(reading.state.closedByBack).toBe(1);
        expect(browser.index).toBe(0);
    });

    it('一下子退过两层（长按后退选更早的）：两层都关，上面的先关', async () => {
        const { browser, layers } = setup();
        const order: string[] = [];
        layers.opened(() => order.push('reading'));
        layers.opened(() => order.push('outline'));
        await layers.settled();
        browser.go(-2);
        await layers.settled();
        expect(order).toEqual(['outline', 'reading']);
    });

    it('锁屏时两层先后关掉（下面的先关）：两条记录一起退掉', async () => {
        const { browser, layers } = setup();
        const reading = layers.opened(() => undefined);
        const outline = layers.opened(() => undefined);
        await layers.settled();
        layers.closed(reading);
        // 下面那层先关时上面那层还开着：先不退
        await layers.settled();
        expect(browser.index).toBe(2);
        layers.closed(outline);
        await layers.settled();
        expect(browser.index).toBe(0);
    });

    it('刚打开就关掉（记录还没压上）：压上之后再退掉', async () => {
        const { browser, layers } = setup();
        const ticket = layers.opened(() => undefined);
        layers.closed(ticket);
        await layers.settled();
        expect(browser.index).toBe(0);
    });

    it('关掉后马上又打开：最后只有新的那一条', async () => {
        const { browser, layers } = setup();
        const first = layers.opened(() => undefined);
        await layers.settled();
        layers.closed(first);
        const second = layer();
        layers.opened(second.close);
        await layers.settled();
        expect(browser.index).toBe(1);
        expect(browser.entries).toHaveLength(2);
        browser.go(-1);
        await layers.settled();
        expect(second.state.closedByBack).toBe(1);
    });

    it('关掉时地址已经换了：不往回退；以后走回那条旧记录时自动跳过', async () => {
        const { browser, layers } = setup();
        const ticket = layers.opened(() => undefined);
        await layers.settled();
        browser.navigate('/notes/b');
        layers.closed(ticket);
        await layers.settled();
        expect(browser.current.path).toBe('/notes/b');

        // 从 b 后退：落在 a 那条带标记的旧记录上，再退一步到 a 本身
        browser.go(-1);
        await layers.settled();
        expect(browser.index).toBe(0);
        expect(browser.current).toEqual({ path: '/notes/a', mark: null });
    });

    it('开着一层时刷新：页面上没有开着的层，留下的记录退掉，再返回就离开这一页', async () => {
        const { browser, layers } = setup();
        layers.opened(() => undefined);
        await layers.settled();
        expect(browser.index).toBe(1);

        const fresh = browser.reload();
        fresh.recover();
        await fresh.settled();
        expect(browser.index).toBe(0);
    });

    it('不在旧记录上时，刚开始用什么都不做', async () => {
        const { browser, layers } = setup();
        layers.recover();
        await layers.settled();
        expect(browser.index).toBe(0);
        expect(browser.entries).toHaveLength(1);
    });

    it('前进到返回关掉的那条记录上：跳回来，不重新打开', async () => {
        const { browser, layers } = setup();
        const reading = layer();
        layers.opened(reading.close);
        await layers.settled();
        browser.go(-1);
        await layers.settled();
        browser.go(1);
        await layers.settled();
        expect(browser.index).toBe(0);
        expect(reading.state.closedByBack).toBe(1);
    });

    it('浏览器没有退（等不到 popstate）：不反复去退', async () => {
        const { browser, layers } = setup();
        const ticket = layers.opened(() => undefined);
        await layers.settled();
        browser.stuck = true;
        layers.closed(ticket);
        await layers.settled();
        expect(browser.index).toBe(1);
        // 之后再开一层照常压记录
        browser.stuck = false;
        layers.opened(() => undefined);
        await layers.settled();
        expect(browser.index).toBe(2);
    });

    it('返回关掉的层再报一次「关了」：什么都不做', async () => {
        const { browser, layers } = setup();
        const ticket = layers.opened(() => undefined);
        await layers.settled();
        browser.go(-1);
        layers.closed(ticket);
        await layers.settled();
        expect(browser.index).toBe(0);
        expect(browser.entries).toHaveLength(2);
    });
});
