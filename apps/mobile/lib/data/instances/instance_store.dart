// 登记过的实例：清单放在 App 的私有目录里，机密放在系统安全存储里（docs/15-mobile-client.md 第 3.2 节）。
//
// - 清单 instances.json：每个实例的 id、地址、标题、界面语言、是否要重新登录，以及当前是哪一个。都不是机密。
// - 机密：会话令牌、设备令牌、KDF 参数、Cloudflare Access 的服务令牌，键名带实例 id。
// - 每个实例一个目录 instances/<id>/：本地库、附件缓存、搜索索引以后都放在里面，移除实例时整个删掉。
import 'dart:convert';
import 'dart:io';

import 'package:clock/clock.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// 实例 id 是服务端生成的 UUID。要拿它做目录名和键名，格式不对的一律不认
final instanceIdPattern = RegExp(r'^[0-9A-Za-z-]{8,64}$');

/// 编辑区底部留白（D46）：默认留可见高度的 50%，10% 到 90% 按 10% 调（和 Web 的 notes/core/end-space.ts 一样）
const endSpaceDefault = 50;
const endSpaceMin = 10;
const endSpaceMax = 90;
const endSpaceStep = 10;

/// 收成允许的值：10 的倍数，10 到 90 之间。没有、认不出来的用默认值（Web 的 normalizeEndSpace）
int normalizeEndSpace(Object? value) {
  if (value is! num || !value.isFinite) return endSpaceDefault;
  final stepped = (value / endSpaceStep).round() * endSpaceStep;
  return stepped.clamp(endSpaceMin, endSpaceMax);
}

/// 服务器上和列表、编辑有关的使用偏好（所有设备共用，在 Web 的设置里改；排序方式、时间显示、底部留白、外部图片和媒体 App 的设置里也能改）：
/// 文件夹和笔记怎么排、新建笔记默认用哪种、时间按本地还是 UTC 显示（D47）、编辑区底部留白（D46）。
/// 写法和接口里的一样（name_asc、updated_desc、rich……）
class LibraryPreferences {
  const LibraryPreferences({
    this.folderSort = 'name_asc',
    this.noteSort = 'updated_desc',
    this.defaultNoteFormat = 'rich',
    this.externalMedia = 'click',
    this.externalMediaVault = 'click',
    this.timeDisplay = 'local',
    this.endSpaceEnabled = true,
    this.endSpace = endSpaceDefault,
  });

  factory LibraryPreferences.fromJson(Map<String, Object?> json) => LibraryPreferences(
    folderSort: json['folder_sort'] as String? ?? 'name_asc',
    noteSort: json['note_sort'] as String? ?? 'updated_desc',
    defaultNoteFormat: json['default_note_format'] as String? ?? 'rich',
    externalMedia: json['external_media_normal'] as String? ?? 'click',
    externalMediaVault: json['external_media_vault'] as String? ?? 'click',
    timeDisplay: json['time_display'] == 'utc' ? 'utc' : 'local',
    endSpaceEnabled: json['editor_end_space_enabled'] as bool? ?? true,
    endSpace: normalizeEndSpace(json['editor_end_space']),
  );

  /// 默认和服务端的一样（apps/server/src/settings.ts 的 PREFERENCES）
  final String folderSort;
  final String noteSort;
  final String defaultNoteFormat;

  /// 普通笔记里外部图片、音视频的加载策略：always / click / proxy / never（编辑器的 externalMedia）。
  /// proxy 是「安全加载」（D50）：图片由实例代取，视频、音频点了才加载
  final String externalMedia;

  /// 私密笔记里的，单独设置，没有 proxy（Web 的设置里两项分开；2026-12-08 安全自查前 App 一直用普通区的那项）
  final String externalMediaVault;

  /// 界面上的具体时间按本地时间（local，默认）还是 UTC（utc）显示（2026-12-14 定的，Web 和 App 共用）
  final String timeDisplay;

  bool get timeInUtc => timeDisplay == 'utc';

  /// 编辑区底部留白开着没有。关掉时数值留着，再打开还是它（和 Web 一样）
  final bool endSpaceEnabled;

  /// 底部留白占编辑区可见高度的百分比（10–90）
  final int endSpace;

  /// 编辑页交给编辑器的留白：百分比，关掉时是 0
  int get editorEndSpace => endSpaceEnabled ? endSpace : 0;

  /// 这一区的笔记用哪个策略。私密笔记不代取：万一收到 proxy，按点击后加载
  String externalMediaFor({required bool vault}) =>
      !vault ? externalMedia : (externalMediaVault == 'proxy' ? 'click' : externalMediaVault);

  Map<String, Object?> toJson() => {
    'folder_sort': folderSort,
    'note_sort': noteSort,
    'default_note_format': defaultNoteFormat,
    'external_media_normal': externalMedia,
    'external_media_vault': externalMediaVault,
    'time_display': timeDisplay,
    'editor_end_space_enabled': endSpaceEnabled,
    'editor_end_space': endSpace,
  };

  LibraryPreferences copyWith({String? folderSort}) => LibraryPreferences(
    folderSort: folderSort ?? this.folderSort,
    noteSort: noteSort,
    defaultNoteFormat: defaultNoteFormat,
    externalMedia: externalMedia,
    externalMediaVault: externalMediaVault,
    timeDisplay: timeDisplay,
    endSpaceEnabled: endSpaceEnabled,
    endSpace: endSpace,
  );

  @override
  bool operator ==(Object other) =>
      other is LibraryPreferences &&
      other.folderSort == folderSort &&
      other.noteSort == noteSort &&
      other.defaultNoteFormat == defaultNoteFormat &&
      other.externalMedia == externalMedia &&
      other.externalMediaVault == externalMediaVault &&
      other.timeDisplay == timeDisplay &&
      other.endSpaceEnabled == endSpaceEnabled &&
      other.endSpace == endSpace;

  @override
  int get hashCode => Object.hash(
    folderSort,
    noteSort,
    defaultNoteFormat,
    externalMedia,
    externalMediaVault,
    timeDisplay,
    endSpaceEnabled,
    endSpace,
  );
}

class InstanceRecord {
  const InstanceRecord({
    required this.id,
    required this.origin,
    required this.title,
    required this.addedAt,
    this.language,
    this.preferences = const LibraryPreferences(),
    this.editorSchema,
    this.needsLogin = false,
    this.lapsedAt,
  });

  factory InstanceRecord.fromJson(Map<String, Object?> json) => InstanceRecord(
    id: json['id'] as String,
    origin: json['origin'] as String,
    title: json['title'] as String,
    addedAt: DateTime.fromMillisecondsSinceEpoch(json['added_at'] as int, isUtc: true),
    language: json['language'] as String?,
    preferences: json['preferences'] is Map<String, Object?>
        ? LibraryPreferences.fromJson(json['preferences']! as Map<String, Object?>)
        : const LibraryPreferences(),
    editorSchema: json['editor_schema'] as int?,
    needsLogin: json['needs_login'] as bool? ?? false,
    lapsedAt: switch (json['lapsed_at']) {
      final int ms => DateTime.fromMillisecondsSinceEpoch(ms, isUtc: true),
      // 1.0 的清单里没有这一项：会话已经失效的从这次打开算起（InstanceRegistry.load 随即写回去）
      _ when !json.containsKey('lapsed_at') && json['needs_login'] == true => clock.now().toUtc(),
      _ => null,
    },
  );

  final String id;

  /// 实例的规范地址（https://…，本机调试时可以是 http://localhost:…），不带路径
  final String origin;

  /// 笔记本的标题（登录后从 meta 拿到的，主人可以在 Web 的设置里改）
  final String title;
  final DateTime addedAt;

  /// 服务器上的界面语言偏好（zh-CN、en）。登录之后界面跟它
  final String? language;

  /// 服务器上的排序方式、默认笔记类型。登录时读一次，之后同步时隔一阵刷新
  final LibraryPreferences preferences;

  /// 登录时实例的编辑器 schema 版本。新建富文本笔记用它和 App 内置的版本里小的那个：
  /// 实例上的 Web 还没升级时，它打开 App 新建的笔记不会当成「更新的版本创建的」
  final int? editorSchema;

  /// 要重新登录：会话失效了（收到 401），或者登出了
  final bool needsLogin;

  /// 会话自己失效的时间（UTC）。本地库从这时起最多留 [lapsedKeep]（D46），重新登录后清空；
  /// 登出、过了期限清掉本地库之后也是 null（本地已经没有数据）
  final DateTime? lapsedAt;

  InstanceRecord copyWith({
    String? origin,
    String? title,
    String? language,
    LibraryPreferences? preferences,
    int? editorSchema,
    bool? needsLogin,
    DateTime? lapsedAt,
    bool clearLapsed = false,
  }) => InstanceRecord(
    id: id,
    origin: origin ?? this.origin,
    title: title ?? this.title,
    addedAt: addedAt,
    language: language ?? this.language,
    preferences: preferences ?? this.preferences,
    editorSchema: editorSchema ?? this.editorSchema,
    needsLogin: needsLogin ?? this.needsLogin,
    lapsedAt: clearLapsed ? null : lapsedAt ?? this.lapsedAt,
  );

  Map<String, Object?> toJson() => {
    'id': id,
    'origin': origin,
    'title': title,
    'added_at': addedAt.millisecondsSinceEpoch,
    if (language != null) 'language': language,
    'preferences': preferences.toJson(),
    if (editorSchema != null) 'editor_schema': editorSchema,
    'needs_login': needsLogin,
    // 没有也写出来（null）：读的时候据此分出 1.0 的清单
    'lapsed_at': lapsedAt?.millisecondsSinceEpoch,
  };
}

/// 会话自己失效后，本地库最多留多久（D46 的 App 这一边，2026-12-15 定的 B，和 Web 一样 7 天）
const lapsedKeep = Duration(days: 7);

/// 所有登记过的实例，以及当前是哪一个（同一时刻只有一个当前实例）
class InstancesSnapshot {
  const InstancesSnapshot({this.records = const [], this.currentId});

  final List<InstanceRecord> records;
  final String? currentId;

  InstanceRecord? get current {
    for (final record in records) {
      if (record.id == currentId) return record;
    }
    return null;
  }

  InstanceRecord? byId(String id) {
    for (final record in records) {
      if (record.id == id) return record;
    }
    return null;
  }

  /// 加入或替换同一个 id 的那条，并设为当前
  InstancesSnapshot upsert(InstanceRecord record) {
    final exists = records.any((item) => item.id == record.id);
    return InstancesSnapshot(
      records: exists ? [for (final item in records) item.id == record.id ? record : item] : [...records, record],
      currentId: record.id,
    );
  }

  InstancesSnapshot replace(InstanceRecord record) => InstancesSnapshot(
    records: [for (final item in records) item.id == record.id ? record : item],
    currentId: currentId,
  );

  /// 去掉一个；去掉的是当前实例时，换成剩下的第一个
  InstancesSnapshot without(String id) {
    final rest = [
      for (final item in records)
        if (item.id != id) item,
    ];
    final current = currentId == id ? (rest.isEmpty ? null : rest.first.id) : currentId;
    return InstancesSnapshot(records: rest, currentId: current);
  }

  InstancesSnapshot withCurrent(String id) => InstancesSnapshot(records: records, currentId: id);
}

/// 清单文件和每个实例的目录
class InstanceRegistry {
  InstanceRegistry(this.root);

  /// App 的私有目录（path_provider 的 getApplicationSupportDirectory）
  final Directory root;

  File get _file => File('${root.path}/instances.json');

  Directory instanceDir(String id) {
    if (!instanceIdPattern.hasMatch(id)) throw ArgumentError.value(id, 'id', 'not an instance id');
    return Directory('${root.path}/instances/$id');
  }

  /// 登录成功后建好实例的目录
  Future<void> createInstanceDir(String id) => instanceDir(id).create(recursive: true);

  /// 移除实例时整个删掉它的目录
  Future<void> deleteInstanceDir(String id) async {
    final dir = instanceDir(id);
    if (await dir.exists()) await dir.delete(recursive: true);
  }

  /// 读清单。文件不存在（第一次打开）或者坏了时是空的：坏了的情况不该出现，出现了也不能让 App 打不开
  Future<InstancesSnapshot> load() async {
    try {
      final json = jsonDecode(await _file.readAsString()) as Map<String, Object?>;
      final items = [
        for (final item in json['instances'] as List<Object?>)
          if (item is Map<String, Object?> && instanceIdPattern.hasMatch(item['id'] as String? ?? '')) item,
      ];
      final records = [for (final item in items) InstanceRecord.fromJson(item)];
      final current = json['current'] as String?;
      final snapshot = InstancesSnapshot(
        records: records,
        currentId: records.any((record) => record.id == current) ? current : records.firstOrNull?.id,
      );
      // 1.0 的清单：会话已经失效的，失效时间按这次打开算，马上写回去（不然每次打开都重新算，永远到不了期限）
      if (items.any((item) => item['needs_login'] == true && !item.containsKey('lapsed_at'))) await save(snapshot);
      return snapshot;
    } on PathNotFoundException {
      return const InstancesSnapshot();
    } on FormatException {
      return const InstancesSnapshot();
    } on TypeError {
      return const InstancesSnapshot();
    }
  }

  /// 先写临时文件再改名，写到一半断电也不会留下半个文件
  Future<void> save(InstancesSnapshot snapshot) async {
    await root.create(recursive: true);
    final temp = File('${_file.path}.tmp');
    await temp.writeAsString(
      jsonEncode({
        'version': 1,
        'current': snapshot.currentId,
        'instances': [for (final record in snapshot.records) record.toJson()],
      }),
      flush: true,
    );
    await temp.rename(_file.path);
  }
}

/// 安全存储的最小接口：App 里用系统的安全存储，测试里用内存里的
abstract interface class SecretStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class SystemSecretStore implements SecretStore {
  SystemSecretStore([FlutterSecureStorage? storage]) : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

class MemorySecretStore implements SecretStore {
  final values = <String, String>{};

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async => values[key] = value;

  @override
  Future<void> delete(String key) async => values.remove(key);
}

/// Cloudflare Access 的服务令牌（docs/15-mobile-client.md 第 3.1 节）
class AccessToken {
  const AccessToken(this.clientId, this.clientSecret);

  final String clientId;
  final String clientSecret;

  Map<String, String> get headers => {'CF-Access-Client-Id': clientId, 'CF-Access-Client-Secret': clientSecret};
}

/// 一个实例在安全存储里的全部机密
class InstanceSecrets {
  const InstanceSecrets({this.sessionToken, this.deviceToken, this.kdf, this.access});

  /// 会话令牌（Authorization: Bearer）。会话失效后删掉
  final String? sessionToken;

  /// 设备令牌：下次登录带上，服务端认得这台设备，不发「新设备登录」的邮件
  final String? deviceToken;

  /// 登录时用的 KDF 参数（JSON）
  final String? kdf;
  final AccessToken? access;

  Map<String, String> get accessHeaders => access?.headers ?? const {};
}

/// 机密怎么包、该不该包（store_keys.dart 的 [KeystoreSecretSealer]）：会话令牌这几样和本地库的密钥一样，
/// 设置里「只在手机解锁时打开本地数据」开着、手机设了锁屏密码时，用那把「只在手机解锁着时能用」的 Keystore 密钥包起来
/// （D44；2026-12-08 安全自查前只包了库密钥，锁着的手机被借漏洞取走会话令牌，照样能从服务端读写普通区）
abstract interface class SecretSealer {
  /// 现在该不该包
  Future<bool> shouldSeal();

  /// 包好的写法（`k1:<iv>:<密文>`）。包不上时抛出
  Future<String> seal(String value);

  /// 解开 [seal] 的结果。手机锁着时抛出（调用方原样往上抛）；包它的密钥永久没了时返回 null
  Future<String?> open(String sealed);
}

/// 包好的机密的前缀（和库密钥的一样）
const sealedSecretPrefix = 'k1:';

/// 按实例 id 读写机密。键名是 `instance.<id>.<名字>`
class InstanceSecretsStore {
  InstanceSecretsStore(this._store, {this.sealer});

  final SecretStore _store;

  /// 没有时（单元测试）一律存明文；读到包好的也解不开，当作没有
  final SecretSealer? sealer;

  static const _names = ['session_token', 'device_token', 'kdf', 'access_client_id', 'access_client_secret'];

  /// 要包起来的几样：拿到就能连上实例。KDF 参数不是机密
  static const _sealedNames = {'session_token', 'device_token', 'access_client_id', 'access_client_secret'};

  /// 解开过的：键 → (安全存储里的原文, 明文)。省得每次都过 Keystore；包它的密钥被系统删掉（Android 12 到 14
  /// 去掉锁屏密码时）还能靠这一份换成明文、不用重新登录（照库密钥的 StoreKeys._held）
  final _opened = <String, (String, String)>{};

  Future<String?> _read(String id, String name) async {
    final key = _key(id, name);
    final raw = await _store.read(key);
    if (raw == null || !_sealedNames.contains(name) || !raw.startsWith(sealedSecretPrefix)) return raw;
    final cached = _opened[key];
    if (cached != null && cached.$1 == raw) return cached.$2;
    final sealer = this.sealer;
    if (sealer == null) return null;
    final value = await sealer.open(raw);
    if (value != null) {
      _opened[key] = (raw, value);
      return value;
    }
    // 包它的密钥永久没了：手里有解开过的就换成明文保住，没有就删掉（会话令牌没了 → 要重新登录）
    if (cached != null) {
      await _store.write(key, cached.$2);
      _opened.remove(key);
      return cached.$2;
    }
    await _store.delete(key);
    return null;
  }

  Future<void> _write(String id, String name, String value) async {
    final key = _key(id, name);
    final sealer = this.sealer;
    if (_sealedNames.contains(name) && sealer != null && await sealer.shouldSeal()) {
      try {
        final raw = await sealer.seal(value);
        await _store.write(key, raw);
        _opened[key] = (raw, value);
        return;
      } on Exception {
        // 包不上（手机正好锁上了之类）：先存明文，下次 reconcileSecrets 再包
      }
    }
    await _store.write(key, value);
    _opened.remove(key);
  }

  Future<void> _delete(String id, String name) async {
    final key = _key(id, name);
    _opened.remove(key);
    await _store.delete(key);
  }

  /// 把实例 [id] 的令牌换成现在该用的形式（[seal]：包起来；否则明文）。返回令牌有没有丢（包它的密钥没了、手里也没有
  /// 解开过的，删掉了，要重新登录）。手机锁着时原样抛出
  Future<bool> reconcileSecrets(String id, {required bool seal}) async {
    var lost = false;
    for (final name in _sealedNames) {
      final key = _key(id, name);
      final raw = await _store.read(key);
      if (raw == null) continue;
      final isSealed = raw.startsWith(sealedSecretPrefix);
      if (seal && !isSealed) {
        await _write(id, name, raw);
      } else if (!seal && isSealed) {
        final value = await _read(id, name);
        if (value == null) {
          lost = true;
        } else {
          await _store.write(key, value);
          _opened.remove(key);
        }
      } else if (seal && isSealed && _opened.containsKey(key)) {
        // 包它的密钥还在不在（Android 12 到 14 去掉、再设上锁屏密码之后就换了一把），不在就用手里的那份重新包
        if (await sealer!.open(raw) == null) await _write(id, name, _opened[key]!.$2);
      }
    }
    return lost;
  }

  String _key(String id, String name) {
    if (!instanceIdPattern.hasMatch(id)) throw ArgumentError.value(id, 'id', 'not an instance id');
    return 'instance.$id.$name';
  }

  /// 手机锁着、令牌是包着的时候解不开，抛 [SecretSealer.open] 的异常（store_keys.dart 的 StoreLockedException）
  Future<InstanceSecrets> load(String id) async {
    final values = {for (final name in _names) name: await _read(id, name)};
    final clientId = values['access_client_id'];
    final clientSecret = values['access_client_secret'];
    return InstanceSecrets(
      sessionToken: values['session_token'],
      deviceToken: values['device_token'],
      kdf: values['kdf'],
      access: clientId != null && clientSecret != null ? AccessToken(clientId, clientSecret) : null,
    );
  }

  /// 登录成功之后整体写一遍。Access 的服务令牌为 null 时删掉旧的
  Future<void> save(String id, InstanceSecrets secrets) async {
    final values = {
      'session_token': secrets.sessionToken,
      'device_token': secrets.deviceToken,
      'kdf': secrets.kdf,
      'access_client_id': secrets.access?.clientId,
      'access_client_secret': secrets.access?.clientSecret,
    };
    for (final MapEntry(:key, :value) in values.entries) {
      if (value == null) {
        await _delete(id, key);
      } else {
        await _write(id, key, value);
      }
    }
  }

  /// 只换 Access 的服务令牌，null 是删掉。别的机密不动
  Future<void> saveAccess(String id, AccessToken? access) async {
    if (access == null) {
      await _delete(id, 'access_client_id');
      await _delete(id, 'access_client_secret');
      return;
    }
    await _write(id, 'access_client_id', access.clientId);
    await _write(id, 'access_client_secret', access.clientSecret);
  }

  /// 会话失效：只删会话令牌，设备令牌和 Access 的服务令牌留着，重新登录还要用
  Future<void> dropSession(String id) => _delete(id, 'session_token');

  /// 本地库的密钥（docs/15-mobile-client.md 第 4.2 节）。不归 [save] 管：重新登录时整体写机密，不能把它冲掉，
  /// 不然本地库（连同没推上去的改动）就打不开了。明文或包好的两种形式，见 store_keys.dart
  Future<String?> readDatabaseKey(String id) => _store.read(_key(id, 'db_key'));

  Future<void> writeDatabaseKey(String id, String key) => _store.write(_key(id, 'db_key'), key);

  /// 本地库的文件名（实例目录下）。第一次打开时随机起的，和密钥放在一起：卸载重装、清除数据之后安全存储清空，
  /// 下次打开换一个名字
  Future<String?> readDatabaseFile(String id) => _store.read(_key(id, 'db_file'));

  Future<void> writeDatabaseFile(String id, String name) => _store.write(_key(id, 'db_file'), name);

  /// 上次关库（手机锁上、App 切到后台）时还有几个改动没推上去（M12 阶段 4）。本地库的密钥万一永久失效、只能删库重建时，
  /// 告诉用户丢了几个；那时库已经打不开，数不了
  Future<int?> readDatabasePending(String id) async => int.tryParse(await _store.read(_key(id, 'db_pending')) ?? '');

  Future<void> writeDatabasePending(String id, int count) => _store.write(_key(id, 'db_pending'), '$count');

  /// 忘掉本地库的密钥和文件名（登出时，库文件随之删掉）
  Future<void> dropDatabase(String id) async {
    await _store.delete(_key(id, 'db_key'));
    await _store.delete(_key(id, 'db_file'));
    await _store.delete(_key(id, 'db_pending'));
  }

  /// 指纹解锁私密笔记本的数据块（JSON：vk_id、iv、密文；docs/15-mobile-client.md 第 6.1 节）。密文要 Keystore 里
  /// 要求指纹的密钥才解得开，这里的存储本身不要求验证。和会话绑在一起：登出、会话失效时删掉
  Future<String?> readVaultDevice(String id) => _store.read(_key(id, 'vault_device'));

  Future<void> writeVaultDevice(String id, String value) => _store.write(_key(id, 'vault_device'), value);

  Future<void> dropVaultDevice(String id) => _store.delete(_key(id, 'vault_device'));

  /// 验证码器在这台手机上的设备槽（JSON：otp_id、iv、密文；docs/15-mobile-client.md 第 6.9 节）。密文要 Keystore 里
  /// 要求验证的密钥才解得开。和会话无关（服务端的解锁态靠根密钥签名）：登出、会话失效时留着，移除实例时才删
  Future<String?> readOtpDevice(String id) => _store.read(_key(id, 'otp_device'));

  Future<void> writeOtpDevice(String id, String value) => _store.write(_key(id, 'otp_device'), value);

  Future<void> dropOtpDevice(String id) => _store.delete(_key(id, 'otp_device'));

  /// 移除实例：删掉它的全部机密，包括本地库的密钥和文件名、指纹解锁的数据块、验证码器的设备槽
  Future<void> clear(String id) async {
    for (final name in [..._names, 'db_key', 'db_file', 'db_pending', 'vault_device', 'otp_device']) {
      await _delete(id, name);
    }
  }
}
