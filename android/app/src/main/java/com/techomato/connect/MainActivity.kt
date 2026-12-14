package com.techomato.connect

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.enableEdgeToEdge
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val Aubergine = Color(0xFF4A154B)

class MainActivity : ComponentActivity() {
    private val model by viewModels<ConnectModel>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MaterialTheme(colorScheme = lightColorScheme(primary = Aubergine)) {
                Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
                    when {
                        model.me == null -> SignIn(model)
                        model.open == null -> Conversations(model)
                        else -> Chat(model)
                    }
                }
            }
        }
    }
}

private fun title(c: Conversation, model: ConnectModel): String =
    if (c.kind == "channel" && c.name != null) "# ${c.name}"
    else c.memberIds.filter { it != model.me?.id }.mapNotNull { model.people[it] }.joinToString(", ").ifEmpty { "Just you" }

@Composable
private fun SignIn(model: ConnectModel) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        Text("Techomato Connect", style = MaterialTheme.typography.headlineMedium, color = Aubergine)
        OutlinedTextField(model.server, { model.server = it }, Modifier.fillMaxWidth().padding(top = 24.dp),
            label = { Text("Server") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
        OutlinedTextField(email, { email = it }, Modifier.fillMaxWidth().padding(top = 8.dp),
            label = { Text("Email") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
        OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth().padding(top = 8.dp),
            label = { Text("Password") }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
        if (model.error.isNotEmpty()) Text(model.error, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp))
        Button({ model.signIn(email, password) }, Modifier.fillMaxWidth().padding(top = 16.dp),
            enabled = !model.busy && email.isNotBlank() && password.isNotEmpty()) {
            Text(if (model.busy) "Signing in…" else "Sign in")
        }
    }
}

@Composable
private fun Conversations(model: ConnectModel) {
    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Connect", style = MaterialTheme.typography.titleLarge, color = Aubergine)
            Text(model.me?.displayName.orEmpty(), style = MaterialTheme.typography.bodySmall)
        }
        TextButton({ model.signOut() }) { Text("Sign out") }
    }
    LazyColumn(Modifier.fillMaxSize()) {
        items(model.conversations, key = { it.id }) { c ->
            Text(title(c, model), Modifier.fillMaxWidth().clickable { model.open(c.id) }.padding(16.dp),
                fontWeight = if (c.unread > 0) FontWeight.Bold else FontWeight.Normal)
        }
    }
}

private val clock = DateTimeFormatter.ofPattern("HH:mm")

@Composable
private fun ColumnScope.Chat(model: ConnectModel) {
    BackHandler { model.open(null) }
    val id = model.open!!
    val list = model.messages[id].orEmpty().filter { !it.deleted }
    val state = rememberLazyListState()
    var draft by remember { mutableStateOf("") }
    // follow new messages only when already at the bottom or when it is my own
    LaunchedEffect(list.size) {
        val last = state.layoutInfo.visibleItemsInfo.lastOrNull()?.index
        if (list.isNotEmpty() && (last == null || last >= list.lastIndex - 1 || list.last().userId == model.me?.id)) state.scrollToItem(list.lastIndex)
    }
    Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
        TextButton({ model.open(null) }) { Text("‹ Back") }
        Text(model.conversations.firstOrNull { it.id == id }?.let { title(it, model) }.orEmpty(),
            style = MaterialTheme.typography.titleMedium)
    }
    LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = state, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp)) {
        items(list, key = { it.id }) { m ->
            Column(Modifier.padding(vertical = 6.dp)) {
                Row {
                    Text(model.people[m.userId] ?: "Someone", fontWeight = FontWeight.Bold)
                    Text("  " + runCatching { clock.format(Instant.parse(m.createdAt).atZone(ZoneId.systemDefault())) }.getOrDefault(""),
                        style = MaterialTheme.typography.bodySmall)
                }
                Text(m.body)
            }
        }
    }
    if (model.error.isNotEmpty()) Text(model.error, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp))
    Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(draft, { draft = it }, Modifier.weight(1f), placeholder = { Text("Message") }, maxLines = 4)
        TextButton({
            val text = draft.trim()
            draft = ""
            model.send(text) { if (draft.isEmpty()) draft = text }
        }, enabled = draft.isNotBlank()) { Text("Send") }
    }
}
