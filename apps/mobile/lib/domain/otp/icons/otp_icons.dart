// 验证码器的图标（M13 阶段 7，docs/15-mobile-client.md 第 6.10 节、docs/20-otp-authenticator-plan.md 第 7 节）：
// - 本机的图标包（索引常驻内存，图标按需从文件里读）；
// - 和实例对版本：打开验证码器时问一次 GET /otp/icons，版本变了才下载；只在 Wi-Fi 下自动下，用流量时等手动点（2026-12-15 定的）；
// - 下载的按实例代码里写的 SHA-256 核对，对不上不用；解开在别的 isolate 里做；实例给的大小超过 [OtpIconSync.maxDownloadBytes]
//   的不下，下载时收到的比实例给的大小多就断开，解开的量也有上限（icon_pack_parser.dart；安全审查 A-12、S6）；
// - 手动导入 Aegis 格式的图标包；
// - 开关「下载图标包」只在这台手机上（2026-12-15 定的），关掉时删掉下载的，导入的不动。
// 只下整包、从不按网站取：实例和上游都不知道用了哪些网站。上锁时清掉读出来的图标（看得出显示过哪些网站）。
import 'dart:async';
import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:clock/clock.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_svg/flutter_svg.dart' show svg;
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:flutter/painting.dart' show ImageProvider;
import 'package:sn_api/sn_api.dart' show ApiException;
import 'package:sn_api/sn_api.dart' as contract show OtpIconPack;

import '../../../core/theme/theme_providers.dart' show appSettingsStoreProvider, initialAppSettingsProvider;
import '../../attachments/attachments.dart' show attachmentPlatformProvider;
import '../../instances/instance_api.dart';
import '../../instances/instances_controller.dart' show instanceRegistryProvider;
import '../otp_session.dart';
import 'icon_library.dart';
import 'icon_pack.dart';
import 'icon_pack_parser.dart';
import 'icon_store.dart';

part 'otp_icons.g.dart';

@Riverpod(keepAlive: true)
OtpIconStore otpIconStore(Ref ref) => OtpIconStore(ref.read(instanceRegistryProvider).root);

/// 本机的图标包，按匹配的先后排好
@Riverpod(keepAlive: true)
class OtpIcons extends _$OtpIcons {
  @override
  Future<OtpIconLibrary> build() async => OtpIconLibrary(await ref.read(otpIconStoreProvider).loadAll());

  Future<void> reload() async {
    ref.read(otpIconCacheProvider).clear();
    state = AsyncData(OtpIconLibrary(await ref.read(otpIconStoreProvider).loadAll()));
  }

  /// 手动导入 Aegis 格式的图标包（zip）。格式不对时抛 [IconPackFormatException]
  Future<OtpIconPack> import(String path) async {
    final file = File(path);
    if (await file.length() > maxImportBytes) throw const IconPackFormatException('too large');
    final importedAt = clock.now().millisecondsSinceEpoch;
    final parsed = await Isolate.run(() => parseAegisPack(File(path).readAsBytesSync(), importedAt: importedAt));
    await ref.read(otpIconStoreProvider).save(parsed);
    await reload();
    return parsed.pack;
  }

  Future<void> remove(String id) async {
    await ref.read(otpIconStoreProvider).delete(id);
    await reload();
  }

  /// 导入的文件最大多少：aegis-icons 整包约 1 MB，留足余量
  static const maxImportBytes = 64 * 1024 * 1024;
}

/// 读出来的图标（字节），最多留 [capacity] 个。上锁、换了图标包时清空，连同解码过的图：flutter_svg 的缓存、
/// PNG、JPEG 图标在 Flutter 图片缓存里的那份（[track] 记下的，安全审查 A-13）
class OtpIconCache {
  OtpIconCache(this._store);

  static const capacity = 300;

  final OtpIconStore _store;
  // 按最近用到的先后排（Dart 的 Map 字面量就是按插入顺序的）
  final _bytes = <OtpIconRef, Uint8List>{};
  final _pending = <OtpIconRef, Future<Uint8List?>>{};
  var _generation = 0;

  Uint8List? peek(OtpIconRef icon) {
    final bytes = _bytes.remove(icon);
    if (bytes != null) _bytes[icon] = bytes;
    return bytes;
  }

  Future<Uint8List?> load(OtpIconRef icon) {
    final cached = peek(icon);
    if (cached != null) return Future.value(cached);
    final generation = _generation;
    return _pending.putIfAbsent(icon, () async {
      try {
        final bytes = await _store.read(icon.pack.id, icon.entry);
        if (bytes != null && generation == _generation) {
          _bytes[icon] = bytes;
          if (_bytes.length > capacity) _bytes.remove(_bytes.keys.first);
        }
        return bytes;
      } finally {
        _pending.remove(icon);
      }
    });
  }

  /// 显示过的 PNG、JPEG 图标（解码后的图在 Flutter 的图片缓存里）
  final _images = <ImageProvider>{};

  /// 记下一个显示过的位图图标，清空时从图片缓存里去掉
  void track(ImageProvider image) => _images.add(image);

  @visibleForTesting
  int get trackedImages => _images.length;

  void clear() {
    _generation++;
    _bytes.clear();
    // flutter_svg 自己也按内容缓存解析好的图
    svg.cache.clear();
    for (final image in _images) {
      unawaited(image.evict());
    }
    _images.clear();
  }
}

@Riverpod(keepAlive: true)
OtpIconCache otpIconCache(Ref ref) {
  final cache = OtpIconCache(ref.read(otpIconStoreProvider));
  ref.listen(otpSessionProvider.select((s) => s.phase), (_, phase) {
    if (phase != OtpPhase.unlocked) cache.clear();
  });
  return cache;
}

/// 「下载图标包」：这台手机上的设置，默认开
@Riverpod(keepAlive: true)
class OtpIconDownload extends _$OtpIconDownload {
  @override
  bool build() => ref.watch(initialAppSettingsProvider).otpIconDownload;

  Future<void> set(bool value) async {
    state = value;
    final store = ref.read(appSettingsStoreProvider);
    if (store != null) await store.save((await store.load()).copyWith(otpIconDownload: value));
    if (value) {
      await ref.read(otpIconSyncProvider.notifier).refresh(force: true, wifiOnly: true);
    } else {
      await ref.read(otpIconSyncProvider.notifier).removeDownloaded();
    }
  }
}

enum OtpIconSyncPhase {
  idle,
  checking,

  /// 有要下载的，但现在用的是流量
  waitingWifi,
  downloading,
  upToDate,
  failed,
}

enum OtpIconFailure {
  /// 连不上实例，或者实例取不到上游
  network,

  /// 下载的和实例给的长度、SHA-256 对不上，或者解不开
  integrity,
}

class OtpIconSyncState {
  const OtpIconSyncState({this.phase = OtpIconSyncPhase.idle, this.pendingBytes = 0, this.failure, this.checkedAt});

  final OtpIconSyncPhase phase;

  /// 等 Wi-Fi、下载中时：还要下载多少字节
  final int pendingBytes;
  final OtpIconFailure? failure;

  /// 上次和实例对上版本的时间
  final DateTime? checkedAt;

  bool get busy => phase == OtpIconSyncPhase.checking || phase == OtpIconSyncPhase.downloading;
}

/// 和实例对图标包的版本、下载
@Riverpod(keepAlive: true)
class OtpIconSync extends _$OtpIconSync {
  /// 对上版本之后，这么久之内再打开验证码器不再问实例
  static const recheckAfter = Duration(hours: 6);

  /// App 认识的格式
  static const formats = {'aegis', 'simple-icons'};

  /// 实例给的大小超过这么多的不下载（aegis-icons 约 1 MB，Simple Icons 约 6.5 MB）
  static const maxDownloadBytes = 32 * 1024 * 1024;

  @override
  OtpIconSyncState build() => const OtpIconSyncState();

  /// 打开验证码器时调（[force] 为假）：开关开着、离上次对上版本超过 [recheckAfter] 才问实例。
  /// 「现在下载」传 [force] 为真、[wifiOnly] 为假：用流量也下。
  Future<void> refresh({bool force = false, bool wifiOnly = true}) async {
    if (state.busy || !ref.read(otpIconDownloadProvider)) return;
    final last = state.checkedAt;
    if (!force &&
        state.phase == OtpIconSyncPhase.upToDate &&
        last != null &&
        clock.now().difference(last) < recheckAfter) {
      return;
    }
    state = OtpIconSyncState(phase: OtpIconSyncPhase.checking, checkedAt: last);
    try {
      final listed = await ref.read(instanceApiProvider)((api) => api.otp.listOtpIconPacks());
      final store = ref.read(otpIconStoreProvider);
      final known = [
        for (final pack in listed.packs)
          if (formats.contains(pack.format) && iconPackIdPattern.hasMatch(pack.id) && !pack.id.startsWith('import-'))
            pack,
      ];
      // 大得不像图标包的不下（实例出了问题或被攻破），设置里照「对不上」说明
      final wanted = [
        for (final pack in known)
          if (pack.size > 0 && pack.size <= maxDownloadBytes) pack,
      ];
      final oversized = wanted.length != known.length;
      final installed = {
        for (final pack in await store.loadAll())
          if (!pack.imported) pack.id: pack,
      };
      var changed = false;
      for (final id in installed.keys) {
        if (wanted.any((pack) => pack.id == id)) continue;
        await store.delete(id);
        changed = true;
      }
      // 内容没变、只是先后变了的不重新下载（先后只在下载时记下，实例改先后都伴随着换版本）
      final missing = [
        for (final pack in wanted)
          if (installed[pack.id]?.sha256 != pack.sha256) pack,
      ];
      if (missing.isEmpty) {
        if (changed) await ref.read(otpIconsProvider.notifier).reload();
        if (oversized) throw const IconPackFormatException('too large');
        state = OtpIconSyncState(phase: OtpIconSyncPhase.upToDate, checkedAt: clock.now());
        return;
      }
      var pending = missing.fold(0, (sum, pack) => sum + pack.size);
      if (wifiOnly && !await ref.read(attachmentPlatformProvider).unmetered()) {
        if (changed) await ref.read(otpIconsProvider.notifier).reload();
        state = OtpIconSyncState(phase: OtpIconSyncPhase.waitingWifi, pendingBytes: pending, checkedAt: last);
        return;
      }
      for (final pack in missing) {
        state = OtpIconSyncState(phase: OtpIconSyncPhase.downloading, pendingBytes: pending, checkedAt: last);
        await _download(pack, wanted.indexOf(pack));
        pending -= pack.size;
        // 一个包下好就用上，不等另一个
        await ref.read(otpIconsProvider.notifier).reload();
        if (!ref.read(otpIconDownloadProvider)) return;
      }
      if (oversized) throw const IconPackFormatException('too large');
      state = OtpIconSyncState(phase: OtpIconSyncPhase.upToDate, checkedAt: clock.now());
    } on IconPackFormatException {
      state = OtpIconSyncState(phase: OtpIconSyncPhase.failed, failure: OtpIconFailure.integrity, checkedAt: last);
    } catch (_) {
      state = OtpIconSyncState(phase: OtpIconSyncPhase.failed, failure: OtpIconFailure.network, checkedAt: last);
    }
  }

  /// 关掉开关：删掉下载的包（导入的不动）
  Future<void> removeDownloaded() async {
    final store = ref.read(otpIconStoreProvider);
    for (final pack in await store.loadAll()) {
      if (!pack.imported) await store.delete(pack.id);
    }
    state = const OtpIconSyncState();
    await ref.read(otpIconsProvider.notifier).reload();
  }

  Future<void> _download(OtpIconPackInfo pack, int rank) async {
    final client = await ref.read(instanceClientProvider)();
    if (client == null) throw StateError('not signed in');
    final store = ref.read(otpIconStoreProvider);
    await store.dir.create(recursive: true);
    final incoming = store.incoming(pack.id);
    try {
      try {
        await client.downloadOtpIconPack(pack.id, incoming, maxBytes: pack.size);
      } on ApiException catch (error) {
        if (error.code == 'too_large') throw const IconPackFormatException('too large');
        rethrow;
      } finally {
        client.close();
      }
      final path = incoming.path;
      final (id, name, version, format, size, digest) = (
        pack.id,
        pack.name,
        pack.version,
        pack.format,
        pack.size,
        pack.sha256,
      );
      final parsed = await Isolate.run(
        () => verifyAndParse(File(path).readAsBytesSync(), id, name, version, format, size, digest, rank: rank),
      );
      await store.save(parsed);
    } finally {
      if (await incoming.exists()) await incoming.delete();
    }
  }
}

/// 实例给的一个图标包（契约里的 OtpIconPack；和本机的 [OtpIconPack] 区分开）
typedef OtpIconPackInfo = contract.OtpIconPack;

/// 核对长度和 SHA-256，再解开。对不上抛 [IconPackFormatException]。在别的 isolate 里跑
ParsedIconPack verifyAndParse(
  Uint8List bytes,
  String id,
  String name,
  String version,
  String format,
  int size,
  String expectedSha256, {
  int? rank,
}) {
  if (bytes.length != size) throw const IconPackFormatException('size mismatch');
  final digest = sha256.convert(bytes).toString();
  if (digest != expectedSha256) throw const IconPackFormatException('sha256 mismatch');
  return switch (format) {
    'aegis' => parseAegisPack(bytes, id: id, name: name, version: version, sha256: digest, rank: rank),
    'simple-icons' => parseSimpleIconsPack(bytes, id: id, name: name, version: version, sha256: digest, rank: rank),
    _ => throw IconPackFormatException('unknown format $format'),
  };
}
