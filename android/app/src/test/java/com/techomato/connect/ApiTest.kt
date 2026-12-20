package com.techomato.connect

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiTest {
    @Test fun `a reloaded list keeps the chat on screen read`() {
        assertEquals(0, shownUnread(1, 3, open = 1, visible = true, kept = null))
        assertEquals(3, shownUnread(2, 3, open = 1, visible = true, kept = null)) // another chat
        assertEquals(3, shownUnread(1, 3, open = 1, visible = false, kept = null)) // off screen
        assertEquals(3, shownUnread(1, 3, open = 1, visible = true, kept = 1)) // "Mark unread"
    }

    @Test fun `what a return to the app reloads and marks read`() {
        assertTrue(mustCatchUp(stale = true, openUnread = 0)) // the connection was dropped
        assertTrue(mustCatchUp(stale = false, openUnread = 2)) // a quick look elsewhere, and something arrived
        assertEquals(false, mustCatchUp(stale = false, openUnread = 0)) // a file picker: leave the chat as it is
        assertTrue(mayMarkRead(asked = true, visible = true, countsKnown = true))
        assertEquals(false, mayMarkRead(asked = true, visible = false, countsKnown = true)) // off screen
        assertEquals(false, mayMarkRead(asked = false, visible = true, countsKnown = true)) // "Mark unread" stays
        assertEquals(false, mayMarkRead(asked = true, visible = true, countsKnown = false)) // the line is not placed yet
    }

    @Test fun `says when someone was last seen`() {
        val now = java.time.ZonedDateTime.parse("2026-01-05T12:00:00Z")
        assertEquals("", lastSeen("", now))
        assertEquals("Last seen just now", lastSeen("2026-01-05T11:59:40Z", now))
        assertEquals("Last seen 5 min ago", lastSeen("2026-01-05T11:55:00Z", now))
        assertTrue(lastSeen("2026-01-02T08:00:00Z", now).startsWith("Last seen "))
    }

    @Test fun readsANewMessageAndIgnoresOtherEvents() {
        val created = """{"type":"message.created","message":{"id":7,"conversationId":2,"userId":3,"body":"hi","createdAt":"2026-01-02T03:04:05Z","parentId":null,"deletedAt":null}}"""
        val m = (parseLive(created) as Live.Created).message
        assertEquals(listOf(7L, 2L, 3L), listOf(m.id, m.conversationId, m.userId))
        assertEquals("hi", m.body)
        assertNull(parseLive("""{"type":"presence","userId":3}"""))
        assertEquals(Live.Typing(2, 3), parseLive("""{"type":"typing","conversationId":2,"userId":3}"""))
        assertNull(parseLive("not json"))
    }

    @Test fun aLiveMessageIsReloadedReadOrCountedUnread() {
        assertEquals(Plan.Reload, plan(known = false, mine = false, isOpen = false))
        assertEquals(Plan.Nothing, plan(known = true, mine = true, isOpen = true))
        assertEquals(Plan.MarkRead, plan(known = true, mine = false, isOpen = true))
        assertEquals(Plan.Unread, plan(known = true, mine = false, isOpen = false))
    }

    @Test fun onlyARejectedSessionIsForgotten() {
        assertTrue(shouldForget(ApiError("Not signed in", 401)))
        assertFalse(shouldForget(ApiError("Bad gateway", 502)))
        assertFalse(shouldForget(java.io.IOException("offline")))
    }

    @Test fun `labels sizes and avatars and reads files edits and reactions`() {
        assertEquals("840 B", sizeLabel(840))
        assertEquals("12 KB", sizeLabel(12 * 1024))
        assertEquals("3.3 MB", sizeLabel(3_500_000))
        assertEquals('A', avatarOf("ana lopez").first)
        assertEquals(avatarOf("ana lopez"), avatarOf("ana lopez"))
        assertEquals('?', avatarOf("").first)
        val m = parseMessage(org.json.JSONObject("""{"id":1,"conversationId":2,"userId":3,"body":"","createdAt":"2026-01-02T03:04:05Z","parentId":null,"deletedAt":null,"editedAt":"2026-01-02T03:05:00Z","files":[{"id":9,"name":"a.png","size":2048}],"replyCount":2,"reactions":[{"emoji":"+1","count":2,"userIds":[3,4]}]}"""))
        assertEquals(true, m.edited)
        assertEquals(listOf(FileRef(9, "a.png", 2048, "")), m.files)
        assertEquals("Ana and Ben are typing…", typingLine(listOf("Ana", "Ben")))
        assertEquals(listOf("😀" to "grinning face"), parseEmoji(listOf("0\t😀\tgrinning face\tgrin", "bad line")).map { it.ch to it.name })
        assertEquals(listOf(Reaction("+1", 2, listOf(3L, 4L))), m.reactions)
        assertEquals(2, m.replyCount)
        assertEquals(Live.Reacted(7, "x", 3, true), parseLive("""{"type":"reaction.added","conversationId":2,"messageId":7,"emoji":"x","userId":3}"""))
        assertEquals(Live.Pinned(2, 7, false), parseLive("""{"type":"pin.removed","conversationId":2,"messageId":7,"userId":3}"""))
        var list = withReaction(listOf(), "x", 1, true)
        list = withReaction(withReaction(list, "x", 2, true), "x", 2, true) // twice is the same as once
        assertEquals(listOf(Reaction("x", 2, listOf(1L, 2L))), list)
        assertEquals(listOf<Reaction>(), withReaction(withReaction(list, "x", 1, false), "x", 2, false))
    }

    @Test fun `labels days and finds links`() {
        val today = java.time.LocalDate.of(2026, 12, 14)
        assertEquals("Today", dayLabel(today, today))
        assertEquals("Yesterday", dayLabel(today.minusDays(1), today))
        assertEquals("Monday, 7 December", dayLabel(today.minusDays(7), today))
    }

    @Test fun `reads conversation changes and cleans channel names`() {
        assertEquals(Live.Refresh, parseLive("""{"type":"member.joined","conversationId":2,"userId":3}"""))
        assertEquals(Live.Bookmarks(2), parseLive("""{"type":"bookmarks.changed","conversationId":2}"""))
        val c = parseConversation(org.json.JSONObject("""{"id":2,"kind":"channel","name":"x","memberIds":[1,2],"topic":"hi","isPrivate":true,"archivedAt":"2026-01-01T00:00:00Z","starred":true,"memberCount":9}"""))
        assertEquals(listOf("hi", true, true, true, 9), listOf(c.topic, c.isPrivate, c.archived, c.starred, c.memberCount))
        assertEquals(false, parseConversation(org.json.JSONObject("""{"id":2,"kind":"dm","name":null,"memberIds":[1,2],"topic":null,"archivedAt":null}""")).archived)
        assertEquals("design-team", channelName("  Design Team! "))
        assertEquals("", channelName("!!!"))
        assertEquals("hello world", snippet("hello\nworld", 50))
        assertEquals("abc…", snippet("abcdef", 3))
    }

    @Test fun `presets and sidebar sections`() {
        val wed = java.time.ZonedDateTime.of(2026, 12, 16, 10, 0, 0, 0, java.time.ZoneId.of("UTC"))
        val p = presets(wed)
        assertTrue(p.all { it.second.isAfter(wed) })
        assertEquals(java.time.DayOfWeek.MONDAY, p.last().second.dayOfWeek)
        assertEquals(4, presets(wed.plusDays(4)).size) // Sunday: tomorrow is already Monday
        fun c(id: Long, kind: String, section: Long?) = Conversation(id, kind, "x", listOf(1), 0, sectionId = section)
        val blocks = sidebarBlocks(listOf(c(1, "channel", null), c(2, "channel", 9), c(3, "dm", 9), c(4, "dm", 77)), listOf(Section(9, "Work")))
        assertEquals(listOf("Work" to listOf(2L, 3L), "Channels" to listOf(1L), "Direct messages" to listOf(4L)), blocks.map { (h, l) -> h to l.map { it.id } })
        assertEquals(Live.Sections, parseLive("""{"type":"sections.changed"}"""))
        val r = parseLive("""{"type":"reminder","reminder":{"id":1,"remindAt":"x","doneAt":"y","message":{"id":7,"conversationId":2,"userId":3,"body":"hi","createdAt":"2026-01-02T03:04:05Z","parentId":null,"deletedAt":null}}}""")
        assertEquals(7L, (r as Live.ReminderWent).message.id)
    }

    /** Needs a running API: `CONNECT_TEST_SERVER=http://localhost:3100 ./gradlew testDebugUnitTest` (ana, password right-pass). */
    @Test fun `files and message actions reach a real server`() {
        val server = System.getenv("CONNECT_TEST_SERVER")
        org.junit.Assume.assumeTrue(server != null)
        val (_, token) = Api(server!!).login("ana@techomato.com", "right-pass")
        val ana = Api(server, token)
        val general = ana.conversations().first { it.name == "general" }.id
        val file = ana.upload(general, "note.txt", "text/plain", 5) { "hello".byteInputStream() }
        val m = ana.send(general, "", fileIds = listOf(file.id))
        assertEquals(file.id, m.files.single().id)
        assertEquals("hello", String(ana.download(file.id)))
        ana.act("PUT", "/messages/${m.id}/reactions/" + java.net.URLEncoder.encode("\uD83D\uDC4D", "UTF-8"))
        ana.act("DELETE", "/messages/${m.id}")
        assertEquals(true, ana.messages(general).none { it.id == m.id && !it.deleted })
    }

    @Test fun `new channels, DMs, bookmarks, search and settings reach a real server`() {
        val server = System.getenv("CONNECT_TEST_SERVER")
        org.junit.Assume.assumeTrue(server != null)
        val (_, ta) = Api(server!!).login("ana@techomato.com", "right-pass")
        val (ben, tb) = Api(server).login("ben@techomato.com", "right-pass")
        val ana = Api(server, ta)
        val benApi = Api(server, tb)
        val name = "k" + java.util.UUID.randomUUID().toString().replace("-", "")
        val ch = ana.createChannel(name, "first", false)
        assertEquals("first", ch.topic)
        assertTrue(benApi.channels().any { it.id == ch.id && it.memberCount == 1 })
        assertTrue(ben.id in benApi.join(ch.id).memberIds)
        ana.act("PATCH", "/channels/${ch.id}", org.json.JSONObject().put("topic", "second"))
        ana.act("PATCH", "/conversations/${ch.id}/prefs", org.json.JSONObject().put("muted", true).put("starred", true))
        val mine = ana.conversations().first { it.id == ch.id }
        assertEquals(listOf("second", true, true), listOf(mine.topic, mine.muted, mine.starred))
        val mark = ana.post("/conversations/${ch.id}/bookmarks", org.json.JSONObject().put("title", "Docs").put("url", "https://example.com"))
        assertEquals("Docs", benApi.bookmarks(ch.id).single().title)
        ana.act("DELETE", "/conversations/${ch.id}/bookmarks/${mark.getLong("id")}")
        ana.send(ch.id, "needlephrase in a channel")
        assertEquals(ch.id, benApi.search("needlephrase").first().conversationId)
        val dm = ana.dm(listOf(ben.id))
        assertEquals(dm.id, ana.dm(listOf(ben.id)).id) // the same two people share one conversation
        ana.act("POST", "/channels/${ch.id}/archive")
        assertTrue(ana.conversations().first { it.id == ch.id }.archived)
    }

    @Test fun `reminders, scheduled messages, threads, profile, groups and sections reach a real server`() {
        val server = System.getenv("CONNECT_TEST_SERVER")
        org.junit.Assume.assumeTrue(server != null)
        val (me, ta) = Api(server!!).login("ana@techomato.com", "right-pass")
        val (ben, tb) = Api(server).login("ben@techomato.com", "right-pass")
        val ana = Api(server, ta)
        val benApi = Api(server, tb)
        val general = ana.conversations().first { it.name == "general" }.id
        val m = ana.send(general, "remember this")
        val soon = java.time.Instant.now().plusSeconds(3600).truncatedTo(java.time.temporal.ChronoUnit.SECONDS).toString()
        val r = ana.post("/messages/${m.id}/remind", org.json.JSONObject().put("at", soon))
        assertTrue(ana.reminders().any { it.message.id == m.id })
        ana.act("DELETE", "/reminders/${r.getLong("id")}")
        val later = ana.post("/conversations/$general/scheduled", org.json.JSONObject().put("body", "later").put("sendAt", soon))
        assertTrue(ana.scheduled().any { it.body == "later" })
        ana.act("DELETE", "/scheduled/${later.getLong("id")}")
        ana.act("PUT", "/messages/${m.id}/follow")
        benApi.send(general, "a reply", parentId = m.id)
        assertTrue(ana.threads().any { it.message.id == m.id && it.unread >= 1 })
        benApi.send(general, "hi <@${me.id}>")
        assertTrue(ana.mentions().any { it.body.contains("hi <@") })
        ana.act("PATCH", "/me", org.json.JSONObject().put("title", "Tester").put("statusText", "testing").put("statusEmoji", org.json.JSONObject.NULL))
        assertEquals("Tester", benApi.users().first { it.id == me.id }.title)
        val png = java.util.Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
        ana.setAvatar(png)
        ana.act("DELETE", "/me/avatar")
        val handle = "g" + java.util.UUID.randomUUID().toString().replace("-", "").take(8)
        val g = ana.post("/groups", org.json.JSONObject().put("handle", handle).put("name", "Testers"))
        ana.act("PUT", "/groups/${g.getLong("id")}/members/${ben.id}")
        assertEquals(listOf(ben.id), benApi.groups().first { it.id == g.getLong("id") }.memberIds)
        val sec = ana.post("/sections", org.json.JSONObject().put("name", "Work"))
        ana.act("PUT", "/conversations/$general/section", org.json.JSONObject().put("sectionId", sec.getLong("id")))
        assertEquals(sec.getLong("id"), ana.conversations().first { it.id == general }.sectionId)
        ana.act("DELETE", "/sections/${sec.getLong("id")}")
        assertEquals(null, ana.conversations().first { it.id == general }.sectionId)
    }

    @Test fun `reads huddle events`() {
        assertEquals(Live.HuddleUpdated(2, listOf(3, 4)), parseLive("""{"type":"huddle.updated","conversationId":2,"userIds":[3,4]}"""))
        assertEquals(Live.HuddleRing(2, 3), parseLive("""{"type":"huddle.ring","conversationId":2,"fromUserId":3}"""))
        assertEquals(Live.HuddleDeclined(2, 3), parseLive("""{"type":"huddle.declined","conversationId":2,"userId":3}"""))
    }

    @Test fun `a huddle can be joined, listed and left on a real server`() {
        val server = System.getenv("CONNECT_TEST_SERVER")
        org.junit.Assume.assumeTrue(server != null)
        val (me, t) = Api(server!!).login("ana@techomato.com", "right-pass")
        val ana = Api(server, t)
        val general = ana.conversations().first { it.name == "general" }.id
        val (url, token) = ana.huddleJoin(general)
        assertTrue(url.startsWith("ws"))
        assertTrue(token.isNotEmpty())
        ana.act("POST", "/conversations/$general/huddle/heartbeat")
        assertEquals(listOf(me.id), ana.huddles()[general])
        ana.act("POST", "/conversations/$general/huddle/leave")
        assertEquals(null, ana.huddles()[general])
    }

    @Test fun `formats messages like the web`() {
        fun look(s: String) = inline(s).map { listOf(it.text, it.bold, it.italic, it.strike, it.code) }
        assertEquals(listOf(listOf("a ", false, false, false, false), listOf("b", true, false, false, false), listOf(" c", false, false, false, false)), look("a **b** c"))
        assertEquals(listOf(true to false, true to true), inline("**b *i***").map { it.bold to it.italic })
        assertEquals(listOf(listOf("**no**", false, false, false, true)), look("`**no**`"))
        assertEquals(1, look("2 * 3 * 4").size)
        assertEquals(1, look("**open").size)
        val p = inline("see [docs](https://x.io/a) and https://y.io/b). hi <@7> <!here>") { _, id -> "u$id" }
        assertEquals("https://x.io/a", p[1].link)
        assertTrue(p.any { it.link == "https://y.io/b" && it.text == "https://y.io/b" })
        assertTrue(p.any { it.mention && it.text == "@u7" } && p.any { it.mention && it.text == "@here" })
        assertTrue(inline("[x](javascript:alert(1))").all { it.link == null })
        val l = lines("hi\n> quoted\n- one\n2. two\n```\nlet a = **1**;\n```\nend")
        assertEquals(Line.Item("•", listOf(Span("one"))), l[2])
        assertEquals(Line.Item("2.", listOf(Span("two"))), l[3])
        assertEquals(Line.Code("let a = **1**;"), l[4])
        assertEquals(6, l.size)
    }
}

class ComposerFormatTest {
    private fun v(t: String, a: Int, b: Int) = androidx.compose.ui.text.input.TextFieldValue(t, androidx.compose.ui.text.TextRange(a, b))

    @org.junit.Test fun wrapsTheSelectionAndKeepsItSelected() {
        val r = wrapSelection(v("say hello now", 4, 9), "**", "**")
        org.junit.Assert.assertEquals("say **hello** now", r.text)
        org.junit.Assert.assertEquals(6 to 11, r.selection.min to r.selection.max)
    }

    @org.junit.Test fun prefixesTheCursorLine() {
        val r = linePrefix(v("one\ntwo", 5, 5), "- ")
        org.junit.Assert.assertEquals("one\n- two", r.text)
    }
}

class KeepTokenTest {
    @org.junit.Test fun onlyTheFixedServersTokenSurvives() {
        org.junit.Assert.assertTrue(keepToken(null) && keepToken(SERVER) && keepToken("$SERVER/"))
        org.junit.Assert.assertTrue(!keepToken("http://localhost:3000") && !keepToken("https://other.example"))
    }
}

class FocusKeyTest {
    private val keys = listOf("1:camera", "2:camera", "2:screen")
    private val screens = listOf("2:screen")

    @Test fun `a shared screen takes the stage unless someone picks otherwise`() {
        assertEquals("2:screen", focusKey(keys, screens, null)) // a share takes the stage
        assertEquals("1:camera", focusKey(keys, screens, "1:camera")) // a pick wins over it
        assertNull(focusKey(keys, screens, "grid")) // "show everyone"
        assertNull(focusKey(keys.take(2), listOf(), null)) // no share: the grid
        assertNull(focusKey(keys.take(1), listOf(), "2:camera")) // the picked person left
    }
}

class ThemeTest {
    @Test fun `an unknown or old saved theme falls back to Light, and every theme's ink shows on its chrome`() {
        assertEquals("light", themeOf("system").id)
        assertEquals("techomato", themeOf("techomato").id)
        assertEquals(listOf("light", "slack", "techomato", "dark"), Themes.map { it.id })
        for (t in Themes) assertTrue(t.id, t.pal.on != t.pal.chrome && t.pal.text != t.pal.bg)
    }

    @Test fun readsALinkPreviewAndWhoRepliedAndTolerates_theirAbsence() {
        val base = """"id":1,"conversationId":2,"userId":3,"body":"x","createdAt":"2026-01-02T03:04:05Z","parentId":null,"deletedAt":null"""
        val with = parseMessage(org.json.JSONObject("{" + base + ""","replyUserIds":[4,5],"preview":{"id":8,"url":"https://a.test","title":"T","description":"","site":"A"}}"""))
        assertEquals(listOf(4L, 5L), with.replyUserIds)
        assertEquals(listOf("T", null, "A"), listOf(with.preview?.title, with.preview?.description, with.preview?.site))
        val without = parseMessage(org.json.JSONObject("{" + base + "}"))
        assertTrue(without.replyUserIds.isEmpty()); assertNull(without.preview)
    }
    @Test fun aPushBecomesANoteAndStillNotifiesWithoutNetwork() {
        val data = mapOf("type" to "message", "conversationId" to "5", "messageId" to "46")
        assertEquals(Note("message", "# general", "Ben: lunch?", 46, 5), noteFor(data) { "# general" to "Ben: lunch?" })
        assertEquals(Note("message", "Techomato Connect", "You have a new notification", 46, 5), noteFor(data) { throw java.io.IOException() })
        assertNull(noteFor(data) { throw ApiError("gone", 404) })
        assertNull(noteFor(data) { throw ApiError("Not signed in", 401) })
        assertEquals(5, noteFor(mapOf("type" to "ring", "conversationId" to "5", "fromUserId" to "2")) { "Incoming huddle" to "Ben is calling you" }!!.id)
        assertNull(noteFor(mapOf("type" to "message")) { "x" to "y" })
    }

    @Test fun offersOnlyANewerReleaseThatHasItsApk() {
        fun release(tag: String, vararg files: String) = """{"tag_name":"$tag","body":null,"assets":[${files.joinToString(",") { """{"name":"$it","browser_download_url":"https://github.com/${Updates.REPO}/releases/download/$tag/$it"}""" }}]}"""
        val apk = "techomato-connect_1.0.0_android.apk"
        assertEquals("1.0.0", Updates.pick(release("v1.0.0", "x_windows-x64-setup.exe", apk), "0.1.0")?.version)
        assertNull(Updates.pick(release("v1.0.0", "x_windows-x64-setup.exe"), "0.1.0")) // the APK is still uploading
        assertNull(Updates.pick(release("v1.0.0", apk), "1.0.0")) // already on it
        assertTrue(Updates.newer("0.9.0", "0.10.0")) // text order would say 0.10 < 0.9
        assertFalse(Updates.newer("1.2.3", "garbage"))
    }

    @Test fun showsReleaseNotesWithoutMarkdown() {
        fun notes(body: String) = Updates.pick(org.json.JSONObject().put("tag_name", "v2.0.0").put("body", body)
            .put("assets", org.json.JSONArray().put(org.json.JSONObject().put("name", "a.apk"))).toString(), "1.0.0")!!.notes
        assertEquals("What's Changed\n• Fix login", notes("## What's Changed\r\n* Fix login by @ana in https://github.com/o/r/pull/1\r\n\r\n**Full Changelog**: https://github.com/o/r/compare/v1...v2"))
        assertEquals("", notes("**Full Changelog**: https://github.com/o/r/compare/v1...v2"))
        assertEquals("Fixes #3 in the thread panel", notes("Fixes #3 in the **thread** panel"))
        assertEquals("See what changed in https://connect.techomato.com", notes("See what changed in https://connect.techomato.com"))
    }
}
