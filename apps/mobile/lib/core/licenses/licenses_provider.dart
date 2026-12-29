// 开源许可页用的全部声明，分好组。
import 'package:flutter/foundation.dart' show LicenseRegistry;
import 'package:flutter/services.dart' show rootBundle;
import 'package:otpward/otpward.dart' show OtpWardLicenses;
import 'package:riverpod_annotation/riverpod_annotation.dart';

import 'app_licenses.dart';
import 'license_groups.dart';

part 'licenses_provider.g.dart';

/// 只读一次（几百个包，进出页面不用每次都重新收集）
@Riverpod(keepAlive: true)
Future<LicenseCatalog> licenseCatalog(Ref ref) async {
  // 某一份声明读不到时跳过它，别的照样列
  final entries = await LicenseRegistry.licenses.handleError((Object _) {}).toList();
  final otpWard = await AppLicenses.read(rootBundle, OtpWardLicenses.asset, LicenseGroup.native);
  return groupLicenses(entries, otpWard: otpWard);
}
