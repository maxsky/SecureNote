// 屏蔽右键菜单和开发者工具。规则和它只是「挡住随手查看」的说明见 features/shell/core/devtools-guard.ts。
import { defineNuxtPlugin } from '#app';
import { watch } from 'vue';
import {
    devtoolsDetector,
    devtoolsGuardEnabled,
    devtoolsOpen,
    isDevtoolsShortcut,
    keepsNativeMenu,
    useDebugMode,
} from '../features/shell/core/devtools-guard';

export default defineNuxtPlugin(() => {
    // 调试模式打开时这些都不生效（只对当前这次登录）
    const debug = useDebugMode().enabled;
    // 右键：笔记和文件夹上自己的菜单在元素上处理，这里只拦浏览器自己的那个。本地开发时不拦
    if (!import.meta.dev) {
        document.addEventListener('contextmenu', (event) => {
            if (!debug.value && !keepsNativeMenu(event.target)) event.preventDefault();
        });
    }
    if (!devtoolsGuardEnabled(import.meta.dev)) return;

    window.addEventListener(
        'keydown',
        (event) => {
            if (!debug.value && isDevtoolsShortcut(event)) event.preventDefault();
        },
        { capture: true },
    );

    // 检测放在首屏之后再加载，不占首屏的体积
    window.setTimeout(() => {
        void import('disable-devtool').then(({ default: disableDevtool }) => {
            const { DetectorType } = disableDevtool;
            disableDevtool({
                // 右键自己管：输入框和编辑器里要保留浏览器的菜单
                disableMenu: false,
                clearLog: false,
                // 不用按窗口尺寸判断的那种：侧边栏、缩放都会让它误判。
                // 按往控制台输出有多慢判断的（Performance）要留着：新版 Chrome 里别的几种都已经不灵了，只有它能发现开着的开发者工具。
                // 它在被自动化工具连着的浏览器里会误判（控制台的输出要经过调试协议），那种场合整个检测本来就关着
                detectors: [
                    DetectorType.RegToString,
                    DetectorType.DefineId,
                    DetectorType.DateToString,
                    DetectorType.FuncToString,
                    DetectorType.Debugger,
                    DetectorType.Performance,
                    DetectorType.DebugLib,
                ],
                // 给了回调就不会关掉或跳转页面：没保存的内容还在，关掉开发者工具就能接着用
                ondevtoolopen: (type) => {
                    devtoolsDetector.value = type;
                    devtoolsOpen.value = true;
                },
                ondevtoolclose: () => {
                    devtoolsOpen.value = false;
                },
            });
            // 调试模式打开时暂停检测（它自己的按键拦截也跟着停）
            watch(
                debug,
                (on) => {
                    disableDevtool.isSuspend = on;
                    if (on) devtoolsOpen.value = false;
                },
                { immediate: true },
            );
            // 标记一下检测已经开始了，排查问题时在页面上看得到
            document.documentElement.dataset.devtoolsGuard = disableDevtool.isRunning ? 'on' : 'off';
        });
    }, 1000);
});
