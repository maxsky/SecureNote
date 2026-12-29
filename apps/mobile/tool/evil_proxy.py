# 验证码器验收用的「恶意服务端」（M13 阶段 9，docs/17-testing.md 第 9 节「验证码器的验收」）：夹在 App 和本机的测试实例之间，
# 平时原样转发；测试经 /__evil/* 让它在下一次的响应里动手脚，看 App 是不是都拒绝了：
#
#   POST /__evil/changes {"items": [{"id", "version", "data"}], "deleted": [{"id"}]}
#       下一次 GET /api/v1/otp/changes（拉到底的那一页）的响应里加上这些条目、墓碑：换密文、回滚版本、伪造删除
#   POST /__evil/take {"content": "<base64url>"}
#       下一次 POST /api/v1/otp/transfers/{id}/take 的响应改成「已放入」、内容是它：伪造换手机
#   POST /__evil/reset              清掉还没用上的
#   GET  /__evil/status             还有哪些没用上、用过几次
#
#   uv run --no-project python3.13 tool/evil_proxy.py --listen 8792 --upstream 8791
#   adb reverse tcp:8791 tcp:8792     # 手机上的 localhost:8791 到电脑的 8792（这里），再到实例的 8791。
#                                     # 实例认领时记下的规范地址是 8791，和 App 看到的一样，Host 原样转发
#
# 只听 127.0.0.1，只转发到同一台电脑上的实例。转发时去掉 Accept-Encoding，响应是不压缩的 JSON，改起来直接。
import argparse
import gzip
import http.client
import json
import re
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# 逐跳的头，不转发
HOP = {'connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade'}
CHANGES = re.compile(r'^/api/v1/otp/changes(?:\?|$)')
TAKE = re.compile(r'^/api/v1/otp/transfers/[^/?]+/take$')


def log(message: str) -> None:
    print(f'[evil] {message}', flush=True)


class Plans:
    """测试排下的手脚：每样只用一次"""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.changes: dict | None = None
        self.take: str | None = None
        self.used = {'changes': 0, 'take': 0}

    def status(self) -> dict:
        with self.lock:
            return {'changes': self.changes is not None, 'take': self.take is not None, 'used': dict(self.used)}


class Proxy(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, listen: int, upstream: int) -> None:
        super().__init__(('127.0.0.1', listen), Handler)
        self.upstream = upstream
        self.plans = Plans()


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    server: Proxy

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        pass

    def do_GET(self) -> None:  # noqa: N802
        self.handle_any()

    do_POST = do_PUT = do_DELETE = do_PATCH = do_HEAD = do_OPTIONS = do_GET  # noqa: N815

    def read_body(self) -> bytes:
        if self.headers.get('Transfer-Encoding', '').lower() == 'chunked':
            chunks = []
            while True:
                size = int(self.rfile.readline().split(b';')[0].strip(), 16)
                if size == 0:
                    self.rfile.readline()
                    return b''.join(chunks)
                chunks.append(self.rfile.read(size))
                self.rfile.readline()
        length = int(self.headers.get('Content-Length') or 0)
        return self.rfile.read(length) if length else b''

    def reply(self, status: int, body: bytes, headers: list[tuple[str, str]] = ()) -> None:
        self.send_response(status)
        for name, value in headers:
            self.send_header(name, value)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def handle_any(self) -> None:
        body = self.read_body()
        if self.path.startswith('/__evil/'):
            self.control(body)
            return
        headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP and k.lower() != 'accept-encoding'}
        connection = http.client.HTTPConnection('127.0.0.1', self.server.upstream, timeout=120)
        try:
            connection.request(self.command, self.path, body=body or None, headers=headers)
            response = connection.getresponse()
            data = response.read()
            out = [(k, v) for k, v in response.getheaders() if k.lower() not in HOP and k.lower() != 'content-length']
            if response.getheader('Content-Encoding', '').lower() == 'gzip':
                data = gzip.decompress(data)
                out = [(k, v) for k, v in out if k.lower() != 'content-encoding']
            if response.status == 200:
                data = self.tamper(data)
            self.reply(response.status, data, out)
        except OSError as error:
            self.reply(502, json.dumps({'code': 'bad_gateway', 'message': str(error)}).encode(),
                       [('Content-Type', 'application/json')])
        finally:
            connection.close()

    def tamper(self, data: bytes) -> bytes:
        plans = self.server.plans
        if self.command == 'GET' and CHANGES.match(self.path):
            with plans.lock:
                plan = plans.changes
                if plan is None:
                    return data
                page = json.loads(data)
                # 拉到底的那一页才加：前面的页游标还没走完
                if page.get('has_more'):
                    return data
                plans.changes = None
                plans.used['changes'] += 1
            seq = page.get('next_cursor', page.get('seq', 0))
            for item in plan.get('items', []):
                page['items'].append({'change_seq': seq, **item})
                log(f'changes: item {item["id"]} v{item["version"]}')
            for gone in plan.get('deleted', []):
                page['deleted'].append({'change_seq': seq, **gone})
                log(f'changes: tombstone {gone["id"]}')
            return json.dumps(page).encode()
        if self.command == 'POST' and TAKE.match(self.path):
            with plans.lock:
                content = plans.take
                if content is None:
                    return data
                plans.take = None
                plans.used['take'] += 1
            log('take: forged content')
            return json.dumps({'ready': True, 'content': content}).encode()
        return data

    def control(self, body: bytes) -> None:
        plans = self.server.plans
        command = self.path.removeprefix('/__evil/')
        payload = json.loads(body) if body else {}
        with plans.lock:
            if command == 'changes':
                plans.changes = {'items': payload.get('items', []), 'deleted': payload.get('deleted', [])}
            elif command == 'take':
                plans.take = payload['content']
            elif command == 'reset':
                plans.changes = None
                plans.take = None
            elif command != 'status':
                self.reply(404, b'{"error":"unknown"}', [('Content-Type', 'application/json')])
                return
        if command != 'status':
            log(f'planned {command}')
        self.reply(200, json.dumps(plans.status()).encode(), [('Content-Type', 'application/json')])


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--listen', type=int, required=True)
    parser.add_argument('--upstream', type=int, required=True)
    args = parser.parse_args()
    proxy = Proxy(args.listen, args.upstream)
    log(f'listening on 127.0.0.1:{args.listen} -> 127.0.0.1:{args.upstream}')
    try:
        proxy.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == '__main__':
    sys.exit(main())
