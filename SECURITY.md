# 安全

[English](#security)

## 报告漏洞

请不要在公开的 issue 里报告。用 GitHub 的私密漏洞报告：仓库页面的 Security → Report a vulnerability。写明受影响的版本（「设置 · 关于」里有）、是网页、App 还是服务端，以及复现的步骤。

不要附上真实的笔记、密码、恢复密钥或令牌，用测试数据复现。

## 支持的版本

只修最新的发布版本，修复随下一个版本发布。

## 范围

- 保护什么、不保护什么，见[威胁模型](docs/05-threat-model.md)。里面写明「接受」的局限不算漏洞，除非影响比写的更大。
- 只对本仓库的代码、按本仓库的方式构建并用官方密钥签名的安装包负责。
- 验证码器里碰密钥的部分在 [OTPWard](https://github.com/maxsky/OTPWard)，那里的问题请报到那个仓库。
- 别人部署的实例，请联系它的主人。不要对不属于你的实例做测试。

## Security

### Reporting a vulnerability

Please do not report vulnerabilities in public issues. Use GitHub's private vulnerability reporting: Security → Report a vulnerability on the repository page. Include the affected version (shown under Settings · About), whether it concerns the web app, the mobile app or the server, and the steps to reproduce it.

Do not attach real notes, passwords, recovery keys or tokens. Reproduce the problem with test data.

### Supported versions

Only the latest release is supported. Fixes ship in the next release.

### Scope

- The [threat model](docs/05-threat-model.md) (in Chinese) describes what is protected and what is not. Limitations it lists as accepted are not vulnerabilities, unless the impact is greater than described.
- Only code from this repository and packages built as described here and signed with the official key are covered.
- The part of the authenticator that handles keys lives in [OTPWard](https://github.com/maxsky/OTPWard). Please report problems there to that repository.
- For an instance run by someone else, contact its owner. Do not test instances that are not yours.
