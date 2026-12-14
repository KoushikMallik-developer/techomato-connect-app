package com.techomato.connect

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.enableEdgeToEdge
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.Surface
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.layout.height
import kotlinx.coroutines.delay
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.ExperimentalComposeUiApi
import java.time.LocalDate
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.core.view.WindowCompat
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.ZonedDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class MainActivity : ComponentActivity() {
    private val model by viewModels<ConnectModel>()

    override fun onStart() { super.onStart(); model.foreground = true }
    override fun onStop() { super.onStop(); model.foreground = false }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // Android 13+ asks before the first notification; a refusal just means no huddle pings.
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            registerForActivityResult(ActivityResultContracts.RequestPermission()) {}.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        setContent {
            val dark = when (model.theme) { "light" -> false; "dark" -> true; else -> isSystemInDarkTheme() }
            val pal = if (dark) DarkPal else LightPal
            CompositionLocalProvider(LocalPal provides pal) { MaterialTheme(colorScheme = scheme(pal, dark)) {
                val startHuddle = rememberStartHuddle(model)
                val wide = LocalConfiguration.current.screenWidthDp >= 600 // tablet or landscape: list and chat side by side
                val listOnly = model.me != null && !wide && model.open == null && model.thread == null // the purple channel list fills the screen
                SideEffect { // light status-bar icons over the purple list, dark ones over white
                    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = !dark && !listOnly
                }
                Column(Modifier.fillMaxSize().background(if (listOnly) pal.side else MaterialTheme.colorScheme.background).safeDrawingPadding().imePadding()) {
                    if (model.me != null) { HuddleStrip(model); RingDialog(model, startHuddle) }
                    when {
                        model.restoring -> Restoring()
                        model.me == null -> SignIn(model)
                        wide -> Row(Modifier.fillMaxSize()) {
                            Column(Modifier.width(320.dp).fillMaxHeight()) { Conversations(model) }
                            Column(Modifier.weight(1f).fillMaxHeight()) {
                                if (model.open == null) Text("Pick a conversation on the left.", Modifier.padding(16.dp)) else Chat(model, wide = true)
                            }
                            if (model.thread != null) Column(Modifier.width(360.dp).fillMaxHeight()) { Thread(model) }
                        }
                        model.thread != null -> Thread(model)
                        model.open == null -> Conversations(model)
                        else -> Chat(model, wide = false)
                    }
                }
            } }
        }
    }
}

internal fun title(c: Conversation, model: ConnectModel): String =
    if (c.kind == "channel" && c.name != null) "# ${c.name}"
    else c.memberIds.filter { it != model.me?.id }.mapNotNull { model.people[it] }.joinToString(", ").ifEmpty { "Just you" }

@Composable
private fun Restoring() {
    Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        CircularProgressIndicator(Modifier.size(32.dp))
        Text("Signing you back in…", Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodyMedium)
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun SignIn(model: ConnectModel) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var show by rememberSaveable { mutableStateOf(false) }
    val ready = !model.busy && email.isNotBlank() && password.isNotEmpty()
    val submit = { if (ready) model.signIn(email, password) }
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        Text("Techomato Connect", style = MaterialTheme.typography.headlineMedium, color = LocalPal.current.brand)
        OutlinedTextField(model.server, { model.server = it }, Modifier.fillMaxWidth().padding(top = 24.dp),
            label = { Text("Server") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next))
        OutlinedTextField(email, { email = it }, Modifier.fillMaxWidth().padding(top = 8.dp).semantics { contentType = ContentType.EmailAddress },
            label = { Text("Email") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next))
        OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth().padding(top = 8.dp).semantics { contentType = ContentType.Password },
            label = { Text("Password") }, singleLine = true,
            visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
            trailingIcon = { TextButton({ show = !show }) { Text(if (show) "Hide" else "Show") } },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }))
        if (model.error.isNotEmpty()) Text(model.error, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp))
        Button({ submit() }, Modifier.fillMaxWidth().padding(top = 16.dp), enabled = ready) {
            Text(if (model.busy) "Signing in…" else "Sign in")
        }
    }
}

@Composable
private fun Conversations(model: ConnectModel) {
    var confirm by remember { mutableStateOf(false) }
    var dialog by remember { mutableStateOf("") } // "dm", "channel", "browse" or "search"
    when (dialog) {
        "dm" -> PeopleDialog(model, "New message", setOf(), 8, "Start", { model.startDm(it) }, { dialog = "" })
        "channel" -> NewChannelDialog(model) { dialog = "" }
        "browse" -> BrowseDialog(model) { dialog = "" }
        "search" -> SearchDialog(model) { dialog = "" }
        "lists" -> ListsDialog(model) { dialog = "" }
        "profile" -> ProfileDialog(model) { dialog = "" }
        "prefs" -> PreferencesDialog(model) { dialog = "" }
        "groups" -> GroupsDialog(model) { dialog = "" }
        "sections" -> SectionsDialog(model) { dialog = "" }
    }
    var more by remember { mutableStateOf(false) }
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text("Sign out?") },
        text = { Text("You will need your password to sign back in.") },
        confirmButton = { TextButton({ confirm = false; model.signOut() }) { Text("Sign out") } },
        dismissButton = { TextButton({ confirm = false }) { Text("Cancel") } },
    )
    val pal = LocalPal.current
    val onSide = Color.White
    val dim = Color.White.copy(alpha = 0.7f)
    val white = ButtonDefaults.textButtonColors(contentColor = onSide)
    Column(Modifier.fillMaxSize().background(pal.side)) {
        Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Connect", style = MaterialTheme.typography.titleLarge, color = onSide, fontWeight = FontWeight.Black)
                Text(model.me?.displayName.orEmpty(), style = MaterialTheme.typography.bodySmall, color = dim)
            }
            TextButton({ confirm = true }, colors = white) { Text("Sign out") }
        }
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp)) {
            TextButton({ dialog = "dm" }, colors = white) { Text("New message") }
            TextButton({ dialog = "channel" }, colors = white) { Text("New channel") }
            TextButton({ dialog = "browse" }, colors = white) { Text("Browse") }
            TextButton({ dialog = "search" }, colors = white) { Text("Search") }
            Box {
                TextButton({ more = true }, colors = white) { Text("More") }
                DropdownMenu(more, { more = false }) {
                    for ((label, d) in listOf("Saved items and activity" to "lists", "Your profile" to "profile", "Preferences" to "prefs", "User groups" to "groups", "Sidebar sections" to "sections"))
                        DropdownMenuItem({ Text(label) }, { more = false; dialog = d })
                }
            }
        }
        val warn = Color(0xFFFFC1D3) // the error red is too dark to read on purple
        if (!model.online) Text("Reconnecting… new messages may be late", Modifier.padding(horizontal = 16.dp), color = warn, style = MaterialTheme.typography.labelMedium)
        if (model.error.isNotEmpty()) Text(model.error, Modifier.padding(horizontal = 16.dp), color = warn)
        if (model.conversations.isEmpty()) Text("No conversations yet.", Modifier.padding(16.dp), style = MaterialTheme.typography.bodyMedium, color = dim)
        LazyColumn(Modifier.fillMaxSize()) {
            for ((heading, rows) in sidebarBlocks(model.conversations, model.sections)) {
                if (rows.isEmpty()) continue
                item(key = "h-$heading") {
                    Text(heading, Modifier.padding(start = 16.dp, top = 12.dp, bottom = 4.dp), style = MaterialTheme.typography.labelLarge, color = dim)
                }
                items(rows, key = { it.id }) { c ->
                    val selected = model.open == c.id
                    Row(Modifier.fillMaxWidth().background(if (selected) pal.sideActive else Color.Transparent).clickable { model.open(c.id) }.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        // a muted conversation stays quiet: not bold, dim count
                        Text((if (c.starred) "★ " else "") + title(c, model), Modifier.weight(1f), fontWeight = if (c.unread > 0 && !c.muted) FontWeight.Bold else FontWeight.Normal,
                            color = if (selected) pal.sideActiveText else if (c.muted) Color.White.copy(alpha = 0.55f) else onSide)
                        if (c.unread > 0) Text(" ${c.unread} ", color = Color.White, style = MaterialTheme.typography.labelSmall,
                            modifier = Modifier.semantics { contentDescription = "${c.unread} unread" }.background(if (c.muted) Color.Gray else pal.badge, RoundedCornerShape(10.dp)).padding(horizontal = 6.dp, vertical = 2.dp))
                    }
                }
            }
        }
    }
}

private val tiles = listOf(0xFF367C9A, 0xFF2E8B57, 0xFFB05D1C, 0xFF8A4FA8, 0xFFC0394F, 0xFF4B5BA8).map { Color(it) }

/** The capital letter and one of six colour slots for a name's avatar; the same name always gives the same pair. */
internal fun avatarOf(name: String): Pair<Char, Int> =
    (name.firstOrNull { it.isLetterOrDigit() }?.uppercaseChar() ?: '?') to name.sumOf { it.code } % 6

/** "840 B", "12 KB", "3.4 MB". */
internal fun sizeLabel(bytes: Long): String = when {
    bytes < 1024 -> "$bytes B"
    bytes < 1024 * 1024 -> "${(bytes + 512) / 1024} KB"
    else -> "%.1f MB".format(java.util.Locale.ROOT, bytes / (1024.0 * 1024.0))
}

@Composable
private fun Avatar(name: String) {
    val (initial, slot) = avatarOf(name)
    androidx.compose.foundation.layout.Box(Modifier.size(20.dp).background(tiles[slot], RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
        Text(initial.toString(), color = Color.White, style = MaterialTheme.typography.labelSmall)
    }
}

private val clock = DateTimeFormatter.ofPattern("HH:mm")

internal fun dayLabel(day: LocalDate, today: LocalDate): String = when (day) {
    today -> "Today"
    today.minusDays(1) -> "Yesterday"
    else -> day.format(DateTimeFormatter.ofPattern(if (day.year == today.year) "EEEE, d MMMM" else "EEEE, d MMMM yyyy"))
}

/** A message continues the previous block when it is from the same person, the same day, and under five minutes later. */
internal fun continues(prev: Message?, prevAt: ZonedDateTime?, m: Message, at: ZonedDateTime?): Boolean =
    prev != null && !prev.system && prev.userId == m.userId && prevAt != null && at != null &&
        prevAt.toLocalDate() == at.toLocalDate() && java.time.Duration.between(prevAt, at).abs().toMinutes() < 5

private val quick = listOf("👍", "❤️", "😂", "🎉", "👀", "✅")

private fun at(m: Message): ZonedDateTime? = runCatching { Instant.parse(m.createdAt).atZone(ZoneId.systemDefault()) }.getOrNull()

/** One message: the sender line (when [header]), text, files, reactions, reply count, and a long-press menu. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageRow(model: ConnectModel, m: Message, header: Boolean, inThread: Boolean) {
    var menu by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf(false) }
    var more by remember { mutableStateOf(false) }
    var reminding by remember { mutableStateOf(false) }
    if (reminding) WhenDialog("Remind me about this", { model.remind(m, it) }, { reminding = false })
    if (more) EmojiPicker({ more = false; model.react(m, it) }, { more = false })
    val mine = m.userId == model.me?.id
    val clipboard = LocalClipboardManager.current
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val pinned = model.pinned[m.conversationId]?.contains(m.id) == true
    val saved = m.id in model.saved
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text("Delete message?") },
        text = { Text("This cannot be undone.") },
        confirmButton = { TextButton({ confirm = false; model.delete(m) }) { Text("Delete") } },
        dismissButton = { TextButton({ confirm = false }) { Text("Cancel") } },
    )
    Box {
        Column(Modifier.fillMaxWidth().combinedClickable(onClick = {}, onLongClick = { menu = true })) {
            if (header) Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                val who = model.people[m.userId] ?: "Someone"
                Avatar(who)
                Text("  $who", fontWeight = FontWeight.Bold)
                at(m)?.let { Text("  " + clock.format(it), style = MaterialTheme.typography.bodySmall) }
            }
            if (m.body.isNotEmpty()) MessageText(m.body, model.people, LocalPal.current)
            for (f in m.files) {
                val bitmap = model.images[f.id]
                if (f.mime.startsWith("image/")) {
                    LaunchedEffect(f.id) { model.loadImage(f) }
                    if (bitmap != null) Image(bitmap, f.name, Modifier.padding(top = 4.dp).widthIn(max = 280.dp).heightIn(max = 280.dp).clickable { model.download(f) })
                    else Text("Loading picture…", style = MaterialTheme.typography.bodySmall, color = muted)
                } else TextButton({ model.download(f) }) { Text("${f.name} (${sizeLabel(f.size)})") }
            }
            if (m.edited) Text("(edited)", style = MaterialTheme.typography.bodySmall, color = muted)
            if (pinned) Text("(pinned)", style = MaterialTheme.typography.bodySmall, color = muted)
            if (m.reactions.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()).padding(top = 2.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (r in m.reactions) {
                    val on = model.me?.id in r.userIds
                    Text("${r.emoji} ${r.count}", Modifier.heightIn(min = 32.dp)
                        .background(if (on) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(16.dp))
                        .clickable { model.react(m, r.emoji) }.padding(horizontal = 10.dp, vertical = 6.dp), style = MaterialTheme.typography.labelLarge)
                }
            }
            if (!inThread && m.replyCount > 0) TextButton({ model.openThread(m) }) {
                Text("${m.replyCount} ${if (m.replyCount == 1) "reply" else "replies"}")
            }
        }
        DropdownMenu(menu, { menu = false }) {
            Row(Modifier.horizontalScroll(rememberScrollState())) {
                for (e in quick) TextButton({ menu = false; model.react(m, e) }) { Text(e) }
            }
            DropdownMenuItem({ Text("More reactions…") }, { menu = false; more = true })
            if (!inThread) DropdownMenuItem({ Text("Reply in thread") }, { menu = false; model.openThread(m) })
            DropdownMenuItem({ Text("Copy text") }, { menu = false; clipboard.setText(AnnotatedString(m.body)) })
            if (!inThread) DropdownMenuItem({ Text(if (pinned) "Unpin from conversation" else "Pin to conversation") }, { menu = false; model.pin(m, !pinned) })
            DropdownMenuItem({ Text(if (saved) "Remove from saved" else "Save for later") }, { menu = false; model.save(m, !saved) })
            DropdownMenuItem({ Text("Remind me about this") }, { menu = false; reminding = true })
            if (mine) {
                DropdownMenuItem({ Text("Edit message") }, { menu = false; model.editing = m })
                DropdownMenuItem({ Text("Delete message") }, { menu = false; confirm = true })
            }
        }
    }
}

@Composable
private fun ColumnScope.Chat(model: ConnectModel, wide: Boolean) {
    BackHandler(enabled = !wide) { model.open(null) }
    val id = model.open!!
    val list = model.messages[id].orEmpty().filter { !it.deleted }
    val state = rememberLazyListState()
    var draft by rememberSaveable(id) { mutableStateOf("") }
    // follow new messages only when already at the bottom or when it is my own
    LaunchedEffect(list.size) {
        val last = state.layoutInfo.visibleItemsInfo.lastOrNull()?.index
        if (list.isNotEmpty() && (last == null || last >= list.lastIndex - 1 || list.last().userId == model.me?.id)) state.scrollToItem(list.lastIndex)
    }
    val conv = model.conversations.firstOrNull { it.id == id }
    var details by remember(id) { mutableStateOf(false) }
    if (details && conv != null) DetailsDialog(model, conv) { details = false }
    Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
        if (!wide) TextButton({ model.open(null) }) { Text("‹ Back") }
        Text(conv?.let { title(it, model) }.orEmpty(), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        val active = model.huddles[id].orEmpty().size
        val startHuddle = rememberStartHuddle(model)
        if (model.call == null) TextButton({ startHuddle(id) }) { Text(if (active > 0) "Join huddle ($active)" else "Start huddle") }
        TextButton({ details = true }) { Text("Details") }
    }
    if (conv != null && conv.topic.isNotEmpty()) Text(conv.topic, Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall)
    val today = LocalDate.now(ZoneId.systemDefault())
    if (!model.online) Text("Reconnecting… new messages may be late", Modifier.padding(horizontal = 16.dp), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.labelMedium)
    if (model.messages[id] == null && model.error.isEmpty()) Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(28.dp))
    } else LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = state, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp)) {
        if (model.hasOlder[id] == true) item(key = "older") {
            TextButton({ model.loadOlder() }, Modifier.fillMaxWidth()) { Text("Load earlier messages") }
        }
        itemsIndexed(list, key = { _, m -> m.id }) { i, m ->
            val when_ = at(m)
            val prev = list.getOrNull(i - 1)
            val prevAt = prev?.let { at(it) }
            Column(Modifier.padding(vertical = 2.dp)) {
                if (when_ != null && prevAt?.toLocalDate() != when_.toLocalDate()) {
                    Text(dayLabel(when_.toLocalDate(), today), Modifier.fillMaxWidth().padding(vertical = 8.dp),
                        style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center)
                }
                val after = model.dividerAfter
                if (after != null && m.id > after && (prev == null || prev.id <= after) && m.userId != model.me?.id) {
                    Text("New messages", Modifier.fillMaxWidth().padding(vertical = 6.dp), color = LocalPal.current.errorText,
                        style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center)
                }
                if (m.system) Text(m.body, Modifier.padding(vertical = 4.dp), style = MaterialTheme.typography.bodySmall)
                else MessageRow(model, m, header = !continues(prev, prevAt, m, when_), inThread = false)
            }
        }
    }
    if (model.error.isNotEmpty()) Text(model.error, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp))
    val editing = model.editing
    if (editing != null) {
        var text by remember(editing.id) { mutableStateOf(editing.body) }
        Text("Editing message", Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.labelLarge)
        Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(text, { text = it }, Modifier.weight(1f), maxLines = 4)
            Column {
                TextButton({ model.saveEdit(editing, text.trim()) }, enabled = text.isNotBlank()) { Text("Save") }
                TextButton({ model.editing = null }) { Text("Cancel") }
            }
        }
    } else if (conv?.archived == true) {
        Text("This channel is archived. It is read-only.", Modifier.padding(16.dp), style = MaterialTheme.typography.bodyMedium)
    } else {
        val files = model.attach[id].orEmpty()
        var showEmoji by remember { mutableStateOf(false) }
        var scheduling by remember { mutableStateOf(false) }
        if (scheduling) WhenDialog("Send this later", { at -> model.schedule(id, draft.trim(), at); draft = "" }, { scheduling = false })
        val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri -> if (uri != null) model.attach(id, uri) }
        var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
        LaunchedEffect(Unit) { while (true) { delay(1000); now = System.currentTimeMillis() } }
        val typers = model.whoIsTyping(id, now)
        if (showEmoji) EmojiPicker({ draft += it; showEmoji = false }, { showEmoji = false })
        if (typers.isNotEmpty()) Text(typingLine(typers), Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall)
        if (model.notice.isNotEmpty()) Text(model.notice, Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall)
        for (f in files) Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("${f.name} (${sizeLabel(f.size)})", Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
            TextButton({ model.unattach(id, f) }) { Text("Remove") }
        }
        if (id in model.uploading) Text("Uploading…", Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall)
        Column(Modifier.fillMaxWidth().padding(8.dp)) {
            OutlinedTextField(draft, { draft = it; if (it.isNotEmpty()) model.typingNotice(id) }, Modifier.fillMaxWidth(), placeholder = { Text("Message") }, maxLines = 4)
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton({ picker.launch("*/*") }) { Text("Attach") }
                TextButton({ showEmoji = true }) { Text("Emoji") }
                TextButton({ scheduling = true }, enabled = draft.isNotBlank() && files.isEmpty()) { Text("Send later") }
                Spacer(Modifier.weight(1f))
                TextButton({
                    val text = draft.trim()
                    draft = ""
                    model.send(text) { if (draft.isEmpty()) draft = text }
                }, enabled = (draft.isNotBlank() || files.isNotEmpty()) && id !in model.uploading) { Text("Send") }
            }
        }
    }
}

internal class EmojiRow(val group: Int, val ch: String, val name: String, val tags: String)

/** The picker's data: one tab-separated line per emoji, "group, character, name, tags" (the same emojibase set the web app uses). */
internal fun parseEmoji(lines: List<String>): List<EmojiRow> = lines.mapNotNull { l ->
    val f = l.split('\t')
    if (f.size >= 3) f[0].toIntOrNull()?.let { EmojiRow(it, f[1], f[2], f.getOrElse(3) { "" }) } else null
}

internal fun typingLine(names: List<String>): String = when (names.size) {
    0 -> ""
    1 -> "${names[0]} is typing…"
    2 -> "${names[0]} and ${names[1]} are typing…"
    else -> "Several people are typing…"
}

private val emojiGroups = listOf(0 to "😀", 1 to "👋", 3 to "🐻", 4 to "🍔", 5 to "🚗", 6 to "⚽", 7 to "💡", 8 to "❤️", 9 to "🏁")

@Composable
private fun EmojiPicker(onPick: (String) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val all = remember { parseEmoji(context.resources.openRawResource(R.raw.emoji).bufferedReader().readLines()) }
    var query by remember { mutableStateOf("") }
    var group by remember { mutableStateOf(0) }
    val shown = remember(query, group) {
        val q = query.trim().lowercase()
        if (q.isEmpty()) all.filter { it.group == group } else all.filter { it.name.contains(q) || it.tags.contains(q) }.take(300)
    }
    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(16.dp)) {
            Column(Modifier.padding(12.dp)) {
                OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth(), placeholder = { Text("Search emoji") }, singleLine = true)
                Row(Modifier.horizontalScroll(rememberScrollState())) {
                    for ((g, icon) in emojiGroups) TextButton({ group = g; query = "" }) { Text(icon, color = if (g == group && query.isEmpty()) LocalPal.current.link else MaterialTheme.colorScheme.onSurface) }
                }
                LazyVerticalGrid(GridCells.Adaptive(44.dp), Modifier.height(280.dp)) {
                    items(shown) { e -> Text(e.ch, Modifier.clickable { onPick(e.ch) }.padding(8.dp), fontSize = 24.sp) }
                }
            }
        }
    }
}

/** The replies to one message, with a box to answer. */
@Composable
private fun ColumnScope.Thread(model: ConnectModel) {
    BackHandler { model.closeThread() }
    val parent = model.thread ?: return
    var draft by rememberSaveable(parent.id) { mutableStateOf("") }
    val replies = model.replies.filter { !it.deleted }
    Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
        TextButton({ model.closeThread() }) { Text("‹ Back") }
        Text("Thread", style = MaterialTheme.typography.titleMedium)
    }
    LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp)) {
        item(key = "parent") {
            MessageRow(model, parent, header = true, inThread = true)
            Text("${replies.size} ${if (replies.size == 1) "reply" else "replies"}", Modifier.padding(vertical = 8.dp), style = MaterialTheme.typography.labelLarge)
        }
        items(replies, key = { it.id }) { r -> Column(Modifier.padding(vertical = 2.dp)) { MessageRow(model, r, header = true, inThread = true) } }
    }
    if (model.error.isNotEmpty()) Text(model.error, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp))
    Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(draft, { draft = it }, Modifier.weight(1f), placeholder = { Text("Reply") }, maxLines = 4)
        TextButton({
            val text = draft.trim()
            draft = ""
            model.sendReply(text) { if (draft.isEmpty()) draft = text }
        }, enabled = draft.isNotBlank()) { Text("Reply") }
    }
}
