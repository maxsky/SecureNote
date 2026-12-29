// 右键菜单在各个系统上的事件顺序不同（Windows 松开右键时弹出，Linux 和 macOS 按下时弹出）。
// 这里按两种顺序各走一遍，确认菜单不会被「弹出它的那一次按下的松开」关掉，而别处的点击照常关掉它。
import { describe, expect, it } from 'vitest';
import { createPressTracker } from '../app/utils/helper/context-menu';

/**
 * 模拟界面库对「点在了菜单外面」的判断（evtd 的做法）：
 * 菜单在页面上的时候，鼠标的按下和松开都不在菜单里，就在松开时报告一次。
 * 菜单还没画出来时发生的按下不算：那时候它还没开始听。
 */
/** guarded 为假时模拟原来的写法：不区分是哪一次松开 */
function setup(guarded = true) {
    const tracker = createPressTracker();
    let show = false;
    /** 菜单的元素在页面上（包括正在消失的动画期间） */
    let mounted = false;
    let downOutside = false;
    let clock = 0;

    const onClickoutside = (event: { type: string }) => {
        if (guarded && tracker.isOpeningRelease(event)) return;
        show = false;
    };
    return {
        shown: () => show,
        /** 在菜单外面按下鼠标 */
        down() {
            tracker.pressed(++clock);
            if (mounted) downOutside = true;
        },
        /** 在菜单外面松开鼠标 */
        up() {
            if (mounted && downOutside) onClickoutside({ type: 'mouseup' });
            downOutside = false;
        },
        /** contextmenu 事件：弹出菜单 */
        contextmenu() {
            tracker.opened();
            show = true;
            mounted = true;
        },
        /** 选了菜单里的一项：菜单关上，但消失的动画还没放完，元素还在 */
        select() {
            show = false;
        },
        /** 消失的动画放完了 */
        animationEnd() {
            if (!show) {
                mounted = false;
                downOutside = false;
            }
        },
    };
}

const windowsRightClick = (t: ReturnType<typeof setup>) => (t.down(), t.up(), t.contextmenu());
const linuxRightClick = (t: ReturnType<typeof setup>) => (t.down(), t.contextmenu(), t.up());
const leftClick = (t: ReturnType<typeof setup>) => (t.down(), t.up());

describe.each([
    ['Windows：松开右键时弹出菜单', windowsRightClick],
    ['Linux 和 macOS：按下右键时弹出菜单', linuxRightClick],
])('%s', (_name, rightClick) => {
    it('第一次按右键：菜单弹出并留在那里', () => {
        const t = setup();
        rightClick(t);
        expect(t.shown()).toBe(true);
    });

    it('菜单开着时在另一处按右键：菜单移过去，不会被关掉', () => {
        const t = setup();
        rightClick(t);
        rightClick(t);
        expect(t.shown()).toBe(true);
    });

    it('选了一项之后紧接着再按右键（上一个菜单还在消失的动画里）：新的菜单留在那里', () => {
        const t = setup();
        rightClick(t);
        t.select();
        rightClick(t);
        expect(t.shown()).toBe(true);
        t.animationEnd();
        expect(t.shown()).toBe(true);
    });

    it('在别处点一下左键：菜单关掉', () => {
        const t = setup();
        rightClick(t);
        leftClick(t);
        expect(t.shown()).toBe(false);
    });

    it('关掉之后再按右键，又能正常弹出和关掉', () => {
        const t = setup();
        rightClick(t);
        leftClick(t);
        t.animationEnd();
        rightClick(t);
        expect(t.shown()).toBe(true);
        leftClick(t);
        expect(t.shown()).toBe(false);
    });
});

describe('没有这个处理时（原来的写法：只要报告「点在了外面」就关菜单）', () => {
    it('Windows 的事件顺序下没有问题', () => {
        const t = setup(false);
        windowsRightClick(t);
        t.select();
        windowsRightClick(t);
        expect(t.shown()).toBe(true);
    });

    it('Linux 的事件顺序下，紧接着的第二次右键会把刚弹出的菜单关掉：这就是要修的问题', () => {
        const t = setup(false);
        linuxRightClick(t);
        expect(t.shown()).toBe(true);
        t.select();
        linuxRightClick(t);
        expect(t.shown()).toBe(false);
    });
});
