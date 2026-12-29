// 编辑页的保存（docs/15-mobile-client.md 第 5 节）。编辑器只发 dirty（上次取内容之后第一次改动时一条），不带内容：
// - 停下约 1 秒，取全文（getDocument）写进本地库；一直在写时最多隔 5 秒也写一次，App 被系统结束时丢得少；
// - 停下 4 秒，或者攒着没推的改动满 30 秒，推一次（写本地库本身不触发推送，免得边写边推）；
// - 离开编辑页、切到后台、点「完成」时马上写、马上推（[flush]）。
// 写进本地库就不会丢：断网、服务端暂时不收都没关系，同步引擎之后再推。
import 'dart:async';
import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:sn_store/sn_store.dart';

/// 编辑器交出来的内容（getDocument 的结果）→ 本地库要的正文
NoteBody noteBodyFromSnapshot(Map<String, Object?> snapshot) {
  final format = snapshot['format'] == 'rich' ? 'rich' : 'markdown';
  final ids = snapshot['attachmentIds'];
  return NoteBody(
    format: format,
    // 和 Web 一样存 JSON.stringify 的结果：键的顺序原样保留（jsonDecode 出来的 Map 是按插入顺序的）
    doc: format == 'rich' ? jsonEncode(snapshot['doc']) : null,
    markdown: snapshot['markdown'] as String? ?? '',
    excerpt: snapshot['excerpt'] as String? ?? '',
    schemaVersion: format == 'rich' ? (snapshot['schemaVersion'] as int? ?? 1) : 0,
    attachmentIds: ids is List ? [for (final id in ids) id as String] : null,
  );
}

/// 正文超过了大小上限（编辑器量出来的）
bool snapshotExceeded(Map<String, Object?> snapshot) =>
    (snapshot['size'] as Map<String, Object?>?)?['exceeded'] == true;

class NoteSaver {
  NoteSaver({
    required this.read,
    required this.save,
    required this.push,
    this.onTooLarge,
    this.onError,
    this.onChanged,
    this.saveDelay = const Duration(seconds: 1),
    this.maxSaveDelay = const Duration(seconds: 5),
    this.pushDelay = const Duration(seconds: 4),
    this.maxPushDelay = const Duration(seconds: 30),
  });

  /// 从编辑器取全文
  final Future<Map<String, Object?>> Function() read;

  /// 写进本地库（并排进待推送队列）
  final Future<void> Function(NoteBody body) save;

  /// 推一次（同步）
  final void Function() push;

  /// 正文超过了大小上限：照样存在本机（服务端会拒绝，按「被拒绝的改动」处理），提示用户删减或拆分
  final void Function()? onTooLarge;

  /// 取不到内容、写不进本地库
  final void Function(Object error)? onError;

  /// 状态变了（界面上的保存状态跟着变）
  final void Function()? onChanged;

  final Duration saveDelay;
  final Duration maxSaveDelay;
  final Duration pushDelay;
  final Duration maxPushDelay;

  bool _dirty = false;
  DateTime? _dirtySince;
  DateTime? _unpushedSince;
  Timer? _saveTimer;
  Timer? _pushTimer;
  Future<void>? _saving;
  bool _disposed = false;

  /// 编辑器里有还没写进本地库的改动
  bool get dirty => _dirty || _saving != null;

  /// 打开以来写进本地库的次数（被拒绝的笔记：用户改过没有）
  int saves = 0;

  /// 最后一次写进本地库的内容（认得出本地库里的正文是不是自己写的）
  NoteBody? lastSaved;

  /// 编辑器发来 dirty
  void markDirty() {
    if (_disposed) return;
    final now = clock.now();
    _dirty = true;
    _dirtySince ??= now;
    // 还在写：等停下来再推
    _pushTimer?.cancel();
    _saveTimer?.cancel();
    final left = maxSaveDelay - now.difference(_dirtySince!);
    _saveTimer = Timer(left < saveDelay ? (left.isNegative ? Duration.zero : left) : saveDelay, () {
      unawaited(_saveNow());
    });
    onChanged?.call();
  }

  /// 马上写进本地库；[pushNow] 时接着推（离开编辑页、切到后台、点「完成」）
  Future<void> flush({bool pushNow = false}) async {
    _saveTimer?.cancel();
    await _saveNow();
    if (pushNow && _unpushedSince != null) _pushNow();
  }

  Future<void> _saveNow() async {
    while (true) {
      final running = _saving;
      if (running != null) {
        await running;
        continue;
      }
      if (!_dirty || _disposed) return;
      final saving = _saveOnce();
      _saving = saving;
      final bool ok;
      try {
        ok = await saving;
      } finally {
        _saving = null;
        onChanged?.call();
      }
      // 存不上时不在这里反复试：等下次改动、离开或者切到后台
      if (!ok) return;
    }
  }

  /// 存一次。存不上返回 false（改动还算没存）
  Future<bool> _saveOnce() async {
    _dirty = false;
    _dirtySince = null;
    try {
      final snapshot = await read();
      final body = noteBodyFromSnapshot(snapshot);
      if (snapshotExceeded(snapshot)) onTooLarge?.call();
      await save(body);
      lastSaved = body;
      saves++;
      _schedulePush();
      return true;
    } catch (error) {
      _dirty = true;
      onError?.call(error);
      return false;
    }
  }

  void _schedulePush() {
    if (_disposed) return;
    final now = clock.now();
    _unpushedSince ??= now;
    final waited = now.difference(_unpushedSince!);
    if (waited >= maxPushDelay) {
      _pushNow();
      return;
    }
    final left = maxPushDelay - waited;
    _pushTimer?.cancel();
    _pushTimer = Timer(left < pushDelay ? left : pushDelay, _pushNow);
  }

  void _pushNow() {
    _pushTimer?.cancel();
    _unpushedSince = null;
    if (!_disposed) push();
  }

  /// 不再保存（之前要先 [flush]）
  void dispose() {
    _disposed = true;
    _saveTimer?.cancel();
    _pushTimer?.cancel();
  }
}
