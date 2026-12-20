package com.techomato.connect

import java.time.Instant
import android.app.Application
import android.app.DownloadManager
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Environment
import android.provider.OpenableColumns
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.WebSocket
import org.json.JSONObject
import java.net.URLEncoder

internal const val SIGNED_OUT = 4401

/** One person in the huddle I am in. */
data class Member(
    val name: String, val speaking: Boolean, val muted: Boolean, val me: Boolean,
    val id: String = name, // ties a person to their camera tile
    val camera: io.livekit.android.room.track.VideoTrack? = null,
    val screen: io.livekit.android.room.track.VideoTrack? = null,
)

/** The huddle I am in or joining. */
data class Call(val conversationId: Long, val members: List<Member> = listOf(), val note: String = "", val muted: Boolean = false, val connected: Boolean = false, val camera: Boolean = false, val sharing: Boolean = false)

/** What the saved-items-and-activity screen shows; loaded together when it opens. */
class Lists(val saved: List<Message>, val reminders: List<Reminder>, val scheduled: List<Scheduled>, val threads: List<FollowedThread>, val mentions: List<Message>)

enum class Plan { Reload, MarkRead, Unread, Nothing }

/** What a live message means for me: an unknown conversation needs a reload; someone else's message is read if open, else unread. */
fun plan(known: Boolean, mine: Boolean, isOpen: Boolean) = when {
    !known -> Plan.Reload
    mine -> Plan.Nothing
    isOpen -> Plan.MarkRead
    else -> Plan.Unread
}

/** On coming back: reload after a dropped connection, or when the open chat got something meanwhile. */
fun mustCatchUp(stale: Boolean, openUnread: Int) = stale || openUnread > 0

/** A chat is marked read only when asked for, on screen, and with unread counts that are up to date. */
fun mayMarkRead(asked: Boolean, visible: Boolean, countsKnown: Boolean) = asked && visible && countsKnown

/** The unread number a reloaded list shows: none for the chat on screen, whose "read" may still be on its way. */
fun shownUnread(id: Long, unread: Int, open: Long?, visible: Boolean, kept: Long?) = if (id == open && visible && id != kept) 0 else unread

private const val LEAVE_AFTER_MS = 8_000L // how long off screen before the connection goes

fun User?.pausedNow() = this?.pausedUntil.orEmpty().let { it.isNotEmpty() && runCatching { Instant.parse(it).isAfter(Instant.now()) }.getOrDefault(false) }

/** Only a rejected session ends the saved sign-in; a 5xx or no network must not. */
fun shouldForget(e: Throwable) = e is ApiError && e.code == 401

class ConnectModel(app: Application) : AndroidViewModel(app) {
    // shortcut: the token sits in app-private preferences; move it to the Keystore before a store release.
    private val prefs = app.getSharedPreferences("connect", 0)

    var busy by mutableStateOf(false)
    val attach = mutableStateMapOf<Long, List<FileRef>>() // per conversation, uploaded files waiting to go with the next message
    var uploading by mutableStateOf(setOf<Long>())
    val typing = mutableStateMapOf<Pair<Long, Long>, Long>() // (conversation, person) -> when they last typed, in ms
    private var typedAt = 0L
    val images = mutableStateMapOf<Long, ImageBitmap?>() // pictures already fetched; null while loading or when it failed
    var notice by mutableStateOf("") // a calm message, e.g. a reminder; the chat clears it after a few seconds
    var thread by mutableStateOf<Message?>(null) // the message whose replies are open
    var replies by mutableStateOf(listOf<Message>())
    var editing by mutableStateOf<Message?>(null) // the message being edited in the composer
    val pinned = mutableStateMapOf<Long, Set<Long>>() // per conversation, the ids of pinned messages
    var saved by mutableStateOf(setOf<Long>())
    var dividerAfter by mutableStateOf<Long?>(null) // last message I had read when I opened this conversation with unread ones
    var viewing by mutableStateOf<FileRef?>(null) // the picture open full screen
    var arrived by mutableStateOf<Long?>(null) // the conversation whose fresh messages are in, first unread included
    var online by mutableStateOf(true) // false while the live connection is down, so people know messages may be late
    var restoring by mutableStateOf(false) // a saved session is being checked: show a spinner, not the sign-in form
    var error by mutableStateOf("")
    var me by mutableStateOf<User?>(null)
    var conversations by mutableStateOf(listOf<Conversation>())
    var people by mutableStateOf(mapOf<Long, String>())
    var open by mutableStateOf<Long?>(null)
    val messages = mutableStateMapOf<Long, List<Message>>()
    val bookmarks = mutableStateMapOf<Long, List<Bookmark>>()
    val directory = mutableStateMapOf<Long, User>() // everyone, for profile cards
    val convFiles = mutableStateMapOf<Long, List<ConvFile>>()
    val following = mutableStateMapOf<Long, Boolean>() // a thread I chose to follow or not
    val pinList = mutableStateMapOf<Long, List<Message>>() // per conversation, the pinned messages themselves
    var browse by mutableStateOf<List<Conversation>?>(null) // public channels, null while loading
    var found by mutableStateOf<List<Message>?>(null) // search results, null until a search runs
    var searching by mutableStateOf(false)
    val hasOlder = mutableStateMapOf<Long, Boolean>() // whether a conversation may have messages before the ones loaded

    var theme by mutableStateOf(prefs.getString("theme", "light")!!) // an id from Themes
    var notifications by mutableStateOf(prefs.getBoolean("notifications", true))
    var sections by mutableStateOf(listOf<Section>())
    var groups by mutableStateOf<List<Group>?>(null) // null while loading
    var lists by mutableStateOf<Lists?>(null) // saved, reminders, scheduled, threads, mentions; null while loading

    val huddles = mutableStateMapOf<Long, List<Long>>() // conversation -> who is in its huddle
    val presence = mutableStateMapOf<Long, String>() // person -> "online" or "away"; nobody listed is offline

    /** What a person's dot shows: "huddle" (red) while in any huddle, else "online", "away" (yellow) or "offline". */
    fun dot(id: Long): String = if (huddles.values.any { id in it }) "huddle" else presence[id] ?: "offline"
    var call by mutableStateOf<Call?>(null)
    private var ringState by mutableStateOf<Pair<Long, Long>?>(null)
    /** (conversation, caller): someone is calling me. Clearing it (answered, declined, hung up, timed out) stops the ringtone. */
    var ringing: Pair<Long, Long>?
        get() = ringState
        private set(value) { if (value == null) ringState?.let { stopRinging(getApplication(), it.first) }; ringState = value }
    private var room: io.livekit.android.room.Room? = null

    var pendingOpen by mutableStateOf<Long?>(null) // a tapped notification: opened as soon as the workspace is loaded
    var notificationOpens by mutableStateOf(0) // counts those, so the phone layout can close the conversation list over them
    private var api: Api? = null
    private var socket: WebSocket? = null
    private var leaving: kotlinx.coroutines.Job? = null
    private var hidden = false // the app left the screen and has not caught up since
    private var hiddenAt = 0L
    private var keptUnread: Long? = null // "Mark unread" on the open chat: coming back must not undo it
    var visit by mutableStateOf(0) // goes up when the open chat should be scrolled into place again
    private var stale = false // events were missed: the chat list and its unread counts may be out of date

    init {
        // "active" while the app is on screen, or a long read would show me away
        viewModelScope.launch { while (true) { delay(30_000); if (Visible.on) socket?.send("""{"type":"active"}""") } }
        // a huddle that ends while the app is in the background takes the connection with it
        viewModelScope.launch { androidx.compose.runtime.snapshotFlow { call == null }.collect { if (it && !Visible.on) shown(false) } }
        val old = prefs.getString("server", null) // older builds saved the server at every sign-in
        if (old != null) prefs.edit().remove("server").apply()
        if (!keepToken(old)) forget()
        val token = Vault.get(prefs)
        if (token != null) {
            restoring = true
            viewModelScope.launch { start(Api(SERVER, token)) { it.me() }; restoring = false }
        }
    }

    private suspend fun <T> io(block: () -> T): Result<T> = withContext(Dispatchers.IO) { runCatching(block) }

    fun signIn(email: String, password: String) {
        busy = true
        error = ""
        viewModelScope.launch {
            io { Api(SERVER).login(email, password) }
                .onSuccess { (user, token) ->
                    Vault.put(prefs, token)
                    start(Api(SERVER, token)) { user }
                }
                .onFailure { error = it.message ?: "Could not sign in" }
            busy = false
        }
    }

    /** Loads the workspace for a session; a rejected session (or none reachable) leaves the sign-in screen. */
    private suspend fun start(session: Api, who: (Api) -> User) {
        val loaded = io { Triple(who(session), session.conversations(), session.users()) }
        loaded.onFailure { error = it.message ?: "Could not reach the server"; if (shouldForget(it)) forget() }
        val (user, list, users) = loaded.getOrNull() ?: return
        api = session
        me = user
        conversations = list
        people = users.associate { it.id to it.displayName }
        users.forEach { directory[it.id] = it } // profile cards and "last seen" read this
        connect(session)
        Push.register(getApplication())
        open(null)
        io { session.saved() }.onSuccess { list -> saved = list.map { it.id }.toSet() }
        io { session.huddles() }.onSuccess { huddles.clear(); huddles.putAll(it) }
        loadSections()
    }

    /** Android shows me online only while the app is open: the connection goes with it (push still notifies). A huddle keeps it. */
    fun shown(on: Boolean) {
        leaving?.cancel() // a waiting disconnect, or a catch-up for a visit that is already over
        val session = api ?: return
        if (!on) {
            hidden = true
            hiddenAt = android.os.SystemClock.elapsedRealtime()
            // a file picker or a quick look elsewhere is not leaving
            if (call == null) leaving = viewModelScope.launch { delay(LEAVE_AFTER_MS); disconnect() }
            return
        }
        // `delay` stands still while the phone sleeps, so the disconnect above may not have run
        if (hidden && call == null && android.os.SystemClock.elapsedRealtime() - hiddenAt >= LEAVE_AFTER_MS) disconnect()
        val dropped = socket == null
        if (dropped) connect(session)
        if (!hidden) return
        hidden = false
        leaving = viewModelScope.launch {
            if (dropped) delay(1500) // the server needs a moment to register the new socket; then catch up
            if (api !== session || !mustCatchUp(stale, conversations.firstOrNull { it.id == open }?.unread ?: 0)) return@launch
            stale = true // the line needs the server's counts
            catchUp()
        }
    }

    private fun disconnect() {
        val old = socket
        socket = null
        stale = true
        old?.cancel()
    }

    /** Reloads what may have changed unseen. Cut short before this, `stale` stays set and the next return retries. */
    private fun catchUp() {
        open(open, reading = open != keptUnread)
        thread?.let { openThread(it) }
        reloadConversations()
    }

    private fun connect(session: Api) {
        socket?.cancel()
        socket = null
        if (!Visible.on && call == null) { stale = true; return } // closed while loading: `shown` connects
        presence.clear() // the server sends who is around to each new connection
        var mine: WebSocket? = null
        mine = session.listen(
            onOpen = { viewModelScope.launch { if (api === session) online = true } },
            onEvent = { e -> viewModelScope.launch { onLive(e) } },
            onClosed = { code ->
                viewModelScope.launch {
                    if (code == SIGNED_OUT) signOut()
                    else if (api === session && socket === mine) { // not one I closed myself
                        online = false
                        stale = true
                        delay(3000)
                        // reconnect, and catch up on what was missed
                        if (api === session && socket === mine) {
                            connect(session)
                            delay(3000) // the server needs a moment to register the new socket; reload after it
                            if (api === session) catchUp()
                        }
                    }
                }
            },
        )
        socket = mine
    }

    private fun setUnread(id: Long, f: (Int) -> Int) {
        conversations = conversations.map { if (it.id == id) it.copy(unread = f(it.unread)) else it }
    }

    private var reloading = false // one reload at a time; a message that arrives meanwhile asks for one more
    private var reloadAgain = false

    private fun reloadConversations() {
        val session = api ?: return
        if (reloading) { reloadAgain = true; return }
        reloading = true
        viewModelScope.launch {
            io { Triple(session.conversations(), session.users(), runCatching { session.huddles() }.getOrNull()) }.onSuccess { (list, users, running) ->
                running?.let { huddles.clear(); huddles.putAll(it) }
                stale = false
                conversations = list.map { it.copy(unread = shownUnread(it.id, it.unread, open, Visible.on, keptUnread)) }
                users.firstOrNull { it.id == me?.id }?.let { me = it }
                people = users.associate { it.id to it.displayName }
                users.forEach { directory[it.id] = it }
            }
            reloading = false
            if (reloadAgain) { reloadAgain = false; reloadConversations() }
        }
    }

    private fun markRead(id: Long, lastId: Long) {
        val session = api ?: return
        viewModelScope.launch { io { session.markRead(id, lastId) } }
    }

    private fun onLive(e: Live) {
        when (e) {
            is Live.Created -> receive(e.message)
            is Live.Changed -> patch(e.message.id) { e.message }
            is Live.Reacted -> patch(e.messageId) { it.copy(reactions = withReaction(it.reactions, e.emoji, e.userId, e.added)) }
            is Live.Typing -> typing[e.conversationId to e.userId] = System.currentTimeMillis()
            is Live.Pinned -> {
                pinned[e.conversationId] = pinned[e.conversationId].orEmpty().let { if (e.added) it + e.messageId else it - e.messageId }
                loadPins(e.conversationId)
            }
            Live.Refresh -> reloadConversations()
            is Live.Presence -> {
                // going offline: the people list still holds the time from when it was fetched
                if (e.lastSeenAt.isNotEmpty()) directory[e.userId]?.let { directory[e.userId] = it.copy(lastSeenAt = e.lastSeenAt) }
                presence[e.userId] = e.status
            }
            is Live.HuddleUpdated -> {
                if (e.userIds.isEmpty() || me?.id in e.userIds) { if (ringing?.first == e.conversationId) ringing = null } // answered, or the caller hung up
                if (e.userIds.isEmpty()) huddles.remove(e.conversationId) else huddles[e.conversationId] = e.userIds
            }
            is Live.HuddleRing -> if (call == null) {
                ringing = e.conversationId to e.fromUserId
                if (notifications && Visible.on) notifyCall(getApplication(), "${people[e.fromUserId] ?: "Someone"} is calling you", e.conversationId.toInt(), e.conversationId)
            }
            is Live.HuddleDeclined -> call?.takeIf { it.conversationId == e.conversationId }?.let {
                call = it.copy(note = "${people[e.userId] ?: "Someone"} declined")
            }
            Live.Sections -> loadSections()
            Live.Scheduled -> if (lists != null) loadLists()
            Live.Groups -> if (groups != null) loadGroups()
            is Live.ReminderWent -> {
                notice = "Reminder: " + snippet(e.message.body, 140)
                if (notifications && Visible.on) notifyReminder(getApplication(), snippet(e.message.body, 140), e.message.id.toInt(), e.message.conversationId)
                if (lists != null) loadLists()
            }
            is Live.Bookmarks -> if (e.conversationId == open) loadBookmarks(e.conversationId)
            is Live.Mention, is Live.ThreadReply -> {} // the message itself arrives as Created; off screen, the push notifies
        }
    }

    /** Changes one message wherever it is shown: its conversation, the open thread's replies, or the thread's head. */
    private fun patch(id: Long, change: (Message) -> Message) {
        for ((conversation, list) in messages.entries.toList()) {
            if (list.any { it.id == id }) messages[conversation] = list.map { if (it.id == id) change(it) else it }
        }
        if (replies.any { it.id == id }) replies = replies.map { if (it.id == id) change(it) else it }
        thread?.takeIf { it.id == id }?.let { thread = change(it) }
    }

    private fun receive(m: Message) {
        if (m.parentId != null && !m.alsoInChannel) { // a thread reply belongs in the open thread, not in the channel
            if (thread?.id == m.parentId && replies.none { it.id == m.id }) replies = replies + m
            return
        }
        val conv = conversations.firstOrNull { it.id == m.conversationId }
        when (plan(conversations.any { it.id == m.conversationId }, m.userId == me?.id, m.conversationId == open && Visible.on)) {
            Plan.Reload -> { reloadConversations(); return } // a new DM or channel
            Plan.MarkRead -> markRead(m.conversationId, m.id)
            Plan.Unread -> setUnread(m.conversationId) { it + 1 }
            Plan.Nothing -> {}
        }
        val list = messages[m.conversationId] ?: return
        if (list.none { it.id == m.id }) messages[m.conversationId] = list + m
    }

    /** [reading] false reloads without marking it read: the person did not just ask to see it. */
    fun open(id: Long?, reading: Boolean = true) {
        if (id != open) dividerAfter = conversations.firstOrNull { it.id == id && it.unread > 0 }?.lastReadId // a reconnect reopens the same one: keep the line
        if (id != open) { arrived = null; viewing = null }
        open = id
        if (reading) keptUnread = null
        val session = api ?: return
        if (id == null) return
        error = ""
        val behind = stale
        if (mayMarkRead(reading, Visible.on, !behind)) setUnread(id) { 0 }
        loadPins(id)
        loadBookmarks(id)
        val known = dividerAfter
        viewModelScope.launch {
            // a tapped notification gets here before the list is reloaded: ask where the unread ones start
            val counts = if (behind) io { session.conversations() }.getOrNull() else null
            val unread = counts?.firstOrNull { it.id == id && it.unread > 0 }
            if (unread != null && open == id) { dividerAfter = unread.lastReadId; arrived = null; visit++ }
            val after = unread?.lastReadId ?: known
            val countsKnown = !behind || counts != null
            io {
                var list = session.messages(id)
                var more = list.size >= PAGE
                // the first unread may be further back: fetch until it is in (at most 1,000 messages)
                while (after != null && more && list.first().id > after && list.size < 10 * PAGE) {
                    val page = session.messages(id, list.first().id)
                    more = page.size >= PAGE
                    list = page + list
                }
                list to more
            }
                .onSuccess { (list, more) -> messages[id] = list; hasOlder[id] = more; if (open == id) { arrived = id; if (mayMarkRead(reading, Visible.on, countsKnown)) { setUnread(id) { 0 }; list.lastOrNull()?.let { m -> markRead(id, m.id) } } } }
                .onFailure { error = it.message ?: "Could not load messages" }
        }
    }

    private fun loadPins(id: Long) {
        val session = api ?: return
        viewModelScope.launch { io { session.pins(id) }.onSuccess { list -> pinned[id] = list.map { it.id }.toSet(); pinList[id] = list } }
    }

    fun loadConvFiles(id: Long) {
        val session = api ?: return
        viewModelScope.launch { io { session.convFiles(id) }.onSuccess { convFiles[id] = it } }
    }
    fun follow(m: Message, on: Boolean) = act(if (on) "PUT" else "DELETE", "/messages/${m.id}/follow") { following[m.id] = on }
    fun keep(m: Message, on: Boolean) = act(if (on) "PUT" else "DELETE", "/messages/${m.id}/keep") // message.updated brings it back
    fun removePreview(m: Message) = act("DELETE", "/messages/${m.id}/preview")

    private fun loadBookmarks(id: Long) {
        val session = api ?: return
        viewModelScope.launch { io { session.bookmarks(id) }.onSuccess { bookmarks[id] = it } }
    }

    /** A new or joined conversation: add it to the list and open it. */
    private fun opened(c: Conversation) {
        conversations = if (conversations.any { it.id == c.id }) conversations.map { if (it.id == c.id) c else it } else conversations + c
        open(c.id)
    }

    private fun create(make: (Api) -> Conversation) {
        val session = api ?: return
        error = ""
        viewModelScope.launch { io { make(session) }.onSuccess { opened(it) }.onFailure { error = it.message ?: "That did not work" } }
    }

    fun startDm(userIds: List<Long>) = create { it.dm(userIds) }
    fun newChannel(name: String, topic: String, isPrivate: Boolean) = create { it.createChannel(name, topic, isPrivate) }
    fun join(c: Conversation) = create { it.join(c.id) }

    fun loadBrowse() {
        val session = api ?: return
        browse = null
        viewModelScope.launch { io { session.channels() }.onSuccess { browse = it }.onFailure { error = it.message ?: "Could not load channels" } }
    }

    fun search(q: String) {
        val session = api ?: return
        searching = true
        viewModelScope.launch {
            io { session.search(q) }.onSuccess { found = it }.onFailure { error = it.message ?: "Search failed" }
            searching = false
        }
    }

    fun clearSearch() { found = null }

    /** Notify, mute or star; shown now, and the server's answer follows. */
    fun setPrefs(c: Conversation, notify: String? = null, muted: Boolean? = null, starred: Boolean? = null) {
        conversations = conversations.map { if (it.id == c.id) it.copy(notify = notify ?: it.notify, muted = muted ?: it.muted, starred = starred ?: it.starred) else it }
        val body = JSONObject().apply { notify?.let { put("notify", it) }; muted?.let { put("muted", it) }; starred?.let { put("starred", it) } }
        act("PATCH", "/conversations/${c.id}/prefs", body)
    }

    fun setTopic(c: Conversation, topic: String) = act("PATCH", "/channels/${c.id}", JSONObject().put("topic", topic)) { reloadConversations() }
    fun addPeople(c: Conversation, ids: List<Long>) = act("POST", "/channels/${c.id}/members", JSONObject().put("userIds", org.json.JSONArray(ids))) { reloadConversations() }
    fun archive(c: Conversation) = act("POST", "/channels/${c.id}/archive") { reloadConversations() }
    fun leave(c: Conversation) = act("POST", "/channels/${c.id}/leave") {
        conversations = conversations.filter { it.id != c.id }
        if (open == c.id) open = null
        reloadConversations()
    }
    fun addBookmark(c: Conversation, title: String, url: String) =
        act("POST", "/conversations/${c.id}/bookmarks", JSONObject().put("title", title).put("url", url)) { loadBookmarks(c.id) }
    fun removeBookmark(c: Conversation, b: Bookmark) = act("DELETE", "/conversations/${c.id}/bookmarks/${b.id}") { loadBookmarks(c.id) }

    fun loadSections() {
        val session = api ?: return
        viewModelScope.launch { io { session.sections() }.onSuccess { sections = it } }
    }

    fun loadGroups() {
        val session = api ?: return
        viewModelScope.launch { io { session.groups() }.onSuccess { groups = it }.onFailure { error = it.message ?: "Could not load groups" } }
    }

    fun loadLists() {
        val session = api ?: return
        viewModelScope.launch {
            io { Lists(session.saved(), session.reminders(), session.scheduled(), session.threads(), session.mentions()) }
                .onSuccess { lists = it; saved = it.saved.map { m -> m.id }.toSet() }
                .onFailure { error = it.message ?: "Could not load your lists" }
        }
    }

    fun closeLists() { lists = null }

    /** Joins or starts the huddle in a conversation; with [mic] false (permission refused) you can still listen. [video] starts with my camera on. */
    fun startHuddle(conversationId: Long, mic: Boolean, video: Boolean = false) {
        val session = api ?: return
        if (call != null) return
        call = Call(conversationId)
        ringing = null
        stopRinging(getApplication(), conversationId) // a push may have rung before this run of the app
        error = ""
        val app = getApplication<Application>()
        viewModelScope.launch {
            val joined = io { session.huddleJoin(conversationId) }
            val (url, token) = joined.getOrElse { error = it.message ?: "Could not join the huddle"; call = null; return@launch }
            val camera = video && may(android.Manifest.permission.CAMERA)
            keepRunning(mic, camera)
            val r = io.livekit.android.LiveKit.create(app)
            room = r
            try {
                r.connect(url, token)
                var note = ""
                if (mic) runCatching { r.localParticipant.setMicrophoneEnabled(true) }.onFailure { note = "Your microphone could not be shared" } else note = "Microphone permission was refused: you can listen only"
                call = Call(conversationId, listOf(), note, muted = !mic, connected = true)
                if (video) { setCamera(true); stageOpen = camera } // refused: stay on the chat, where the bar says why
                var beat = 0
                while (call?.conversationId == conversationId && room === r) {
                    val local = r.localParticipant
                    val on = local.isMicrophoneEnabled
                    fun video(p: io.livekit.android.room.participant.Participant, source: io.livekit.android.room.track.Track.Source) =
                        p.getTrackPublication(source)?.takeIf { !it.muted }?.track as? io.livekit.android.room.track.VideoTrack
                    val members = listOf(Member(local.name ?: me?.displayName.orEmpty(), local.isSpeaking && on, !on, true, "me",
                        video(local, io.livekit.android.room.track.Track.Source.CAMERA))) + // not my own screen: watching it here would mirror forever
                        r.remoteParticipants.values.map {
                            Member(it.name ?: "Someone", it.isSpeaking, !it.isMicrophoneEnabled, false, it.identity?.value ?: it.name.orEmpty(),
                                video(it, io.livekit.android.room.track.Track.Source.CAMERA), video(it, io.livekit.android.room.track.Track.Source.SCREEN_SHARE))
                        }
                    call = call?.copy(members = members, muted = !on, camera = local.isCameraEnabled, sharing = local.isScreenShareEnabled)
                    if (beat++ % 38 == 0 && beat > 1) io { session.act("POST", "/conversations/$conversationId/huddle/heartbeat") } // about every 15 s
                    delay(400)
                }
            } catch (e: Exception) {
                if (call?.conversationId == conversationId) error = e.message ?: "The huddle connection failed"
            } finally {
                leaveCleanup(session, conversationId, r)
            }
        }
    }

    /**
     * Without a foreground service Android cuts the microphone and camera once another app is in front. Each type needs its
     * permission (Android 14 throws without it), so a listen-only huddle runs without one.
     */
    private fun keepRunning(mic: Boolean, camera: Boolean) {
        val app = getApplication<Application>()
        if (mic || camera) app.startForegroundService(android.content.Intent(app, HuddleService::class.java).putExtra("camera", camera))
    }

    private fun may(permission: String) = getApplication<Application>().checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED

    /** Turns my camera on or off. The permission is asked by the button; a refusal is said out loud, not ignored. */
    fun setCamera(on: Boolean) {
        val r = room ?: return
        val refused = "Camera permission was refused. Turn it on in Android settings."
        val denied = on && !may(android.Manifest.permission.CAMERA)
        call = call?.let { it.copy(note = (it.note.replace(refused, "").trim() + if (denied) " $refused" else "").trim()) }
        if (denied) return
        keepRunning(may(android.Manifest.permission.RECORD_AUDIO), camera = on)
        viewModelScope.launch {
            runCatching { r.localParticipant.setCameraEnabled(on) }.onFailure { call = call?.copy(note = "Your camera could not be shared") }
        }
    }

    /** Shares my screen with the permission Android just gave ([permission]), or stops sharing when null. */
    fun shareScreen(permission: android.content.Intent?) {
        val r = room ?: return
        viewModelScope.launch {
            val params = permission?.let { io.livekit.android.room.track.screencapture.ScreenCaptureParams(it, onStop = { shareScreen(null) }) }
            runCatching { r.localParticipant.setScreenShareEnabled(params != null, params) }.onFailure { call = call?.copy(note = "Your screen could not be shared") }
        }
    }

    /** The huddle window: open, which tile I picked ("grid" = everyone), and whether it fills the screen. */
    var stageOpen by mutableStateOf(false)
    var stagePick by mutableStateOf<String?>(null)
    var maximized by mutableStateOf(false)

    fun toggleStage() { stageOpen = !stageOpen; if (!stageOpen) maximized = false }
    fun initRenderer(v: io.livekit.android.renderer.TextureViewRenderer) { room?.initVideoRenderer(v) }
    private fun resetStage() { stageOpen = false; stagePick = null; maximized = false }

    private suspend fun leaveCleanup(session: Api, conversationId: Long, r: io.livekit.android.room.Room) {
        if (room === r) { room = null; if (call?.conversationId == conversationId) call = null }
        resetStage()
        runCatching { r.disconnect(); r.release() }
        val app = getApplication<Application>()
        app.stopService(android.content.Intent(app, HuddleService::class.java))
        io { session.act("POST", "/conversations/$conversationId/huddle/leave") }
    }

    fun leaveHuddle() {
        val c = call ?: return
        resetStage()
        if (room == null) { call = null; val session = api; if (session != null) viewModelScope.launch { io { session.act("POST", "/conversations/${c.conversationId}/huddle/leave") } } }
        else call = null // the huddle's loop sees this, and cleans up
    }

    fun muteHuddle(mute: Boolean) {
        val r = room ?: return
        call = call?.copy(muted = mute)
        viewModelScope.launch { runCatching { r.localParticipant.setMicrophoneEnabled(!mute) } }
    }

    fun declineRing() {
        val (id, _) = ringing ?: return
        ringing = null
        act("POST", "/conversations/$id/huddle/decline")
    }

    fun dismissRing() { ringing = null }

    fun removeReminder(r: Reminder) = act("DELETE", "/reminders/${r.id}") { loadLists() }
    fun cancelScheduled(s: Scheduled) = act("DELETE", "/scheduled/${s.id}") { loadLists() }
    fun sendScheduled(s: Scheduled) = act("POST", "/scheduled/${s.id}/send") { loadLists() }
    fun unsave(m: Message) = act("DELETE", "/saved/${m.id}") { saved = saved - m.id; loadLists() }

    /** Opens a followed thread: its conversation, then the thread beside or over it. */
    fun openThreadOf(m: Message) { open(m.conversationId); openThread(m) }

    /** [at] is the API's UTC time text. */
    fun remind(m: Message, at: String) = act("POST", "/messages/${m.id}/remind", JSONObject().put("at", at)) { notice = "Reminder set" }
    fun schedule(conversationId: Long, body: String, at: String) =
        act("POST", "/conversations/$conversationId/scheduled", JSONObject().put("body", body).put("sendAt", at)) { notice = "Scheduled" }

    /** A link to a message that opens in the web app (a thread reply opens its thread). */
    fun webLink(m: Message): String {
        val origin = "https://connect." + SERVER.removePrefix("https://connect-api.")
        return if (m.parentId != null && !m.alsoInChannel) "$origin/#/c/${m.conversationId}/t/${m.parentId}" else "$origin/#/c/${m.conversationId}/m/${m.id}"
    }
    fun markUnread(m: Message) {
        if (m.conversationId == open) keptUnread = open
        act("POST", "/conversations/${m.conversationId}/unread", JSONObject().put("messageId", m.id)) { reloadConversations() }
    }
    /** Posts the message, quoted with who wrote it and where, into another conversation. */
    fun forward(m: Message, to: Long, note: String) {
        val quote = (m.body.ifEmpty { "(a file)" }).take(4000).lines().joinToString("\n") { "> $it" }
        val place = conversations.firstOrNull { it.id == m.conversationId }?.let { title(it, this) }
        val by = "> — ${people[m.userId] ?: "Someone"}" + (place?.let { " in $it" } ?: "") + " · " + webLink(m)
        val body = (if (note.isBlank()) "" else note.trim() + "\n") + quote + "\n" + by
        val name = conversations.firstOrNull { it.id == to }?.let { title(it, this) } ?: "the conversation"
        act("POST", "/conversations/$to/messages", JSONObject().put("body", body).put("clientId", java.util.UUID.randomUUID().toString())) { notice = "Forwarded to $name" }
    }
    // ---- updates: says when GitHub has a newer release; the person downloads it from connect.techomato.com ----
    var update by mutableStateOf<Updates.State>(Updates.State.Idle)
    var showUpdate by mutableStateOf(false)
    private val updateHttp = okhttp3.OkHttpClient()
    val version: String get() = getApplication<Application>().let { it.packageManager.getPackageInfo(it.packageName, 0).versionName.orEmpty() }

    /** At sign-in: asks at most once a day, and says nothing unless there is something to install. */
    fun autoCheckUpdate() { if (System.currentTimeMillis() - prefs.getLong("update_checked", 0) >= 86_400_000) checkUpdate(false) }

    fun checkUpdate(manual: Boolean) {
        if (update is Updates.State.Checking) { showUpdate = showUpdate || manual; return }
        if (manual) showUpdate = true
        update = Updates.State.Checking
        viewModelScope.launch {
            io { latestRelease() }.onSuccess { found ->
                prefs.edit().putLong("update_checked", System.currentTimeMillis()).apply()
                if (found != null) {
                    update = Updates.State.Available(found); showUpdate = true
                    if (!manual) notifyUpdate(getApplication(), found.version)
                } else update = Updates.State.UpToDate
            }.onFailure { update = if (manual) Updates.State.Failed("Couldn't check for updates: ${it.message ?: "no connection"}") else Updates.State.Idle } // a quiet failure: it tries again next time
        }
    }

    private fun latestRelease(): Updates.Found? {
        val req = okhttp3.Request.Builder().url("https://api.github.com/repos/${Updates.REPO}/releases/latest").header("Accept", "application/vnd.github+json").build()
        updateHttp.newCall(req).execute().use { r ->
            if (r.code == 404) return null // nothing released yet
            if (!r.isSuccessful) error("GitHub answered ${r.code}")
            return Updates.pick(r.body!!.string(), version)
        }
    }

    private fun refreshMe() { val s = api ?: return; viewModelScope.launch { io { s.me() }.onSuccess { me = it } } }
    fun setAway(away: Boolean) = act("PATCH", "/me", JSONObject().put("awayManual", away)) { refreshMe() }
    fun pauseNotifications(until: String?) = act("PATCH", "/me", JSONObject().put("pausedUntil", until ?: JSONObject.NULL)) { refreshMe() }

    fun saveProfile(name: String, title: String, status: String, emoji: String) = act("PATCH", "/me", JSONObject()
        .put("displayName", name).put("title", title).put("statusText", status).put("statusEmoji", if (emoji.isEmpty()) JSONObject.NULL else emoji)) { reloadConversations() }

    /** Crops the picked picture to a 256 px square PNG, as the web app does, and uploads it. */
    fun setAvatar(uri: Uri) {
        val session = api ?: return
        val resolver = getApplication<Application>().contentResolver
        viewModelScope.launch {
            io {
                val src = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) } ?: error("Could not read that picture")
                val side = minOf(src.width, src.height)
                val square = android.graphics.Bitmap.createBitmap(src, (src.width - side) / 2, (src.height - side) / 2, side, side)
                val out = java.io.ByteArrayOutputStream()
                android.graphics.Bitmap.createScaledBitmap(square, 256, 256, true).compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
                session.setAvatar(out.toByteArray())
            }.onSuccess { notice = "Picture updated" }.onFailure { error = it.message ?: "Could not update the picture" }
        }
    }

    fun removeAvatar() = act("DELETE", "/me/avatar") { notice = "Picture removed" }

    fun chooseTheme(value: String) { theme = value; prefs.edit().putString("theme", value).apply() }
    fun chooseNotifications(on: Boolean) { notifications = on; prefs.edit().putBoolean("notifications", on).apply() }

    fun newGroup(handle: String, name: String) = act("POST", "/groups", JSONObject().put("handle", handle).put("name", name)) { loadGroups() }
    fun deleteGroup(g: Group) = act("DELETE", "/groups/${g.id}") { loadGroups() }
    fun groupMember(g: Group, userId: Long, add: Boolean) = act(if (add) "PUT" else "DELETE", "/groups/${g.id}/members/$userId") { loadGroups() }

    fun newSection(name: String) = act("POST", "/sections", JSONObject().put("name", name)) { loadSections() }
    fun renameSection(s: Section, name: String) = act("PATCH", "/sections/${s.id}", JSONObject().put("name", name)) { loadSections() }
    fun deleteSection(s: Section) = act("DELETE", "/sections/${s.id}") { loadSections(); reloadConversations() }
    fun setSection(c: Conversation, sectionId: Long?) {
        conversations = conversations.map { if (it.id == c.id) it.copy(sectionId = sectionId) else it }
        act("PUT", "/conversations/${c.id}/section", JSONObject().put("sectionId", sectionId ?: JSONObject.NULL))
    }

    fun loadOlder() {
        val session = api ?: return
        val id = open ?: return
        val first = messages[id]?.firstOrNull() ?: return
        viewModelScope.launch {
            io { session.messages(id, before = first.id) }
                .onSuccess { page ->
                    val have = messages[id].orEmpty()
                    messages[id] = page.filter { p -> have.none { it.id == p.id } } + have
                    hasOlder[id] = page.size >= PAGE
                }
                .onFailure { error = it.message ?: "Could not load earlier messages" }
        }
    }

    private fun act(method: String, path: String, body: JSONObject? = null, then: () -> Unit = {}) {
        val session = api ?: return
        viewModelScope.launch {
            io { session.act(method, path, body) }.onSuccess { then() }.onFailure { error = it.message ?: "That did not work" }
        }
    }

    // The server's live events bring each change back to every screen, so these only ask.
    fun react(m: Message, emoji: String) {
        val mine = m.reactions.any { it.emoji == emoji && me?.id in it.userIds }
        act(if (mine) "DELETE" else "PUT", "/messages/${m.id}/reactions/" + URLEncoder.encode(emoji, "UTF-8").replace("+", "%20"))
    }
    fun delete(m: Message) = act("DELETE", "/messages/${m.id}")
    fun saveEdit(m: Message, text: String) { editing = null; act("PATCH", "/messages/${m.id}", JSONObject().put("body", text)) }
    fun pin(m: Message, add: Boolean) = act(if (add) "PUT" else "DELETE", "/conversations/${m.conversationId}/pins/${m.id}")
    fun save(m: Message, add: Boolean) = act(if (add) "PUT" else "DELETE", "/saved/${m.id}") { saved = if (add) saved + m.id else saved - m.id }

    fun openThread(m: Message) {
        val session = api ?: return
        thread = m
        replies = listOf()
        viewModelScope.launch { io { session.replies(m.id) }.onSuccess { if (thread?.id == m.id) replies = it } }
    }

    /** Tells the server I am typing, at most every two seconds. */
    fun typingNotice(conversationId: Long) {
        val now = System.currentTimeMillis()
        if (now - typedAt < 2000) return
        typedAt = now
        socket?.send(JSONObject().put("type", "typing").put("conversationId", conversationId).toString())
    }

    fun whoIsTyping(conversationId: Long, now: Long): List<String> =
        typing.filter { (k, t) -> k.first == conversationId && k.second != me?.id && now - t < 4000 }.keys.mapNotNull { people[it.second] }

    fun attach(conversationId: Long, uri: Uri) {
        val session = api ?: return
        val resolver = getApplication<Application>().contentResolver
        var name = "file"
        var size = -1L
        resolver.query(uri, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { name = c.getString(it) }
                c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 }?.let { size = c.getLong(it) }
            }
        }
        val mime = resolver.getType(uri) ?: "application/octet-stream"
        error = if (size > 50 * 1024 * 1024) "Files can be at most 50 MB" else ""
        if (error.isNotEmpty()) return
        uploading = uploading + conversationId
        viewModelScope.launch {
            io { session.upload(conversationId, name, mime, size) { resolver.openInputStream(uri) ?: error("Could not read that file") } }
                .onSuccess { attach[conversationId] = attach[conversationId].orEmpty() + it }
                .onFailure { error = it.message ?: "Could not upload" }
            uploading = uploading - conversationId
        }
    }

    fun unattach(conversationId: Long, file: FileRef) { attach[conversationId] = attach[conversationId].orEmpty() - file }

    fun loadImage(f: FileRef) {
        val session = api ?: return
        if (images.containsKey(f.id)) return
        images[f.id] = null
        viewModelScope.launch {
            val bitmap = io {
                val bytes = session.download(f.id)
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                val sample = generateSequence(1) { it * 2 }.first { bounds.outWidth / it <= 1200 }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })?.asImageBitmap()
            }.getOrNull()
            if (bitmap != null) images[f.id] = bitmap
        }
    }

    /** Hands the file to the system downloader (it needs the sign-in header); it shows its own notification when done. */
    fun download(f: FileRef) {
        val session = api ?: return
        val request = DownloadManager.Request(Uri.parse(session.fileUrl(f.id)))
            .setTitle(f.name)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, f.name.substringAfterLast('/').ifBlank { "file" })
        session.headers().forEach { (k, v) -> request.addRequestHeader(k, v) }
        getApplication<Application>().getSystemService(DownloadManager::class.java).enqueue(request)
        android.widget.Toast.makeText(getApplication(), "Downloading ${f.name}…", android.widget.Toast.LENGTH_SHORT).show() // goes away by itself, over any screen
    }

    fun closeThread() { thread = null; replies = listOf() }

    fun sendReply(text: String, alsoInChannel: Boolean = false, onFailed: () -> Unit) {
        val session = api
        val parent = thread
        if (session == null || parent == null) return onFailed()
        error = ""
        viewModelScope.launch {
            io { session.send(parent.conversationId, text, parent.id, alsoInChannel = alsoInChannel) }.onSuccess { receive(it) }
                .onFailure { error = it.message ?: "Could not send"; onFailed() }
        }
    }

    /** [onFailed] hands the text back so the caller can restore the draft. */
    fun send(text: String, onFailed: () -> Unit) {
        val session = api
        val id = open
        if (session == null || id == null) return onFailed()
        val files = attach[id].orEmpty()
        attach.remove(id)
        error = ""
        notice = ""
        viewModelScope.launch {
            io { session.send(id, text, fileIds = files.map { it.id }) }.onSuccess { receive(it) }
                .onFailure { error = it.message ?: "Could not send"; attach[id] = files + attach[id].orEmpty(); onFailed() }
        }
    }

    private fun forget() = Vault.clear(prefs)

    fun signOut() {
        val session = api
        forget()
        socket?.cancel(); socket = null
        api = null; me = null; conversations = listOf(); messages.clear(); open = null
        thread = null; replies = listOf(); editing = null; pinned.clear(); saved = setOf(); bookmarks.clear(); pinList.clear(); browse = null; found = null; sections = listOf(); groups = null; lists = null
        call = null; ringing = null; huddles.clear(); presence.clear()
        if (session != null) viewModelScope.launch { io { session.logout() } }
    }
}

/** A saved sign-in is only good for the server it came from: the fixed one, or an older build that saved nothing. */
internal fun keepToken(oldServer: String?) = oldServer == null || oldServer.trimEnd('/') == SERVER
