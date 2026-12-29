// 实例上的私密笔记本（部件测试，M11）：状态、创建（要求再次验证主密码）、用二级密码和恢复密钥解锁、上锁，
// 以及同步的私密流。加解密是真的（sn_crypto）；二级密码的派生换成快的 [fastVaultDerive]（不算 Argon2id）。
// 「Web」一侧用同一把 Vault Key 往这里放密文（[webFolder]、[webNote]），App 解锁后拉下来解开。
import 'dart:convert';
import 'dart:typed_data';

import 'package:sn_crypto/sn_crypto.dart';
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart' show uuidv7;

import 'fake_instance.dart';

/// 测试里的二级密码派生：HKDF 代替 Argon2id，结果的形状一样
Future<UnlockKeys> Function(String password, String salt, KdfParams kdf) fastVaultDerive(SnCrypto crypto) =>
    (password, salt, kdf) async {
      final vp = crypto.hkdf(Uint8List.fromList(utf8.encode('$password|$salt')), 'test-vault-password');
      return UnlockKeys(crypto.hkdf(vp, 'vault-kek'), toBase64Url(crypto.hkdf(vp, 'vault-auth')));
    };

class VaultServer {
  VaultServer(this.server, this.crypto) {
    final routes = server.routes;
    final changes = routes['GET $origin/api/v1/sync/changes']!;
    final contents = routes['POST $origin/api/v1/sync/contents']!;
    final push = routes['POST $origin/api/v1/sync/push']!;
    routes['GET $origin/api/v1/vault'] = (_, _) => json(200, status());
    routes['POST $origin/api/v1/vault'] = (_, body) {
      if (!reauthed) return apiError(403, 'reauth_required');
      if (exists) return apiError(409, 'conflict');
      final request = (body! as Map).cast<String, Object?>();
      created = request;
      exists = true;
      vkId = request['vk_id']! as String;
      salt = request['kdf_salt']! as String;
      passwordAuth = request['password_auth']! as String;
      recoveryAuth = request['recovery_auth']! as String;
      passwordSlot = (request['password_slot']! as Map).cast<String, Object?>();
      recoverySlot = (request['recovery_slot']! as Map).cast<String, Object?>();
      unlocked = true;
      return json(200, status());
    };
    routes['POST $origin/api/v1/auth/reauth'] = (_, body) {
      if ((body! as Map)['login_auth'] != fakeAuth(masterPassword)) return apiError(401, 'invalid_credentials');
      reauthed = true;
      return json(200, {'reauth_at': 1790000000000});
    };
    routes['POST $origin/api/v1/vault/unlock'] = (_, body) {
      if (!exists) return apiError(404, 'not_found');
      if (lockedOut) return apiError(423, 'locked_out', details: {'retry_after': 900, 'scope': 'session'});
      final request = (body! as Map).cast<String, Object?>();
      final recovery = request['method'] == 'recovery';
      if (request['auth'] != (recovery ? recoveryAuth : passwordAuth)) return apiError(401, 'invalid_credentials');
      unlocked = true;
      final slot = recovery ? recoverySlot! : passwordSlot!;
      return json(200, {
        'unlocked_until': 1790000900000,
        'vk_id': vkId,
        'keyslot': {'id': slot['id'], 'kind': recovery ? 'recovery' : 'password', 'wrapped_vk': slot['wrapped_vk']},
      });
    };
    routes['POST $origin/api/v1/vault/lock'] = (_, _) {
      unlocked = false;
      lockCalls++;
      return text(204, '');
    };
    // 指纹解锁（阶段 5）：设备解锁凭据登记在会话上，服务端只认它
    routes['PUT $origin/api/v1/vault/device'] = (_, body) {
      if (!unlocked) return apiError(423, 'vault_locked');
      // 服务端要求最近再次验证过主密码（2026-12-08 起）。默认当作刚登录过、不用问
      if (deviceNeedsReauth && !reauthed) return apiError(403, 'reauth_required');
      deviceCredential = (body! as Map)['credential']! as String;
      return text(204, '');
    };
    routes['DELETE $origin/api/v1/vault/device'] = (_, _) {
      deviceCredential = null;
      forgetCalls++;
      return text(204, '');
    };
    routes['POST $origin/api/v1/vault/unlock/device'] = (_, body) {
      deviceUnlockCalls++;
      if (!exists) return apiError(404, 'not_found');
      final credential = (body! as Map)['credential'];
      if (deviceCredential == null || credential != deviceCredential) return apiError(401, 'invalid_credentials');
      unlocked = true;
      return json(200, {'unlocked_until': 1790000900000, 'vk_id': vkId});
    };
    // 修改二级密码、重新生成恢复密钥：要解锁态，并且核对当前的二级密码（修改时也可以是恢复密钥）
    routes['PUT $origin/api/v1/vault/password'] = (_, body) {
      if (!unlocked) return apiError(423, 'vault_locked');
      final request = (body! as Map).cast<String, Object?>();
      final recovery = request['current_method'] == 'recovery';
      if (request['current_auth'] != (recovery ? recoveryAuth : passwordAuth)) {
        return apiError(401, 'invalid_credentials');
      }
      lastPasswordChange = request;
      salt = request['kdf_salt']! as String;
      passwordAuth = request['password_auth']! as String;
      passwordSlot = (request['password_slot']! as Map).cast<String, Object?>();
      passwordChanges++;
      return text(204, '');
    };
    routes['PUT $origin/api/v1/vault/recovery'] = (_, body) {
      if (!unlocked) return apiError(423, 'vault_locked');
      final request = (body! as Map).cast<String, Object?>();
      if (request['current_auth'] != passwordAuth) return apiError(401, 'invalid_credentials');
      recoveryAuth = request['recovery_auth']! as String;
      recoverySlot = (request['recovery_slot']! as Map).cast<String, Object?>();
      recoveryChanges++;
      return text(204, '');
    };
    routes['GET $origin/api/v1/sync/head'] = (_, _) =>
        json(200, {'epoch': 1, 'normal': 2, 'vault': unlocked ? seq : null});
    routes['GET $origin/api/v1/sync/changes'] = (request, body) {
      if (request.uri.queryParameters['scope'] != 'vault') return changes(request, body);
      if (!unlocked) return apiError(423, 'vault_locked');
      final cursor = int.parse(request.uri.queryParameters['cursor'] ?? '0');
      return json(200, {
        'epoch': 1,
        'seq': seq,
        'folders': <Object>[],
        'notes': <Object>[],
        'attachments': <Object>[],
        'vault_folders': [
          for (final f in folders.values)
            if ((f['change_seq']! as int) > cursor) f,
        ],
        'vault_notes': [
          for (final n in notes.values)
            if ((n['change_seq']! as int) > cursor) n,
        ],
        'vault_attachments': [
          for (final a in attachments.values)
            if ((a['change_seq']! as int) > cursor) a,
        ],
        'deleted': <Object>[],
        'next_cursor': seq,
        'has_more': false,
      });
    };
    routes['POST $origin/api/v1/sync/contents'] = (request, body) {
      final map = (body! as Map).cast<String, Object?>();
      if (map['scope'] != 'vault') return contents(request, body);
      if (!unlocked) return apiError(423, 'vault_locked');
      final ids = (map['ids']! as List).cast<String>();
      return json(200, {
        'contents': <Object>[],
        'vault_contents': [for (final id in ids) ?bodies[id]],
        'remaining_ids': <String>[],
        'missing_ids': [
          for (final id in ids)
            if (!bodies.containsKey(id)) id,
        ],
      });
    };
    routes['POST $origin/api/v1/sync/push'] = (request, body) {
      final map = (body! as Map).cast<String, Object?>();
      if (map['scope'] != 'vault') return push(request, body);
      if (!unlocked) return apiError(423, 'vault_locked');
      pushed.addAll((map['mutations']! as List).cast<Map<String, Object?>>());
      return push(request, body);
    };
  }

  final FakeInstance server;
  final SnCrypto crypto;

  /// 再次验证时认的主密码（和 healthyInstance 的一样）
  String masterPassword = 'correct horse';

  bool exists = false;
  bool unlocked = false;
  bool reauthed = false;
  bool lockedOut = false;
  int lockCalls = 0;

  /// 登记在会话上的设备解锁凭据（指纹解锁）
  String? deviceCredential;

  /// 登记凭据时会话已经超过再次验证的时限：要先再次验证主密码
  bool deviceNeedsReauth = false;
  int forgetCalls = 0;
  int deviceUnlockCalls = 0;
  int passwordChanges = 0;

  /// 最近一次成功的修改二级密码的请求
  Map<String, Object?>? lastPasswordChange;
  int recoveryChanges = 0;
  String vkId = '';
  String salt = '';
  String passwordAuth = '';
  String recoveryAuth = '';
  Map<String, Object?>? passwordSlot;
  Map<String, Object?>? recoverySlot;
  Map<String, Object?>? created;
  Uint8List? vaultKey;

  /// 私密流：服务端的文件夹、笔记（元数据）、正文
  int seq = 0;
  final folders = <String, Map<String, Object?>>{};
  final notes = <String, Map<String, Object?>>{};
  final bodies = <String, Map<String, Object?>>{};

  /// App 推上来的私密变更
  final pushed = <Map<String, Object?>>[];

  /// 私密附件（「Web」传的，只有密文）：id → 私密流里的 JSON
  final attachments = <String, Map<String, Object?>>{};

  /// 下载私密附件的请求带的 Range（没带是 null）
  final fileRanges = <String?>[];

  Map<String, Object?> status() => {
    'exists': exists,
    'unlocked': unlocked,
    'unlocked_until': unlocked ? 1790000900000 : null,
    if (exists)
      'params': {
        'vk_id': vkId,
        'kdf_salt': salt,
        'kdf': {'alg': 'argon2id', 'memory_kib': 65536, 'iterations': 3, 'parallelism': 1},
        'created_at': 1790000000000,
        'password_changed_at': 1790000000000,
      },
    'passkey_unlock': false,
    'device_unlock': deviceCredential != null,
  };

  VaultKeyring get keyring => VaultKeyring(crypto, instanceId: instanceId, vkId: vkId, vaultKey: vaultKey!);

  /// 已经在 Web 上创建好的私密笔记本。返回恢复密钥（显示用的写法）
  Future<String> seed({String password = 'vault pass 123'}) async {
    exists = true;
    vkId = uuidv7();
    salt = crypto.generateSalt();
    vaultKey = crypto.generateKey();
    final keys = await fastVaultDerive(crypto)(password, salt, KdfParams.defaults);
    final recovery = crypto.generateKey();
    final recoveryKeys = crypto.deriveRecoveryKeys(recovery);
    passwordAuth = keys.auth;
    recoveryAuth = recoveryKeys.auth;
    Map<String, Object?> slot(Uint8List kek) {
      final id = uuidv7();
      final wrapped = crypto.wrapVaultKey(kek, vaultKey!, instanceId: instanceId, vkId: vkId, slotId: id);
      return {'id': id, 'wrapped_vk': toBase64Url(wrapped)};
    }

    passwordSlot = slot(keys.kek);
    recoverySlot = slot(recoveryKeys.kek);
    return formatRecoveryKey(recovery);
  }

  /// 「Web」建的私密文件夹
  void webFolder(String id, String name, {String? parentId, String sortKey = 'a1'}) {
    final ring = keyring;
    final made = ring.newDek(id);
    folders[id] = {
      'id': id,
      'parent_id': parentId,
      'meta_enc': ring.sealFolderMeta(made.dek, id, FolderMeta(name: name)),
      'wrapped_dek': made.wrapped,
      'sort_key': sortKey,
      'created_at': 1790000000000,
      'updated_at': 1790000000000,
      'deleted_at': null,
      'change_seq': ++seq,
    };
    ring.dispose();
  }

  /// 「Web」建的私密笔记（Markdown）
  void webNote(String id, {String title = '', String markdown = '', String? folderId, int updatedAt = 1790000000000}) {
    final ring = keyring;
    final made = ring.newDek(id);
    final contentEnc = ring.sealNoteContent(made.dek, id, 1, NoteContent(format: 'markdown', markdown: markdown));
    notes[id] = {
      'id': id,
      'folder_id': folderId,
      'meta_enc': ring.sealNoteMeta(made.dek, id, NoteMeta(title: title, excerpt: markdown)),
      'wrapped_dek': made.wrapped,
      'format': 'markdown',
      'pinned': false,
      'schema_version': 0,
      'content_version': 1,
      'content_size': contentEnc.length,
      'created_at': updatedAt,
      'updated_at': updatedAt,
      'deleted_at': null,
      'change_seq': ++seq,
    };
    bodies[id] = {'id': id, 'format': 'markdown', 'schema_version': 0, 'content_version': 1, 'content_enc': contentEnc};
    ring.dispose();
  }

  /// 「Web」传的私密附件：内容按 1 MiB 分块加密，缩略图加密成种类 7，名称、类型、尺寸在元数据里（和 Web 的
  /// vault-attachments.ts 一样）。下载要解锁态，支持 Range
  void webAttachment(String id, List<int> data, {required String name, required String mime, List<int>? thumb}) {
    final ring = keyring;
    final made = ring.newDek(id);
    final prefix = crypto.generateNoncePrefix();
    final cipher = crypto.encryptBytes(
      made.dek,
      prefix,
      ChunkAad(instanceId: instanceId, attachmentId: id),
      Uint8List.fromList(data),
    );
    final sealedThumb = thumb == null ? null : ring.sealThumbnail(made.dek, id, Uint8List.fromList(thumb));
    attachments[id] = {
      'id': id,
      'status': 'committed',
      'size': cipher.length,
      'meta_enc': ring.sealAttachmentMeta(
        made.dek,
        id,
        AttachmentMeta(name: name, mime: mime, size: data.length, thumbMime: thumb == null ? null : 'image/jpeg'),
      ),
      'wrapped_dek': made.wrapped,
      'nonce_prefix': toBase64Url(prefix),
      'sha256': null,
      'has_thumb': thumb != null,
      'created_at': 1790000000000 + seq,
      'change_seq': ++seq,
    };
    server.routes['GET $origin/api/v1/files/$id'] = (request, _) {
      if (!unlocked) return apiError(423, 'vault_locked');
      return fileResponse(request, cipher, ranges: fileRanges);
    };
    if (sealedThumb != null) {
      server.routes['GET $origin/api/v1/files/$id/thumb'] = (request, _) {
        if (!unlocked) return apiError(423, 'vault_locked');
        return fileResponse(request, sealedThumb);
      };
    }
    ring.dispose();
  }

  /// 用这把 Vault Key 解开服务端收到的私密附件（App 传上来的）：返回明文和元数据
  ({List<int> plain, AttachmentMeta meta, List<int>? thumb}) openUploaded(
    Map<String, Object?> init,
    List<int> cipher,
    List<int>? sealedThumb,
  ) {
    final ring = keyring;
    try {
      final id = init['id']! as String;
      final dek = ring.openDek(init['wrapped_dek']! as String, id);
      final meta = ring.openAttachmentMeta(dek, id, init['meta_enc']! as String);
      final plain = crypto.decryptBytes(
        dek,
        fromBase64Url(init['nonce_prefix']! as String),
        ChunkAad(instanceId: instanceId, attachmentId: id),
        Uint8List.fromList(cipher),
      );
      final thumb = sealedThumb == null ? null : ring.openThumbnail(dek, id, Uint8List.fromList(sealedThumb));
      return (plain: plain, meta: meta, thumb: thumb);
    } finally {
      ring.dispose();
    }
  }

  /// 「Web」建的、这把 Vault Key 解不开的笔记（比如重建之前的）
  void foreignNote(String id) {
    final other = VaultKeyring(crypto, instanceId: instanceId, vkId: vkId, vaultKey: crypto.generateKey());
    final made = other.newDek(id);
    notes[id] = {
      'id': id,
      'folder_id': null,
      'meta_enc': other.sealNoteMeta(made.dek, id, const NoteMeta(title: 'x')),
      'wrapped_dek': made.wrapped,
      'format': 'markdown',
      'pinned': false,
      'schema_version': 0,
      'content_version': 1,
      'content_size': 10,
      'created_at': 1790000000000,
      'updated_at': 1790000000000,
      'deleted_at': null,
      'change_seq': ++seq,
    };
    other.dispose();
  }
}

/// 服务端那边能不能看到 [text]：推上来的请求里只能有密文
bool pushedContains(VaultServer vault, String text) => jsonEncode(vault.pushed).contains(text);
