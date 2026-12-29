// 恢复密钥的显示与抄写确认（docs/06-crypto-spec.md 第 4.1 节）。创建向导和「重新生成恢复密钥」共用。
//
// 四种保存方式全部在浏览器里完成：这里不发任何请求，恢复密钥不经过服务端。
import { useClipboard } from '@vueuse/core';
import { computed, type Ref, ref, watch } from 'vue';
import { useNotify } from '../../shell/core/notify';
import { downloadTextFile } from '../../../utils/helper/download';
import { printInFrame } from '../../../utils/helper/print';
import {
    RECOVERY_KEY_CLASS,
    RECOVERY_KEY_GROUP_STYLE,
    RECOVERY_KEY_NUMBER_COLOR,
    recoveryKeyCells,
    recoveryKeyGridCss,
} from './recovery-key-layout';
import { buildRecoverySheet, matchesGroup, pickConfirmGroups, type RecoverySheet } from './recovery-sheet';
import { VAULT_TEXT } from './texts';

/**
 * 打印用的样式：白纸黑字。恢复密钥和屏幕上同一套格子（recovery-key-layout.ts），字号大一点；
 * 按 A4 的宽度是 3 列
 */
const SHEET_STYLE = `
body { margin: 0; padding: 24px; color: #000; background: #fff; font: 14px/1.6 system-ui, sans-serif; }
h1 { font-size: 20px; margin: 0 0 16px; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #999; padding: 8px 12px; text-align: left; vertical-align: top; }
th { width: 6em; white-space: nowrap; font-weight: 600; }
ul { padding-left: 20px; }
${recoveryKeyGridCss()}
.${RECOVERY_KEY_CLASS.root} { font-size: 18px; padding: 4px 0; ${RECOVERY_KEY_NUMBER_COLOR}: #555; }
`;

/** 把「恢复密钥单」写进打印用的页面。 */
function fillSheet(doc: Document, sheet: RecoverySheet): void {
    const element = <K extends keyof HTMLElementTagNameMap>(tag: K, content?: string) => {
        const node = doc.createElement(tag);
        if (content !== undefined) node.textContent = content;
        return node;
    };
    doc.title = sheet.title;
    doc.head.append(element('style', SHEET_STYLE));
    const table = element('table');
    sheet.fields.forEach((field, index) => {
        const row = element('tr');
        const value = element('td');
        if (index === 0) {
            // 第一项是恢复密钥：和屏幕上同一套格子，带序号、不带组间的短横线；一格不换行，一组不会被拆到两行（抄写时容易看错）
            const root = element('div');
            root.className = RECOVERY_KEY_CLASS.root;
            const grid = element('div');
            grid.className = RECOVERY_KEY_CLASS.grid;
            for (const cell of recoveryKeyCells(field.value)) {
                const box = element('div');
                box.className = RECOVERY_KEY_CLASS.cell;
                const no = element('span', String(cell.no));
                no.className = RECOVERY_KEY_CLASS.number;
                const group = element('span', cell.group);
                group.className = RECOVERY_KEY_CLASS.group;
                box.append(no, group);
                grid.append(box);
            }
            root.append(grid);
            value.append(root);
        } else {
            value.textContent = field.value;
        }
        row.append(element('th', field.label), value);
        table.append(row);
    });
    const notes = element('ul');
    notes.append(...sheet.notes.map((note) => element('li', note)));
    doc.body.append(element('h1', sheet.title), table, notes);
}

/** 显示恢复密钥，以及下载、打印、复制、用自己的邮件应用发送。 */
export function useRecoveryKeyPanel(recoveryKey: Ref<string>) {
    const text = VAULT_TEXT.recovery;
    const notify = useNotify();
    // legacy：浏览器不给剪贴板权限时退回到老的复制办法
    const clipboard = useClipboard({ legacy: true });
    /** 单子上的「生成日期」：恢复密钥生成的那一刻 */
    const generatedAt = Date.now();

    const sheet = computed(() =>
        buildRecoverySheet({ recoveryKey: recoveryKey.value, origin: window.location.origin, generatedAt }),
    );
    /** 显示用的格子（recovery-key-layout.ts）：交给 vault/ui/RecoveryKeyGrid.vue 排 */
    const cells = computed(() => recoveryKeyCells(recoveryKey.value));

    function download(): void {
        downloadTextFile(sheet.value.fileName, sheet.value.text);
    }

    /** 打印一页「恢复密钥单」：放在一个看不见的 iframe 里打印，页面上别的东西不出现在纸上 */
    function print(): void {
        const current = sheet.value;
        printInFrame((doc) => fillSheet(doc, current));
    }

    async function copy(): Promise<void> {
        try {
            await clipboard.copy(recoveryKey.value);
            notify.success(text.copied);
        } catch {
            notify.error(text.copyFailed);
        }
    }

    return { text, sheet, cells, groupStyle: RECOVERY_KEY_GROUP_STYLE, download, print, copy };
}

/** 抄写确认：随机挑几组，要求照着保存的那一份输入。 */
export function useRecoveryKeyConfirm(recoveryKey: Ref<string>) {
    const text = VAULT_TEXT.recovery;
    /** 要输入的是第几组（从 0 开始） */
    const picks = ref<number[]>([]);
    const inputs = ref<string[]>([]);
    const wrong = ref<boolean[]>([]);

    function reset(): void {
        picks.value = recoveryKey.value === '' ? [] : pickConfirmGroups();
        inputs.value = picks.value.map(() => '');
        wrong.value = picks.value.map(() => false);
    }
    // 换了一把恢复密钥就重新挑
    watch(recoveryKey, reset, { immediate: true });

    /** 核对输入。全部对上返回 true；对不上的那几组标出来。 */
    function check(): boolean {
        wrong.value = picks.value.map((index, at) => !matchesGroup(recoveryKey.value, index, inputs.value[at] ?? ''));
        return wrong.value.every((item) => !item);
    }

    return {
        text,
        picks,
        inputs,
        wrong,
        check,
        reset,
        labelOf: (index: number) => text.group(index + 1),
    };
}
