// 画二维码（M13 阶段 8）：OTPWard 只给黑白方块（QrModules，原生内存里），这里一格一格画，不经过字符串，也不生成图片。
// 换手机的码、账号的码里都有秘密：方块由拿到它的页面在离开时清零（dispose）。白底、四周留 4 格空白，深色模式下照样白底
// （扫码器要深色的格子在浅色的底上）。
import 'package:cupertino_ui/cupertino_ui.dart';

import '../../domain/otp/otp_ward.dart' show QrModules;

class QrView extends StatelessWidget {
  const QrView({super.key, required this.modules, required this.label, this.size = 240});

  final QrModules modules;

  /// 读屏念的（不念内容）
  final String label;

  /// 边长（含空白）
  final double size;

  /// 四周留几格空白（规范要求至少 4 格）
  static const quiet = 4;

  @override
  Widget build(BuildContext context) => Semantics(
    label: label,
    image: true,
    child: ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: const Color(0xFFFFFFFF), borderRadius: BorderRadius.circular(12)),
        child: CustomPaint(painter: _QrPainter(modules)),
      ),
    ),
  );
}

class _QrPainter extends CustomPainter {
  _QrPainter(this.modules);

  final QrModules modules;

  @override
  void paint(Canvas canvas, Size size) {
    if (modules.disposed) return;
    final count = modules.size + QrView.quiet * 2;
    final cell = size.shortestSide / count;
    final paint = Paint()
      ..color = const Color(0xFF000000)
      ..isAntiAlias = false;
    final path = Path();
    for (var y = 0; y < modules.size; y++) {
      for (var x = 0; x < modules.size; x++) {
        if (!modules.isDark(x, y)) continue;
        // 相邻格子之间多画半个像素，免得缩放后出现细缝
        path.addRect(Rect.fromLTWH((x + QrView.quiet) * cell, (y + QrView.quiet) * cell, cell + 0.5, cell + 0.5));
      }
    }
    canvas.drawPath(path, paint);
  }

  @override
  bool shouldRepaint(_QrPainter old) => old.modules != modules;
}
