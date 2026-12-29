// 带 ?2x 导入的 WebP 截图（modules/image-size.ts）：构建后的地址和显示的宽高（CSS 像素，图片像素的一半）
declare module '*.webp?2x' {
    const image: { readonly src: string; readonly width: number; readonly height: number };
    export default image;
}
