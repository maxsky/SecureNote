// 验证码器的图标包：按 otp-icon-packs.ts 钉住的版本从上游整包取来，原样流给 App。
// 不在这里算哈希：免费计划每次请求只有 10 毫秒 CPU，6.5 MB 算一遍 SHA-256 就超了。
// App 拿到后按 GET /otp/icons 给的 SHA-256 核对（哈希写在本仓库的代码里，和在这里核对防的是同一件事：上游被换了内容）。
// 长度在这里卡死：上游不带长度、或者给多给少了，这次下载就出错，不会给 App 流过去比钉住的大小更多的字节。
import { AppError } from '../errors';
import { OTP_ICON_PACKS, type OtpIconPack } from '../otp-icon-packs';

/** 上游的地址带着版本，换了内容 App 也会拒收（哈希对不上），让 Cloudflare 的缓存留久一点，少回源 */
const UPSTREAM_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface OtpIconDownload {
    pack: OtpIconPack;
    body: ReadableStream<Uint8Array>;
}

export class OtpIconService {
    constructor(private readonly outbound: typeof fetch = fetch) {}

    list(): readonly OtpIconPack[] {
        return OTP_ICON_PACKS;
    }

    async open(id: string): Promise<OtpIconDownload> {
        const pack = OTP_ICON_PACKS.find((candidate) => candidate.id === id);
        if (!pack) throw new AppError(404, 'not_found', '没有这个图标包');

        // 先取出来再调用：Workers 里的 fetch 不能带着别的 this 调用
        const outbound = this.outbound;
        let response: Response;
        try {
            response = await outbound(pack.url, {
                redirect: 'follow',
                cf: { cacheEverything: true, cacheTtl: UPSTREAM_CACHE_TTL_SECONDS },
            } as RequestInit);
        } catch {
            throw unavailable(pack, '连不上');
        }
        if (!response.ok || !response.body) {
            await response.body?.cancel();
            throw unavailable(pack, `HTTP ${response.status}`);
        }
        // 长度对不上的一定不是钉住的那个文件，不用等 App 下载完再发现
        const length = response.headers.get('content-length');
        if (length !== null && Number(length) !== pack.size) {
            await response.body.cancel();
            throw unavailable(pack, `长度是 ${length}，应当是 ${pack.size}`);
        }
        // 上游没带长度时也一样：多了、少了都让流出错（Workers 的 FixedLengthStream，在运行时里转发，不占 CPU 时间）
        const { readable, writable } = new FixedLengthStream(pack.size);
        void response.body.pipeTo(writable).catch(() => undefined);
        return { pack, body: readable };
    }
}

const unavailable = (pack: OtpIconPack, reason: string): AppError =>
    new AppError(502, 'icon_pack_unavailable', `取不到图标包 ${pack.name} ${pack.version}：${reason}`, {
        pack: pack.id,
    });
