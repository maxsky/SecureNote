// 设置 · 关于 · 开源许可里 Flutter 自己收不到的声明（M13 阶段 9，docs/15-mobile-client.md 第 9 节）。pub 包和 Flutter 引擎的
// 许可构建时收进了 NOTICES，链进原生库的 Rust 包由 OTPWard 登记（OtpWardLicenses），这里登记另外三类：
// - Android 的 Maven 库（AndroidX、Kotlin、CameraX、WorkManager……）：assets/licenses/android.json，tool/licenses.py
//   从 Gradle 解析出的发布依赖生成，改了 Gradle 依赖之后重新生成（--check 核对是不是最新）；
// - 原生库 SQLite3MultipleCiphers（sqlite3 包下载的预编译库，整库加密用）和它带的几个组件：assets/licenses/native.json，
//   手写的，sqlite3 包升级、换了 SQLite3MultipleCiphers 的版本时对照它的 THIRD_PARTY_NOTICES 核对；
// - 编辑页离线包里的 JS 库和字体：assets/editor/licenses.json，离线包构建时生成（不入库），读不到时跳过。
// 三份的格式都和 OTPWard 的 rust.json 一样：JSON 数组，每项 {"packages": ["包名", …], "text": "许可全文"}；
// 编辑页离线包的每项另有 "group"（归哪组，license_groups.dart），前两份各自整份是一组。
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show AssetBundle, rootBundle;

import 'license_groups.dart';

abstract final class AppLicenses {
  static const android = 'assets/licenses/android.json';
  static const native = 'assets/licenses/native.json';
  static const editor = 'assets/editor/licenses.json';

  static bool _registered = false;

  /// 加进 [LicenseRegistry]。启动时调一次，之后再调什么都不做
  static void register({AssetBundle? bundle}) {
    if (_registered) return;
    _registered = true;
    LicenseRegistry.addLicense(() => entries(bundle ?? rootBundle));
  }

  /// 三份声明里的全部条目
  static Stream<GroupedLicenseEntry> entries(AssetBundle bundle) async* {
    for (final (asset, group) in const [
      (android, LicenseGroup.android),
      (native, LicenseGroup.native),
      (editor, null),
    ]) {
      yield* Stream.fromIterable(await read(bundle, asset, group));
    }
  }

  /// 读一份声明；[group] 为 null 时看每一项自己的 `group`。读不到时是空的（编辑页离线包没构建时就没有它的那份）
  static Future<List<GroupedLicenseEntry>> read(AssetBundle bundle, String asset, LicenseGroup? group) async {
    try {
      // 不用 loadString：大一点的文件它另开 isolate 解码，部件测试里等不到
      return parse(utf8.decode(Uint8List.sublistView(await bundle.load(asset))), group);
    } catch (_) {
      return const [];
    }
  }

  /// 解析一份声明；格式不对的条目跳过
  @visibleForTesting
  static List<GroupedLicenseEntry> parse(String text, LicenseGroup? group) {
    final Object? decoded;
    try {
      decoded = jsonDecode(text);
    } on FormatException {
      return const [];
    }
    if (decoded is! List<Object?>) return const [];
    return [
      for (final entry in decoded)
        if (entry case {'packages': final List<Object?> packages, 'text': final String body}
            when packages.isNotEmpty && packages.every((p) => p is String))
          GroupedLicenseEntry(group ?? LicenseGroup.parse(entry['group']), packages.cast<String>(), body),
    ];
  }
}
