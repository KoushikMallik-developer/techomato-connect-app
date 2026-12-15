package com.techomato.connect

import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class VaultTest {
    private val prefs = InstrumentationRegistry.getInstrumentation().targetContext.getSharedPreferences("vault-test", 0).also { it.edit().clear().commit() }

    @Test fun aTokenComesBackAndIsNotStoredAsText() {
        Vault.put(prefs, "secret-token")
        assertEquals("secret-token", Vault.get(prefs))
        assertFalse(prefs.all.values.any { it.toString().contains("secret-token") })
    }

    @Test fun anOldPlainTokenIsSealedOnFirstRead() {
        prefs.edit().putString("token", "old-token").commit()
        assertEquals("old-token", Vault.get(prefs))
        assertNull(prefs.getString("token", null))
        assertNotNull(prefs.getString("token_enc", null))
        assertEquals("old-token", Vault.get(prefs))
    }

    @Test fun clearForgetsTheToken() {
        Vault.put(prefs, "x"); Vault.clear(prefs)
        assertNull(Vault.get(prefs))
    }
}
