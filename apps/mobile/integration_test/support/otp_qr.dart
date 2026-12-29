// 把 OTPWard 画出来的二维码当成相机画面扫进去（App 里是 Kotlin 把相机的画面交给 OTPWard）。
// 验收测试（otp_acceptance_test.dart）用它做出一份真的换手机中转内容。
import 'dart:ffi';

import 'package:ffi/ffi.dart';
import 'package:otpward/otpward.dart';
// ignore: implementation_imports
import 'package:otpward/src/bindings.g.dart' as native;
import 'package:securenote/domain/otp/otp_ward.dart' show QrModules;

/// 画成灰度的相机画面（每格 4 个像素，四周留 4 格），交给 OTPWard 找。返回认出的种类（`native.OTPWARD_SCAN_*`）
int scanQrAsFrame(QrModules qr) {
  const scale = 4;
  final side = (qr.size + 8) * scale;
  return using((arena) {
    final frame = arena<Uint8>(side * side);
    final pixels = frame.asTypedList(side * side)..fillRange(0, side * side, 255);
    for (var y = 0; y < qr.size; y++) {
      for (var x = 0; x < qr.size; x++) {
        if (!qr.isDark(x, y)) continue;
        for (var dy = 0; dy < scale; dy++) {
          final row = ((y + 4) * scale + dy) * side;
          pixels.fillRange(row + (x + 4) * scale, row + (x + 5) * scale, 0);
        }
      }
    }
    final out = arena<Uint8>();
    final code = native.otpward_scan_frame(frame, side, side, side, out);
    if (code != native.OTPWARD_OK) throw OtpWardException('scan_frame', code);
    return out.value;
  });
}

/// OTPWard 画出来的一个码，只用来扫
class WardQr implements QrModules {
  WardQr(this.code);

  final OtpWardQrCode code;

  @override
  int get size => code.size;

  @override
  bool isDark(int x, int y) => code.isDark(x, y);

  @override
  bool get disposed => code.disposed;

  @override
  void dispose() => code.dispose();
}

/// 换手机的扫码种类
const scanTransfer = native.OTPWARD_SCAN_TRANSFER;
