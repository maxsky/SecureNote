// 登录时报给服务端的设备名（会话列表里显示，docs/07-auth.md 第 4 节）：厂商加型号，比如「Google Pixel 9」。
import 'dart:io';

import 'package:device_info_plus/device_info_plus.dart';

/// 服务端允许的最长设备名
const _maxLength = 100;

Future<String> readDeviceName() async {
  try {
    if (Platform.isAndroid) {
      final info = await DeviceInfoPlugin().androidInfo;
      return composeDeviceName(info.manufacturer, info.model, fallback: 'Android');
    }
    if (Platform.isIOS) {
      final info = await DeviceInfoPlugin().iosInfo;
      return composeDeviceName('Apple', info.utsname.machine, fallback: 'iPhone');
    }
  } on Exception {
    // 读不到就用平台名
  }
  return Platform.operatingSystem;
}

/// 型号本身已经以厂商开头时（三星的「Samsung SM-…」不会，但有的厂商会）不重复厂商名。
String composeDeviceName(String manufacturer, String model, {required String fallback}) {
  final maker = manufacturer.trim();
  final type = model.trim();
  final name = switch ((maker.isEmpty, type.isEmpty)) {
    (true, true) => fallback,
    (true, false) => type,
    (false, true) => _capitalize(maker),
    (false, false) when type.toLowerCase().startsWith(maker.toLowerCase()) => type,
    _ => '${_capitalize(maker)} $type',
  };
  return name.length <= _maxLength ? name : name.substring(0, _maxLength);
}

String _capitalize(String text) => text[0].toUpperCase() + text.substring(1);
