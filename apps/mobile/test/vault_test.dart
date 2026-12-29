// M11 阶段 4：私密笔记本（笔记首页导航栏左边的盾牌进去，D53）。创建向导（再次验证主密码）、用二级密码和恢复密钥解锁、和普通区共用的列表和笔记页、
// 解不开的条目、搜索标题和正文、上锁（手动、离开 App、服务端已上锁）。加解密是真的，二级密码的派生换成快的
// （support/fake_vault.dart）；「Web」用同一把 Vault Key 往假服务端放密文，App 解锁后拉下来解开。
import 'dart:convert';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_crypto/sn_crypto.dart';
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_editor.dart';
import 'support/fake_instance.dart';
import 'support/fake_vault.dart';
import 'support/library_helpers.dart';

const vaultFolderId = '0192f3a4-0000-7000-8000-0000000c00f1';
const vaultNoteId = '0192f3a4-0000-7000-8000-0000000c000a';
const otherNoteId = '0192f3a4-0000-7000-8000-0000000c000b';
const brokenNoteId = '0192f3a4-0000-7000-8000-0000000c000c';
const vaultPassword = 'vault pass 123';

void main() {
  late SnCrypto crypto;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  /// 登录着的实例，服务端上有私密笔记本的接口。[seed]：已经在 Web 上创建好，里面有一个文件夹、两篇笔记和一篇解不开的
  Future<(Harness, VaultServer)> pumpVault(WidgetTester tester, {bool seed = true, FakeEditorRuntime? editor}) async {
    late VaultServer vault;
    final h = await pumpLoggedIn(
      tester,
      crypto: crypto,
      editor: editor,
      prepare: (h) async {
        vault = VaultServer(h.server, crypto);
        if (!seed) return;
        await vault.seed(password: vaultPassword);
        vault.webFolder(vaultFolderId, '日记');
        vault.webNote(vaultNoteId, title: '体检报告', markdown: '血压正常', folderId: vaultFolderId, updatedAt: 1790000001000);
        vault.webNote(otherNoteId, title: '银行卡', markdown: 'PIN 不写在这里');
        vault.foreignNote(brokenNoteId);
      },
    );
    return (h, vault);
  }

  Future<void> unlock(WidgetTester tester, {String password = vaultPassword}) async {
    await openVault(tester);
    await tester.enterText(find.byKey(const Key('vault-password')), password);
    await tapKey(tester, 'vault-unlock-submit');
  }

  /// 本地库的私密表里有没有 [text]（应该只有密文）
  Future<bool> localVaultContains(Harness h, String text) async {
    final db = storeOf(h);
    final rows = [
      ...await db.select(db.vaultFolders).get(),
      ...await db.select(db.vaultNotes).get(),
      ...await db.select(db.vaultContents).get(),
      ...await db.select(db.pendingMutations).get(),
      ...await db.select(db.syncNotices).get(),
    ];
    return rows.any((row) => jsonEncode(row.toJson()).contains(text));
  }

  testWidgets('没有创建：向导设二级密码（偏弱要确认）、保存恢复密钥、核对三组、再次验证主密码，创建后直接解锁', (tester) async {
    final (h, vault) = await pumpVault(tester, seed: false);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
    await openVault(tester);
    expect(find.byKey(const Key('vault-create-step-1')), findsOneWidget);
    expect(find.textContaining('服务端（包括 Cloudflare 账号）只能看到密文'), findsOneWidget);

    // 太短
    await tester.enterText(find.byKey(const Key('vault-new-password')), 'short');
    await tapKey(tester, 'vault-create-next');
    expect(find.text('二级密码至少 8 个字符'), findsOneWidget);
    // 偏弱：要确认；换一个
    await tester.enterText(find.byKey(const Key('vault-new-password')), '12345678');
    await tester.enterText(find.byKey(const Key('vault-new-password-confirm')), '12345678');
    expect(find.text('强度：偏弱'), findsOneWidget);
    await tapKey(tester, 'vault-create-next');
    expect(find.text('二级密码偏弱'), findsOneWidget);
    await tester.tap(find.text('换一个'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-create-step-1')), findsOneWidget);
    // 两次不一样
    await tester.enterText(find.byKey(const Key('vault-new-password')), 'Correct-Horse-42');
    await tester.enterText(find.byKey(const Key('vault-new-password-confirm')), 'Correct-Horse-43');
    await tapKey(tester, 'vault-create-next');
    expect(find.text('两次输入的二级密码不一致'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-new-password-confirm')), 'Correct-Horse-42');
    await tapKey(tester, 'vault-create-next');

    // 第二步：恢复密钥，存成文件（实例地址、恢复密钥都在里面），勾上「已保存」才能下一步
    expect(find.byKey(const Key('vault-create-step-2')), findsOneWidget);
    await tapKey(tester, 'recovery-save');
    expect(h.savedFiles, hasLength(1));
    final sheet = h.savedFiles.values.single;
    expect(h.savedFiles.keys.single, startsWith('securenote-recovery-key-'));
    expect(sheet, contains(origin));
    final recoveryKey = RegExp(r'恢复密钥: (\S+)').firstMatch(sheet)!.group(1)!;
    expect(recoveryKey.split('-'), hasLength(11));
    // 显示的是同一串，按组排、不带短横线：第 N 个序号旁边是第 N 段（核对时问的「第 N 组」）
    expect([
      for (var i = 0; i < 11; i++) tester.widget<Text>(find.byKey(Key('recovery-key-group-$i'))).data,
    ], recoveryKey.split('-'));
    expect(
      tester
          .widget<CupertinoButton>(
            find.descendant(
              of: find.byKey(const Key('vault-create-to-confirm')),
              matching: find.byType(CupertinoButton),
            ),
          )
          .onPressed,
      isNull,
    );
    await tapKey(tester, 'recovery-saved');
    await tapKey(tester, 'vault-create-to-confirm');

    // 第三步：挑出的三组，先输错
    expect(find.byKey(const Key('vault-create-step-3')), findsOneWidget);
    final fields = find.byWidgetPredicate(
      (widget) =>
          widget.key is ValueKey<String> && (widget.key! as ValueKey<String>).value.startsWith('recovery-group-'),
    );
    expect(fields, findsNWidgets(3));
    final picks = [
      for (final element in fields.evaluate())
        int.parse((element.widget.key! as ValueKey<String>).value.substring('recovery-group-'.length)),
    ];
    for (final pick in picks) {
      await tester.enterText(find.byKey(Key('recovery-group-$pick')), 'AAAAA');
    }
    await tapKey(tester, 'vault-create-finish');
    expect(find.byKey(const Key('recovery-group-wrong')), findsOneWidget);
    expect(vault.created, isNull);
    final groups = recoveryKey.split('-');
    for (final pick in picks) {
      // 小写、带空格也认
      await tester.enterText(find.byKey(Key('recovery-group-$pick')), groups[pick].toLowerCase());
    }
    await tapKey(tester, 'vault-create-finish');

    // 服务端要求再次验证主密码：先输错，再输对
    expect(find.byKey(const Key('reauth-dialog')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('reauth-password')), 'wrong');
    await tapKey(tester, 'reauth-submit');
    expect(find.text('主密码不对。'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('reauth-password')), 'correct horse');
    await tapKey(tester, 'reauth-submit');

    // 创建好，直接是解锁的：私密笔记本的首页
    expect(find.text('私密笔记本已创建'), findsOneWidget);
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    expect(find.byKey(const Key('library-new-folder-row')), findsOneWidget);
    // 交给服务端的只有认证值和密钥槽：二级密码、恢复密钥都不在里面
    final request = jsonEncode(vault.created);
    expect(request, isNot(contains('Correct-Horse-42')));
    expect(request, isNot(contains(recoveryKey)));
    expect(vault.created!['password_slot'], isA<Map<String, Object?>>());
    // 恢复密钥解得开恢复密钥槽：和 Web 互通
    final recoveryKeys = crypto.deriveRecoveryKeys(parseRecoveryKey(recoveryKey));
    expect(recoveryKeys.auth, vault.recoveryAuth);
    final slot = vault.recoverySlot!;
    final vk = crypto.unwrapVaultKey(
      recoveryKeys.kek,
      fromBase64Url(slot['wrapped_vk']! as String),
      instanceId: instanceId,
      vkId: vault.vkId,
      slotId: slot['id']! as String,
    );
    expect(vk, hasLength(32));
  });

  testWidgets('解锁：二级密码错了提示；对了解开 Web 的文件夹和笔记，普通区看不到；解不开的单列；上锁回到解锁页', (tester) async {
    final editor = FakeEditorRuntime();
    final (h, vault) = await pumpVault(tester, editor: editor);
    await unlock(tester, password: 'wrong password');
    expect(find.text('二级密码不对。'), findsOneWidget);
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    expect(find.text('日记'), findsOneWidget);
    // 只按文件夹看：文件夹里的那篇不在首页，也没有「最新」
    expect(find.text('体检报告'), findsNothing);
    expect(find.text('银行卡'), findsOneWidget);
    expect(find.byKey(const Key('library-recent')), findsNothing);
    // 本地库里只有密文
    expect(await localVaultContains(h, '体检报告'), isFalse);
    expect(await localVaultContains(h, '血压正常'), isFalse);

    // 解不开的那一篇：顶上的数量，点开列出来，可以彻底删除
    expect(find.text('1 个条目无法解密'), findsOneWidget);
    await tapKey(tester, 'vault-broken');
    expect(find.byKey(const Key('vault-broken-item-$brokenNoteId')), findsOneWidget);
    await tapKey(tester, 'vault-broken-purge-$brokenNoteId');
    await tapKey(tester, 'vault-broken-purge-confirm');
    expect(find.text('1 个条目无法解密'), findsNothing);
    expect(await storeOf(h).vaultNoteById(brokenNoteId), isNull);

    // 进文件夹、点开笔记：解开的正文；没有分享
    await tapKey(tester, 'folder-$vaultFolderId');
    expect(find.text('体检报告'), findsOneWidget);
    await tapKey(tester, 'note-$vaultNoteId');
    expect(editor.view, 'read');
    expect(editor.text, '血压正常');
    expect(find.byKey(const Key('vault-note-badge')), findsOneWidget);
    expect(find.byKey(const Key('note-share')), findsNothing);
    await back(tester);
    await back(tester);

    // 普通区里看不到私密笔记本的东西（返回回到首页）
    await back(tester);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
    expect(find.text('体检报告'), findsNothing);
    expect(find.text('日记'), findsNothing);

    // 上锁：回到解锁页，告诉服务端
    await openVault(tester);
    await tapKey(tester, 'vault-lock');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.text('已上锁。'), findsOneWidget);
    expect(find.text('体检报告'), findsNothing);
    expect(vault.lockCalls, 1);
  });

  testWidgets('解锁失败：密码不对时清空；连不上时输入的二级密码留着，联网后直接再点（D44）', (tester) async {
    final (_, vault) = await pumpVault(tester, editor: FakeEditorRuntime());
    String typed() => tester
        .widget<EditableText>(
          find.descendant(of: find.byKey(const Key('vault-password')), matching: find.byType(EditableText)),
        )
        .controller
        .text;

    await unlock(tester, password: 'wrong password');
    expect(find.text('二级密码不对。'), findsOneWidget);
    expect(typed(), isEmpty);

    // 断网：没有这条路由时假服务端按连不上处理
    final route = vault.server.routes.remove('POST $origin/api/v1/vault/unlock')!;
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(typed(), vaultPassword);

    vault.server.routes['POST $origin/api/v1/vault/unlock'] = route;
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
  });

  testWidgets('搜索：在私密笔记本里搜标题和正文；普通区的搜索搜不到', (tester) async {
    await pumpVault(tester);
    await unlock(tester);
    await tapKey(tester, 'library-search');
    expect(find.text('搜索私密笔记'), findsWidgets);
    await tester.enterText(find.byKey(const Key('search-field')), '血压');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('note-$vaultNoteId')), findsOneWidget);
    expect(find.byKey(const Key('note-$otherNoteId')), findsNothing);
    await tester.enterText(find.byKey(const Key('search-field')), '银行');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('note-$otherNoteId')), findsOneWidget);

    // 从私密笔记本的文件夹里点，搜的也是整个私密笔记本
    await back(tester);
    await tapKey(tester, 'folder-$vaultFolderId');
    await tapKey(tester, 'library-search');
    expect(find.text('搜索私密笔记'), findsWidgets);
    expect(find.text('银行'), findsNothing);
    await tester.enterText(find.byKey(const Key('search-field')), '银行');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('note-$otherNoteId')), findsOneWidget);
    await back(tester);
    expect(find.byKey(const Key('note-$vaultNoteId')), findsOneWidget);
    await back(tester);
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);

    // 普通区的搜索
    await back(tester);
    await tapKey(tester, 'library-search');
    await tester.enterText(find.byKey(const Key('search-field')), '血压');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('note-$vaultNoteId')), findsNothing);
    expect(find.byKey(const Key('search-empty')), findsOneWidget);
  });

  testWidgets('恢复密钥解锁：写错了说明哪里不对；被锁定时说还要等多久', (tester) async {
    late String recoveryKey;
    late VaultServer vault;
    await pumpLoggedIn(
      tester,
      crypto: crypto,
      prepare: (h) async {
        vault = VaultServer(h.server, crypto);
        recoveryKey = await vault.seed(password: vaultPassword);
      },
    );
    await openVault(tester);
    await tapKey(tester, 'vault-unlock-switch');
    await tester.enterText(find.byKey(const Key('vault-recovery-key')), 'ABC');
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.text('恢复密钥的长度不对：应该是 11 组，每组 5 个字符。'), findsOneWidget);

    vault.lockedOut = true;
    await tester.enterText(find.byKey(const Key('vault-recovery-key')), recoveryKey);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.text('失败的次数太多，这台手机暂停解锁，15 分钟后再试。'), findsOneWidget);

    vault.lockedOut = false;
    // 小写、空格都认
    await tester.enterText(find.byKey(const Key('vault-recovery-key')), recoveryKey.toLowerCase().replaceAll('-', ' '));
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);

    // 两样都找不到：说明只能在网页版里重建
    await tapKey(tester, 'vault-lock');
    await tapKey(tester, 'vault-unlock-switch');
    await tapKey(tester, 'vault-unlock-forgot');
    expect(find.textContaining('重建请到网页版的「设置 · 安全 · 私密笔记本」'), findsOneWidget);
  });

  testWidgets('私密笔记：新建、编辑后本地和推上去的都是密文；离开 App 超过 1 分钟上锁，先存好再清空编辑器', (tester) async {
    final editor = FakeEditorRuntime();
    final (h, vault) = await pumpVault(tester, editor: editor);
    await unlock(tester);
    await tapKey(tester, 'library-new-note');
    expect(editor.view, 'edit');
    expect(find.byKey(const Key('vault-note-badge')), findsNothing);
    await tester.enterText(find.byKey(const Key('note-title')), '新的秘密');
    editor.type('只在明文里的暗号');
    await tester.pump();
    await tester.pump();

    // 切到后台：马上存、马上推（推上去的只有密文）
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(const Duration(seconds: 5));
    expect(vault.pushed, isNotEmpty);
    expect(pushedContains(vault, '只在明文里的暗号'), isFalse);
    expect(pushedContains(vault, '新的秘密'), isFalse);

    // 离开超过 1 分钟：上锁。编辑器清空，页面回到解锁页
    await tester.pump(const Duration(seconds: 61));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(editor.text, '');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.text('离开 App 超过设定的时长，已自动上锁。'), findsOneWidget);

    // 改动在本地库里（密文），用 Vault Key 解得开
    final db = storeOf(h);
    expect(await localVaultContains(h, '只在明文里的暗号'), isFalse);
    final ring = vault.keyring;
    final cipher = VaultCipher(ring);
    final reader = VaultReader(db, cipher, brokenFolderName: '');
    final index = await reader.read();
    final note = index.notes.values.firstWhere((item) => item.title == '新的秘密');
    final row = (await db.vaultNoteById(note.id))!;
    final content = reader.content(row, (await db.vaultContentById(note.id))!);
    expect(content.markdown, '只在明文里的暗号');
    cipher.dispose();
    ring.dispose();
  });

  testWidgets('断网时不能新建私密笔记（D46）：点新建先探测服务器，连不上就说明、不打开编辑页；连得上照常', (tester) async {
    final editor = FakeEditorRuntime();
    final (h, _) = await pumpVault(tester, editor: editor);
    await unlock(tester);
    final routes = Map.of(h.server.routes);
    h.server.routes.clear();
    await tapKey(tester, 'library-new-note');
    expect(find.text('连接服务器失败，不能新建私密笔记。'), findsOneWidget);
    expect(find.byKey(const Key('note-title')), findsNothing);
    expect(editor.view, isNull, reason: '没有打开编辑页');
    expect(h.server.calls.last, 'GET $origin/api/v1/sync/head');

    h.server.routes.addAll(routes);
    await tester.pump(const Duration(seconds: 3));
    await tapKey(tester, 'library-new-note');
    expect(editor.view, 'edit');
    expect(find.byKey(const Key('note-vault-offline')), findsNothing);
  });

  testWidgets('断网前打开着的私密笔记：断网后只读、顶上说明，断网前写的连上后照常推；连上后恢复编辑', (tester) async {
    final editor = FakeEditorRuntime();
    final (h, vault) = await pumpVault(tester, editor: editor);
    await unlock(tester);
    await tapKey(tester, 'folder-$vaultFolderId');
    await tapKey(tester, 'note-$vaultNoteId');
    await tapKey(tester, 'note-edit');
    expect(editor.editable, isTrue);
    final pushedBefore = vault.pushed.length;

    // 断网之后接着写了一句：存进本地库，停 4 秒推的时候才知道连不上
    final routes = Map.of(h.server.routes);
    h.server.routes.clear();
    editor.type('血压正常，下次复查');
    await tester.pump();
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    expect(editor.editable, isFalse, reason: '编辑器切成只读');
    expect(editor.text, '血压正常，下次复查', reason: '内容不动');
    expect(find.text('连接服务器失败，私密笔记暂时只读。'), findsOneWidget);
    expect(find.byKey(const Key('tool-bold')), findsNothing);
    expect(find.byKey(const Key('note-outline')), findsOneWidget);
    expect(tester.widget<CupertinoTextField>(find.byKey(const Key('note-title'))).readOnly, isTrue);

    // 连上：只读期间隔一阵再同步一次，推上去（只有密文），编辑器恢复
    h.server.routes.addAll(routes);
    await tester.pump(const Duration(seconds: 16));
    await tester.pumpAndSettle();
    expect(editor.editable, isTrue);
    expect(find.byKey(const Key('note-vault-offline')), findsNothing);
    expect(find.byKey(const Key('tool-bold')), findsOneWidget);
    expect(vault.pushed.length, greaterThan(pushedBefore));
    expect(pushedContains(vault, '下次复查'), isFalse);
    expect(await localVaultContains(h, '下次复查'), isFalse);
  });

  testWidgets('这次新建、还没上传的私密笔记断网后离开：丢掉，说明写的没留下（私密笔记本不留，和 Web 一样）', (tester) async {
    final editor = FakeEditorRuntime();
    final (h, vault) = await pumpVault(tester, editor: editor);
    await unlock(tester);
    await tapKey(tester, 'library-new-note');
    final db = storeOf(h);
    final before = (await db.select(db.vaultNotes).get()).length;
    final routes = Map.of(h.server.routes);
    h.server.routes.clear();
    await tester.enterText(find.byKey(const Key('note-title')), '断网后写的');
    editor.type('断网后写的正文');
    await tester.pump();
    expect((await db.select(db.vaultNotes).get()).length, before + 1, reason: '有了输入就写进本地库（密文）');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(editor.editable, isFalse);
    expect(find.text('连接服务器失败，保存失败。离开此页内容会丢失。'), findsOneWidget);

    await back(tester);
    expect(find.text('新笔记保存失败，内容没有保留。'), findsOneWidget);
    expect((await db.select(db.vaultNotes).get()).length, before);
    expect(find.text('断网后写的'), findsNothing);
    h.server.routes.addAll(routes);
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(vault.pushed.where((m) => m['type'] == 'note.create'), isEmpty);
  });

  testWidgets('服务端的解锁态没有了（过期、在 Web 上锁）：同步时上锁，解锁页写明原因', (tester) async {
    final (_, vault) = await pumpVault(tester);
    await unlock(tester);
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    vault.unlocked = false;
    // 下拉同步
    await tester.fling(find.byType(CustomScrollView).first, const Offset(0, 400), 1000);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.text('解锁已过期，请重新解锁。'), findsOneWidget);
  });

  testWidgets('私密的搜索开着时上锁：回到解锁页，关键词和结果都不留；普通区的搜索开着时上锁不受影响', (tester) async {
    Future<void> lockInBackground() async {
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      await tester.pump(const Duration(seconds: 61));
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
    }

    Future<void> search(String keyword) async {
      await tester.enterText(find.byKey(const Key('search-field')), keyword);
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pumpAndSettle();
    }

    await pumpVault(tester);
    await unlock(tester);
    await tapKey(tester, 'folder-$vaultFolderId');
    await tapKey(tester, 'library-search');
    await search('银行');
    expect(find.byKey(const Key('note-$otherNoteId')), findsOneWidget);
    await lockInBackground();
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.byKey(const Key('search-field'), skipOffstage: false), findsNothing);
    expect(find.text('银行', skipOffstage: false), findsNothing);
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    await tapKey(tester, 'library-search');
    expect(find.byKey(const Key('search-hint')), findsOneWidget);
    expect(find.text('银行'), findsNothing);

    // 普通区的搜索不是私密页面
    await back(tester);
    await back(tester);
    await tapKey(tester, 'library-search');
    await search('第一篇');
    await lockInBackground();
    expect(find.byKey(const Key('search-field')), findsOneWidget);
    expect(find.text('第一篇'), findsWidgets);
  });

  testWidgets('在私密笔记本的文件夹里、切到了别的标签时上锁：切回「笔记」从解锁页开始，解锁后是私密笔记本的首页，返回是笔记首页', (tester) async {
    await pumpVault(tester);
    await unlock(tester);
    await tapKey(tester, 'folder-$vaultFolderId');
    expect(find.byKey(const Key('vault-banner')), findsNothing);
    await tapKey(tester, 'tab-settings');
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(const Duration(seconds: 61));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    // 在别的标签上：照常
    expect(find.byKey(const Key('settings-instances')), findsOneWidget);
    await tapKey(tester, 'tab-notes');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.text('日记'), findsNothing);
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    await back(tester);
    expect(find.byKey(const Key('library-recent')), findsOneWidget);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
  });

  testWidgets('解锁满 8 小时：上锁，解锁页写明原因；前台闲置不锁', (tester) async {
    await pumpVault(tester);
    await unlock(tester);
    await tester.pump(const Duration(hours: 7, minutes: 59));
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    await tester.pump(const Duration(minutes: 2));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.text('解锁已满 8 小时，已自动上锁。'), findsOneWidget);
  });

  testWidgets('入口（D53）：首页导航栏左边的盾牌，读作「私密笔记本」；点进去是私密页，「笔记」亮着，返回、返回键、点「笔记」都回到首页；私密笔记本的首页没有它', (tester) async {
    await pumpVault(tester);
    // 在导航栏左边（右边是「新建笔记」「更多」），「文件夹」那一组里不再有这一行
    final entry = find.byKey(const Key('library-vault'));
    expect(find.ancestor(of: entry, matching: find.byType(CupertinoSliverNavigationBar)), findsOneWidget);
    expect(tester.getCenter(entry).dx, lessThan(tester.getCenter(find.byKey(const Key('library-new-note'))).dx));
    expect(tester.getCenter(entry).dy, lessThan(tester.getCenter(find.byKey(const Key('library-new-folder-row'))).dy));
    expect(find.descendant(of: entry, matching: find.byIcon(LucideIcons.shieldKeyhole)), findsOneWidget);
    expect(find.bySemanticsLabel('私密笔记本'), findsOneWidget);

    // 点进去：上着锁，先是解锁页；标签栏还在，亮着的是「笔记」
    await tapKey(tester, 'library-vault');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.byKey(const Key('tabbar')), findsOneWidget);
    final selected = find.ancestor(
      of: find.byKey(const Key('tab-notes')),
      matching: find.byWidgetPredicate((w) => w is Semantics && w.properties.selected == true),
    );
    expect(selected, findsOneWidget);

    // 导航栏的返回：回到首页
    await back(tester);
    expect(find.byKey(const Key('vault-unlock')), findsNothing);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);

    // 系统的返回键：也回到首页
    await tapKey(tester, 'library-vault');
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-unlock')), findsNothing);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);

    // 解锁后是私密笔记本的首页：有「新建文件夹」，导航栏上没有这个入口
    await unlock(tester);
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    expect(find.byKey(const Key('library-new-folder-row')), findsOneWidget);
    expect(find.byKey(const Key('library-vault')), findsNothing);

    // 点亮着的「笔记」：回到首页；再点进去还是解锁着的
    await tapKey(tester, 'tab-notes');
    expect(find.byKey(const Key('vault-banner')), findsNothing);
    expect(find.byKey(const Key('library-recent')), findsOneWidget);
    await tapKey(tester, 'library-vault');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    expect(find.text('日记'), findsOneWidget);
  });

  testWidgets('开着私密笔记本里的文件夹时上锁：回到解锁页，返回是笔记首页', (tester) async {
    await pumpVault(tester);
    await unlock(tester);
    await tapKey(tester, 'folder-$vaultFolderId');
    expect(find.text('日记'), findsWidgets);
    // 离开 App 超过 1 分钟
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(const Duration(seconds: 61));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.text('日记'), findsNothing);
    await back(tester);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
    expect(find.byKey(const Key('library-recent')), findsOneWidget);
  });
}
