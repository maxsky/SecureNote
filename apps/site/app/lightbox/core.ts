// PhotoSwipe 的核心和样式：点开截图时才载入（useLightbox.ts 的 pswpModule），首屏不下载。
// 两份样式按这里的顺序进同一个文件，lightbox.css 盖在 PhotoSwipe 自带的上面
import 'photoswipe/style.css';
import './lightbox.css';

export { default } from 'photoswipe';
