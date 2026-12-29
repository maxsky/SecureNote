-- 恢复密钥槽的签名（docs/08-data-model.md 第 13 节，docs/06-crypto-spec.md 第 9.8 节的 otp-slot）：otp 加一列，可以为空。
-- 启用得早的验证码器没有它，由解锁后的 App 补上（POST /otp/recovery-slot-signature）。
ALTER TABLE `otp` ADD `recovery_slot_signature` text;
