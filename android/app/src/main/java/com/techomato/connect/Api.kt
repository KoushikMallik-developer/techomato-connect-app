package com.techomato.connect

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.source
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.UUID
import java.util.concurrent.TimeUnit

data class User(val id: Long, val displayName: String, val title: String = "", val statusText: String = "", val statusEmoji: String = "", val awayManual: Boolean = false, val pausedUntil: String = "", val lastSeenAt: String = "")
data class Section(val id: Long, val name: String)
data class Group(val id: Long, val handle: String, val name: String, val memberIds: List<Long>)
data class Reminder(val id: Long, val remindAt: String, val done: Boolean, val message: Message)
data class Scheduled(val id: Long, val conversationId: Long, val body: String, val sendAt: String, val error: String?)
data class FollowedThread(val message: Message, val unread: Int)
data class Conversation(val id: Long, val kind: String, val name: String?, val memberIds: List<Long>, val unread: Int,
    val muted: Boolean = false, val notify: String = "mentions", val lastReadId: Long = 0,
    val topic: String = "", val isPrivate: Boolean = false, val archived: Boolean = false, val starred: Boolean = false,
    val memberCount: Int = memberIds.size, val sectionId: Long? = null)
data class Bookmark(val id: Long, val title: String, val url: String)
data class FileRef(val id: Long, val name: String, val size: Long, val mime: String)
/** One line of a conversation's Files tab. */
data class ConvFile(val file: FileRef, val uploaderId: Long, val createdAt: String)
/** The link card under a message that has a web address. */
data class Preview(val id: Long, val url: String, val title: String?, val description: String?, val site: String?)

data class Reaction(val emoji: String, val count: Int, val userIds: List<Long>)

data class Message(
    val id: Long, val conversationId: Long, val userId: Long, val body: String,
    val createdAt: String, val parentId: Long?, val deleted: Boolean,
    val kind: String = "message", // or a line the server wrote: "huddle_started", "huddle_ended"
    val edited: Boolean = false,
    val files: List<FileRef> = listOf(),
    val reactions: List<Reaction> = listOf(),
    val replyCount: Int = 0,
    val alsoInChannel: Boolean = false,
    val replyUserIds: List<Long> = listOf(),
    val preview: Preview? = null,
    val kept: Boolean = false, // marked to stay past the 30-day removal
) {
    val system get() = kind != "message"
}

/** How many messages one request loads; a full page means there may be earlier ones. */
const val PAGE = 100

class ApiError(message: String, val code: Int) : Exception(message)

/** The one server the app talks to; it is not a setting, so the password and token only ever go to it over https. */
const val SERVER = "https://connect-api.techomato.com"

private fun JSONObject.long(key: String): Long? = if (isNull(key)) null else getLong(key)

private fun JSONObject.text(key: String) = if (isNull(key)) "" else optString(key)

fun parseUser(o: JSONObject) = User(o.getLong("id"), o.getString("displayName"), o.text("title"), o.text("statusText"), o.text("statusEmoji"), !o.isNull("awayManual") && o.optBoolean("awayManual"), o.text("pausedUntil"), o.text("lastSeenAt"))

fun parseConversation(o: JSONObject) = Conversation(
    o.getLong("id"), o.getString("kind"), if (o.isNull("name")) null else o.getString("name"),
    o.getJSONArray("memberIds").let { a -> List(a.length()) { a.getLong(it) } }, o.optInt("unread"),
    o.optBoolean("muted"), o.optString("notify", "mentions"), o.optLong("lastReadId", 0),
    if (o.isNull("topic")) "" else o.optString("topic"), o.optBoolean("isPrivate"), !o.isNull("archivedAt") && o.has("archivedAt"), o.optBoolean("starred"),
    o.optInt("memberCount", o.getJSONArray("memberIds").length()), o.long("sectionId"),
)

fun parseMessage(o: JSONObject) = Message(
    o.getLong("id"), o.getLong("conversationId"), o.getLong("userId"), o.getString("body"),
    o.getString("createdAt"), o.long("parentId"), !o.isNull("deletedAt"), o.optString("kind", "message"),
    !o.isNull("editedAt"),
    o.optJSONArray("files")?.let { a -> List(a.length()) { a.getJSONObject(it).let { f -> FileRef(f.getLong("id"), f.getString("name"), f.getLong("size"), f.optString("mime")) } } }.orEmpty(),
    o.optJSONArray("reactions")?.let { a -> List(a.length()) { a.getJSONObject(it).let { r ->
        Reaction(r.getString("emoji"), r.getInt("count"), r.optJSONArray("userIds")?.let { u -> List(u.length()) { i -> u.getLong(i) } }.orEmpty())
    } } }.orEmpty(),
    o.optInt("replyCount"), o.optBoolean("alsoInChannel"),
    o.optJSONArray("replyUserIds")?.let { u -> List(u.length()) { i -> u.getLong(i) } }.orEmpty(),
    o.optJSONObject("preview")?.let { p -> Preview(p.getLong("id"), p.getString("url"), p.optString("title").ifEmpty { null }, p.optString("description").ifEmpty { null }, p.optString("site").ifEmpty { null }) },
    kept = o.optBoolean("kept"),
)

/** What the live connection can tell us. */
sealed interface Live {
    data class Created(val message: Message) : Live
    data class Changed(val message: Message) : Live // edited, deleted, or a thread's reply count moved
    data class Reacted(val messageId: Long, val emoji: String, val userId: Long, val added: Boolean) : Live
    data class Pinned(val conversationId: Long, val messageId: Long, val added: Boolean) : Live
    data class Typing(val conversationId: Long, val userId: Long) : Live
    data object Refresh : Live // a conversation, a person or its members changed: reload the lists
    data object Sections : Live
    data object Scheduled : Live
    data object Groups : Live
    data class ReminderWent(val message: Message) : Live
    data class HuddleUpdated(val conversationId: Long, val userIds: List<Long>) : Live
    data class Presence(val userId: Long, val status: String, val lastSeenAt: String = "") : Live
    data class HuddleRing(val conversationId: Long, val fromUserId: Long) : Live
    data class HuddleDeclined(val conversationId: Long, val userId: Long) : Live
    data class Bookmarks(val conversationId: Long) : Live
    data class Mention(val message: Message) : Live // I was @mentioned
    data class ThreadReply(val message: Message) : Live // a reply in a thread I follow
}

fun parseLive(text: String): Live? = runCatching {
    val o = JSONObject(text)
    when (val type = o.getString("type")) {
        "message.created" -> Live.Created(parseMessage(o.getJSONObject("message")))
        "message.updated", "message.deleted", "thread.updated" -> Live.Changed(parseMessage(o.getJSONObject("message")))
        "reaction.added", "reaction.removed" -> Live.Reacted(o.getLong("messageId"), o.getString("emoji"), o.getLong("userId"), type == "reaction.added")
        "pin.added", "pin.removed" -> Live.Pinned(o.getLong("conversationId"), o.getLong("messageId"), type == "pin.added")
        "conversation.created", "conversation.updated", "member.joined", "member.left", "prefs", "user.updated" -> Live.Refresh
        "huddle.updated" -> Live.HuddleUpdated(o.getLong("conversationId"), o.getJSONArray("userIds").let { a -> List(a.length()) { a.getLong(it) } })
        "presence" -> Live.Presence(o.getLong("userId"), o.getString("status"), o.optString("lastSeenAt"))
        "huddle.ring" -> Live.HuddleRing(o.getLong("conversationId"), o.getLong("fromUserId"))
        "huddle.declined" -> Live.HuddleDeclined(o.getLong("conversationId"), o.getLong("userId"))
        "sections.changed" -> Live.Sections
        "scheduled.changed" -> Live.Scheduled
        "group.updated", "group.deleted" -> Live.Groups
        "reminder" -> Live.ReminderWent(parseMessage(o.getJSONObject("reminder").getJSONObject("message")))
        "mention" -> Live.Mention(parseMessage(o.getJSONObject("message")))
        "thread.reply" -> Live.ThreadReply(parseMessage(o.getJSONObject("message")))
        "bookmarks.changed" -> Live.Bookmarks(o.getLong("conversationId"))
        "typing" -> Live.Typing(o.getLong("conversationId"), o.getLong("userId"))
        else -> null
    }
}.getOrNull()

/** One person adding or removing one emoji on a message's reaction list. */
fun withReaction(list: List<Reaction>, emoji: String, user: Long, added: Boolean): List<Reaction> {
    val have = list.firstOrNull { it.emoji == emoji }
    val ids = (have?.userIds.orEmpty()).let { if (added) (it + user).distinct() else it - user }
    return when {
        ids.isEmpty() -> list.filter { it.emoji != emoji }
        have == null -> list + Reaction(emoji, ids.size, ids)
        else -> list.map { if (it.emoji == emoji) Reaction(emoji, ids.size, ids) else it }
    }
}

/** The API as an app sees it: `X-Client: app` on everything and the session token as a bearer. */
class Api(val base: String, private val token: String? = null, private val http: OkHttpClient = OkHttpClient.Builder().pingInterval(30, TimeUnit.SECONDS).build()) {
    private fun request(path: String) = Request.Builder().url(base + path).header("X-Client", "app")
        .apply { token?.let { header("Authorization", "Bearer $it") } }

    /** [seconds] limits the whole call; 0 leaves only the per-step limits. */
    private fun call(builder: Request.Builder, seconds: Long = 0): String =
        http.newCall(builder.build()).apply { timeout().timeout(seconds, TimeUnit.SECONDS) }.execute().use { res ->
            val text = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw ApiError(runCatching { JSONObject(text).getString("error") }.getOrDefault("Server answered ${res.code}"), res.code)
            }
            text
        }

    private fun json(value: JSONObject) = value.toString().toRequestBody("application/json".toMediaType())

    /** Returns the signed-in person and the session token to keep. */
    fun login(email: String, password: String): Pair<User, String> {
        val body = JSONObject().put("email", email.trim()).put("password", password)
        val res = JSONObject(call(request("/auth/login").post(json(body))))
        return parseUser(res.getJSONObject("user")) to res.getString("token")
    }

    fun logout() { call(request("/auth/logout").post(json(JSONObject()))) }

    fun registerDevice(token: String) { call(request("/devices").put(json(JSONObject().put("token", token)))) }

    /** The title and text for a push, which carries ids only. */
    fun note(data: Map<String, String>): Pair<String, String> {
        val query = listOf("type", "conversationId", "messageId", "fromUserId").mapNotNull { k -> data[k]?.let { "$k=$it" } }.joinToString("&")
        // a push gets about 20 s in all: give up early enough to still show the plain notification
        return JSONObject(call(request("/push/note?$query"), seconds = 8)).let { it.getString("title") to it.getString("text") }
    }

    fun me(): User = parseUser(JSONObject(call(request("/me"))))

    fun conversations(): List<Conversation> =
        JSONArray(call(request("/conversations"))).let { a -> List(a.length()) { parseConversation(a.getJSONObject(it)) } }

    fun users(): List<User> =
        JSONArray(call(request("/users"))).let { a -> List(a.length()) { parseUser(a.getJSONObject(it)) } }

    /** One page (newest first when [before] is null, else the page just before that message id), oldest message first. */
    fun messages(conversationId: Long, before: Long? = null): List<Message> =
        JSONArray(call(request("/conversations/$conversationId/messages?limit=$PAGE" + (before?.let { "&before=$it" } ?: ""))))
            .let { a -> List(a.length()) { parseMessage(a.getJSONObject(it)) } }

    fun markRead(conversationId: Long, lastReadId: Long) {
        call(request("/conversations/$conversationId/read").post(json(JSONObject().put("lastReadId", lastReadId))))
    }

    /** [parentId] makes it a reply in that message's thread. */
    fun send(conversationId: Long, text: String, parentId: Long? = null, fileIds: List<Long> = listOf(), alsoInChannel: Boolean = false): Message {
        val body = JSONObject().put("body", text).put("clientId", UUID.randomUUID().toString())
        parentId?.let { body.put("parentId", it) }
        if (alsoInChannel) body.put("alsoInChannel", true)
        if (fileIds.isNotEmpty()) body.put("fileIds", JSONArray(fileIds))
        return parseMessage(JSONObject(call(request("/conversations/$conversationId/messages").post(json(body)))))
    }

    /** Uploads one file; the returned id goes into [send]'s fileIds. [open] gives a fresh stream each time it is called. */
    fun upload(conversationId: Long, name: String, mime: String, size: Long, open: () -> java.io.InputStream): FileRef {
        val part = object : okhttp3.RequestBody() {
            override fun contentType() = mime.toMediaType()
            override fun contentLength() = size
            override fun writeTo(sink: okio.BufferedSink) { open().use { sink.writeAll(it.source()) } }
        }
        val form = okhttp3.MultipartBody.Builder().setType(okhttp3.MultipartBody.FORM).addFormDataPart("file", name, part).build()
        val res = JSONObject(call(request("/conversations/$conversationId/files").post(form)))
        return res.getJSONObject("file").let { FileRef(it.getLong("id"), it.getString("name"), it.getLong("size"), it.optString("mime")) }
    }

    fun download(id: Long): ByteArray = http.newCall(request("/files/$id").build()).execute().use { res ->
        if (!res.isSuccessful) throw ApiError("Server answered ${res.code}", res.code)
        res.body!!.bytes()
    }

    /** The URL and sign-in header for a file, for the system downloader. */
    fun fileUrl(id: Long) = "$base/files/$id"
    fun headers(): Map<String, String> = buildMap { put("X-Client", "app"); token?.let { put("Authorization", "Bearer $it") } }

    private fun list(path: String): List<Message> =
        JSONArray(call(request(path))).let { a -> List(a.length()) { parseMessage(a.getJSONObject(it)) } }

    fun replies(messageId: Long) = list("/messages/$messageId/replies")
    fun pins(conversationId: Long) = list("/conversations/$conversationId/pins")
    fun saved() = list("/saved")

    /** The answer to a POST that creates or returns something (a DM, a channel, a bookmark …). */
    fun post(path: String, body: JSONObject? = null): JSONObject = JSONObject(call(request(path).post(json(body ?: JSONObject()))))

    fun dm(userIds: List<Long>) = parseConversation(post("/dms", JSONObject().put("userIds", JSONArray(userIds))))
    fun createChannel(name: String, topic: String, isPrivate: Boolean) = parseConversation(
        post("/channels", JSONObject().put("name", name).put("isPrivate", isPrivate).apply { if (topic.isNotBlank()) put("topic", topic) }))
    fun join(id: Long) = parseConversation(post("/channels/$id/join"))
    fun channels(): List<Conversation> =
        JSONArray(call(request("/channels"))).let { a -> List(a.length()) { parseConversation(a.getJSONObject(it)) } }
    fun search(q: String) = JSONObject(call(request("/search?q=" + URLEncoder.encode(q, "UTF-8").replace("+", "%20")))).getJSONArray("messages")
        .let { a -> List(a.length()) { parseMessage(a.getJSONObject(it)) } }
    fun bookmarks(id: Long): List<Bookmark> = JSONArray(call(request("/conversations/$id/bookmarks")))
        .let { a -> List(a.length()) { a.getJSONObject(it).let { b -> Bookmark(b.getLong("id"), b.getString("title"), b.getString("url")) } } }

    private fun <T> array(path: String, parse: (JSONObject) -> T): List<T> =
        JSONArray(call(request(path))).let { a -> List(a.length()) { parse(a.getJSONObject(it)) } }

    fun sections() = array("/sections") { Section(it.getLong("id"), it.getString("name")) }
    fun groups() = array("/groups") { g ->
        Group(g.getLong("id"), g.getString("handle"), g.getString("name"), g.getJSONArray("memberIds").let { a -> List(a.length()) { a.getLong(it) } })
    }
    fun reminders() = array("/reminders") { Reminder(it.getLong("id"), it.getString("remindAt"), !it.isNull("doneAt"), parseMessage(it.getJSONObject("message"))) }
    fun scheduled() = array("/scheduled") { Scheduled(it.getLong("id"), it.getLong("conversationId"), it.getString("body"), it.getString("sendAt"), if (it.isNull("error")) null else it.getString("error")) }
    fun threads() = array("/threads") { FollowedThread(parseMessage(it.getJSONObject("message")), it.getInt("unread")) }
    fun mentions() = list("/mentions")
    fun convFiles(id: Long) = array("/conversations/$id/files") { ConvFile(FileRef(it.getLong("id"), it.getString("name"), it.getLong("size"), it.optString("mime")), it.getLong("uploaderId"), it.optString("createdAt")) }

    /** Starts or joins the huddle in a conversation: the LiveKit address and my token for it. */
    fun huddleJoin(conversationId: Long): Pair<String, String> =
        post("/conversations/$conversationId/huddle/join").let { it.getString("url") to it.getString("token") }

    /** Huddles going on in my conversations: conversation id to the people in it. */
    fun huddles(): Map<Long, List<Long>> = array("/huddles") { h ->
        h.getLong("conversationId") to h.getJSONArray("userIds").let { a -> List(a.length()) { a.getLong(it) } }
    }.toMap()

    /** Sets my profile picture from PNG bytes (the server wants a small square one). */
    fun setAvatar(png: ByteArray) {
        val body = okhttp3.MultipartBody.Builder().setType(okhttp3.MultipartBody.FORM)
            .addFormDataPart("file", "me.png", png.toRequestBody("image/png".toMediaType())).build()
        call(request("/me/avatar").put(body))
    }

    /** POST, PUT, PATCH or DELETE for the many small actions (react, pin, save, edit, delete …). */
    fun act(method: String, path: String, body: JSONObject? = null) {
        val builder = request(path)
        when (method) {
            "POST" -> builder.post(json(body ?: JSONObject()))
            "PUT" -> builder.put(json(body ?: JSONObject()))
            "PATCH" -> builder.patch(json(body ?: JSONObject()))
            "DELETE" -> builder.delete()
            else -> error("$method is not supported here")
        }
        call(builder)
    }

    /** Live events; the caller reconnects when [onClosed] fires. Code 4401 means the session ended. */
    fun listen(onEvent: (Live) -> Unit, onClosed: (code: Int) -> Unit, onOpen: () -> Unit = {}): WebSocket =
        http.newWebSocket(request("/ws").build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: okhttp3.Response) = onOpen()
            override fun onMessage(webSocket: WebSocket, text: String) { parseLive(text)?.let(onEvent) }
            // the server closed it (signed out, or asked to reconnect): answer, so onClosed follows at once instead of after its timeout
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(code, reason) }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = onClosed(code)
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: okhttp3.Response?) = onClosed(1006)
        })
}
