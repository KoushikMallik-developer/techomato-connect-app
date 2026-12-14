package com.techomato.connect

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit

data class User(val id: Long, val displayName: String)
data class Conversation(val id: Long, val kind: String, val name: String?, val memberIds: List<Long>, val unread: Int)
data class Message(
    val id: Long, val conversationId: Long, val userId: Long, val body: String,
    val createdAt: String, val parentId: Long?, val deleted: Boolean,
)

class ApiError(message: String, val code: Int) : Exception(message)

private fun JSONObject.long(key: String): Long? = if (isNull(key)) null else getLong(key)

fun parseUser(o: JSONObject) = User(o.getLong("id"), o.getString("displayName"))

fun parseConversation(o: JSONObject) = Conversation(
    o.getLong("id"), o.getString("kind"), if (o.isNull("name")) null else o.getString("name"),
    o.getJSONArray("memberIds").let { a -> List(a.length()) { a.getLong(it) } }, o.optInt("unread"),
)

fun parseMessage(o: JSONObject) = Message(
    o.getLong("id"), o.getLong("conversationId"), o.getLong("userId"), o.getString("body"),
    o.getString("createdAt"), o.long("parentId"), !o.isNull("deletedAt"),
)

/** A `message.created` event as a message; any other event, or text that is not JSON, gives null. */
fun parseEvent(text: String): Message? = runCatching {
    JSONObject(text).takeIf { it.getString("type") == "message.created" }?.let { parseMessage(it.getJSONObject("message")) }
}.getOrNull()

/** The API as an app sees it: `X-Client: app` on everything and the session token as a bearer. */
class Api(val base: String, private val token: String? = null, private val http: OkHttpClient = OkHttpClient.Builder().pingInterval(30, TimeUnit.SECONDS).build()) {
    private fun request(path: String) = Request.Builder().url(base + path).header("X-Client", "app")
        .apply { token?.let { header("Authorization", "Bearer $it") } }

    private fun call(builder: Request.Builder): String =
        http.newCall(builder.build()).execute().use { res ->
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

    fun me(): User = parseUser(JSONObject(call(request("/me"))))

    fun conversations(): List<Conversation> =
        JSONArray(call(request("/conversations"))).let { a -> List(a.length()) { parseConversation(a.getJSONObject(it)) } }

    fun users(): List<User> =
        JSONArray(call(request("/users"))).let { a -> List(a.length()) { parseUser(a.getJSONObject(it)) } }

    fun messages(conversationId: Long): List<Message> =
        JSONArray(call(request("/conversations/$conversationId/messages?limit=100")))
            .let { a -> List(a.length()) { parseMessage(a.getJSONObject(it)) } }

    fun markRead(conversationId: Long, lastReadId: Long) {
        call(request("/conversations/$conversationId/read").post(json(JSONObject().put("lastReadId", lastReadId))))
    }

    fun send(conversationId: Long, text: String): Message {
        val body = JSONObject().put("body", text).put("clientId", UUID.randomUUID().toString())
        return parseMessage(JSONObject(call(request("/conversations/$conversationId/messages").post(json(body)))))
    }

    /** Live events; the caller reconnects when [onClosed] fires. Code 4401 means the session ended. */
    fun listen(onMessage: (Message) -> Unit, onClosed: (code: Int) -> Unit): WebSocket =
        http.newWebSocket(request("/ws").build(), object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) { parseEvent(text)?.let(onMessage) }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = onClosed(code)
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: okhttp3.Response?) = onClosed(1006)
        })
}
