// 假的指纹密钥通道（部件测试，M11 阶段 5）：代替 MainActivity 的 securenote/vaultKey。「加密」是把明文逐字节
// 异或一个固定值再倒过来，只为让存下来的数据块里看不出明文；指纹框每弹一次记一条，按 [outcomes] 的顺序回错误，
// 用完了一律通过。
import 'dart:async';
import 'dart:typed_data';

import 'package:securenote/core/platform/vault_key.dart';

class FakeVaultKey implements VaultKeyPlatform {
  BiometricAvailability available = BiometricAvailability.ready;

  /// 建过、还在的密钥
  final keys = <String>{};

  /// 失效了的密钥（新增了指纹）：解密、加密都报 invalidated，不弹指纹框
  final invalidated = <String>{};

  /// 按过指纹却解不开的密钥（D52：有的手机上 StrongBox 里的解密一律被拒）：弹过指纹框之后报 invalidated
  final unreadable = <String>{};

  /// 下一次弹指纹框时的结果（按顺序用掉）：null 表示按了指纹、通过
  final outcomes = <VaultKeyError?>[];

  /// 弹过的指纹框
  final prompts = <BiometricPromptText>[];

  /// 给了时，指纹框一直开着，直到它完成（测试里在这期间切走、回来）
  Completer<void>? hold;

  static Uint8List _scramble(Uint8List bytes) => Uint8List.fromList([for (final byte in bytes.reversed) byte ^ 0x5a]);

  /// 不弹指纹框、直接「加密」：测试里事先放好的数据块
  static SealedData sealFor(Uint8List plaintext) =>
      SealedData(Uint8List.fromList(List.filled(12, 7)), _scramble(plaintext));

  Future<void> _prompt(String alias, BiometricPromptText prompt) async {
    if (!keys.contains(alias)) throw const VaultKeyException(VaultKeyError.notFound);
    if (invalidated.contains(alias)) throw const VaultKeyException(VaultKeyError.invalidated);
    prompts.add(prompt);
    if (hold case final hold?) await hold.future;
    final outcome = outcomes.isEmpty ? null : outcomes.removeAt(0);
    if (outcome != null) throw VaultKeyException(outcome);
  }

  @override
  Future<BiometricAvailability> availability() async => available;

  @override
  Future<void> create(String alias) async {
    if (available == BiometricAvailability.unsupported) throw const VaultKeyException(VaultKeyError.unsupported);
    keys.add(alias);
    invalidated.remove(alias);
    unreadable.remove(alias);
  }

  @override
  Future<void> delete(String alias) async {
    keys.remove(alias);
    invalidated.remove(alias);
    unreadable.remove(alias);
  }

  @override
  Future<SealedData> seal(String alias, Uint8List plaintext, BiometricPromptText prompt) async {
    await _prompt(alias, prompt);
    return sealFor(plaintext);
  }

  /// 和真的通道一样，交回来的是只读的（平台消息的缓冲区）
  @override
  Future<Uint8List> open(String alias, SealedData sealed, BiometricPromptText prompt) async {
    await _prompt(alias, prompt);
    if (unreadable.contains(alias)) throw const VaultKeyException(VaultKeyError.invalidated, 'AEADBadTagException');
    return _scramble(sealed.ciphertext).asUnmodifiableView();
  }

  /// 新增了一个指纹：现有的密钥都失效
  void enrollFinger() => invalidated.addAll(keys);
}
