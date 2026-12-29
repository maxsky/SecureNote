// 页面的语言（<html lang>）跟着这次载入时定下的界面语言走：读屏软件、浏览器的翻译和断字都看它。
// 构建出来的页面里写的是 zh-CN（nuxt.config.ts），英文界面在这里改掉
import { defineNuxtPlugin } from '#app';
import { currentLocale } from '../utils/helper/locale';

export default defineNuxtPlugin(() => {
    document.documentElement.lang = currentLocale;
});
