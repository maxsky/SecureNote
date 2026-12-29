// 集成测试要上传的视频：电脑上的 tool/samples.py 用 ffmpeg 现生成（仓库里不放二进制样例），测试打印
// `SNPUSH <包名> <名字>`，tool/screens.py 看到后把文件写进 App 的 cache/samples/。所以带视频的测试要经 tool/screens.py 跑，
// 电脑上要装 ffmpeg。图片见 sample_media.dart（在设备上现画）。
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path_provider/path_provider.dart';

const _package = 'cc.maxsky.securenote';

/// 电脑推过来的样例文件（名字见 tool/samples.py 的 RECIPES）
Future<File> hostSample(String name) async {
  final file = File('${(await getTemporaryDirectory()).path}/samples/$name');
  if (file.existsSync()) return file;
  // ignore: avoid_print
  print('SNPUSH $_package $name');
  final deadline = DateTime.now().add(const Duration(seconds: 60));
  while (!file.existsSync()) {
    if (DateTime.now().isAfter(deadline)) {
      fail('sample $name was not pushed: run the test through tool/screens.py, with ffmpeg installed');
    }
    await Future<void>.delayed(const Duration(milliseconds: 200));
  }
  return file;
}
