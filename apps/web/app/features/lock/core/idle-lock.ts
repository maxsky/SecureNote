// 闲置自动锁屏的规则（docs/07-auth.md 第 6.1 节）。
//
// 闲置按「最后一次操作」算，同一个浏览器里这个实例的标签页共用一份（存在 localStorage，2026-12-01 定的）：
// 在哪个标签页里操作都算没闲置，放在后台没人碰的标签页不会把正在用的那个一起锁上（锁屏会同步到所有标签页）。
//
// 页面在后台时浏览器会推迟、甚至停掉定时器（手机切走、标签页被冻结、电脑休眠），定时检查可能一直没跑。
// 所以回到前台时、回来后的第一下操作时，都先按实际过去了多久判断：已经超时就锁，这一下不算操作。
// 原来用的 VueUse 的 useIdle 在标签页回到前台时就把最后操作时间重置成现在，离开再久回来也不锁。
//
// 打开页面（刷新、重新进入、新开标签页）也算一次操作，但和回来后的第一下操作一样先判断（2026-12-01 定的）：
// 距本机记下的最后操作时间已经超时就锁，没超时才算操作、重新计时。比如锁屏 10 分钟，每 5 分钟刷新一次不锁，
// 闲置超过 10 分钟再刷新就锁。手机浏览器常把后台的标签页回收、切回来时重新载入，离开之后新开标签页也一样，
// 原来打开页面就从头计时，这两种情况都不会锁。本机没有记录时（第一次用、清过网站数据）从打开时算起。
//
// 服务端也判断闲置（D39，docs/07-auth.md 第 6.1 节）：开着自动锁屏时，算作操作的那一下（包括打开页面）顺便告诉服务端，
// 最多每 2 分钟一次（2026-12-02 定的），后台同步不算。服务端距最后一次报告超过锁屏时长再加 3 分钟就把会话锁上，
// 页面关着、有人拿复制的 cookie 发请求都读不到。宽限保证网页自己先锁（先存笔记），服务端后锁。报告没发出去（断网）的，
// 下一下操作再报。
//
// 这里只有规则本身：事件、定时器、localStorage、接口由调用方接（plugins/screen-lock.client.ts），时钟也由调用方传入，
// 所以可以单独测试。

/** 共用的最后操作时间在 localStorage 里的键 */
export const LAST_ACTIVE_KEY = 'securenote-last-active';

/** 闲置多久锁屏（毫秒，0 是不自动锁）也记在本机：重新载入的页面不用等读到偏好就能判断 */
export const AUTO_LOCK_LIMIT_KEY = 'securenote-auto-lock';

/** 共用的时间最多多久写一次：操作很密时不用每次都写，几秒的误差对按分钟算的闲置没有影响 */
export const SHARE_EVERY_MS = 5_000;

/** 最多多久告诉服务端一次有操作（2026-12-02 定的）。服务端的宽限（3 分钟）按它定，改它要一起改 */
export const REPORT_EVERY_MS = 2 * 60_000;

export interface IdleLockDeps {
    now(): number;
    /** 闲置多久锁屏，毫秒；0 是不自动锁 */
    limit(): number;
    /** 现在能不能锁：登录着、还没锁 */
    active(): boolean;
    lock(): void;
    /** 别的标签页记下的最后操作时间；没有或读不到时是 null */
    readShared(): number | null;
    writeShared(at: number): void;
    /** 告诉服务端有操作。返回是否送到了（服务端回了错误也算送到）；没送到（断网）的下一下操作再报 */
    report(): Promise<boolean>;
}

export class IdleLock {
    private lastActive: number;
    private lastShared = Number.NEGATIVE_INFINITY;
    private lastReported = Number.NEGATIVE_INFINITY;

    /** 先接着本机记下的最后操作时间（没有记录时从现在算），读到闲置时长的设置后再调 opened() */
    constructor(private readonly deps: IdleLockDeps) {
        const shared = deps.readShared();
        this.lastActive = shared ?? deps.now();
        if (shared === null) this.share(this.lastActive);
    }

    /** 最后一次操作的时间：这个标签页和别的标签页里较晚的那个 */
    lastActivity(): number {
        return Math.max(this.lastActive, this.deps.readShared() ?? Number.NEGATIVE_INFINITY);
    }

    /** 已经闲置超时就锁屏，返回是否锁了。定时检查、回到前台、读到闲置时长的设置时调用 */
    check(): boolean {
        const limit = this.deps.limit();
        if (limit <= 0 || !this.deps.active()) return false;
        if (this.deps.now() - this.lastActivity() < limit) return false;
        this.deps.lock();
        return true;
    }

    /**
     * 打开了页面（刷新、重新进入、新开标签页）：距记下的最后操作时间已经超时就锁，没超时算一次操作。
     * 要在读到闲置时长的设置之后调用，之前不知道闲置多久锁
     */
    opened(): void {
        this.activity();
    }

    /** 有一次键盘、鼠标、触摸操作。离开太久之后回来的第一下先锁屏，不算操作 */
    activity(): void {
        if (this.check()) return;
        this.lastActive = this.deps.now();
        this.share(this.lastActive);
        this.report(this.lastActive);
    }

    /**
     * 解锁成功：算一次操作，马上告诉别的标签页（它们接着会重新载入）。不能只靠解锁时的键盘、鼠标操作：
     * 那几下可能被节流掉（锁屏后不到一秒就用 Passkey、密码管理器填好就点），解锁之后会立刻又被锁上
     */
    unlocked(): void {
        this.lastActive = this.deps.now();
        this.share(this.lastActive, true);
        // 服务端把解锁记为一次操作，不用另外报
        this.lastReported = this.lastActive;
    }

    /** 开着自动锁屏、离上次报告满 2 分钟时告诉服务端。锁着时（输入主密码）不报，解锁才算。没送到就当没报过 */
    private report(at: number): void {
        if (this.deps.limit() <= 0 || !this.deps.active() || at - this.lastReported < REPORT_EVERY_MS) return;
        this.lastReported = at;
        void this.deps.report().then((delivered) => {
            if (!delivered && this.lastReported === at) this.lastReported = Number.NEGATIVE_INFINITY;
        });
    }

    private share(at: number, now = false): void {
        if (!now && at - this.lastShared < SHARE_EVERY_MS) return;
        this.lastShared = at;
        this.deps.writeShared(at);
    }
}
