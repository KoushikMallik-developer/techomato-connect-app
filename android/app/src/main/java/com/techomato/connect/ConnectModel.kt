package com.techomato.connect

import android.app.Application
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

private const val SIGNED_OUT = 4401

enum class Plan { Reload, MarkRead, Unread, Nothing }

/** What a live message means for me: an unknown conversation needs a reload; someone else's message is read if open, else unread. */
fun plan(known: Boolean, mine: Boolean, isOpen: Boolean) = when {
    !known -> Plan.Reload
    mine -> Plan.Nothing
    isOpen -> Plan.MarkRead
    else -> Plan.Unread
}

/** Only a rejected session ends the saved sign-in; a 5xx or no network must not. */
fun shouldForget(e: Throwable) = e is ApiError && e.code == 401

class ConnectModel(app: Application) : AndroidViewModel(app) {
    // shortcut: the token sits in app-private preferences; move it to the Keystore before a store release.
    private val prefs = app.getSharedPreferences("connect", 0)

    var server by mutableStateOf(prefs.getString("server", "https://connect-api.techomato.com")!!)
    var busy by mutableStateOf(false)
    var error by mutableStateOf("")
    var me by mutableStateOf<User?>(null)
    var conversations by mutableStateOf(listOf<Conversation>())
    var people by mutableStateOf(mapOf<Long, String>())
    var open by mutableStateOf<Long?>(null)
    val messages = mutableStateMapOf<Long, List<Message>>()

    private var api: Api? = null
    private var socket: WebSocket? = null

    init {
        val token = prefs.getString("token", null)
        if (token != null) viewModelScope.launch { start(Api(server, token)) { it.me() } }
    }

    private suspend fun <T> io(block: () -> T): Result<T> = withContext(Dispatchers.IO) { runCatching(block) }

    fun signIn(email: String, password: String) {
        busy = true
        error = ""
        val base = server.trim().trimEnd('/')
        viewModelScope.launch {
            io { Api(base).login(email, password) }
                .onSuccess { (user, token) ->
                    prefs.edit().putString("server", base).putString("token", token).apply()
                    server = base
                    start(Api(base, token)) { user }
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
        connect(session)
        open(null)
    }

    private fun connect(session: Api) {
        socket?.cancel()
        socket = session.listen(
            onMessage = { m -> viewModelScope.launch { receive(m) } },
            onClosed = { code ->
                viewModelScope.launch {
                    if (code == SIGNED_OUT) signOut()
                    else if (api === session) {
                        delay(3000)
                        // reconnect, and catch up on what was missed
                        if (api === session) {
                            connect(session)
                            delay(3000) // the server needs a moment to register the new socket; reload after it
                            if (api === session) open(open)
                        }
                    }
                }
            },
        )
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
            io { session.conversations() to session.users() }.onSuccess { (list, users) ->
                conversations = list
                people = users.associate { it.id to it.displayName }
            }
            reloading = false
            if (reloadAgain) { reloadAgain = false; reloadConversations() }
        }
    }

    private fun markRead(id: Long, lastId: Long) {
        val session = api ?: return
        viewModelScope.launch { io { session.markRead(id, lastId) } }
    }

    private fun receive(m: Message) {
        if (m.parentId != null) return // thread replies are not shown yet
        when (plan(conversations.any { it.id == m.conversationId }, m.userId == me?.id, m.conversationId == open)) {
            Plan.Reload -> { reloadConversations(); return } // a new DM or channel
            Plan.MarkRead -> markRead(m.conversationId, m.id)
            Plan.Unread -> setUnread(m.conversationId) { it + 1 }
            Plan.Nothing -> {}
        }
        val list = messages[m.conversationId] ?: return
        if (list.none { it.id == m.id }) messages[m.conversationId] = list + m
    }

    fun open(id: Long?) {
        open = id
        val session = api ?: return
        if (id == null) return
        error = ""
        setUnread(id) { 0 }
        viewModelScope.launch {
            io { session.messages(id) }
                .onSuccess { messages[id] = it; if (open == id) it.lastOrNull()?.let { m -> markRead(id, m.id) } }
                .onFailure { error = it.message ?: "Could not load messages" }
        }
    }

    /** [onFailed] hands the text back so the caller can restore the draft. */
    fun send(text: String, onFailed: () -> Unit) {
        val session = api
        val id = open
        if (session == null || id == null) return onFailed()
        error = ""
        viewModelScope.launch {
            io { session.send(id, text) }.onSuccess { receive(it) }
                .onFailure { error = it.message ?: "Could not send"; onFailed() }
        }
    }

    private fun forget() = prefs.edit().remove("token").apply()

    fun signOut() {
        val session = api
        forget()
        socket?.cancel()
        api = null; me = null; conversations = listOf(); messages.clear(); open = null
        if (session != null) viewModelScope.launch { io { session.logout() } }
    }
}
