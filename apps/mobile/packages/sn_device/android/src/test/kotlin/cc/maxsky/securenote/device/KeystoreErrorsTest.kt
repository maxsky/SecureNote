package cc.maxsky.securenote.device

import java.security.GeneralSecurityException
import java.security.ProviderException
import javax.crypto.AEADBadTagException
import javax.crypto.BadPaddingException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 验证通过之后出错时回给 Dart 的错误名（KeystoreErrors.kt，D52） */
class KeystoreErrorsTest {
    @Test
    fun badTagWhileDecryptingIsInvalidated() {
        assertEquals("invalidated", KeystoreErrors.afterAuthentication(AEADBadTagException(), decrypting = true))
    }

    @Test
    fun badTagDeeperInTheChainCounts() {
        // Keystore 有时把它包在别的异常里
        val wrapped = ProviderException("doFinal failed", GeneralSecurityException("keystore", AEADBadTagException()))
        assertTrue(KeystoreErrors.badTag(wrapped))
        assertEquals("invalidated", KeystoreErrors.afterAuthentication(wrapped, decrypting = true))
    }

    @Test
    fun otherFailuresStayFailed() {
        assertEquals("failed", KeystoreErrors.afterAuthentication(BadPaddingException(), decrypting = true))
        assertEquals("failed", KeystoreErrors.afterAuthentication(IllegalStateException(), decrypting = true))
        assertEquals("failed", KeystoreErrors.afterAuthentication(ProviderException("keystore"), decrypting = true))
        assertFalse(KeystoreErrors.badTag(RuntimeException(IllegalStateException())))
    }

    @Test
    fun encryptingNeverReportsInvalidated() {
        assertEquals("failed", KeystoreErrors.afterAuthentication(AEADBadTagException(), decrypting = false))
    }
}
