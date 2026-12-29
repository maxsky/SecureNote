// 右键菜单的状态：开没开、弹在哪里、是对着谁弹的。只管状态，菜单本身由界面库的组件来画。
//
// 这里处理了一个各平台不一样的地方。界面库判断「点在了菜单外面」的办法是：鼠标的按下和松开都不在菜单里。
// 而右键菜单弹出的时机因系统而异：Windows 是松开右键时，Linux 和 macOS 是按下右键时。
// 所以在 Linux 和 macOS 上，菜单还开着（或者还在消失的动画里）的时候再点一次右键，顺序是
// 「按下 → 菜单弹到新位置 → 松开」，那一下松开会被当成「点在了外面」，刚弹出来的菜单立刻被关掉。
// 做法：记住是哪一次按下弹出的菜单，同一次按下的松开不算数。
import { useEventListener } from '@vueuse/core';
import { shallowReactive } from 'vue';

export interface ContextMenuState<T> {
    show: boolean;
    x: number;
    y: number;
    /** 菜单是对着谁弹出来的。菜单关上之后也留着，选中菜单项的处理函数还要用它 */
    target: T | null;
}

/**
 * 记住「是哪一次按下弹出的菜单」。和界面无关，单独拿出来是为了能按各个系统的事件顺序测试它。
 */
export function createPressTracker() {
    /** 最近一次按下鼠标的时刻 */
    let lastPress = -1;
    /** 弹出菜单的那一次按下 */
    let openedBy = -2;
    return {
        /** 鼠标按下了 */
        pressed(timeStamp: number): void {
            lastPress = timeStamp;
        },
        /** 菜单弹出来了：记下是最近这一次按下弹出的 */
        opened(): void {
            openedBy = lastPress;
        },
        /** 这个「点在了外面」的事件，是不是弹出菜单的那一次按下的松开 */
        isOpeningRelease(event: Pick<Event, 'type'> | undefined): boolean {
            return event?.type === 'mouseup' && lastPress === openedBy;
        },
    };
}

export function useContextMenu<T>() {
    const menu = shallowReactive<ContextMenuState<T>>({ show: false, x: 0, y: 0, target: null });
    const tracker = createPressTracker();

    // 在捕获阶段听：别处拦住了事件的冒泡也要记到
    useEventListener(document, 'mousedown', (event) => tracker.pressed(event.timeStamp), { capture: true });

    /** 在鼠标的位置弹出菜单。接在元素的 contextmenu 事件上。 */
    function open(event: MouseEvent, target: T): void {
        event.preventDefault();
        tracker.opened();
        Object.assign(menu, { show: true, x: event.clientX, y: event.clientY, target });
    }

    /** 界面库报告「点在了菜单外面」。弹出菜单的那一次按下的松开不算。 */
    function onClickoutside(event?: Event): void {
        if (tracker.isOpeningRelease(event)) return;
        menu.show = false;
    }

    function close(): void {
        menu.show = false;
    }

    return { menu, open, onClickoutside, close };
}
