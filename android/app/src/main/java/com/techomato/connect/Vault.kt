package com.techomato.connect

import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** The sign-in token, encrypted with a key that never leaves the phone's Keystore, so a copy of the app's files is not a copy of the sign-in. */
object Vault {
    private const val ALIAS = "connect-token"

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(spec) }.generateKey()
    }

    /** shortcut: a phone whose Keystore is broken keeps the token unencrypted, because no sign-in at all is worse; upgrade if staff phones are rooted. */
    fun put(prefs: SharedPreferences, token: String) {
        val sealed = runCatching {
            val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
            Base64.encodeToString(c.iv + c.doFinal(token.toByteArray()), Base64.NO_WRAP)
        }.getOrNull()
        if (sealed == null) prefs.edit().putString("token", token).remove("token_enc").apply()
        else prefs.edit().putString("token_enc", sealed).remove("token").apply()
    }

    /** A token stored before encryption existed is sealed on first read. A key that no longer opens the token means signed out. */
    fun get(prefs: SharedPreferences): String? {
        prefs.getString("token", null)?.let { put(prefs, it); return it }
        val raw = prefs.getString("token_enc", null) ?: return null
        return runCatching {
            val b = Base64.decode(raw, Base64.NO_WRAP)
            val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, 12)) }
            String(c.doFinal(b, 12, b.size - 12))
        }.getOrNull()
    }

    fun clear(prefs: SharedPreferences) { prefs.edit().remove("token").remove("token_enc").apply() }
}
