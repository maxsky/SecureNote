# 更新密钥证明的吊销列表快照（M13 阶段 1，docs/05-threat-model.md 第 8.6 节）。每次发布 App 之前在 apps/mobile 里跑：
#
#   uv run --no-project python3.13 tool/update-attestation-crl.py
#
# 只用 Python 自带的模块和系统的 openssl（取根证书的公钥），不装第三方包：这个脚本在存着签名密钥的 Mac 上跑，
# 不在那里临时装 PyPI 上当时最新的包（安全审查 S1）。
# 1. 取 Google 公布的吊销列表 https://android.googleapis.com/attestation/status，核对结构（entries 是对象，每条有 status），
#    收 status 为 REVOKED 或 SUSPENDED 的序列号（转小写、去重、排序）和原因，每行「序列号 原因」写进 sn_device 的
#    res/raw/attestation_revoked.txt。原因取 reason 字段原样大写，没有 reason 时用 status（比如 SUSPENDED）。
#    App 核对证书链时只读这份快照，不为此联网（KeyAttestation.kt）；原因交给 Dart，KEY_COMPROMISE 说明那把证明密钥泄露了。
#    Google 的列表混着十六进制和十进制的序列号，原样保留，Kotlin 两种写法都查。
# 2. 取 Google 公布的根证书 https://android.googleapis.com/attestation/root，算出每张的公钥（SubjectPublicKeyInfo），
#    和 res/raw/attestation_roots.txt 里固定的比。多了、少了都打印出来，退出码非零；根不自动更新，要人看过再改那个文件。
#    快照照样写好。
#
# 结构不对（不是预期的 JSON、序列号里有别的字符）时不写快照，退出码非零。
import json
import re
import subprocess
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import NoReturn

MOBILE = Path(__file__).resolve().parent.parent
RAW = MOBILE / 'packages' / 'sn_device' / 'android' / 'src' / 'main' / 'res' / 'raw'
REVOKED_FILE = RAW / 'attestation_revoked.txt'
ROOTS_FILE = RAW / 'attestation_roots.txt'

STATUS_URL = 'https://android.googleapis.com/attestation/status'
ROOT_URL = 'https://android.googleapis.com/attestation/root'

# 算作吊销的状态（Google 的说明里只有这两种）
REVOKED_STATUSES = {'REVOKED', 'SUSPENDED'}
SERIAL = re.compile(r'^[0-9a-f]+$')
REASON = re.compile(r'^[A-Z_]+$')


def fail(message: str) -> NoReturn:
    print(f'error: {message}', file=sys.stderr)
    sys.exit(1)


def fetch_json(url: str) -> object:
    # 不要缓存过的旧列表
    request = urllib.request.Request(url, headers={'Cache-Control': 'no-cache', 'User-Agent': 'attestation-crl-update'})
    with urllib.request.urlopen(request, timeout=30) as response:
        if response.status != 200:
            fail(f'{url} returned HTTP {response.status}')
        return json.loads(response.read().decode('utf-8'))


def revoked_serials(status: object) -> dict[str, str]:
    """序列号 → 原因，按序列号排好"""
    if not isinstance(status, dict) or not isinstance(status.get('entries'), dict):
        fail('status list: expected an object with an "entries" object')
    serials: dict[str, str] = {}
    others: dict[str, int] = {}
    for key, entry in status['entries'].items():
        if not isinstance(entry, dict) or not isinstance(entry.get('status'), str):
            fail(f'status list: entry {key!r} has no "status" string')
        serial = key.strip().lower()
        if not SERIAL.match(serial):
            fail(f'status list: unexpected serial {key!r}')
        if entry['status'] not in REVOKED_STATUSES:
            others[entry['status']] = others.get(entry['status'], 0) + 1
            continue
        reason = entry.get('reason')
        reason = (reason if isinstance(reason, str) and reason.strip() else entry['status']).strip().upper()
        if not REASON.match(reason):
            fail(f'status list: unexpected reason {reason!r} for {key!r}')
        if serial in serials and serials[serial] != reason:
            print(f'warning: {serial} listed twice ({serials[serial]}, {reason}); keeping the first')
            continue
        serials.setdefault(serial, reason)
    for name, count in sorted(others.items()):
        print(f'warning: {count} entries with status {name!r} not counted as revoked')
    return dict(sorted(serials.items()))


def write_snapshot(serials: dict[str, str], fetched: str) -> None:
    header = [
        '# Android 密钥证明的吊销列表快照（M13 阶段 1，docs/05-threat-model.md 第 8.6 节）：Google 公布的被吊销、暂停的',
        '# 证明证书序列号和原因。App 核对证书链时只读这份快照，不联网（KeyAttestation.kt）。每次发布前在 apps/mobile 里更新：',
        '#   uv run --no-project python3.13 tool/update-attestation-crl.py',
        '# 每行「序列号 原因」，空格分隔。序列号原样转小写：Google 的列表混着十六进制和十进制，Kotlin 两种写法都查。',
        '# 原因是 Google 的 reason 字段（大写），没有时用 status（比如 SUSPENDED）。',
        f'# source: {STATUS_URL}',
        f'# fetched: {fetched}',
        f'# count: {len(serials)}',
    ]
    temp = REVOKED_FILE.with_suffix('.tmp')
    lines = [f'{serial} {reason}' for serial, reason in serials.items()]
    temp.write_text('\n'.join(header + lines) + '\n', encoding='utf-8', newline='\n')
    temp.replace(REVOKED_FILE)


def pinned_roots() -> set[str]:
    lines = ROOTS_FILE.read_text(encoding='utf-8').splitlines()
    return {line.strip() for line in lines if line.strip() and not line.strip().startswith('#')}


def openssl(args: list[str], pem: str) -> str:
    result = subprocess.run(['openssl', 'x509', *args], input=pem, capture_output=True, text=True)
    if result.returncode != 0:
        fail(f'openssl x509 {" ".join(args)} failed: {result.stderr.strip()}')
    return result.stdout


def published_roots(roots: object) -> dict[str, str]:
    """Google 公布的根：公钥（Base64 的 SPKI）→ subject。公钥用系统的 openssl 取：-pubkey 输出的 PEM 正文就是
    SubjectPublicKeyInfo 的 DER 的 Base64，和 attestation_roots.txt 里的写法一样"""
    if not isinstance(roots, list) or not all(isinstance(pem, str) for pem in roots):
        fail('root list: expected an array of PEM strings')
    out: dict[str, str] = {}
    for pem in roots:
        key = openssl(['-noout', '-pubkey'], pem)
        lines = [line.strip() for line in key.splitlines()]
        if not lines or lines[0] != '-----BEGIN PUBLIC KEY-----' or lines[-1] != '-----END PUBLIC KEY-----':
            fail('root list: openssl did not return a public key')
        subject = openssl(['-noout', '-subject', '-nameopt', 'RFC2253'], pem).strip().removeprefix('subject=').strip()
        out[''.join(lines[1:-1])] = subject
    return out


def main() -> None:
    fetched = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    print(f'fetching {STATUS_URL}')
    serials = revoked_serials(fetch_json(STATUS_URL))
    decimal_like = sum(1 for serial in serials if serial.isdigit())
    write_snapshot(serials, fetched)
    print(f'wrote {REVOKED_FILE.relative_to(MOBILE)}: {len(serials)} serials ({decimal_like} all-digit)')
    counts: dict[str, int] = {}
    for reason in serials.values():
        counts[reason] = counts.get(reason, 0) + 1
    for reason, count in sorted(counts.items()):
        print(f'  {reason}: {count}')

    print(f'fetching {ROOT_URL}')
    published = published_roots(fetch_json(ROOT_URL))
    pinned = pinned_roots()
    added = [key for key in published if key not in pinned]
    missing = [key for key in pinned if key not in published]
    for key, subject in published.items():
        if key in pinned:
            print(f'root ok: {subject}')
    for key in added:
        print(f'warning: Google lists a root that is not pinned: {published[key]}\n  {key}')
    for key in missing:
        print(f'warning: pinned root no longer listed by Google:\n  {key}')
    if added or missing:
        print(f'roots differ: review and update {ROOTS_FILE.relative_to(MOBILE)} by hand', file=sys.stderr)
        sys.exit(1)
    print(f'roots match ({len(pinned)} pinned)')


if __name__ == '__main__':
    main()
