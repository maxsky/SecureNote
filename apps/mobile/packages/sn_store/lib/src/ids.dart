// 条目的主键和变更 id 都由客户端生成（docs/08-data-model.md 第 1 节），写法和 Web 的 utils/helper/id.ts 一样。
import 'dart:math';

final _random = Random.secure();

String _hex(List<int> bytes) => bytes.map((byte) => byte.toRadixString(16).padLeft(2, '0')).join();

String _format(List<int> bytes) {
  final hex = _hex(bytes);
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-'
      '${hex.substring(16, 20)}-${hex.substring(20)}';
}

/// UUIDv7：前 48 位是毫秒时间戳，其余是随机数。按生成时间大致有序，同一时期建的条目在索引里挨在一起。
String uuidv7([int? now]) {
  final bytes = List<int>.generate(16, (_) => _random.nextInt(256));
  var rest = now ?? DateTime.now().millisecondsSinceEpoch;
  for (var i = 5; i >= 0; i--) {
    bytes[i] = rest % 256;
    rest ~/= 256;
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70; // 版本 7
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 变体
  return _format(bytes);
}

/// 一次写操作的变更 id（随机的 UUIDv4）。同一个变更重试时用同一个，服务端靠它认出重复的请求
/// （docs/09-sync-protocol.md 第 5.3 节）。
String newMutationId() {
  final bytes = List<int>.generate(16, (_) => _random.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return _format(bytes);
}

/// 本地库的密钥：32 字节随机数的十六进制（docs/15-mobile-client.md 第 4.2 节）。
String newDatabaseKey() => _hex(List<int>.generate(32, (_) => _random.nextInt(256)));
