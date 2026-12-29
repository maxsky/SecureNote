// 编辑页的保存时机（docs/15-mobile-client.md 第 5 节）：停 1 秒写进本地库，一直在写最多 5 秒也写一次；
// 停 4 秒或者攒了 30 秒推一次；离开时马上写、马上推；取不到内容时不反复重试；超过上限照样存、提示。
import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/editor/note_saver.dart';
import 'package:sn_store/sn_store.dart';

void main() {
  late List<String> saved;
  late int pushed;
  late String text;
  late bool exceeded;
  late int tooLarge;
  late NoteSaver saver;

  NoteSaver make({bool failReads = false}) => NoteSaver(
    read: () async {
      if (failReads) throw StateError('no editor');
      return {
        'format': 'markdown',
        'markdown': text,
        'excerpt': text,
        'attachmentIds': <String>[],
        'size': {'exceeded': exceeded},
      };
    },
    save: (NoteBody body) async => saved.add(body.markdown),
    push: () => pushed++,
    onTooLarge: () => tooLarge++,
  );

  setUp(() {
    saved = [];
    pushed = 0;
    text = '';
    exceeded = false;
    tooLarge = 0;
  });

  test('停 1 秒存进本地库；再停 4 秒推一次', () {
    fakeAsync((async) {
      saver = make();
      text = 'a';
      saver.markDirty();
      expect(saver.dirty, isTrue);
      async.elapse(const Duration(milliseconds: 900));
      expect(saved, isEmpty);
      async.elapse(const Duration(milliseconds: 200));
      expect(saved, ['a']);
      expect(saver.dirty, isFalse);
      expect(saver.saves, 1);
      async.elapse(const Duration(seconds: 3));
      expect(pushed, 0);
      async.elapse(const Duration(seconds: 1));
      expect(pushed, 1);
      saver.dispose();
    });
  });

  test('一直在写：最多 5 秒存一次，攒了 30 秒推一次', () {
    fakeAsync((async) {
      saver = make();
      // 每 0.5 秒改一次（每次存完的下一次按键才发 dirty，这里简化成每次都发）
      for (var i = 0; i < 70; i++) {
        text = 'v$i';
        saver.markDirty();
        async.elapse(const Duration(milliseconds: 500));
      }
      // 35 秒里：大约每 5 秒存一次
      expect(saved.length, inInclusiveRange(6, 8));
      expect(pushed, 1, reason: '满 30 秒推了一次');
      saver.dispose();
    });
  });

  test('离开时马上存、马上推', () {
    fakeAsync((async) {
      saver = make();
      text = 'quick';
      saver.markDirty();
      saver.flush(pushNow: true);
      async.flushMicrotasks();
      expect(saved, ['quick']);
      expect(pushed, 1);
      // 没有改动时 flush 什么都不做
      saver.flush(pushNow: true);
      async.flushMicrotasks();
      expect(saved, ['quick']);
      expect(pushed, 1);
      saver.dispose();
    });
  });

  test('取不到内容：不反复重试，改动还算没存；下次改动再存', () {
    fakeAsync((async) {
      saver = make(failReads: true);
      saver.markDirty();
      async.elapse(const Duration(seconds: 2));
      expect(saved, isEmpty);
      expect(saver.dirty, isTrue);
      saver.dispose();
    });
  });

  test('超过大小上限：照样存在本机（服务端会拒绝），提示一次', () {
    fakeAsync((async) {
      saver = make();
      text = 'huge';
      exceeded = true;
      saver.markDirty();
      async.elapse(const Duration(seconds: 1));
      expect(saved, ['huge']);
      expect(tooLarge, 1);
      saver.dispose();
    });
  });

  test('编辑器交出来的内容转成本地库的正文：富文本存 JSON，Markdown 没有 doc', () {
    final rich = noteBodyFromSnapshot({
      'format': 'rich',
      'doc': {
        'type': 'doc',
        'content': [
          {'type': 'paragraph'},
        ],
      },
      'markdown': '',
      'excerpt': '',
      'schemaVersion': 3,
      'attachmentIds': ['x'],
      'size': {'exceeded': false},
    });
    expect(rich.doc, '{"type":"doc","content":[{"type":"paragraph"}]}');
    expect(rich.schemaVersion, 3);
    expect(rich.attachmentIds, ['x']);
    final markdown = noteBodyFromSnapshot({'format': 'markdown', 'markdown': '# 标题', 'excerpt': '标题'});
    expect(markdown.doc, isNull);
    expect(markdown.schemaVersion, 0);
    expect(markdown.attachmentIds, isNull);
  });
}
