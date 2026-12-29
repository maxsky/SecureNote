// 定期备份、导出与导入的界面文案：中文在 texts/zh-CN.ts，英文在 texts/en.ts，按界面语言挑一份（docs/14-web-client.md 第 9 节）。
import { pickLocale } from '../../../utils/helper/locale';
import en from './texts/en';
import zh from './texts/zh-CN';

const TEXT = pickLocale({ 'zh-CN': zh, en });

export const BACKUP_TEXT = TEXT.backup;

/** 「导出与导入」分区的文案。 */
export const TRANSFER_TEXT = TEXT.transfer;
