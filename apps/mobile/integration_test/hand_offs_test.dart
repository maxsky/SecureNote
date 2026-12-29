// 交给别的 App 打开的附件副本的兜底清理（M12 阶段 5，2026-12-06 定的；android/.../HandOffCleanup.kt）。
// Android 14 起退到后台的 App 会被冻住（实测 Android 17 的模拟器上回到桌面约 1 分钟后），之后的息屏通知要等解冻才送到，
// Dart 的计时器也不走。这里不起实例，直接用 HandOffs 和真的平台通道：
//
// 1. 交出一个普通附件的副本（open/files/）：排了兜底的闹钟。手机没锁、亮着屏时过了 15 秒也不删（对方可能还在看）。
// 2. 私密附件的副本（open/vault/）在宽限期里上了锁：Dart 留了 15 秒的计时器，同时交给原生任务到时删。
// 3. 回到桌面，等 App 被冻住，息屏：两份副本都被删掉，普通的那份是闹钟唤醒 App 删的（logcat 里有记录，只有个数）；
//    被冻住时 Dart 的息屏通知推迟到 App 被唤醒才送到。之后亮屏、解锁、回到 App。
//
//   uv run --no-project python3.13 tool/screens.py -- flutter test integration_test/hand_offs_test.dart -d emulator-5554 \
//     [--dart-define=SN_PIN=1111]
//
// 没有冻结的系统（Android 10 到 13 的模拟器多半没开）上照样跑：副本由原生任务或 Dart 的计时器删掉，结果里记下没被冻住。
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/platform/attachment_platform.dart';
import 'package:securenote/core/platform/window_guard.dart';
import 'package:securenote/domain/attachments/vault_attachments.dart';

const package = 'cc.maxsky.securenote';
const pin = String.fromEnvironment('SN_PIN');

void log(String line) {
  // ignore: avoid_print
  print(line);
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('交出去的副本：手机亮着不删；App 被冻住时息屏，由闹钟唤醒 App 删掉', (tester) async {
    await tester.pumpWidget(const Directionality(textDirection: TextDirection.ltr, child: Text('hand-offs')));
    final temp = await getTemporaryDirectory();
    final open = Directory('${temp.path}/open');
    if (open.existsSync()) open.deleteSync(recursive: true);
    var queries = 0;

    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'h${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      final deadline = DateTime.now().add(const Duration(minutes: 10));
      while (!file.existsSync()) {
        if (DateTime.now().isAfter(deadline)) fail('host $query timed out (run the test through tool/screens.py)');
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    final platform = DeviceAttachmentPlatform();
    final window = ChannelWindowPlatform();
    DateTime? screenOffAt;
    final subscription = window.screenOff.listen((_) => screenOffAt ??= DateTime.now());
    final normal = HandOffs(() async => Directory('${open.path}/files'), onPrepared: platform.watchHandOffs);
    final vault = HandOffs(() async => Directory('${open.path}/vault'), onDeferred: platform.expireHandOffs);

    // ---- 1. 普通附件的副本：亮着屏、没锁，过了 15 秒也不删
    final copy = await normal.prepare('报告.txt');
    copy.writeAsStringSync('交出去的明文副本');
    await Future<void>.delayed(const Duration(seconds: 25));
    expect(copy.existsSync(), isTrue, reason: '手机没锁：对方可能还在看');

    // ---- 2. 私密附件的副本：宽限期里上了锁
    final secret = await vault.prepare('合同.txt');
    secret.writeAsStringSync('私密附件的明文副本');
    await vault.clear();
    expect(secret.existsSync(), isTrue, reason: '刚交出去的等满 15 秒');

    // ---- 3. 回到桌面、等被冻住、息屏
    final names = ['files/${copy.parent.path.split('/').last}', 'vault/${secret.parent.path.split('/').last}'];
    final result = await host('frozen-off', ['150', '300', if (pin.isEmpty) '-' else pin, ...names]);
    log(
      'SNTEST hand-offs ${jsonEncode(result)} screenOffAt=${screenOffAt == null ? null : screenOffAt!.millisecondsSinceEpoch ~/ 1000}',
    );
    expect(result['left'], isEmpty, reason: '副本都删掉了');
    expect(copy.existsSync(), isFalse);
    expect(secret.existsSync(), isFalse);
    final worker = (result['workerLog']! as List).cast<String>();
    expect(worker.any((line) => line.contains('sweep: locked=true removed=')), isTrue, reason: '是闹钟唤醒 App 删的');
    if (result['frozen'] == true) {
      // 被冻住时 Dart 收不到息屏通知：到现在还没收到，或者过了好一会儿（原生任务把 App 唤醒时）才收到
      final offAt = result['offAt']! as int;
      final at = screenOffAt;
      expect(at == null || at.millisecondsSinceEpoch ~/ 1000 - offAt >= 5, isTrue, reason: '息屏通知被冻住、推迟送到');
    }

    await subscription.cancel();
    normal.dispose();
    vault.dispose();
  });
}
