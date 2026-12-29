// 截图按语言分两套，界面语言和示例数据都和页面一致：英文页用 assets/screenshots/en/，中文页用 assets/screenshots/zh/，
// 两边的文件名一样。放在 assets 里经过构建，产物的文件名只有 hash。怎么拍的：
// - Web 版：scripts/web-shots.mjs（对全新的本地实例登录、写进示例数据，桌面八张，手机浏览器的登录、主页、笔记三张拼成一张）；
// - App：apps/mobile/tool/site_shots.py（Android 17 模拟器上跑 integration_test/site_screens_test.dart；验证码器两张）。
// 都是 2 倍的无损 WebP（cwebp -lossless -z 9），每张只有一份：页面上的缩略图和图片预览里看的是同一张，
// 都按一半的尺寸显示，苹果的高清屏上看得清楚。Web 版拍的时候设备像素比是 2（桌面 2880×1800，显示成 1440×900）；
// App 是模拟器的原尺寸（1080×2424，显示成 540×1212）。
// 两边的示例数据是同一套（scripts/lib/samples.mjs 和那条集成测试里的）。
// 带 ?2x 导入（modules/image-size.ts），同时拿到显示的宽高：页面上先占好位置，图片预览打开前也要知道它。
import enAppEdit from '../assets/screenshots/en/app-edit.webp?2x';
import enAppHome from '../assets/screenshots/en/app-home.webp?2x';
import enAppNote from '../assets/screenshots/en/app-note.webp?2x';
import enAppOffline from '../assets/screenshots/en/app-offline.webp?2x';
import enAppOtpAdd from '../assets/screenshots/en/app-otp-add.webp?2x';
import enAppOtp from '../assets/screenshots/en/app-otp.webp?2x';
import enAppSwipe from '../assets/screenshots/en/app-swipe.webp?2x';
import enAppVideo from '../assets/screenshots/en/app-video.webp?2x';
import enDark from '../assets/screenshots/en/dark.webp?2x';
import enDiagrams from '../assets/screenshots/en/diagrams.webp?2x';
import enImages from '../assets/screenshots/en/images.webp?2x';
import enMobile from '../assets/screenshots/en/mobile.webp?2x';
import enOutline from '../assets/screenshots/en/outline.webp?2x';
import enReader from '../assets/screenshots/en/reader.webp?2x';
import enSettings from '../assets/screenshots/en/settings.webp?2x';
import enShare from '../assets/screenshots/en/share.webp?2x';
import enVault from '../assets/screenshots/en/vault.webp?2x';
import zhAppEdit from '../assets/screenshots/zh/app-edit.webp?2x';
import zhAppHome from '../assets/screenshots/zh/app-home.webp?2x';
import zhAppNote from '../assets/screenshots/zh/app-note.webp?2x';
import zhAppOffline from '../assets/screenshots/zh/app-offline.webp?2x';
import zhAppOtpAdd from '../assets/screenshots/zh/app-otp-add.webp?2x';
import zhAppOtp from '../assets/screenshots/zh/app-otp.webp?2x';
import zhAppSwipe from '../assets/screenshots/zh/app-swipe.webp?2x';
import zhAppVideo from '../assets/screenshots/zh/app-video.webp?2x';
import zhDark from '../assets/screenshots/zh/dark.webp?2x';
import zhDiagrams from '../assets/screenshots/zh/diagrams.webp?2x';
import zhImages from '../assets/screenshots/zh/images.webp?2x';
import zhMobile from '../assets/screenshots/zh/mobile.webp?2x';
import zhOutline from '../assets/screenshots/zh/outline.webp?2x';
import zhReader from '../assets/screenshots/zh/reader.webp?2x';
import zhSettings from '../assets/screenshots/zh/settings.webp?2x';
import zhShare from '../assets/screenshots/zh/share.webp?2x';
import zhVault from '../assets/screenshots/zh/vault.webp?2x';
import type { Locale } from './locale';

/** 一张截图：构建后的地址和显示的宽高（图片像素的一半） */
export type SizedImage = typeof enDark;

export interface Screenshots {
    /** Web 版：桌面的八张（显示成 1440×900）和手机浏览器的拼图 */
    web: Record<
        'diagrams' | 'outline' | 'reader' | 'share' | 'dark' | 'vault' | 'settings' | 'images' | 'mobile',
        SizedImage
    >;
    /** App：竖屏（显示成 540×1212） */
    app: Record<'home' | 'note' | 'edit' | 'video' | 'swipe' | 'offline' | 'otp' | 'otpAdd', SizedImage>;
}

export const SCREENSHOTS: Record<Locale, Screenshots> = {
    en: {
        web: {
            diagrams: enDiagrams,
            outline: enOutline,
            reader: enReader,
            share: enShare,
            dark: enDark,
            vault: enVault,
            settings: enSettings,
            images: enImages,
            mobile: enMobile,
        },
        app: {
            home: enAppHome,
            note: enAppNote,
            edit: enAppEdit,
            video: enAppVideo,
            swipe: enAppSwipe,
            offline: enAppOffline,
            otp: enAppOtp,
            otpAdd: enAppOtpAdd,
        },
    },
    'zh-CN': {
        web: {
            diagrams: zhDiagrams,
            outline: zhOutline,
            reader: zhReader,
            share: zhShare,
            dark: zhDark,
            vault: zhVault,
            settings: zhSettings,
            images: zhImages,
            mobile: zhMobile,
        },
        app: {
            home: zhAppHome,
            note: zhAppNote,
            edit: zhAppEdit,
            video: zhAppVideo,
            swipe: zhAppSwipe,
            offline: zhAppOffline,
            otp: zhAppOtp,
            otpAdd: zhAppOtpAdd,
        },
    },
};
