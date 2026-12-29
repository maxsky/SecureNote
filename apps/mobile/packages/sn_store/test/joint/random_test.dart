// 双端联合测试的随机多端（M12 阶段 2，docs/17-testing.md 第 5 节，D44）：两台手机（各自的本地库）和 Web 一侧，在普通区和
// 私密笔记本里按固定的种子随机地新建、改正文、改标题、移动、置顶、删除、恢复、彻底删除，手机随时同步或不同步（断网），
// 推送的响应会丢。全部同步之后检查：
// - 三边看到的一样，每台手机的本地库和服务端逐字段一致；
// - 每段写过的正文最后最多出现一次：重试不多建笔记、不多出冲突副本；
// - 每篇笔记最后写的那段正文还在（在原笔记里，或者某个冲突副本、另存的新笔记里），除非之后被彻底删除；
// - 文件夹树合法：上级都在，没有环；笔记所在的文件夹都在。
//
//   SN_BASE_URL=http://localhost:8791 dart test test/joint/random_test.dart   （在 packages/sn_store 里）
//   SN_JOINT_SEEDS=1-50 SN_BASE_URL=… dart test test/joint/random_test.dart    （本机多跑些种子，默认 1-3）
//
// Web 一侧遇到冲突时只选「另存副本」或「覆盖」：「放弃我的修改」是用户自己选的丢弃，不算丢。
import 'dart:io';
import 'dart:math';

import 'package:drift/drift.dart' show Value, driftRuntimeOptions;
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';
import 'package:sn_store/testing.dart';
import 'package:test/test.dart';

import '../support/real_instance.dart';
import 'app_side.dart';
import 'views.dart';
import 'web_side.dart';

/// 要跑的种子：SN_JOINT_SEEDS 写成 3、1-50 或 1,4,9
List<int> seeds() {
  final spec = Platform.environment['SN_JOINT_SEEDS'] ?? '1-3';
  return [
    for (final part in spec.split(','))
      if (part.contains('-'))
        for (var seed = int.parse(part.split('-')[0]); seed <= int.parse(part.split('-')[1]); seed++) seed
      else
        int.parse(part),
  ];
}

/// 一次写正文：哪一区、哪篇、写了什么、第几步做的、哪一步到了服务端
class Write {
  Write(this.zone, this.noteId, this.text, this.step, {this.arrived});

  final Zone zone;
  final String noteId;
  final String text;
  final int step;
  int? arrived;
}

/// 一次彻底删除
class Purge {
  Purge(this.zone, this.noteId, this.step, {this.arrived});

  final Zone zone;
  final String noteId;
  final int step;
  int? arrived;
}

void main() {
  if (baseUrl == null) {
    test('双端联合测试（随机多端）', () {}, skip: '需要 SN_BASE_URL（先用 tool/test-instance.ts 起一个本地实例）');
    return;
  }

  late Directory dir;
  late WebSide web;
  late String instanceId;
  late sc.SnCrypto crypto;
  final run = DateTime.now().millisecondsSinceEpoch.toRadixString(36);

  setUpAll(() async {
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    dir = Directory.systemTemp.createTempSync('sn-joint-random-');
    web = await WebSide.start(baseUrl!);
    instanceId = await web.signIn();
    await web.vaultCreate(vaultPassword);
    crypto = await sc.SnCrypto.init();
  });

  tearDownAll(() async {
    await web.stop();
    dir.deleteSync(recursive: true);
  });

  for (final seed in seeds()) {
    test('种子 $seed', () async {
      final random = Random(seed);
      final devices = [
        await AppSide.open('phone-$seed', dir, instanceId, session: 'phone'),
        await AppSide.open('tablet-$seed', dir, instanceId, session: 'tablet'),
      ];
      addTearDown(() async {
        for (final device in devices) {
          await device.close();
        }
      });
      for (final device in devices) {
        await device.unlock(crypto);
        await device.sync();
      }
      await web.vaultUnlock(vaultPassword);
      for (final zone in Zone.values) {
        await web.pull(zone);
      }

      final writes = <Write>[];
      final purges = <Purge>[];
      // 手机上还没推上去的写入和彻底删除：下次同步时算到了服务端
      final unsentWrites = {for (final device in devices) device: <Write>[]};
      final unsentPurges = {for (final device in devices) device: <Purge>[]};
      final known = {for (final zone in Zone.values) zone: (folders: <String>[], notes: <String>[])};
      var steps = 0;
      String text(int step) => '$run 种子 $seed 第 $step 步';
      T pick<T>(List<T> items) => items[random.nextInt(items.length)];
      // 每一步做了什么，只在这个种子失败时打印出来（排查用）
      void trace(int step, String what) => printOnFailure('[$seed] $step $what');

      Future<List<String>> localIds(AppSide device, Zone zone, {required bool notes, bool? trashed}) async {
        final rows = switch ((zone, notes)) {
          (Zone.normal, true) => [for (final r in await device.db.select(device.db.notes).get()) (r.id, r.deletedAt)],
          (Zone.normal, false) => [
            for (final r in await device.db.select(device.db.folders).get()) (r.id, r.deletedAt),
          ],
          (Zone.vault, true) => [
            for (final r in await device.db.select(device.db.vaultNotes).get()) (r.id, r.deletedAt),
          ],
          (Zone.vault, false) => [
            for (final r in await device.db.select(device.db.vaultFolders).get()) (r.id, r.deletedAt),
          ],
        };
        return [
          for (final (id, deleted) in rows)
            if (trashed == null || (deleted != null) == trashed) id,
        ];
      }

      Future<void> syncDevice(AppSide device, int step) async {
        // 四分之一的同步，推送的响应在路上丢了（服务端已经处理过）
        final dropped = random.nextInt(4) == 0;
        if (dropped) device.adapter.dropPushes = 1;
        final report = await device.trySync();
        device.adapter.dropPushes = 0;
        trace(step, '${device.name} sync${dropped ? ' (push response dropped)' : ''}: $report');
        for (final write in unsentWrites[device]!) {
          write.arrived ??= step;
        }
        for (final purge in unsentPurges[device]!) {
          purge.arrived ??= step;
        }
        unsentWrites[device]!.clear();
        unsentPurges[device]!.clear();
      }

      Future<void> appStep(AppSide device, Zone zone, int step) async {
        final writer = device.writer(zone);
        final liveNotes = await localIds(device, zone, notes: true, trashed: false);
        final trashedNotes = await localIds(device, zone, notes: true, trashed: true);
        final liveFolders = await localIds(device, zone, notes: false, trashed: false);
        String? anyFolder() => liveFolders.isEmpty || random.nextBool() ? null : pick(liveFolders);
        try {
          switch (random.nextInt(12)) {
            case 0 || 1:
              final id = await writer.createNote(folderId: anyFolder(), title: '笔记 $step', body: markdown(text(step)));
              trace(step, '${device.name} ${zone.name} createNote $id');
              known[zone]!.notes.add(id);
              final write = Write(zone, id, text(step), step);
              writes.add(write);
              unsentWrites[device]!.add(write);
            case 2 || 3 when liveNotes.isNotEmpty:
              final id = pick(liveNotes);
              trace(step, '${device.name} ${zone.name} saveContent $id');
              await writer.saveContent(id, markdown(text(step)));
              final write = Write(zone, id, text(step), step);
              writes.add(write);
              unsentWrites[device]!.add(write);
            case 4 when liveNotes.isNotEmpty:
              final id = pick(liveNotes);
              trace(step, '${device.name} ${zone.name} setTitle $id');
              await writer.updateNote(id, title: '标题 $step');
            case 5 when liveNotes.isNotEmpty:
              final id = pick(liveNotes);
              final folder = anyFolder();
              trace(step, '${device.name} ${zone.name} moveNote $id -> $folder');
              await writer.updateNote(id, folderId: Value(folder));
            case 6 when liveNotes.isNotEmpty:
              final id = pick(liveNotes);
              final pinned = random.nextBool();
              trace(step, '${device.name} ${zone.name} pin $id $pinned');
              await writer.updateNote(id, pinned: pinned);
            case 7 when liveNotes.isNotEmpty:
              final id = pick(liveNotes);
              trace(step, '${device.name} ${zone.name} trashNote $id');
              await writer.deleteNote(id);
            case 8 when trashedNotes.isNotEmpty:
              final id = pick(trashedNotes);
              if (random.nextBool()) {
                trace(step, '${device.name} ${zone.name} restoreNote $id');
                await writer.restoreNote(id);
              } else {
                trace(step, '${device.name} ${zone.name} purgeNote $id');
                await writer.purgeNote(id);
                final purge = Purge(zone, id, step);
                purges.add(purge);
                unsentPurges[device]!.add(purge);
              }
            case 9:
              final id = await writer.createFolder(name: '文件夹 $step', parentId: anyFolder());
              trace(step, '${device.name} ${zone.name} createFolder $id');
              known[zone]!.folders.add(id);
            case 10 when liveFolders.isNotEmpty:
              final id = pick(liveFolders);
              if (random.nextBool()) {
                trace(step, '${device.name} ${zone.name} renameFolder $id');
                await writer.renameFolder(id, '改名 $step');
              } else {
                final target = anyFolder();
                trace(step, '${device.name} ${zone.name} moveFolder $id -> $target');
                if (target != id) {
                  await writer.moveFolder(id, parentId: target, sortKey: await device.sortKeyAtEnd(zone, target));
                }
              }
            case 11 when liveFolders.length > 2:
              final id = pick(liveFolders);
              trace(step, '${device.name} ${zone.name} trashFolder $id');
              await writer.deleteFolder(id);
            default:
              break;
          }
        } on StateError catch (error) {
          trace(step, '${device.name} ${zone.name} skipped: $error');
          // 本机上的那一条刚好不能这样改（比如已经在别处删了、本机还没同步到）：这一步跳过
        }
      }

      Future<void> webStep(Zone zone, int step) async {
        final notes = known[zone]!.notes;
        final folders = known[zone]!.folders;
        String? anyFolder() => folders.isEmpty || random.nextBool() ? null : pick(folders);
        try {
          switch (random.nextInt(11)) {
            case 0 || 1:
              final id = await web.createNote(zone, folderId: anyFolder(), title: 'Web 笔记 $step', markdown: text(step));
              trace(step, 'web ${zone.name} createNote $id');
              notes.add(id);
              writes.add(Write(zone, id, text(step), step, arrived: step));
            case 2 || 3 when notes.isNotEmpty:
              final id = pick(notes);
              final choice = random.nextBool() ? 'copy' : 'overwrite';
              trace(step, 'web ${zone.name} editContent $id ($choice)');
              final result = await web.editContent(zone, id, text(step), choice: choice);
              trace(step, 'web ${zone.name} editContent $id: $result');
              if (result['copyId'] case final String copy) notes.add(copy);
              writes.add(Write(zone, id, text(step), step, arrived: step));
            case 4 when notes.isNotEmpty:
              final id = pick(notes);
              trace(step, 'web ${zone.name} setTitle $id');
              await web.setTitle(zone, id, 'Web 标题 $step');
            case 5 when notes.isNotEmpty:
              final id = pick(notes);
              final folder = anyFolder();
              trace(step, 'web ${zone.name} moveNote $id -> $folder');
              await web.moveNote(zone, id, folder);
            case 6 when notes.isNotEmpty:
              final id = pick(notes);
              trace(step, 'web ${zone.name} trashNote $id');
              await web.trashNote(zone, id);
            case 7 when notes.isNotEmpty:
              final id = pick(notes);
              if (random.nextBool()) {
                trace(step, 'web ${zone.name} restoreNote $id');
                await web.restore(zone, 'note', id);
              } else {
                trace(step, 'web ${zone.name} purgeNote $id');
                await web.purge(zone, 'note', id);
                purges.add(Purge(zone, id, step, arrived: step));
              }
            case 8:
              final id = await web.createFolder(zone, 'Web 文件夹 $step', parentId: anyFolder());
              trace(step, 'web ${zone.name} createFolder $id');
              folders.add(id);
            case 9 when folders.isNotEmpty:
              final id = pick(folders);
              if (random.nextBool()) {
                trace(step, 'web ${zone.name} renameFolder $id');
                await web.renameFolder(zone, id, 'Web 改名 $step');
              } else {
                final target = anyFolder();
                trace(step, 'web ${zone.name} moveFolder $id -> $target');
                await web.moveFolder(zone, id, target);
              }
            default:
              trace(step, 'web ${zone.name} pull');
              await web.pull(zone);
          }
        } on WebError catch (error) {
          trace(step, 'web ${zone.name} refused: ${error.code}');
          // 那一条已经不在了、会成环之类：服务端拒绝，和界面上提示一下一样，这一步算没做成
        }
      }

      for (var i = 0; i < 40; i++) {
        final step = ++steps;
        final zone = random.nextInt(3) == 0 ? Zone.vault : Zone.normal;
        final actor = random.nextInt(4);
        if (actor < 2) {
          // 手机：三分之一的时候是同步（联网），其余是本机改（可能一直断着网）
          final device = devices[actor];
          if (random.nextInt(3) == 0) {
            await syncDevice(device, step);
          } else {
            await appStep(device, zone, step);
          }
        } else {
          await webStep(zone, step);
        }
      }

      // 全部联网：手机推完、放弃被拒绝的改动（成环之类，界面上由用户决定），再来回同步到不再有变化
      for (var round = 0; round < 3; round++) {
        for (final device in devices) {
          await syncDevice(device, ++steps);
          for (final notice in await device.notices()) {
            if (notice.kind != NoticeKind.rejected || notice.entityId == null) continue;
            trace(steps, '${device.name} discardRejected ${notice.entityId}');
            await device
                .writer(notice.scope == vaultScope ? Zone.vault : Zone.normal)
                .discardRejected(notice.entityId!);
          }
        }
      }
      // 再一台接一台地同步，直到一整轮里谁都没推上去东西：后同步的那台最后推上去的改动，先同步的那台也要再拉一次。
      // 只同步一轮的话，那些改动要等先同步的那台下次同步才到，比较时它就落后一步（本机重复跑时查到的，不是同步的问题）
      for (var round = 1; ; round++) {
        var pushed = 0;
        for (final device in devices) {
          final report = await device.sync();
          trace(steps, '${device.name} final sync $round: $report');
          pushed += report.pushed;
          expect(await device.pending(), isEmpty, reason: '${device.name}: everything is pushed');
        }
        if (pushed == 0) break;
        expect(round, lessThan(5), reason: 'still pushing after $round rounds');
      }

      for (final zone in Zone.values) {
        await web.pull(zone);
        final seen = await web.view(zone);
        for (final device in devices) {
          expect(await device.view(zone), seen, reason: '${device.name} and the web, ${zone.name}');
        }
        checkTree(seen, zone);
        checkWrites(seen, zone, writes, purges);
      }
      for (final device in devices) {
        final (local, server) = (await localSnapshot(device.db), await serverSnapshot(device.api));
        final (localVault, serverVault) = (await localVaultSnapshot(device.db), await serverVaultSnapshot(device.api));
        for (final (name, a, b) in [
          ('folders', local.folders, server.folders),
          ('notes', local.notes, server.notes),
          ('contents', local.contents, server.contents),
          ('vault folders', localVault.folders, serverVault.folders),
          ('vault notes', localVault.notes, serverVault.notes),
          ('vault contents', localVault.contents, serverVault.contents),
        ]) {
          expect(a, b, reason: '${device.name}: $name, local and server');
        }
      }
    }, timeout: const Timeout(Duration(minutes: 10)));
  }
}

/// 文件夹树合法：上级都在、没有环；笔记所在的文件夹都在
void checkTree(View view, Zone zone) {
  final folders = foldersOf(view);
  for (final MapEntry(key: id, value: folder) in folders.entries) {
    final seen = <String>{};
    String? current = id;
    while (current != null) {
      expect(seen.add(current), isTrue, reason: '${zone.name}: folder $id is in a cycle');
      final parent = folders[current]?['parent_id'] as String?;
      if (parent != null) expect(folders.containsKey(parent), isTrue, reason: '${zone.name}: parent of $current');
      current = parent;
    }
    expect(folder['name'], isNotEmpty);
  }
  for (final MapEntry(key: id, value: note) in notesOf(view).entries) {
    final folder = note['folder_id'] as String?;
    if (folder != null) expect(folders.containsKey(folder), isTrue, reason: '${zone.name}: folder of note $id');
  }
}

/// 写过的正文：最后最多出现一次；每篇最后写的那段还在，除非之后被彻底删除
void checkWrites(View view, Zone zone, List<Write> writes, List<Purge> purges) {
  final texts = [for (final note in notesOf(view).values) note['markdown'] as String?];
  final ofZone = writes.where((write) => write.zone == zone).toList();
  for (final write in ofZone) {
    expect(
      texts.where((text) => text == write.text).length,
      lessThanOrEqualTo(1),
      reason: 'written once: ${write.text}',
    );
  }
  final last = <String, Write>{};
  for (final write in ofZone) {
    if ((last[write.noteId]?.step ?? -1) < write.step) last[write.noteId] = write;
  }
  const never = 1 << 30;
  for (final write in last.values) {
    final arrived = write.arrived ?? never;
    // 彻底删除比这段正文晚到服务端（同一次同步里按推送的先后，也就是做的先后）：正文本来就该没了
    final purgedAfter = purges.any((purge) {
      if (purge.zone != zone || purge.noteId != write.noteId) return false;
      final purgeArrived = purge.arrived ?? never;
      return purgeArrived > arrived || (purgeArrived == arrived && purge.step > write.step);
    });
    if (purgedAfter) continue;
    expect(texts, contains(write.text), reason: '${zone.name}: the last text of ${write.noteId} is lost');
  }
}
