import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/features/library/item_icon.dart';

void main() {
  test('图标和 Web 用的是同一套', () {
    for (final kind in ItemKind.values) {
      final ours = File('assets/items/${kind.name}.svg').readAsStringSync();
      expect(ours, File('../../packages/shared/brand/items/${kind.name}.svg').readAsStringSync(), reason: kind.name);
    }
  });

  test('Markdown 笔记和富文本笔记的图标不一样', () {
    expect(ItemKind.ofNote('markdown'), ItemKind.markdown);
    expect(ItemKind.ofNote('rich'), ItemKind.rich);
  });
}
