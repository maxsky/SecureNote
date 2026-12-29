// 用仓库里的 packages/shared/vectors 核对加密的 Dart 实现（和 Web 端的 packages/crypto 用同一份向量）。
// 在包目录里运行 `dart test`；向量放在别处时用环境变量 SN_VECTORS 指定目录。
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:sn_crypto/sn_crypto.dart';
import 'package:test/test.dart';

import 'vector_checks.dart';

final vectorsDir = Platform.environment['SN_VECTORS'] ?? '../../../../packages/shared/vectors';

void main() {
  late SnCrypto c;
  setUpAll(() async {
    c = await SnCrypto.init();
  });
  final checks = vectorChecks((f) => jsonDecode(File('$vectorsDir/$f').readAsStringSync()) as Map<String, dynamic>);
  for (final ch in checks) {
    test('${ch.group}: ${ch.name}', () => ch.run(c));
  }

  test('Argon2id 在另一个 isolate 里算：等待期间调用方的事件循环照常运行', () async {
    var ticks = 0;
    final timer = Timer.periodic(const Duration(milliseconds: 10), (_) => ticks++);
    try {
      await c.argon2id('password', Uint8List(saltBytes), KdfParams.defaults);
    } finally {
      timer.cancel();
    }
    expect(ticks, greaterThan(3));
  });
}
