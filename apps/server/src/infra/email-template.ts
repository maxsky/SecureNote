// 通知邮件的模板（docs/16-deployment.md 第 5.3 节）。不引入模板库：打进 Worker 的东西越少越好。
//
// 邮件客户端只认表格布局和内联样式，所以整封信是几层表格，样式全部写在元素上。
// 深色模式：支持的客户端（Apple Mail、iOS 邮件等）按 prefers-color-scheme 换成下面 <style> 里的颜色，
// 那些规则要带 !important 才盖得过内联样式；不支持的客户端保持浅色，照样能读。
// 同一封信另附纯文本版本，给不显示 HTML 的客户端。插入的每一个值都经过转义。

export interface EmailContent {
    /** <html lang> */
    lang: string;
    subject: string;
    title: string;
    /** 一两句说明 */
    intro: string;
    /** 「项目：数值」 */
    rows: [label: string, value: string][];
    /** 醒目的一句提醒，比如「今天的通知已达上限」 */
    note?: string;
    action: { label: string; url: string };
    /** 页脚：为什么收到这封邮件、在哪里关掉 */
    footer: string[];
}

export interface RenderedEmail {
    subject: string;
    html: string;
    text: string;
}

const FONT =
    "-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',Roboto,Helvetica,Arial,sans-serif";

/** 颜色和应用的界面一致（apps/web/app/features/shell/core/theme.ts） */
const LIGHT = {
    page: '#f4f5f7',
    card: '#ffffff',
    border: '#e4e6ea',
    text: '#1f2329',
    muted: '#6b6f76',
    primary: '#2f6fed',
    noteBg: '#fff7e6',
    noteText: '#8a5a00',
};

const DARK_STYLE = `@media (prefers-color-scheme: dark) {
  .sn-page { background-color: #18181c !important; }
  .sn-card { background-color: #232329 !important; border-color: #34343b !important; }
  .sn-text { color: #e8e8ec !important; }
  .sn-muted { color: #9d9da6 !important; }
  .sn-rule { border-color: #34343b !important; }
  .sn-note { background-color: #3a2f14 !important; color: #f2c66d !important; }
}`;

export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** 主题里不能有换行：发信接口会拒绝，也能防止有人借值插入邮件头 */
const oneLine = (value: string): string => value.replace(/[\r\n]+/g, ' ').trim();

export function renderEmail(content: EmailContent): RenderedEmail {
    const e = escapeHtml;
    const c = LIGHT;
    const rows = content.rows
        .map(
            ([label, value]) => `<tr>
<td class="sn-muted sn-rule" style="padding:10px 12px 10px 0;width:36%;vertical-align:top;border-bottom:1px solid ${c.border};font:400 14px/20px ${FONT};color:${c.muted};">${e(label)}</td>
<td class="sn-text sn-rule" style="padding:10px 0;vertical-align:top;border-bottom:1px solid ${c.border};font:400 14px/20px ${FONT};color:${c.text};word-break:break-word;">${e(value)}</td>
</tr>`,
        )
        .join('\n');
    const note = content.note
        ? `<p class="sn-note" style="margin:20px 0 0;padding:12px 14px;border-radius:8px;background-color:${c.noteBg};font:400 14px/22px ${FONT};color:${c.noteText};">${e(content.note)}</p>`
        : '';
    const footer = content.footer.map((line) => `<p style="margin:0 0 6px;">${e(line)}</p>`).join('\n');

    const html = `<!doctype html>
<html lang="${e(content.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${e(content.subject)}</title>
<style>
${DARK_STYLE}
</style>
</head>
<body class="sn-page" style="margin:0;padding:0;background-color:${c.page};">
<div style="display:none;max-height:0;overflow:hidden;">${e(content.intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="sn-page" style="background-color:${c.page};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td class="sn-muted" style="padding:0 4px 12px;font:600 14px/20px ${FONT};color:${c.muted};">SecureNote</td></tr>
<tr><td class="sn-card" style="padding:28px;border:1px solid ${c.border};border-radius:12px;background-color:${c.card};">
<h1 class="sn-text" style="margin:0 0 12px;font:600 20px/28px ${FONT};color:${c.text};">${e(content.title)}</h1>
<p class="sn-text" style="margin:0 0 20px;font:400 15px/24px ${FONT};color:${c.text};">${e(content.intro)}</p>
${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="sn-rule" style="border-top:1px solid ${c.border};">\n${rows}\n</table>` : ''}
${note}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;">
<tr><td style="border-radius:8px;background-color:${c.primary};"><a href="${e(content.action.url)}" style="display:inline-block;padding:10px 20px;border-radius:8px;font:600 14px/20px ${FONT};color:#ffffff;text-decoration:none;">${e(content.action.label)}</a></td></tr>
</table>
</td></tr>
<tr><td class="sn-muted" style="padding:16px 4px 0;font:400 12px/18px ${FONT};color:${c.muted};">
${footer}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;

    const text = [
        content.title,
        '',
        content.intro,
        ...(content.rows.length > 0 ? ['', ...content.rows.map(([label, value]) => `${label}: ${value}`)] : []),
        ...(content.note ? ['', content.note] : []),
        '',
        `${content.action.label}: ${content.action.url}`,
        '',
        '--',
        ...content.footer,
        '',
    ].join('\n');

    return { subject: oneLine(content.subject), html, text };
}
