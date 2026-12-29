// 主密码的摘要（docs/06-crypto-spec.md 第 6 节）：二级密码不能和主密码相同，而主密码登录之后就不留着了，拿这份摘要来比。
// 主密码登录成功后留 SHA-256(随机盐 ‖ 登录的认证值) 和登录的盐、KDF 参数；比的时候把新的二级密码照登录的办法派生一遍，
// 同样算摘要。只在内存里：不落盘，也不留主密码和认证值。重启 App 之后没有，那时不检查。
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:crypto/crypto.dart' show sha256;
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;

part 'master_password_digest.g.dart';

class MasterPasswordDigest {
  MasterPasswordDigest._(this._nonce, this._digest, this._salt, this._kdf);

  /// [loginAuth]：登录时提交的认证值（Base64URL），[salt]、[kdf]：派生它用的盐和参数
  factory MasterPasswordDigest.of({
    required String loginAuth,
    required String salt,
    required sc.KdfParams kdf,
    math.Random? random,
  }) {
    final rng = random ?? math.Random.secure();
    final nonce = Uint8List.fromList(List.generate(nonceBytes, (_) => rng.nextInt(256)));
    return MasterPasswordDigest._(nonce, _hash(nonce, loginAuth), salt, kdf);
  }

  static const nonceBytes = 16;

  final Uint8List _nonce;
  final List<int> _digest;
  final String _salt;
  final sc.KdfParams _kdf;

  /// [password] 是不是登录用的那个主密码。[derive] 是登录时的派生（Argon2id，要零点几秒）
  Future<bool> matches(
    String password,
    Future<String> Function(String password, String salt, sc.KdfParams kdf) derive,
  ) async {
    final other = _hash(_nonce, await derive(password, _salt, _kdf));
    var diff = 0;
    for (var i = 0; i < _digest.length; i++) {
      diff |= _digest[i] ^ other[i];
    }
    return diff == 0;
  }

  /// SHA-256(随机盐 ‖ 认证值)。解码出来的认证值用完清零
  static List<int> _hash(Uint8List nonce, String loginAuth) {
    final auth = sc.fromBase64Url(loginAuth);
    final input = Uint8List(nonce.length + auth.length)
      ..setAll(0, nonce)
      ..setAll(nonce.length, auth);
    try {
      return sha256.convert(input).bytes;
    } finally {
      input.fillRange(0, input.length, 0);
      auth.fillRange(0, auth.length, 0);
    }
  }
}

/// 当前实例的主密码摘要，只留一份。登录成功时记下；登出、会话失效、移除实例、切换实例时丢掉（instances_controller.dart）
class MasterPasswordMemo {
  (String, MasterPasswordDigest)? _kept;

  void remember(String instanceId, MasterPasswordDigest digest) => _kept = (instanceId, digest);

  /// 没有时（没登录过、重启过）返回 null
  MasterPasswordDigest? of(String instanceId) => _kept?.$1 == instanceId ? _kept!.$2 : null;

  void drop(String instanceId) {
    if (_kept?.$1 == instanceId) _kept = null;
  }

  void clear() => _kept = null;
}

@Riverpod(keepAlive: true)
MasterPasswordMemo masterPasswordMemo(Ref ref) => MasterPasswordMemo();
