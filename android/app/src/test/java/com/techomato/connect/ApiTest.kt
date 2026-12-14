package com.techomato.connect

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiTest {
    @Test fun readsANewMessageAndIgnoresOtherEvents() {
        val created = """{"type":"message.created","message":{"id":7,"conversationId":2,"userId":3,"body":"hi","createdAt":"2026-01-02T03:04:05Z","parentId":null,"deletedAt":null}}"""
        val m = parseEvent(created)!!
        assertEquals(listOf(7L, 2L, 3L), listOf(m.id, m.conversationId, m.userId))
        assertEquals("hi", m.body)
        assertNull(parseEvent("""{"type":"typing","conversationId":2,"userId":3}"""))
        assertNull(parseEvent("not json"))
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
}
