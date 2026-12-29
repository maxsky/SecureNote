// 把一段在浏览器里生成的内容存成文件：不经过服务端，内容不出现在任何请求里。

/** 把一个 Blob 交给浏览器保存成文件。 */
export function saveBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    link.click();
    // 留一点时间让浏览器开始下载，再释放
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** 下载一个文本文件（UTF-8）。 */
export function downloadTextFile(fileName: string, text: string): void {
    saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), fileName);
}
