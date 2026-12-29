// 文件夹树的 provider（domain/library/library_providers.dart）：刚建出来就被作废、销毁（私密笔记本上锁的瞬间）时不出错。
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/library/library_providers.dart';
import 'package:securenote/domain/library/space.dart';

void main() {
  test('上锁时马上作废：不再用已经销毁的 ref', () async {
    final errors = <Object>[];
    await runZonedGuarded(() async {
      final container = ProviderContainer();
      container.listen(folderTreeProvider(Space.vault), (_, _) {}, onError: (error, _) => errors.add(error));
      container.dispose();
      await Future<void>.delayed(const Duration(milliseconds: 20));
    }, (error, _) => errors.add(error));
    expect(errors, isEmpty);
  });
}
