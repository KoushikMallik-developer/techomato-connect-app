package com.techomato.connect

import org.json.JSONObject

/** Finding a newer release on GitHub. This is the pure part; the network is in [ConnectModel]. The person downloads it from the web. */
object Updates {
    const val REPO = "KoushikMallik-developer/techomato-connect-app"

    const val DOWNLOAD_PAGE = "https://connect.techomato.com/#/download"

    class Found(val version: String, val notes: String)

    sealed interface State {
        data object Idle : State
        data object Checking : State
        data object UpToDate : State
        class Available(val found: Found) : State
        class Failed(val message: String) : State
    }

    /** "v1.4.2" or "1.4.2-rc1" as three numbers; anything unreadable counts as 0. */
    private fun parse(v: String): List<Int> {
        val p = v.removePrefix("v").split('-', '+')[0].split('.')
        return List(3) { p.getOrNull(it)?.toIntOrNull() ?: 0 }
    }

    fun newer(current: String, latest: String): Boolean {
        val (a, b) = parse(current) to parse(latest)
        for (i in 0..2) if (a[i] != b[i]) return b[i] > a[i]
        return false
    }

    /** GitHub's Markdown as plain text: no links to the diff or to pull requests, no heading or bold marks. */
    private fun plain(body: String) = body.lines().map { it.trim() }
        .filterNot { it.startsWith("**Full Changelog**") || it.startsWith("<!--") }
        .joinToString("\n") { it.replace(Regex("( by @\\S+)? in https://\\S+/pull/\\d+$"), "").replace(Regex("^#+ +"), "").replace(Regex("^[*-] +"), "• ").replace("**", "") }
        .trim()

    /** The release as an update, if it is newer and its APK is already attached (a release is created before its files are uploaded). */
    fun pick(json: String, current: String): Found? {
        val r = JSONObject(json)
        val tag = r.getString("tag_name")
        if (!newer(current, tag)) return null
        val assets = r.optJSONArray("assets") ?: return null
        for (i in 0 until assets.length()) {
            val a = assets.getJSONObject(i)
            if (a.getString("name").endsWith(".apk")) return Found(tag.removePrefix("v"), if (r.isNull("body")) "" else plain(r.getString("body")))
        }
        return null
    }
}
