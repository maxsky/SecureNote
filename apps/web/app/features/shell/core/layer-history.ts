// 手机网页上盖在页面上的一层（全屏阅读、目录的弹层）和「返回」（D49，2026-12-19 定的）：开着时返回
// （浏览器的后退、Android 的返回键、iOS 的侧滑）先关掉它，再返回才离开这一页。
//
// 做法：一层打开时往浏览器历史里压一条同一地址的记录，记录上带着这一层的标记。返回时浏览器退回下面那条，
// 这里收到 popstate，比标记在不在，把已经退过去的那几层关掉。用按钮、Esc 关掉，或者因为锁屏、换笔记自动关掉的，
// 把它压的记录退掉（后退几步），不留多余的后退步。
// 退不掉的（关掉时地址已经换了）和刷新前留下的记录还在历史里：以后走到它们上面时（标记对不上任何开着的层），
// 再退一步跳过去。
//
// 这里只管流程，浏览器的历史从参数里来（useCloseOnBack.ts 接到路由上），所以可以直接测试。
// 读写历史都是异步的，一次只做一件事：压记录、后退排着队做，做完一件再看下一件该做什么。

export interface LayerHistoryPort {
    /** 当前这条历史记录上的标记。不是这里压的、或者地址已经不是压的时候那个的，算没有 */
    currentMark(): string | null;
    /** 压一条同一地址的记录，带上标记。返回压上了没有（路由拒绝了就没有） */
    push(mark: string): Promise<boolean>;
    /** 后退几步，浏览器退到了（popstate 之后）才算完。返回退了没有（等了一阵也没动静的算没有） */
    back(steps: number): Promise<boolean>;
}

/** 一层打开时拿到的凭据，关掉时交回来 */
export interface LayerTicket {
    readonly mark: string;
}

interface OpenLayer extends LayerTicket {
    /** 返回时怎么关掉它 */
    close(): void;
    /** 为它压过记录（压上之后历史又变了也不再压） */
    pushed: boolean;
}

export function createLayerHistory(history: LayerHistoryPort, newMark: () => string) {
    /** 开着的层，按打开的顺序 */
    const open: OpenLayer[] = [];
    /** 这里压的、还在当前位置及以下的记录（标记），从下到上 */
    let records: string[] = [];
    /** 落在了留下的旧记录上，要再退一步 */
    let skipStale = false;
    /** 正在排队做事；做的时候又有了新情况，做完再看一遍 */
    let running: Promise<void> | null = null;
    let again = false;

    const isOpen = (mark: string) => open.some((layer) => layer.mark === mark);

    /** 做一件该做的事，返回做了没有。没有可做的了就停 */
    async function step(): Promise<boolean> {
        const current = history.currentMark();
        if (skipStale) {
            skipStale = false;
            if (current !== null && !records.includes(current)) {
                await history.back(1);
                return true;
            }
        }
        // 最上面几条记录的层已经关了：退掉
        let closed = 0;
        while (closed < records.length && !isOpen(records[records.length - 1 - closed]!)) closed++;
        if (closed > 0) {
            // 退成了的话，popped() 已经把这几条去掉了
            if (current === records.at(-1) && (await history.back(closed))) return true;
            // 当前已经不在最上面那条上（地址换了），或者浏览器没有退：不再管它们，留在历史里，以后走到时跳过
            records = [];
            return true;
        }
        // 开着、还没压记录的层：压一条
        const next = open.find((layer) => !layer.pushed);
        if (!next) return false;
        next.pushed = true;
        if (await history.push(next.mark)) records.push(next.mark);
        return true;
    }

    function schedule(): void {
        if (running) {
            again = true;
            return;
        }
        running = (async () => {
            try {
                do {
                    again = false;
                    while (await step());
                } while (again);
            } finally {
                running = null;
            }
        })();
    }

    return {
        /** 一层打开了。close：用户返回时怎么关掉它 */
        opened(close: () => void): LayerTicket {
            const layer: OpenLayer = { mark: newMark(), close, pushed: false };
            open.push(layer);
            schedule();
            return layer;
        },
        /** 这一层关掉了（不管为什么）。返回时这里关掉的也会调到，那时什么都不用做 */
        closed(ticket: LayerTicket): void {
            const at = open.findIndex((layer) => layer.mark === ticket.mark);
            if (at === -1) return;
            open.splice(at, 1);
            schedule();
        },
        /** 浏览器的后退、前进（popstate）：退到了哪条记录下面，那几条的层就关掉（上面的先关） */
        popped(): void {
            const current = history.currentMark();
            const at = current === null ? -1 : records.lastIndexOf(current);
            if (current !== null && at === -1) skipStale = true;
            const gone = records.slice(at + 1).reverse();
            records = records.slice(0, at + 1);
            for (const mark of gone) {
                const index = open.findIndex((layer) => layer.mark === mark);
                if (index === -1) continue;
                const [layer] = open.splice(index, 1);
                layer!.close();
            }
            schedule();
        },
        /** 刚开始用时：当前就在留下的旧记录上（开着一层时刷新了页面），先退一步 */
        recover(): void {
            if (history.currentMark() === null) return;
            skipStale = true;
            schedule();
        },
        /** 排着队的事都做完（测试用） */
        async settled(): Promise<void> {
            while (running) await running;
        },
    };
}

export type LayerHistory = ReturnType<typeof createLayerHistory>;
