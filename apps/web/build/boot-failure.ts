// 入口脚本没下载下来时（打开页面的瞬间断网、切换网络），应用没有启动，启动占位会一直转圈。
// 这段内联脚本把占位换成「页面没有加载完」和重试按钮。入口脚本下载到了、别的脚本失败的，由 app/error.vue 显示。
//
// 只认 /_nuxt/ 下应用自己的脚本：Cloudflare 会往页面里插统计脚本（也是 type="module"），被内容安全策略或浏览器扩展拦下时
// 不影响应用启动。
// 脚本放在 <head> 里、入口脚本之前，免得错过它的 error 事件；样式在 app/spa-loading-template.html。
// 应用没启动，拿不到 utils/helper/locale.ts，语言按同样的顺序在这里挑：本机记下的 → 浏览器的语言 → 英文。
import en from '../app/features/shell/core/texts/en';
import zh from '../app/features/shell/core/texts/zh-CN';

const TEXTS = {
    'zh-CN': { ...zh.loadFailed, retry: zh.retry },
    en: { ...en.loadFailed, retry: en.retry },
};

// 键名 securenote-locale 和 utils/helper/locale.ts 的 STORAGE_KEY 一致
const SOURCE = `(function (texts) {
    function locale() {
        try {
            var saved = localStorage.getItem('securenote-locale');
            if (Object.hasOwn(texts, saved)) return saved;
        } catch (e) {}
        for (var tag of navigator.languages || [navigator.language]) {
            var primary = tag.toLowerCase().split('-')[0];
            if (primary === 'zh') return 'zh-CN';
            if (primary === 'en') return 'en';
        }
        return 'en';
    }
    function show() {
        var box = document.querySelector('.sn-boot');
        if (!box) return;
        var lang = locale();
        var text = texts[lang];
        document.documentElement.lang = lang;
        var title = document.createElement('h1');
        title.textContent = text.title;
        var message = document.createElement('p');
        message.textContent = text.message;
        var retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = text.retry;
        retry.onclick = function () { location.reload(); };
        box.setAttribute('role', 'alert');
        box.removeAttribute('aria-busy');
        box.dataset.testid = 'load-failed';
        box.replaceChildren(title, message, retry);
    }
    window.addEventListener('error', function (event) {
        var target = event.target;
        if (!(target instanceof HTMLScriptElement) || target.type !== 'module') return;
        if (!target.src.startsWith(location.origin + '/_nuxt/')) return;
        if (document.querySelector('.sn-boot')) show();
        else document.addEventListener('DOMContentLoaded', show);
    }, true);
})`;

export const bootFailureScript = `${SOURCE}(${JSON.stringify(TEXTS)})`;
