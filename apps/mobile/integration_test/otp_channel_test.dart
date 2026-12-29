// 验证码器的平台通道在 Activity 重建时（安全审查 A-10，android/.../OtpChannel.kt）：选文件、选位置新建文件、选图片的
// 系统界面开着时，App 自己的 Activity 被系统重建（换壁纸、改主题色；这里在电脑上打开系统的「粗体文字」，清单的
// configChanges 里没有它，回到 App 时 Activity 被重建），结果交给新的 Activity，Dart 那边照样收到（这里按返回键取消，
// 收到 null），不会一直等着（等着的话验证码器、应用锁一直当作开着系统界面，离开 App 都按 15 分钟才锁）。
// 不起实例，直接用真的平台通道。
//
//   uv run --no-project python3.13 tool/screens.py -- flutter test integration_test/otp_channel_test.dart -d emulator-5554
//
// 结束时关掉「粗体文字」（失败时也关）。
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/platform/otp_platform.dart';

const package = 'cc.maxsky.securenote';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('系统界面开着时 Activity 被重建：选文件、新建文件、选图片的结果照样回来', (tester) async {
    await tester.pumpWidget(const Directionality(textDirection: TextDirection.ltr, child: Text('otp-channel')));
    final temp = await getTemporaryDirectory();
    var queries = 0;

    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'h${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      final deadline = DateTime.now().add(const Duration(minutes: 2));
      while (!file.existsSync()) {
        if (DateTime.now().isAfter(deadline)) fail('host $query timed out (run the test through tool/screens.py)');
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    final platform = ChannelOtpPlatform();
    try {
      for (final (name, open) in <(String, Future<int?> Function())>[
        ('openDocument', platform.openDocument),
        ('createDocument', () => platform.createDocument('securenote-a10.txt')),
        ('pickImage', platform.pickImage),
      ]) {
        final result = open();
        // 系统界面盖上来之后改一项会让 Activity 重建的设置；按返回键取消，系统重建 Activity、交回结果
        await Future<void>.delayed(const Duration(seconds: 3));
        await host('font-weight', ['300']);
        log('SNBACK');
        final fd = await result.timeout(
          const Duration(seconds: 30),
          onTimeout: () => fail('$name: the result never came back after the activity was recreated'),
        );
        expect(fd, isNull, reason: name);
        log('SNA10 $name ok');
        await host('font-weight', ['off']);
        await Future<void>.delayed(const Duration(seconds: 2));
      }
    } finally {
      await host('font-weight', ['off']);
    }
  });
}
