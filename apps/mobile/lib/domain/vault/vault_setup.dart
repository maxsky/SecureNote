// 创建私密笔记本、修改二级密码、重新生成恢复密钥时在本机准备的东西，和二级密码、恢复密钥的检查
// （docs/06-crypto-spec.md 第 2、4、6、7 节）。照 Web 的 vault-setup.ts、recovery-sheet.ts、password-strength.ts 写：
// 服务端收到的只有认证值和加密好的密钥槽，Vault Key、二级密码、恢复密钥都不离开这台手机。这里的函数不发请求。
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:sn_api/sn_api.dart' as api;
import 'package:sn_crypto/sn_crypto.dart';
import 'package:sn_store/sn_store.dart' show uuidv7;

/// 由二级密码派生密码 KEK 和认证值。正式运行时是 Argon2id（在另一个 isolate 里算），部件测试里换成快的
typedef VaultPasswordDeriver = Future<UnlockKeys> Function(String password, String salt, KdfParams kdf);

/// 二级密码最短的长度，按字符计。只在本机检查，服务端拿不到二级密码
const vaultPasswordMinChars = 8;

enum VaultPasswordError {
  required,
  tooShort,
  mismatch,

  /// 和主密码相同。要派生一遍才知道，提交时由 VaultSession 查出来（docs/06-crypto-spec.md 第 6 节）
  sameAsMaster,
}

/// 检查新的二级密码。口令原样使用，不裁剪空白。返回 (密码那一栏的错, 再输一次那一栏的错)
({VaultPasswordError? password, VaultPasswordError? confirm}) validateVaultPassword(String password, String confirm) {
  if (password.isEmpty) return (password: VaultPasswordError.required, confirm: null);
  if (password.runes.length < vaultPasswordMinChars) return (password: VaultPasswordError.tooShort, confirm: null);
  if (confirm != password) return (password: null, confirm: VaultPasswordError.mismatch);
  return (password: null, confirm: null);
}

// ---------------------------------------------------------------- 强度

enum PasswordStrengthLevel { weak, fair, strong }

/// 口令强度的粗略估算（和 Web 的 estimatePasswordStrength 一样）：只看长度、字符种类、成串的重复和顺序字符，
/// 以及是不是最常见的那几个口令。目的是拦住「12345678」「password」这一类，不是给口令打分
({PasswordStrengthLevel level, double percent}) estimatePasswordStrength(String password) {
  final chars = password.runes.toList();
  if (chars.isEmpty) return (level: PasswordStrengthLevel.weak, percent: 0);
  var bits = _effectiveLength(chars) * (math.log(math.max(2, _poolSize(chars))) / math.ln2);
  // 去掉结尾的数字和符号之后是常见口令：「password123!」并不比「password」强多少
  final lower = password.toLowerCase();
  final stem = lower.replaceFirst(RegExp(r'[^a-z@]+$'), '');
  if (_common.contains(lower) || _common.contains(stem)) bits = math.min(bits, 20);
  final level = bits < 40
      ? PasswordStrengthLevel.weak
      : bits < 64
      ? PasswordStrengthLevel.fair
      : PasswordStrengthLevel.strong;
  return (level: level, percent: math.min(1, bits / 80).toDouble());
}

const _common = {
  'password',
  'passw0rd',
  'p@ssword',
  'p@ssw0rd',
  'qwerty',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
  '1q2w3e4r',
  '1qaz2wsx',
  'iloveyou',
  'letmein',
  'welcome',
  'admin',
  'administrator',
  'woaini',
  'securenote',
};

const _keyboardRows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890'];

bool _adjacentOnKeyboard(int a, int b) {
  final x = String.fromCharCode(a).toLowerCase();
  final y = String.fromCharCode(b).toLowerCase();
  return _keyboardRows.any((row) {
    final i = row.indexOf(x);
    if (i < 0) return false;
    return (i + 1 < row.length && row[i + 1] == y) || (i > 0 && row[i - 1] == y);
  });
}

/// 成串的相同字符、顺序字符、键盘上相邻的字符，每一串里第一个算一个，后面的每个只算四分之一
double _effectiveLength(List<int> chars) {
  var length = 0.0;
  for (var i = 0; i < chars.length; i++) {
    final predictable =
        i > 0 &&
        (chars[i] == chars[i - 1] ||
            (chars[i] - chars[i - 1]).abs() == 1 ||
            _adjacentOnKeyboard(chars[i - 1], chars[i]));
    length += predictable ? 0.25 : 1;
  }
  return length;
}

int _poolSize(List<int> chars) {
  var lower = false, upper = false, digit = false, symbol = false, other = false;
  for (final c in chars) {
    if (c >= 0x61 && c <= 0x7a) {
      lower = true;
    } else if (c >= 0x41 && c <= 0x5a) {
      upper = true;
    } else if (c >= 0x30 && c <= 0x39) {
      digit = true;
    } else if (c < 128) {
      symbol = true;
    } else {
      other = true;
    }
  }
  // 非 ASCII 的字符（中文等）可选的范围大得多，保守地按几千个常用字算
  return (lower ? 26 : 0) + (upper ? 26 : 0) + (digit ? 10 : 0) + (symbol ? 33 : 0) + (other ? 3000 : 0);
}

// ---------------------------------------------------------------- 准备创建

/// 准备好、等着提交的私密笔记本。Vault Key 提交成功后交给解锁状态，放弃时 [discard] 清零
class PreparedVault {
  PreparedVault({required this.request, required this.vaultKey, required this.recoveryKey});

  /// 要提交给 POST /vault 的内容。里面没有二级密码、恢复密钥和 Vault Key
  final api.VaultCreateRequest request;
  final Uint8List vaultKey;

  /// 显示给主人看的恢复密钥（11 组，短横线连接）。只此一次
  final String recoveryKey;

  void discard() => vaultKey.fillRange(0, vaultKey.length, 0);
}

/// 派生参数写成接口要的样子
api.KdfParams apiKdf(KdfParams kdf) => api.KdfParams.fromJson({
  'alg': kdf.alg,
  'memory_kib': kdf.memoryKib,
  'iterations': kdf.iterations,
  'parallelism': kdf.parallelism,
});

/// 用 [kek] 把 Vault Key 加密成一个新的密钥槽（新的 id）
api.NewKeyslot newKeyslot(
  SnCrypto crypto,
  Uint8List kek,
  Uint8List vaultKey, {
  required String instanceId,
  required String vkId,
}) {
  final id = uuidv7();
  final envelope = crypto.wrapVaultKey(kek, vaultKey, instanceId: instanceId, vkId: vkId, slotId: id);
  return api.NewKeyslot(id: id, wrappedVk: toBase64Url(envelope));
}

/// 生成 Vault Key、它的 id、盐和恢复密钥，派生两个认证值，把 Vault Key 分别加密成密码和恢复密钥的两个密钥槽
Future<PreparedVault> prepareVault({
  required SnCrypto crypto,
  required VaultPasswordDeriver derive,
  required String instanceId,
  required String password,
  KdfParams kdf = KdfParams.defaults,
}) async {
  final vaultKey = crypto.generateKey();
  final vkId = uuidv7();
  final salt = crypto.generateSalt();
  try {
    final passwordKeys = await derive(password, salt, kdf);
    final recoverySecret = crypto.generateKey();
    final recoveryKeys = crypto.deriveRecoveryKeys(recoverySecret);
    try {
      api.NewKeyslot slot(Uint8List kek) => newKeyslot(crypto, kek, vaultKey, instanceId: instanceId, vkId: vkId);

      return PreparedVault(
        request: api.VaultCreateRequest(
          vkId: vkId,
          kdfSalt: salt,
          kdf: apiKdf(kdf),
          passwordAuth: passwordKeys.auth,
          recoveryAuth: recoveryKeys.auth,
          passwordSlot: slot(passwordKeys.kek),
          recoverySlot: slot(recoveryKeys.kek),
        ),
        vaultKey: vaultKey,
        recoveryKey: formatRecoveryKey(recoverySecret),
      );
    } finally {
      passwordKeys.kek.fillRange(0, passwordKeys.kek.length, 0);
      recoveryKeys.kek.fillRange(0, recoveryKeys.kek.length, 0);
      recoverySecret.fillRange(0, recoverySecret.length, 0);
    }
  } catch (_) {
    vaultKey.fillRange(0, vaultKey.length, 0);
    rethrow;
  }
}

// ---------------------------------------------------------------- 修改二级密码、重新生成恢复密钥

/// 修改二级密码要提交的内容：新的盐和参数、新密码的认证值、用新密码加密的 Vault Key。Vault Key 和数据都不变。
/// [currentAuth] 是当前的二级密码（[recovery] 时是恢复密钥）派生的认证值，服务端核对它（不对时 401，同样计入失败锁定）
Future<api.VaultPasswordRequest> preparePasswordChange({
  required SnCrypto crypto,
  required VaultPasswordDeriver derive,
  required Uint8List vaultKey,
  required String instanceId,
  required String vkId,
  required String currentAuth,
  bool recovery = false,
  required String newPassword,
  KdfParams kdf = KdfParams.defaults,
}) async {
  final salt = crypto.generateSalt();
  final keys = await derive(newPassword, salt, kdf);
  try {
    return api.VaultPasswordRequest(
      // 用二级密码时不带：不认这个字段的实例照样能改
      currentMethod: recovery ? api.VaultPasswordRequestCurrentMethod.recovery : null,
      currentAuth: currentAuth,
      kdfSalt: salt,
      kdf: apiKdf(kdf),
      passwordAuth: keys.auth,
      passwordSlot: newKeyslot(crypto, keys.kek, vaultKey, instanceId: instanceId, vkId: vkId),
    );
  } finally {
    keys.kek.fillRange(0, keys.kek.length, 0);
  }
}

/// 准备好、等着提交的新恢复密钥
class PreparedRecovery {
  const PreparedRecovery({required this.recoveryKey, required this.recoveryAuth, required this.recoverySlot});

  /// 显示给主人看的新恢复密钥（11 组，短横线连接）。只此一次
  final String recoveryKey;
  final String recoveryAuth;
  final api.NewKeyslot recoverySlot;
}

/// 重新生成恢复密钥：新的恢复密钥、它的认证值、用它加密的 Vault Key。Vault Key 不变
PreparedRecovery prepareRecovery({
  required SnCrypto crypto,
  required Uint8List vaultKey,
  required String instanceId,
  required String vkId,
}) {
  final secret = crypto.generateKey();
  final keys = crypto.deriveRecoveryKeys(secret);
  try {
    return PreparedRecovery(
      recoveryKey: formatRecoveryKey(secret),
      recoveryAuth: keys.auth,
      recoverySlot: newKeyslot(crypto, keys.kek, vaultKey, instanceId: instanceId, vkId: vkId),
    );
  } finally {
    keys.kek.fillRange(0, keys.kek.length, 0);
    secret.fillRange(0, secret.length, 0);
  }
}

// ---------------------------------------------------------------- 恢复密钥的抄写确认

/// 恢复密钥一共多少组、确认时要输入几组
const recoveryKeyGroupCount = 11;
const confirmGroupCount = 3;

List<String> recoveryKeyGroups(String recoveryKey) => recoveryKey.split('-');

/// 随机挑出要输入的几组，返回序号（从 0 开始，从小到大）
List<int> pickConfirmGroups([math.Random? random]) {
  final rng = random ?? math.Random.secure();
  final remaining = List<int>.generate(recoveryKeyGroupCount, (i) => i);
  final picked = <int>[];
  while (picked.length < confirmGroupCount) {
    picked.add(remaining.removeAt(rng.nextInt(remaining.length)));
  }
  return picked..sort();
}

/// 输入的一组写成规范的样子：去掉空白和短横线、大写，O 当 0，I 和 L 当 1（和解锁时的解析一致）
String normalizeGroup(String input) =>
    input.replaceAll(RegExp(r'[\s-]'), '').toUpperCase().replaceAll('O', '0').replaceAll(RegExp('[IL]'), '1');

bool matchesGroup(String recoveryKey, int index, String input) {
  final groups = recoveryKeyGroups(recoveryKey);
  return index < groups.length && normalizeGroup(input) == groups[index];
}
