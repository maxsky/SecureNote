//! 主密码登录用的派生：Argon2id → HKDF-SHA256 → 登录认证值（docs/06-crypto-spec.md 第 1、3 节）。
//! 和 Web、App 共用 `packages/shared/vectors/kdf.json` 核对。
use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use hkdf::Hkdf;
use sha2::Sha256;
use thiserror::Error;
use zeroize::Zeroizing;

use crate::models::KdfParams;

const LOGIN_AUTH: &[u8] = b"securenote/v1/login-auth";
const SALT_BYTES: usize = 16;
const KEY_BYTES: usize = 32;

// 下限防止服务端下发弱参数，上限防止下发把电脑卡死的参数（第 1.1、1.2 节）
const MEMORY_KIB: std::ops::RangeInclusive<u32> = 32 * 1024..=1024 * 1024;
const ITERATIONS: std::ops::RangeInclusive<u32> = 2..=64;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum KdfError {
    #[error("unsupported KDF parameters")]
    BadParams,
    #[error("bad salt")]
    BadSalt,
}

/// 口令 → 登录认证值（Base64URL）。口令按 UTF-8 原样使用，不裁剪空白、不做 Unicode 规范化。
/// 要用掉参数里写的那么多内存（默认 64 MiB），算完就释放
pub fn derive_login_auth(
    password: &str,
    salt: &str,
    params: &KdfParams,
) -> Result<Zeroizing<String>, KdfError> {
    let argon = argon2id(params)?;
    let salt = URL_SAFE_NO_PAD
        .decode(salt)
        .map_err(|_| KdfError::BadSalt)?;
    if salt.len() != SALT_BYTES {
        return Err(KdfError::BadSalt);
    }
    let mut master = Zeroizing::new([0u8; KEY_BYTES]);
    argon
        .hash_password_into(password.as_bytes(), &salt, master.as_mut_slice())
        .map_err(|_| KdfError::BadParams)?;
    let mut auth = Zeroizing::new([0u8; KEY_BYTES]);
    Hkdf::<Sha256>::new(None, master.as_slice())
        .expand(LOGIN_AUTH, auth.as_mut_slice())
        .map_err(|_| KdfError::BadParams)?;
    Ok(Zeroizing::new(URL_SAFE_NO_PAD.encode(auth.as_slice())))
}

fn argon2id(params: &KdfParams) -> Result<Argon2<'static>, KdfError> {
    let supported = params.alg == "argon2id"
        && MEMORY_KIB.contains(&params.memory_kib)
        && ITERATIONS.contains(&params.iterations)
        && params.parallelism == 1;
    if !supported {
        return Err(KdfError::BadParams);
    }
    let params = Params::new(params.memory_kib, params.iterations, 1, Some(KEY_BYTES))
        .map_err(|_| KdfError::BadParams)?;
    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn params() -> KdfParams {
        KdfParams {
            alg: "argon2id".into(),
            memory_kib: 32 * 1024,
            iterations: 2,
            parallelism: 1,
        }
    }

    #[test]
    fn matches_the_shared_vectors() {
        let file: Value =
            serde_json::from_str(include_str!("../../../../packages/shared/vectors/kdf.json"))
                .unwrap();
        assert_eq!(
            file["hkdf_info"]["login_auth"].as_str().unwrap().as_bytes(),
            LOGIN_AUTH
        );
        let vectors = file["vectors"].as_array().unwrap();
        assert!(!vectors.is_empty());
        for vector in vectors {
            let kdf: KdfParams = serde_json::from_value(vector["kdf"].clone()).unwrap();
            let auth = derive_login_auth(
                vector["password"].as_str().unwrap(),
                vector["salt_base64url"].as_str().unwrap(),
                &kdf,
            );
            assert_eq!(
                auth.unwrap().as_str(),
                vector["login_auth_base64url"],
                "{}",
                vector["name"]
            );
        }
    }

    #[test]
    fn refuses_weak_huge_or_unknown_parameters() {
        let salt = "AAECAwQFBgcICQoLDA0ODw";
        let bad = [
            KdfParams {
                alg: "argon2i".into(),
                ..params()
            },
            KdfParams {
                memory_kib: 32 * 1024 - 1,
                ..params()
            },
            KdfParams {
                memory_kib: 1024 * 1024 + 1,
                ..params()
            },
            KdfParams {
                iterations: 1,
                ..params()
            },
            KdfParams {
                iterations: 65,
                ..params()
            },
            KdfParams {
                parallelism: 2,
                ..params()
            },
        ];
        for kdf in bad {
            assert_eq!(
                derive_login_auth("x", salt, &kdf).unwrap_err(),
                KdfError::BadParams,
                "{kdf:?}"
            );
        }
        for salt in ["", "AAEC", "不是盐"] {
            assert_eq!(
                derive_login_auth("x", salt, &params()).unwrap_err(),
                KdfError::BadSalt,
                "{salt}"
            );
        }
    }
}
