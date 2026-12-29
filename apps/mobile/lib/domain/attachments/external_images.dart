// 普通笔记里「安全加载」的外部图片（D50，docs/15-mobile-client.md 第 5.4 节）：回环服务的 /x/ 要哪一张，就带着会话向实例要
// （GET /external-images，实例替主人去图床取），边收边给，不整张读进内存，也不进缓存。
// 私密笔记里引用了哪些地址不能让服务端知道：[vault] 为真时直接拒绝，不发请求。
import 'dart:async';
import 'dart:io' show HttpHeaders;
import 'dart:typed_data';

import 'package:dio/dio.dart' show CancelToken, Headers;
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';

import '../../core/editor/editor_runtime.dart' show NoteExternalImageResolver;
import '../../core/editor/loopback_server.dart';
import '../instances/instance_api.dart';

part 'external_images.g.dart';

/// 回环服务要的外部图片。私密笔记在要、没有会话、连不上、实例取不到、给的不是图片时返回 null，编辑器显示「图片无法加载」
@Riverpod(keepAlive: true)
NoteExternalImageResolver externalImageResolver(Ref ref) => (String url, {bool vault = false}) async {
  if (vault) return null;
  final client = await ref.read(instanceClientProvider)();
  if (client == null) return null;
  // dio 的流被取消时不会停掉收着的响应，要经过它
  final cancel = CancelToken();
  void close() {
    cancel.cancel();
    client.close();
  }

  try {
    final response = await client.openExternalImage(url, cancelToken: cancel);
    final mime = response.headers.value(Headers.contentTypeHeader) ?? '';
    // 类型由实例按文件头核对过；不是图片的多半是前面的代理、登录页
    if (response.statusCode == 200 && mime.toLowerCase().startsWith('image/')) {
      return ExternalImage(
        mime: mime,
        // 传输时压缩过的（SVG），头里是压缩后的大小，流里已经解开了
        size: response.headers.value(HttpHeaders.contentEncodingHeader) == null
            ? int.tryParse(response.headers.value(Headers.contentLengthHeader) ?? '')
            : null,
        stream: _closing(response.data!.stream, close),
      );
    }
  } on ApiException {
    // 取不到：和不是图片的一样，不给
  }
  close();
  return null;
};

/// 收完、出错，或者 WebView 放弃了（流被取消）时关掉到实例的连接
Stream<Uint8List> _closing(Stream<Uint8List> stream, void Function() close) async* {
  try {
    yield* stream;
  } finally {
    close();
  }
}
