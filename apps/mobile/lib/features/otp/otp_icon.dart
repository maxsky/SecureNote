// 验证码器条目的图标（M13 阶段 7 第 7 步，docs/15-mobile-client.md 第 6.10 节）：按发行方在本机的图标包里找，
// 条目指定了的用指定的，找不到的、指定了首字母的画首字母色块。全都画成同样大小的圆形，两个图标包混在一起看不出来源
// （2026-12-15 看了对比图后定的）：aegis-icons 本身是圆形的彩色图标，Simple Icons 只有单色图形，画成品牌色圆底。
// SVG 用 flutter_svg：只认内嵌的 data: 图片、不取外部资源，也不执行脚本。
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../../domain/otp/icons/icon_library.dart';
import '../../domain/otp/icons/icon_pack.dart';
import '../../domain/otp/icons/otp_icons.dart';
import '../../domain/otp/otp_ward.dart';

/// 一个条目的图标：[details] 为 null（只读、还没解开）时画问号
class OtpItemIcon extends ConsumerWidget {
  const OtpItemIcon({super.key, required this.details, this.size = 40});

  final OtpItemDetails? details;
  final double size;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final details = this.details;
    if (details == null) return OtpInitialIcon(name: '?', size: size);
    final name = details.issuer.isNotEmpty ? details.issuer : details.accountName;
    final library = ref.watch(otpIconsProvider).value;
    final icon = library?.resolve(details.issuer, details.icon);
    if (icon == null) return OtpInitialIcon(name: name, size: size);
    return OtpIconImage(icon: icon, size: size, fallbackName: name);
  }
}

/// 包里的一个图标。字节从本机的包里读（读过的留在内存里，上锁时清掉）
class OtpIconImage extends ConsumerStatefulWidget {
  const OtpIconImage({super.key, required this.icon, required this.fallbackName, this.size = 40});

  final OtpIconRef icon;

  /// 读不出来、画不出来时用它的首字母
  final String fallbackName;
  final double size;

  @override
  ConsumerState<OtpIconImage> createState() => _OtpIconImageState();
}

class _OtpIconImageState extends ConsumerState<OtpIconImage> {
  Uint8List? _bytes;
  var _missing = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(OtpIconImage old) {
    super.didUpdateWidget(old);
    if (old.icon != widget.icon) _load();
  }

  void _load() {
    final icon = widget.icon;
    final cache = ref.read(otpIconCacheProvider);
    _bytes = cache.peek(icon);
    _missing = false;
    if (_bytes != null) return;
    cache.load(icon).then((bytes) {
      if (!mounted || widget.icon != icon) return;
      setState(() {
        _bytes = bytes;
        _missing = bytes == null;
      });
    });
  }

  @override
  Widget build(BuildContext context) {
    final size = widget.size;
    final bytes = _bytes;
    if (_missing) return OtpInitialIcon(name: widget.fallbackName, size: size);
    final fallback = OtpInitialIcon(name: widget.fallbackName, size: size);
    final Widget image;
    if (bytes == null) {
      // 读文件只要几毫秒，先占住位置，不先闪一下首字母
      image = SizedBox.square(dimension: size);
    } else {
      final entry = widget.icon.entry;
      image = switch (entry.kind) {
        OtpIconKind.glyph => _glyph(bytes, entry.color, fallback),
        OtpIconKind.svg => SvgPicture.memory(
          bytes,
          width: size,
          height: size,
          excludeFromSemantics: true,
          errorBuilder: (_, _, _) => fallback,
        ),
        OtpIconKind.png || OtpIconKind.jpeg => Image(
          image: _raster(bytes),
          width: size,
          height: size,
          fit: BoxFit.cover,
          gaplessPlayback: true,
          excludeFromSemantics: true,
          errorBuilder: (_, _, _) => fallback,
        ),
      };
    }
    final dark = CupertinoTheme.brightnessOf(context) == Brightness.dark;
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        clipBehavior: Clip.antiAlias,
        decoration: const BoxDecoration(shape: BoxShape.circle),
        // 深色下黑色圆底（X、Steam、GitHub）会和背景融在一起，加一圈很淡的边
        foregroundDecoration: dark
            ? BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(color: CupertinoColors.white.withValues(alpha: 0.14)),
              )
            : null,
        child: image,
      ),
    );
  }

  /// PNG、JPEG：按显示的大小解码（不按原尺寸占内存）；记进图标缓存，上锁时从 Flutter 的图片缓存里去掉
  ImageProvider _raster(Uint8List bytes) {
    final pixels = (widget.size * MediaQuery.devicePixelRatioOf(context)).ceil();
    final image = ResizeImage(MemoryImage(bytes), width: pixels, height: pixels, policy: ResizeImagePolicy.fit);
    ref.read(otpIconCacheProvider).track(image);
    return image;
  }

  /// Simple Icons 的单色图形：品牌色的圆底，浅色的品牌色配深色图形，其余配白色
  Widget _glyph(Uint8List bytes, int? color, Widget fallback) {
    final size = widget.size;
    final background = Color(0xFF000000 | (color ?? 0x8E8E93));
    final foreground = background.computeLuminance() > 0.45 ? const Color(0xFF1A1A1A) : CupertinoColors.white;
    return ColoredBox(
      color: background,
      child: Padding(
        padding: EdgeInsets.all(size * 0.225),
        child: SvgPicture.memory(
          bytes,
          colorFilter: ColorFilter.mode(foreground, BlendMode.srcIn),
          excludeFromSemantics: true,
          errorBuilder: (_, _, _) => fallback,
        ),
      ),
    );
  }
}

/// 首字母色块：按发行方挑一个颜色，深浅色下都看得清。和图标一样是圆形（2026-12-15 起，原来是圆角方块）
class OtpInitialIcon extends StatelessWidget {
  const OtpInitialIcon({super.key, required this.name, this.size = 40});

  final String name;
  final double size;

  static const _colors = [
    CupertinoColors.systemBlue,
    CupertinoColors.systemIndigo,
    CupertinoColors.systemPurple,
    CupertinoColors.systemPink,
    CupertinoColors.systemRed,
    CupertinoColors.systemOrange,
    CupertinoColors.systemGreen,
    CupertinoColors.systemTeal,
  ];

  @override
  Widget build(BuildContext context) {
    final trimmed = name.trim();
    final initial = trimmed.isEmpty ? '?' : String.fromCharCodes(trimmed.runes.take(1)).toUpperCase();
    var hash = 0;
    for (final unit in trimmed.toLowerCase().codeUnits) {
      hash = (hash * 31 + unit) & 0x7FFFFFFF;
    }
    final color = CupertinoDynamicColor.resolve(_colors[hash % _colors.length], context);
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        child: Text(
          initial,
          style: TextStyle(color: CupertinoColors.white, fontSize: size * 0.45, fontWeight: FontWeight.w600),
        ),
      ),
    );
  }
}
