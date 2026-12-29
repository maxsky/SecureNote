# 集成测试用的样例视频、图片，在电脑上用 ffmpeg 现生成（仓库里不放二进制文件），放在 build/samples/，已有的不再生成。
# tool/screens.py 看到测试打印的 `SNPUSH <包名> <名字>` 时调这里，再把文件推进 App 的缓存目录。
# 要先装好 ffmpeg（带 libx264），在 PATH 里。单独跑可以看生成的结果：
#   uv run --no-project python3.13 tool/samples.py portrait.mp4 meeting.mp4 chunks.mp4
import subprocess
import sys
from pathlib import Path

DIR = Path(__file__).resolve().parent.parent / 'build' / 'samples'

FFMPEG = ['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error']
H264 = ['-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '30']
AAC = ['-c:a', 'aac', '-b:a', '64k']


def sine(frequency: int, seconds: int) -> list[str]:
    return ['-f', 'lavfi', '-i', f'sine=frequency={frequency}:sample_rate=48000:duration={seconds}']


def portrait(target: Path) -> None:
    """像手机竖着拍的：画面按 1280×720 存，带 90 度旋转（显示成 720×1280）；H.264 High，有 B 帧，30 帧，4 秒，
    带 AAC 音轨；索引（moov）在文件末尾，和手机录像一样，播放器要按 Range 先读末尾"""
    plain = target.with_suffix('.plain.mp4')
    subprocess.run(
        [*FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=4', *sine(440, 4),
         *H264, '-bf', '2', '-g', '30', *AAC, '-shortest', str(plain)],
        check=True,
    )
    # 只改显示矩阵，不重新编码
    subprocess.run([*FFMPEG, '-display_rotation', '-90', '-i', str(plain), '-c', 'copy', str(target)], check=True)
    plain.unlink()


def meeting(target: Path) -> None:
    """截图用的横拍录像：1280×720，8 秒，渐变的底色加上左上角的时间码（底下会被播放控件挡住），带音轨，索引在开头"""
    video = (
        'gradients=s=1280x720:r=30:d=8:c0=0x2F6FED:c1=0x6FD3C2:c2=0xF5A623:nb_colors=3:speed=0.015,'
        "drawtext=font=Sans:text='%{pts\\:hms}':fontsize=64:fontcolor=white@0.9:x=48:y=40"
    )
    subprocess.run(
        [*FFMPEG, '-f', 'lavfi', '-i', video, *sine(330, 8), *H264, *AAC, '-movflags', '+faststart', '-shortest',
         str(target)],
        check=True,
    )


def chunks(target: Path) -> None:
    """私密附件用的、跨好几块密文的视频（密文按 1 MiB 一块，M11 阶段 6）：1280×720，12 秒，固定 2 Mbps 左右
    （约 3 MB），带音轨，索引在末尾：拖到后面时播放器要的是后面几块"""
    subprocess.run(
        [*FFMPEG, '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=12', *sine(523, 12),
         '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-preset', 'veryfast',
         '-b:v', '2M', '-maxrate', '2M', '-bufsize', '4M', '-g', '30', *AAC, '-shortest', str(target)],
        check=True,
    )


def photo(colors: str, size: str, codec: list[str]):
    """接收分享用的图片（M12 阶段 6）：渐变的一张，像手机拍的照片那样大小"""

    def make(target: Path) -> None:
        subprocess.run(
            [*FFMPEG, '-f', 'lavfi', '-i', f'gradients=s={size}:{colors}:nb_colors=3:seed=7', '-frames:v', '1', *codec,
             str(target)],
            check=True,
        )

    return make


RECIPES = {
    'portrait.mp4': portrait,
    'meeting.mp4': meeting,
    'chunks.mp4': chunks,
    'sunset.jpg': photo('c0=0xF5A623:c1=0xE5527A:c2=0x5B3FA8', '1600x1200', ['-q:v', '4', '-f', 'image2']),
    'harbor.jpg': photo('c0=0x2F6FED:c1=0x6FD3C2:c2=0xF4F1E8', '1200x1600', ['-q:v', '4', '-f', 'image2']),
    'diagram.png': photo('c0=0x1F2937:c1=0x10B981:c2=0xFDE68A', '960x640', ['-f', 'image2']),
}


def ensure(name: str) -> Path:
    """生成好的样例文件；不认识的名字报错"""
    if name not in RECIPES:
        raise KeyError(f'unknown sample {name}; known: {", ".join(RECIPES)}')
    target = DIR / name
    if not target.exists():
        DIR.mkdir(parents=True, exist_ok=True)
        partial = target.with_name(f'.{name}')
        RECIPES[name](partial)
        partial.rename(target)
        print(f'[samples] generated {name} ({target.stat().st_size} bytes)', flush=True)
    return target


if __name__ == '__main__':
    for arg in sys.argv[1:]:
        print(ensure(arg))
