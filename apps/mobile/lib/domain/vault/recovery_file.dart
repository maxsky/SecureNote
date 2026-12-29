// 把恢复密钥单存成文本文件：系统的「保存到」界面（Storage Access Framework），由主人选位置。
// 内容只写到主人选的地方，不经过服务端（docs/06-crypto-spec.md 第 4.1 节）。部件测试里换成假的。
import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'recovery_file.g.dart';

/// 存成一个文本文件。返回是否存了（取消了是 false）
typedef TextFileSaver = Future<bool> Function(String fileName, String text);

@Riverpod(keepAlive: true)
TextFileSaver textFileSaver(Ref ref) => (fileName, text) async {
  final uri = await FilePicker.saveFile(
    fileName: fileName,
    bytes: Uint8List.fromList(utf8.encode(text)),
    mimeType: 'text/plain',
  );
  return uri != null;
};
