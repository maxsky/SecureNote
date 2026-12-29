// 双端联合测试（M12 阶段 2，docs/17-testing.md，D44）：冲突矩阵（docs/09-sync-protocol.md 第 7.1 节）的每一行，
// 在普通区和私密笔记本里各走一遍，先后顺序有关的两种顺序都走。App 一侧是真的同步引擎和本地库（app_side.dart），
// Web 一侧在 Node 里跑 Web 自己的代码、用 Web 的会话（web_side.dart），对着本机起的同一个实例。
// 每一步之后核对：两边看到的一样（Web 从服务端读、私密的在 Web 里解密；App 读本地库、私密的在本机解密），
// 冲突副本、另存为新笔记、提示都对；最后 App 的本地库和服务端逐字段一致。
//
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791 --attachments
//   SN_BASE_URL=http://localhost:8791 dart test test/joint   （在 packages/sn_store 里）
//
// 没有 SN_BASE_URL 时跳过。CI 里由 joint.yml 起实例再跑。
import 'dart:io';

import 'package:drift/drift.dart' show Value, driftRuntimeOptions;
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';
import 'package:sn_store/testing.dart';
import 'package:test/test.dart';

import '../support/real_instance.dart';
import 'app_side.dart';
import 'views.dart';
import 'web_side.dart';

void main() {
  if (baseUrl == null) {
    test('双端联合测试', () {}, skip: '需要 SN_BASE_URL（先用 tool/test-instance.ts 起一个本地实例）');
    return;
  }

  late Directory dir;
  late WebSide web;
  late AppSide phone;
  final run = DateTime.now().millisecondsSinceEpoch.toRadixString(36);

  setUpAll(() async {
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    dir = Directory.systemTemp.createTempSync('sn-joint-');
    web = await WebSide.start(baseUrl!);
    final instanceId = await web.signIn();
    // 私密笔记本由 Web 建（Web 的创建流程），手机用二级密码解锁
    await web.vaultCreate(vaultPassword);
    phone = await AppSide.open('phone', dir, instanceId);
    await phone.unlock(await sc.SnCrypto.init());
    await phone.sync();
  });

  tearDownAll(() async {
    await phone.close();
    await web.stop();
    dir.deleteSync(recursive: true);
  });

  /// 两边都同步，核对两边看到的一样，返回这一区的内容
  Future<View> settle(Zone zone) async {
    await phone.sync();
    await web.pull(zone);
    final seen = await web.view(zone);
    expect(await phone.view(zone), seen, reason: '${zone.name}: the app and the web see different things');
    return seen;
  }

  /// Web 建的一篇，两边都同步过了（Web 打开着它）
  Future<String> seed(Zone zone, String title, String text, {String? folderId}) async {
    final id = await web.createNote(zone, folderId: folderId, title: title, markdown: text);
    await settle(zone);
    return id;
  }

  Future<int> noticesOf(String kind, String id) async =>
      (await phone.notices()).where((notice) => notice.kind == kind && notice.entityId == id).length;

  for (final zone in Zone.values) {
    // 每次跑的内容都带上这次的记号：同一个实例上可以反复跑，不和上次留下的混在一起
    final z = '${zone == Zone.normal ? '' : '（私密）'} #$run';
    group(zone == Zone.normal ? '普通区' : '私密笔记本', () {
      LibraryWriter app() => phone.writer(zone);

      test('第 1 行：两边改同一篇的正文，Web 先存上：App 推的时候冲突，自己的改动另存成冲突副本', () async {
        final id = await seed(zone, '行程 1a$z', '原来的');
        await app().saveContent(id, markdown('手机改的 1a$z'));
        expect((await web.editContent(zone, id, 'Web 改的 1a$z'))['outcome'], 'saved');
        final seen = await settle(zone);
        expect(markdownOf(seen, id), 'Web 改的 1a$z');
        final copies = withMarkdown(seen, '手机改的 1a$z');
        expect(copies, hasLength(1));
        expect(copies.single, isNot(id));
        expect(await noticesOf(NoticeKind.conflictCopy, copies.single), 1);
      });

      test('第 1 行：App 先存上，Web 打开着旧的版本后存：Web 冲突，另存副本、覆盖、放弃三种都对', () async {
        for (final choice in ['copy', 'overwrite', 'discard']) {
          final id = await seed(zone, '行程 1b $choice$z', '原来的');
          await app().saveContent(id, markdown('手机先改 $choice$z'));
          await phone.sync();
          final result = await web.editContent(zone, id, 'Web 后改 $choice$z', choice: choice);
          expect(result['outcome'], 'conflict', reason: choice);
          final seen = await settle(zone);
          switch (choice) {
            case 'copy':
              expect(markdownOf(seen, id), '手机先改 copy$z');
              final copyId = result['copyId']! as String;
              expect(markdownOf(seen, copyId), 'Web 后改 copy$z');
              expect(titleOf(seen, copyId), startsWith('行程 1b copy$z'));
            case 'overwrite':
              expect(markdownOf(seen, id), 'Web 后改 overwrite$z');
              expect(withMarkdown(seen, '手机先改 overwrite$z'), isEmpty);
            case 'discard':
              expect(markdownOf(seen, id), '手机先改 discard$z');
              expect(withMarkdown(seen, 'Web 后改 discard$z'), isEmpty);
          }
        }
      });

      test('第 2 行：一边改正文、另一边改标题、移动、置顶：都生效，不算冲突', () async {
        final a = await web.createFolder(zone, '甲 2$z');
        final b = await web.createFolder(zone, '乙 2$z');
        final id = await seed(zone, '周报 2$z', '原来的', folderId: a);
        await app().saveContent(id, markdown('手机改的正文 2$z'));
        await web.setTitle(zone, id, '周报 2$z（Web 改的标题）');
        await web.moveNote(zone, id, b);
        await web.pinNote(zone, id, true);
        var seen = await settle(zone);
        expect(noteOf(seen, id), {
          ...noteOf(seen, id),
          'title': '周报 2$z（Web 改的标题）',
          'folder_id': b,
          'pinned': true,
          'markdown': '手机改的正文 2$z',
        });
        expect(withMarkdown(seen, '手机改的正文 2$z'), [id]);

        // 反过来：App 改标题、移动、取消置顶，Web 改正文
        await app().updateNote(id, title: '周报 2$z（手机改的标题）', folderId: Value(a), pinned: false);
        expect((await web.editContent(zone, id, 'Web 改的正文 2$z'))['outcome'], 'saved');
        seen = await settle(zone);
        expect(noteOf(seen, id), {
          ...noteOf(seen, id),
          'title': '周报 2$z（手机改的标题）',
          'folder_id': a,
          'pinned': false,
          'markdown': 'Web 改的正文 2$z',
        });

        // App 改了标题并且推上去了，Web 还没拉到就存正文：私密的标题和摘要加密在一起，Web 存之前先拉一次，
        // 不会用旧的标题盖回去
        await app().updateNote(id, title: '周报 2$z（手机又改的标题）');
        await phone.sync();
        expect((await web.editContent(zone, id, 'Web 又改的正文 2$z'))['outcome'], 'saved');
        seen = await settle(zone);
        expect(titleOf(seen, id), '周报 2$z（手机又改的标题）');
        expect(markdownOf(seen, id), 'Web 又改的正文 2$z');
      });

      test('第 3 行：两边改标题：后到的生效', () async {
        final id = await seed(zone, '标题 3$z', '正文');
        await app().updateNote(id, title: '手机的标题 3$z');
        await web.setTitle(zone, id, 'Web 的标题 3$z');
        expect(titleOf(await settle(zone), id), '手机的标题 3$z');

        await app().updateNote(id, title: '手机又改 3$z');
        await phone.sync();
        await web.setTitle(zone, id, 'Web 又改 3$z');
        expect(titleOf(await settle(zone), id), 'Web 又改 3$z');
      });

      test('第 4 行：一边改正文、另一边删除（进回收站）：都生效，笔记在回收站里、正文是最新的，App 收到提示', () async {
        final id = await seed(zone, '待办 4$z', '原来的');
        await app().saveContent(id, markdown('手机改的 4$z'));
        await web.trashNote(zone, id);
        var seen = await settle(zone);
        expect(noteOf(seen, id)['trashed'], isTrue);
        expect(markdownOf(seen, id), '手机改的 4$z');
        expect(await noticesOf(NoticeKind.trashedElsewhere, id), 1);

        // 反过来：App 删除、推上去，Web 打开着这篇接着改
        final other = await seed(zone, '待办 4b$z', '原来的');
        await app().deleteNote(other);
        await phone.sync();
        expect((await web.editContent(zone, other, 'Web 改的 4b$z'))['outcome'], 'saved');
        seen = await settle(zone);
        expect(noteOf(seen, other)['trashed'], isTrue);
        expect(markdownOf(seen, other), 'Web 改的 4b$z');
      });

      test('第 5 行：一边改正文、另一边彻底删除：改正文的那边把自己的版本另存为新笔记', () async {
        final id = await seed(zone, '草稿 5$z', '原来的');
        await app().saveContent(id, markdown('手机改的 5$z'));
        await web.trashNote(zone, id);
        await web.purge(zone, 'note', id);
        var seen = await settle(zone);
        expect(notesOf(seen).containsKey(id), isFalse);
        final saved = withMarkdown(seen, '手机改的 5$z');
        expect(saved, hasLength(1));
        expect(await noticesOf(NoticeKind.savedAsNew, saved.single), 1);

        // 反过来：App 彻底删除、推上去，Web 打开着接着改：和编辑页一样另存为新笔记
        final other = await seed(zone, '草稿 5b$z', '原来的');
        await app().deleteNote(other);
        await app().purgeNote(other);
        await phone.sync();
        final result = await web.editContent(zone, other, 'Web 改的 5b$z');
        expect(result['outcome'], 'gone');
        seen = await settle(zone);
        expect(notesOf(seen).containsKey(other), isFalse);
        expect(markdownOf(seen, result['copyId']! as String), 'Web 改的 5b$z');
      });

      test('第 6 行：在文件夹里新建、移入，另一边删除这个文件夹：条目被改放到根下', () async {
        final folder = await web.createFolder(zone, '要删的 6$z');
        final moving = await seed(zone, '移入的 6$z', '正文');
        final created = await app().createNote(folderId: folder, title: '新建在里面 6$z', body: markdown('新建的 6$z'));
        await app().updateNote(moving, folderId: Value(folder));
        await web.trashFolder(zone, folder);
        var seen = await settle(zone);
        expect(folderOf(seen, folder)['trashed'], isTrue);
        expect(noteOf(seen, created)['folder_id'], isNull);
        expect(noteOf(seen, moving)['folder_id'], isNull);

        // 反过来：App 删文件夹、推上去，Web（本地还以为文件夹在）往里面新建
        final second = await web.createFolder(zone, '要删的 6b$z');
        await settle(zone);
        await app().deleteFolder(second);
        await phone.sync();
        final fromWeb = await web.createNote(zone, folderId: second, title: 'Web 新建在里面 6b$z', markdown: 'Web 的 6b$z');
        seen = await settle(zone);
        expect(noteOf(seen, fromWeb)['folder_id'], isNull);
      });

      test('第 7 行：把 X 移到 Y 下、另一边把 Y 移到 X 下：先到的生效，后到的会成环，被拒绝', () async {
        final x = await web.createFolder(zone, 'X 7$z');
        final y = await web.createFolder(zone, 'Y 7$z');
        await settle(zone);
        // Web 先到；App 的被拒绝：改动留在本机、记一条提示，用户放弃之后恢复成服务端的
        expect((await web.moveFolder(zone, x, y))['adjusted'], isFalse);
        await app().moveFolder(y, parentId: x, sortKey: await phone.sortKeyAtEnd(zone, x));
        await phone.sync();
        expect(await noticesOf(NoticeKind.rejected, y), 1);
        await app().discardRejected(y);
        var seen = await settle(zone);
        expect(folderOf(seen, x)['parent_id'], y);
        expect(folderOf(seen, y)['parent_id'], isNull);

        // 反过来：App 先到；Web 本地的树是旧的，本地检查放行，服务端拒绝
        final p = await web.createFolder(zone, 'P 7$z');
        final q = await web.createFolder(zone, 'Q 7$z');
        await settle(zone);
        await app().moveFolder(q, parentId: p, sortKey: await phone.sortKeyAtEnd(zone, p));
        await phone.sync();
        await expectLater(web.moveFolder(zone, p, q), throwsA(isA<WebError>()));
        seen = await settle(zone);
        expect(folderOf(seen, q)['parent_id'], p);
        expect(folderOf(seen, p)['parent_id'], isNull);
      });

      test('第 8 行：两边都新建同名的文件夹：两个都保留', () async {
        final mine = await app().createFolder(name: '同名 8$z');
        final theirs = await web.createFolder(zone, '同名 8$z');
        final seen = await settle(zone);
        expect(folderOf(seen, mine)['name'], '同名 8$z');
        expect(folderOf(seen, theirs)['name'], '同名 8$z');
      });

      test('第 9 行：一边恢复、另一边彻底删除同一篇：彻底删除生效', () async {
        final id = await seed(zone, '回收站里的 9$z', '正文');
        await web.trashNote(zone, id);
        await settle(zone);
        await app().restoreNote(id);
        await web.purge(zone, 'note', id);
        expect(notesOf(await settle(zone)).containsKey(id), isFalse);

        // 反过来：App 彻底删除、推上去，Web 再恢复：没有了
        final other = await seed(zone, '回收站里的 9b$z', '正文');
        await web.trashNote(zone, other);
        await settle(zone);
        await app().purgeNote(other);
        await phone.sync();
        await expectLater(web.restore(zone, 'note', other), throwsA(isA<WebError>()));
        expect(notesOf(await settle(zone)).containsKey(other), isFalse);
      });

      test('推送的响应丢了：重推时不多出冲突副本，也不重复新建', () async {
        final id = await seed(zone, '丢响应 10$z', '原来的');
        await app().saveContent(id, markdown('手机改的 10$z'));
        final created = await app().createNote(title: '丢响应时新建的 10$z', body: markdown('新建的 10$z'));
        phone.adapter.dropPushes = 1;
        expect((await phone.trySync()).status, SyncStatus.offline);
        final seen = await settle(zone);
        expect(withMarkdown(seen, '手机改的 10$z'), [id]);
        expect(withMarkdown(seen, '新建的 10$z'), [created]);
      });

      // 推送的响应丢了，重推之前另一边又改过这一条：服务端记下了处理过的变更（D44，2026-12-07 定的，留 30 天），
      // 认得出重推的这次上一回已经生效，不再写，别处后来的修改留着。第一条是之前就靠比较正文认出来的那种
      test('推送的响应丢了，重推之前 Web 改了这篇的标题：正文和服务端的一样，不多出冲突副本', () async {
        final id = await seed(zone, '丢响应后改标题 11$z', '原来的');
        await app().saveContent(id, markdown('手机改的 11$z'));
        phone.adapter.dropPushes = 1;
        expect((await phone.trySync()).status, SyncStatus.offline);
        await web.pull(zone);
        await web.setTitle(zone, id, '丢响应后改标题 11$z（Web 改的）');
        final seen = await settle(zone);
        expect(titleOf(seen, id), '丢响应后改标题 11$z（Web 改的）');
        expect(withMarkdown(seen, '手机改的 11$z'), [id]);
      });

      test('推送的响应丢了，重推之前 Web 接着改了正文：不多出冲突副本，两边都是 Web 改的', () async {
        final id = await seed(zone, '丢响应后又改正文 12$z', '原来的');
        await app().saveContent(id, markdown('手机改的 12$z'));
        phone.adapter.dropPushes = 1;
        expect((await phone.trySync()).status, SyncStatus.offline);
        await web.pull(zone);
        expect((await web.editContent(zone, id, 'Web 接着改的 12$z'))['outcome'], 'saved');
        final seen = await settle(zone);
        expect(markdownOf(seen, id), 'Web 接着改的 12$z');
        expect(withMarkdown(seen, '手机改的 12$z'), isEmpty);
      });

      test('改标题的推送响应丢了，重推之前 Web 又改了标题：重推不再写，Web 后改的标题留着', () async {
        final id = await seed(zone, '丢响应的改标题 13$z', '正文 13$z');
        await app().updateNote(id, title: '手机改的标题 13$z');
        phone.adapter.dropPushes = 1;
        expect((await phone.trySync()).status, SyncStatus.offline);
        await web.pull(zone);
        await web.setTitle(zone, id, 'Web 后改的标题 13$z');
        expect(titleOf(await settle(zone), id), 'Web 后改的标题 13$z');
      });

      test('文件夹改名的推送响应丢了，重推之前 Web 又改了名：Web 后改的名字留着', () async {
        final folder = await web.createFolder(zone, '丢响应的文件夹 14$z');
        await settle(zone);
        await app().renameFolder(folder, '手机改的名字 14$z');
        phone.adapter.dropPushes = 1;
        expect((await phone.trySync()).status, SyncStatus.offline);
        await web.pull(zone);
        await web.renameFolder(zone, folder, 'Web 后改的名字 14$z');
        expect(folderOf(await settle(zone), folder)['name'], 'Web 后改的名字 14$z');
      });

      test('App 的本地库和服务端逐字段一致', () async {
        await phone.sync();
        final (local, server) = zone == Zone.normal
            ? (await localSnapshot(phone.db), await serverSnapshot(phone.api))
            : (await localVaultSnapshot(phone.db), await serverVaultSnapshot(phone.api));
        expect(local.folders, server.folders);
        expect(local.notes, server.notes);
        expect(local.contents, server.contents);
      });
    });
  }
}
