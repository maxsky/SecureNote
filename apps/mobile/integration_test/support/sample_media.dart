// 集成测试要上传的图片，在设备上现生成（不放二进制的样例文件）：dart:ui 画一张有色块的图。视频见 host_samples.dart（电脑上用 ffmpeg 生成）。
import 'dart:typed_data';
import 'dart:ui' as ui;

/// 一张 [width]×[height] 的 PNG：四个色块，中间一条斜线
Future<Uint8List> samplePng(int width, int height) async {
  final recorder = ui.PictureRecorder();
  final canvas = ui.Canvas(recorder);
  final w = width.toDouble();
  final h = height.toDouble();
  final colors = [0xFF2F6FED, 0xFFF5A623, 0xFF2EBD6B, 0xFFE5484D];
  for (var i = 0; i < 4; i++) {
    canvas.drawRect(
      ui.Rect.fromLTWH((i % 2) * w / 2, (i ~/ 2) * h / 2, w / 2, h / 2),
      ui.Paint()..color = ui.Color(colors[i]),
    );
  }
  canvas.drawLine(
    ui.Offset.zero,
    ui.Offset(w, h),
    ui.Paint()
      ..color = const ui.Color(0xFFFFFFFF)
      ..strokeWidth = h / 20,
  );
  final image = await recorder.endRecording().toImage(width, height);
  final data = await image.toByteData(format: ui.ImageByteFormat.png);
  return data!.buffer.asUint8List();
}
