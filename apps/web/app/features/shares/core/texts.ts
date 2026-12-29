// 分享（主人侧）的界面文案：中文在 texts/zh-CN.ts，英文在 texts/en.ts，按界面语言挑一份（docs/14-web-client.md 第 9 节）。
import { pickLocale } from '../../../utils/helper/locale';
import en from './texts/en';
import zh from './texts/zh-CN';

export const SHARE_TEXT = pickLocale({ 'zh-CN': zh, en });
