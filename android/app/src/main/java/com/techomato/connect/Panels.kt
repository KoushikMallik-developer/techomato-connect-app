package com.techomato.connect

import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.material3.LocalTextStyle
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.DayOfWeek
import java.time.LocalTime
import java.time.format.DateTimeFormatter

// Screens for finding and managing conversations: new message, new channel, channel browser,
// search (which also jumps to a conversation by name), and the details of one conversation.

/** What the server accepts as a channel name: lower case letters, digits, "-" and "_". */
internal fun channelName(raw: String): String =
    raw.trim().lowercase().map { if (it == ' ') '-' else it }.filter { it in 'a'..'z' || it in '0'..'9' || it == '-' || it == '_' }.take(80).joinToString("")

/** The first [n] characters of a message, on one line. */
internal fun snippet(s: String, n: Int): String = s.replace('\n', ' ').let { if (it.length <= n) it else it.take(n) + "…" }

/** A dialog: a title, the content (which scrolls), and [actions] pinned below it so they stay in reach with the keyboard open or large text. */
@Composable
private fun Sheet(title: String, onDismiss: () -> Unit, model: ConnectModel? = null, wide: Boolean = false, full: Boolean = false, actions: (@Composable RowScope.() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    if (model != null) LaunchedEffect(Unit) { model.error = "" }
    Dialog(onDismissRequest = onDismiss, properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = !(wide || full))) {
        Surface(if (full) Modifier.fillMaxSize() else if (wide) Modifier.fillMaxWidth(0.94f).widthIn(max = 560.dp) else Modifier, shape = if (full) androidx.compose.ui.graphics.RectangleShape else RoundedCornerShape(8.dp), color = LocalPal.current.surface, border = androidx.compose.foundation.BorderStroke(1.dp, LocalPal.current.border)) {
            Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
                Column(Modifier.weight(1f, fill = false).heightIn(min = if (wide && !full) 420.dp else 0.dp, max = if (full) androidx.compose.ui.unit.Dp.Infinity else 560.dp).verticalScroll(rememberScrollState())) {
                    Text(title, Modifier.padding(bottom = 8.dp).semantics { heading() }, style = MaterialTheme.typography.titleLarge, color = LocalPal.current.text, fontWeight = FontWeight.Black)
                    // a failure belongs here, not on the screen under the dialog
                    if (model != null && model.error.isNotEmpty()) Text(model.error, Modifier.padding(top = 8.dp), color = LocalPal.current.errorText)
                    content()
                }
                if (actions != null) Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically, content = actions)
            }
        }
    }
}

/** Software update: checking, up to date, a newer version to install, downloading, or why it failed. */
@Composable
internal fun UpdateDialog(model: ConnectModel) {
    val pal = LocalPal.current
    val close = { model.showUpdate = false }
    val s = model.update
    val web = LocalUriHandler.current
    Sheet("Software update", close, actions = when (s) {
        is Updates.State.Available -> { { TextButton(close) { Text("Later") }; Button({ close(); runCatching { web.openUri(Updates.DOWNLOAD_PAGE) } }) { Text("Download") } } }
        is Updates.State.Failed -> { { TextButton(close) { Text("Close") }; TextButton({ model.checkUpdate(true) }) { Text("Try again") } } }
        is Updates.State.UpToDate -> { { TextButton(close) { Text("Close") } } }
        else -> null
    }) {
        when (s) {
            is Updates.State.Available -> {
                Text("Version ${s.found.version} is available", fontWeight = FontWeight.Bold, color = pal.text)
                Text("You have ${model.version}. Download the new one from connect.techomato.com and install it over this one.", Modifier.padding(top = 4.dp), color = pal.muted)
                if (s.found.notes.isNotBlank()) Text(s.found.notes.trim(), Modifier.padding(top = 12.dp), color = pal.text)
            }
            is Updates.State.UpToDate -> Text("Techomato Connect ${model.version} is the latest version.", color = pal.text)
            is Updates.State.Failed -> Text(s.message, color = pal.errorText)
            else -> Row(verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                Text("Checking for updates…", Modifier.padding(start = 12.dp), color = pal.text)
            }
        }
    }
}

/** "Loading…" while the list is coming; if it failed (the error shows above), a way to try again. */
/** Tabs with a 3dp underline under the open one, as the web's. */
@Composable
private fun Tabs(names: List<String>, open: Int, onOpen: (Int) -> Unit) {
    val pal = LocalPal.current
    Row(Modifier.horizontalScroll(rememberScrollState()).padding(bottom = 8.dp)) {
        for ((i, n) in names.withIndex()) Column(
            Modifier.heightIn(min = 48.dp).tap(role = Role.Tab, selected = open == i) { onOpen(i) }.padding(end = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            Text(n, fontWeight = if (open == i) FontWeight.Bold else FontWeight.Normal, color = if (open == i) pal.text else pal.muted)
            Box(Modifier.padding(top = 4.dp).height(3.dp).fillMaxWidth().background(if (open == i) pal.link else Color.Transparent))
        }
    }
}

/** A bordered box on the page background, as the web's `.box` and `.entry`. */
@Composable
private fun Box8(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val pal = LocalPal.current
    Column(modifier.fillMaxWidth().padding(vertical = 4.dp).background(pal.raised, RoundedCornerShape(8.dp)).border(1.dp, pal.border, RoundedCornerShape(8.dp)).padding(12.dp), content = content)
}

@Composable
private fun Loading(model: ConnectModel, retry: () -> Unit) {
    if (model.error.isEmpty()) Row(Modifier.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
        Text("  Loading…")
    } else TextButton({ model.error = ""; retry() }) { Text("Try again") }
}

/** Asks before something that cannot be undone. */
@Composable
private fun ConfirmDialog(title: String, yes: String, onYes: () -> Unit, onNo: () -> Unit) = AlertDialog(
    onDismissRequest = onNo, title = { Text(title) }, text = { Text("This cannot be undone.") },
    confirmButton = { TextButton(onYes) { Text(yes, color = LocalPal.current.errorText, fontWeight = FontWeight.Bold) } },
    dismissButton = { TextButton(onNo) { Text("Cancel") } },
)

/** Pick people from everyone in the workspace (except me and [skip]); [max] caps how many. */
@Composable
internal fun PeopleDialog(model: ConnectModel, title: String, skip: Set<Long>, max: Int, action: String, onDone: (List<Long>) -> Unit, onDismiss: () -> Unit) {
    var picked by remember { mutableStateOf(setOf<Long>()) }
    var filter by remember { mutableStateOf("") }
    val people = model.people.filter { (id, name) -> id != model.me?.id && id !in skip && name.contains(filter.trim(), ignoreCase = true) }
        .entries.sortedBy { it.value.lowercase() }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Sheet(title, onDismiss, model, actions = {
        TextButton(onDismiss) { Text("Cancel") }
        Button({ onDone(picked.toList()); onDismiss() }, enabled = picked.isNotEmpty()) { Text(action) }
    }) {
        OutlinedTextField(filter, { filter = it }, Modifier.fillMaxWidth().padding(top = 8.dp).focusRequester(focus), placeholder = { Text("Search people") }, singleLine = true)
        for ((id, name) in people) Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(id in picked, role = Role.Checkbox) {
            picked = if (id in picked) picked - id else if (picked.size < max) picked + id else picked
        }, verticalAlignment = Alignment.CenterVertically) {
            Checkbox(id in picked, null, Modifier.padding(8.dp))
            Text(name)
        }
        Text("${picked.size} chosen (up to $max)", style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
internal fun NewChannelDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var name by remember { mutableStateOf("") }
    var topic by remember { mutableStateOf("") }
    var private by remember { mutableStateOf(false) }
    val clean = channelName(name)
    Sheet("New channel", onDismiss, model, actions = {
        TextButton(onDismiss) { Text("Cancel") }
        Button({ model.newChannel(clean, topic.trim(), private); onDismiss() }, enabled = clean.isNotEmpty()) { Text("Create") }
    }) {
        OutlinedTextField(name, { name = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("Name") }, placeholder = { Text("design-team") }, singleLine = true)
        if (name.isNotEmpty() && clean != name) Text("It will be called #$clean", style = MaterialTheme.typography.bodySmall)
        OutlinedTextField(topic, { topic = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("Topic (optional)") }, singleLine = true)
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(private, role = Role.Checkbox) { private = it }, verticalAlignment = Alignment.CenterVertically) {
            Checkbox(private, null, Modifier.padding(8.dp))
            Text("Private: only people you add can see it")
        }
        if (clean.isEmpty()) Text("Give the channel a name to create it.", style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
internal fun BrowseDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var filter by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { model.loadBrowse() }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Sheet("Browse channels", onDismiss, model) {
        OutlinedTextField(filter, { filter = it }, Modifier.fillMaxWidth().padding(top = 8.dp).focusRequester(focus), placeholder = { Text("Filter") }, singleLine = true)
        val list = model.browse
        if (list == null) Loading(model) { model.loadBrowse() }
        else for (c in list.filter { it.name.orEmpty().contains(filter.trim(), ignoreCase = true) }) {
            val joined = model.conversations.any { it.id == c.id }
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("# ${c.name}", fontWeight = FontWeight.Bold)
                    Text("${c.memberCount} members" + if (c.topic.isNotEmpty()) " · ${c.topic}" else "", style = MaterialTheme.typography.bodySmall)
                }
                TextButton({ if (joined) model.open(c.id) else model.join(c); onDismiss() }) { Text(if (joined) "Open" else "Join") }
            }
        }
    }
}

private val when_ = DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm")

@Composable
internal fun SearchDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var query by remember { mutableStateOf("") }
    val go = { if (query.isNotBlank()) model.search(query.trim()) }
    LaunchedEffect(Unit) { model.clearSearch() }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Sheet("Search", onDismiss, model) {
        OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth().padding(top = 8.dp).focusRequester(focus), singleLine = true,
            placeholder = { Text("Words, in:channel, from:name, has:file") },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { go() }))
        val jump = if (query.isBlank()) listOf() else model.conversations.filter { title(it, model).contains(query.trim(), ignoreCase = true) }.take(5)
        for (c in jump) Text("Go to ${title(c, model)}", Modifier.fillMaxWidth().clickable { model.open(c.id); onDismiss() }.padding(vertical = 10.dp), color = LocalPal.current.link)
        Button(go, Modifier.padding(top = 4.dp), enabled = query.isNotBlank() && !model.searching) { Text(if (model.searching) "Searching…" else "Search messages") }
        val found = model.found
        if (found != null && found.isEmpty() && !model.searching) Text("Nothing found.", Modifier.padding(top = 8.dp))
        for (m in found.orEmpty()) {
            val place = model.conversations.firstOrNull { it.id == m.conversationId }
            val at = runCatching { java.time.Instant.parse(m.createdAt).atZone(ZoneId.systemDefault()).format(when_) }.getOrDefault("")
            Column(Modifier.fillMaxWidth().padding(top = 10.dp).then(if (place != null) Modifier.clickable { model.open(place.id); onDismiss() } else Modifier)) {
                Text("${model.people[m.userId] ?: "Someone"} · ${place?.let { title(it, model) } ?: "a channel you have not joined"} · $at", style = MaterialTheme.typography.bodySmall)
                Text(snippet(m.body, 240))
            }
        }
    }
}

@Composable
internal fun DetailsDialog(model: ConnectModel, c: Conversation, onDismiss: () -> Unit) {
    val channel = c.kind == "channel"
    val general = c.name == "general"
    var topic by remember(c.id) { mutableStateOf(c.topic) }
    var adding by remember { mutableStateOf(false) }
    var marking by remember { mutableStateOf(false) }
    var archiving by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    var markTitle by remember { mutableStateOf("") }
    var markUrl by remember { mutableStateOf("") }
    val links = LocalUriHandler.current
    if (adding) PeopleDialog(model, "Add people", c.memberIds.toSet(), 100, "Add", { model.addPeople(c, it) }, { adding = false })
    if (archiving) AlertDialog(
        onDismissRequest = { archiving = false },
        title = { Text("Archive this channel?") },
        text = { Text("Nobody can post in it any more. It stays readable.") },
        confirmButton = { TextButton({ archiving = false; model.archive(c); onDismiss() }) { Text("Archive") } },
        dismissButton = { TextButton({ archiving = false }) { Text("Cancel") } },
    )
    if (leaving) ConfirmDialog(
        if (c.isPrivate) "Leave ${title(c, model)}? It is private, so you need an invitation to come back." else "Leave ${title(c, model)}? You can join again from Browse channels.",
        "Leave", { leaving = false; model.leave(c); onDismiss() }, { leaving = false })
    var tab by remember { mutableStateOf(0) }
    var card by remember { mutableStateOf<Long?>(null) }
    card?.let { ProfileCardDialog(model, it) { card = null } }
    val pal = LocalPal.current
    Sheet(title(c, model), onDismiss, model, wide = true) {
        Tabs(listOf("About", "Members", "Pins", "Files", "Settings"), tab) { tab = it }
        LaunchedEffect(tab) { if (tab == 3) model.loadConvFiles(c.id) }
        when (tab) {
            0 -> {
                Box8 {
                    if (channel) {
                        OutlinedTextField(topic, { topic = it }, Modifier.fillMaxWidth(), label = { Text("Topic") }, singleLine = true, enabled = !c.archived)
                        if (topic.trim() != c.topic) TextButton({ model.setTopic(c, topic.trim()) }) { Text("Save topic") }
                        Text(if (c.isPrivate) "Private channel" else "Public channel", Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodySmall, color = pal.muted)
                        if (c.archived) Text("Archived. It stays readable but nobody can post.", style = MaterialTheme.typography.bodySmall, color = pal.muted)
                    } else {
                        Text("Conversation between", fontWeight = FontWeight.Bold)
                        for (id in c.memberIds) Text(model.people[id] ?: "Someone")
                    }
                }
                val marks = model.bookmarks[c.id].orEmpty()
                Box8 {
                    Text("Bookmarks", fontWeight = FontWeight.Bold)
                    if (marks.isEmpty()) Text("No bookmarks yet.", color = pal.muted)
                    for (b in marks) Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(b.title, Modifier.weight(1f).clickable { runCatching { links.openUri(b.url) } }, color = pal.link)
                        TextButton({ model.removeBookmark(c, b) }) { Text("Remove") }
                    }
                    if (!c.archived) {
                        if (!marking) TextButton({ marking = true }) { Text("Add bookmark") }
                        else {
                            OutlinedTextField(markTitle, { markTitle = it }, Modifier.fillMaxWidth(), label = { Text("Name") }, singleLine = true)
                            OutlinedTextField(markUrl, { markUrl = it }, Modifier.fillMaxWidth().padding(top = 4.dp), label = { Text("Web address") }, placeholder = { Text("https://…") }, singleLine = true)
                            Button({ model.addBookmark(c, markTitle.trim(), markUrl.trim()); marking = false; markTitle = ""; markUrl = "" },
                                Modifier.padding(top = 4.dp), enabled = markTitle.isNotBlank() && markUrl.isNotBlank()) { Text("Add") }
                        }
                    }
                }
                if (channel && !general) Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton({ leaving = true }) { Text("Leave channel", color = pal.errorText) }
                    if (!c.archived) TextButton({ archiving = true }) { Text("Archive channel", color = pal.errorText) }
                }
            }
            1 -> {
                if (channel && !c.archived) Button({ adding = true }) { Text("Add people") }
                for (id in c.memberIds) Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    val name = model.people[id] ?: "Someone"
                    Avatar(name, 32.dp, model.dot(id)); Text(name + if (id == model.me?.id) " (you)" else "", Modifier.weight(1f).clickable { card = id })
                }
            }
            2 -> {
                val pins = model.pinList[c.id].orEmpty()
                if (pins.isEmpty()) Text("Nothing is pinned yet. Use a message's menu to pin it.", color = pal.muted)
                for (m in pins) Box8 {
                    Text(model.people[m.userId] ?: "Someone", style = MaterialTheme.typography.bodySmall, color = pal.muted)
                    Text(snippet(m.body, 240))
                    TextButton({ model.pin(m, false) }) { Text("Unpin") }
                }
            }
            3 -> {
                val files = model.convFiles[c.id]
                if (files == null) Text("Loading…", color = pal.muted)
                else if (files.isEmpty()) Text("No files shared yet.", color = pal.muted)
                else for (f in files) Box8 {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(f.file.name, fontWeight = FontWeight.Bold)
                            Text("${sizeLabel(f.file.size)} · ${model.people[f.uploaderId] ?: "Someone"} · ${local(f.createdAt)}", style = MaterialTheme.typography.bodySmall, color = pal.muted)
                        }
                        TextButton({ model.download(f.file) }) { Text("Download") }
                    }
                }
            }
            else -> {
                Box8 {
                    Text("Notify me about", fontWeight = FontWeight.Bold)
                    for ((value, label) in listOf("all" to "Every message", "mentions" to "Mentions only", "nothing" to "Nothing")) {
                        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(c.notify == value, role = Role.RadioButton) { model.setPrefs(c, notify = value) }, verticalAlignment = Alignment.CenterVertically) {
                            RadioButton(c.notify == value, null, Modifier.padding(8.dp)); Text(label)
                        }
                    }
                }
                Box8 {
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(c.muted, role = Role.Checkbox) { model.setPrefs(c, muted = !c.muted) }, verticalAlignment = Alignment.CenterVertically) { Checkbox(c.muted, null, Modifier.padding(8.dp)); Text("Mute this conversation") }
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(c.starred, role = Role.Checkbox) { model.setPrefs(c, starred = !c.starred) }, verticalAlignment = Alignment.CenterVertically) { Checkbox(c.starred, null, Modifier.padding(8.dp)); Text("Star") }
                }
                if (model.sections.isNotEmpty()) Box8 {
                    Text("Sidebar section", fontWeight = FontWeight.Bold)
                    for ((id, label) in listOf<Pair<Long?, String>>(null to "None") + model.sections.map { it.id to it.name }) {
                        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(c.sectionId == id, role = Role.RadioButton) { model.setSection(c, id) }, verticalAlignment = Alignment.CenterVertically) { RadioButton(c.sectionId == id, null, Modifier.padding(8.dp)); Text(label) }
                    }
                }
            }
        }
    }
}

/** When "remind me" and "send later" can fire: a few minutes or hours from now, tomorrow at 9, and next Monday at 9. */
internal fun presets(now: ZonedDateTime): List<Pair<String, ZonedDateTime>> {
    val nine = { d: java.time.LocalDate -> d.atTime(LocalTime.of(9, 0)).atZone(now.zone) }
    val toMonday = 8 - now.dayOfWeek.value // Monday gives 7, Sunday gives 1
    return listOf("In 20 minutes" to now.plusMinutes(20), "In 1 hour" to now.plusHours(1), "In 3 hours" to now.plusHours(3),
        "Tomorrow at 9:00" to nine(now.toLocalDate().plusDays(1))) +
        (if (toMonday > 1) listOf("Next Monday at 9:00" to nine(now.toLocalDate().plusDays(toMonday.toLong()))) else listOf())
}

/** The list's blocks in order: my sections, then the rest of the channels, then the rest of the direct messages. */
internal fun sidebarBlocks(conversations: List<Conversation>, sections: List<Section>): List<Pair<String, List<Conversation>>> {
    val known = sections.map { it.id }.toSet()
    return sections.map { s -> s.name to conversations.filter { it.sectionId == s.id } } +
        listOf("Channels" to true, "Direct messages" to false).map { (heading, channels) ->
            heading to conversations.filter { it.sectionId !in known && (it.kind == "channel") == channels }
        }
}

private val short = DateTimeFormatter.ofPattern("d MMM, HH:mm")
private fun local(iso: String) = runCatching { java.time.Instant.parse(iso).atZone(ZoneId.systemDefault()).format(short) }.getOrDefault("")

@Composable
private fun MessageLine(model: ConnectModel, m: Message, note: String, button: String, onPress: () -> Unit, extra: (@Composable RowScope.() -> Unit)? = null) {
    val place = model.conversations.firstOrNull { it.id == m.conversationId }
    val name = model.people[m.userId] ?: "Someone"
    Box8 {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Avatar(name, 32.dp)
            Column {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Text(name, fontWeight = FontWeight.Bold); Text(local(m.createdAt), style = MaterialTheme.typography.bodySmall, color = LocalPal.current.muted) }
                Text((place?.let { title(it, model) } ?: "a conversation you are not in") + note, style = MaterialTheme.typography.bodySmall, color = LocalPal.current.muted)
            }
        }
        Text(snippet(m.body, 240), Modifier.padding(top = 6.dp))
        Row { if (place != null) TextButton(onPress) { Text(button) }; extra?.invoke(this) }
    }
}

@Composable
internal fun ListsDialog(model: ConnectModel, start: Int, onDismiss: () -> Unit) {
    var tab by remember { mutableStateOf(start) }
    LaunchedEffect(Unit) { model.loadLists() }
    val close = { model.closeLists(); onDismiss() }
    var ask by remember { mutableStateOf<Pair<String, () -> Unit>?>(null) }
    ask?.let { (what, act) -> ConfirmDialog(what, "Delete", { ask = null; act() }, { ask = null }) }
    val pal = LocalPal.current
    Sheet("Saved items and activity", close, model, full = true) { // a page of its own on a phone, as the web's
        Tabs(listOf("Saved", "Reminders", "Scheduled", "Threads", "Mentions"), tab) { tab = it }
        val l = model.lists
        if (l == null) { Loading(model) { model.loadLists() }; return@Sheet }
        when (tab) {
            0 -> { if (l.saved.isEmpty()) Text("Nothing saved. Use a message's menu to save it for later.")
                for (m in l.saved) MessageLine(model, m, "", "Open", { model.open(m.conversationId); close() }) { TextButton({ model.unsave(m) }) { Text("Remove") } } }
            1 -> { if (l.reminders.isEmpty()) Text("No reminders.")
                for (r in l.reminders) MessageLine(model, r.message, if (r.done) " · reminder went off ${local(r.remindAt)}" else " · reminds you ${local(r.remindAt)}", "Open", { model.open(r.message.conversationId); close() }) { TextButton({ ask = "Delete this reminder?" to { model.removeReminder(r) } }) { Text("Delete", color = pal.errorText) } } }
            2 -> { if (l.scheduled.isEmpty()) Text("No scheduled messages.")
                for (m in l.scheduled) Box8 {
                    Text("${model.conversations.firstOrNull { it.id == m.conversationId }?.let { title(it, model) }.orEmpty()} · sends ${local(m.sendAt)}", style = MaterialTheme.typography.bodySmall)
                    Text(snippet(m.body, 240))
                    m.error?.let { Text("Could not send: $it", color = MaterialTheme.colorScheme.error) }
                    Row { TextButton({ model.sendScheduled(m) }) { Text("Send now") }; TextButton({ model.cancelScheduled(m) }) { Text("Cancel") } }
                } }
            3 -> { if (l.threads.isEmpty()) Text("No threads with new replies.")
                for (t in l.threads) MessageLine(model, t.message, " · ${t.unread} new", "Open thread", { model.openThreadOf(t.message); close() }) }
            else -> { if (l.mentions.isEmpty()) Text("Nobody has mentioned you.")
                for (m in l.mentions) MessageLine(model, m, "", "Open", { model.open(m.conversationId); close() }) }
        }
    }
}

@Composable
internal fun ProfileDialog(model: ConnectModel, onDismiss: () -> Unit) {
    val me = model.me ?: return
    var name by remember { mutableStateOf(me.displayName) }
    var title by remember { mutableStateOf(me.title) }
    var status by remember { mutableStateOf(me.statusText) }
    var emoji by remember { mutableStateOf(me.statusEmoji) }
    val pick = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.GetContent()) { uri -> if (uri != null) model.setAvatar(uri) }
    var ask by remember { mutableStateOf<Pair<String, () -> Unit>?>(null) }
    ask?.let { (what, act) -> ConfirmDialog(what, "Remove", { ask = null; act() }, { ask = null }) }
    Sheet("Your profile", onDismiss, model, actions = {
        TextButton(onDismiss) { Text("Cancel") }
        Button({ model.saveProfile(name.trim(), title.trim(), status.trim(), emoji.trim()); onDismiss() }, enabled = name.isNotBlank()) { Text("Save") }
    }) {
        for ((label, value, set) in listOf<Triple<String, String, (String) -> Unit>>(Triple("Name", name) { name = it }, Triple("Title", title) { title = it },
            Triple("Status", status) { status = it }, Triple("Status emoji (one)", emoji) { emoji = it }))
            OutlinedTextField(value, set, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text(label) }, singleLine = true)
        Row { TextButton({ pick.launch("image/*") }) { Text("Choose picture…") }; TextButton({ ask = "Remove your picture?" to { model.removeAvatar() } }) { Text("Remove picture") } }
        if (name.isBlank()) Text("Your name can't be empty.", color = LocalPal.current.errorText, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
internal fun PreferencesDialog(model: ConnectModel, onDismiss: () -> Unit) {
    Sheet("Preferences", onDismiss, model) {
        Text("Theme", Modifier.padding(top = 8.dp), fontWeight = FontWeight.Bold)
        for ((value, label) in Themes.map { it.id to it.name }) {
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(model.theme == value, role = Role.RadioButton) { model.chooseTheme(value) }, verticalAlignment = Alignment.CenterVertically) { RadioButton(model.theme == value, null, Modifier.padding(8.dp)); Text(label) }
        }
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(model.notifications, role = Role.Checkbox) { model.chooseNotifications(!model.notifications) }, verticalAlignment = Alignment.CenterVertically) {
            Checkbox(model.notifications, null, Modifier.padding(8.dp)); Text("Notifications (huddles and reminders)")
        }
        Text("Per-conversation settings are in each conversation's Details.", style = MaterialTheme.typography.bodySmall)
        TextButton(onDismiss) { Text("Done") }
    }
}

@Composable
internal fun GroupsDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var handle by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var openGroup by remember { mutableStateOf<Long?>(null) }
    LaunchedEffect(Unit) { model.loadGroups() }
    var ask by remember { mutableStateOf<Pair<String, () -> Unit>?>(null) }
    ask?.let { (what, act) -> ConfirmDialog(what, "Delete", { ask = null; act() }, { ask = null }) }
    Sheet("User groups", onDismiss, model) {
        val list = model.groups
        if (list == null) Loading(model) { model.loadGroups() }
        else {
            if (list.isEmpty()) Text("No groups yet. Mention a group as @handle to notify everyone in it.")
            for (g in list) {
                Text("@${g.handle} · ${g.name} (${g.memberIds.size} people)", Modifier.fillMaxWidth().clickable { openGroup = if (openGroup == g.id) null else g.id }.padding(vertical = 10.dp), fontWeight = FontWeight.Bold)
                if (openGroup == g.id) {
                    for ((id, n) in model.people.entries.sortedBy { it.value.lowercase() }) Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(id in g.memberIds, role = Role.Checkbox) { model.groupMember(g, id, id !in g.memberIds) }, verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(id in g.memberIds, null, Modifier.padding(8.dp)); Text(n)
                    }
                    TextButton({ ask = "Delete @${g.handle}?" to { model.deleteGroup(g) } }) { Text("Delete group", color = LocalPal.current.errorText) }
                }
            }
        }
        OutlinedTextField(handle, { handle = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("New group handle") }, singleLine = true)
        OutlinedTextField(name, { name = it }, Modifier.fillMaxWidth().padding(top = 4.dp), label = { Text("Name") }, singleLine = true)
        Button({ model.newGroup(handle.trim().trimStart('@').lowercase(), name.trim()); handle = ""; name = "" }, Modifier.padding(top = 4.dp), enabled = handle.isNotBlank() && name.isNotBlank()) { Text("Create group") }
        if (handle.isBlank() || name.isBlank()) Text("A group needs both a handle and a name.", style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
internal fun SectionsDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var new by remember { mutableStateOf("") }
    var ask by remember { mutableStateOf<Pair<String, () -> Unit>?>(null) }
    ask?.let { (what, act) -> ConfirmDialog(what, "Delete", { ask = null; act() }, { ask = null }) }
    Sheet("Sidebar sections", onDismiss, model) {
        if (model.sections.isEmpty()) Text("No sections. Add one to group conversations in your list.")
        for (sec in model.sections) {
            var text by remember(sec.id, sec.name) { mutableStateOf(sec.name) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(text, { text = it }, Modifier.weight(1f), singleLine = true)
                if (text.isNotBlank() && text.trim() != sec.name) TextButton({ model.renameSection(sec, text.trim()) }) { Text("Rename") }
                TextButton({ ask = "Delete the section ${sec.name}?" to { model.deleteSection(sec) } }) { Text("Delete", color = LocalPal.current.errorText) }
            }
        }
        OutlinedTextField(new, { new = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("New section") }, singleLine = true)
        Button({ model.newSection(new.trim()); new = "" }, Modifier.padding(top = 4.dp), enabled = new.isNotBlank()) { Text("Add section") }
        Text("Choose a conversation's section in its Details.", style = MaterialTheme.typography.bodySmall)
    }
}

/** "Last seen …", worked out again each minute so a quiet screen does not go on saying "just now". */
@Composable
internal fun LastSeen(iso: String, modifier: Modifier = Modifier, style: androidx.compose.ui.text.TextStyle = LocalTextStyle.current) {
    var text by remember(iso) { mutableStateOf(lastSeen(iso)) }
    LaunchedEffect(iso) { while (true) { kotlinx.coroutines.delay(60_000); text = lastSeen(iso) } }
    if (text.isNotEmpty()) Text(text, modifier, style = style, color = LocalPal.current.muted)
}

/** Someone's profile: picture, title, status, whether they are around, and a way to message them. */
@Composable
internal fun ProfileCardDialog(model: ConnectModel, userId: Long, onDismiss: () -> Unit) {
    val u = model.directory[userId]
    val name = u?.displayName ?: model.people[userId] ?: "Someone"
    val pal = LocalPal.current
    val dot = model.dot(userId)
    Sheet(name, onDismiss, model, actions = {
        TextButton(onDismiss) { Text("Close") }
        if (userId != model.me?.id) Button({ model.startDm(listOf(userId)); onDismiss() }) { Text("Message") }
    }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Avatar(name, 72.dp, dot)
            Column(Modifier.padding(start = 16.dp)) {
                if (!u?.title.isNullOrEmpty()) Text(u!!.title, color = pal.muted)
                Text(when (dot) { "huddle" -> "In a huddle"; "online" -> "Active"; "away" -> "Away"; else -> "Offline" }, color = pal.muted)
                if (dot == "offline") LastSeen(u?.lastSeenAt.orEmpty())
            }
        }
        if (u != null && (u.statusText.isNotEmpty() || u.statusEmoji.isNotEmpty())) Text("${u.statusEmoji} ${u.statusText}".trim(), Modifier.padding(top = 12.dp))
    }
}

/** Everyone in Techomato, searchable; tapping a name opens their profile. */
@Composable
internal fun PeopleDirectoryDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var filter by remember { mutableStateOf("") }
    var card by remember { mutableStateOf<Long?>(null) }
    card?.let { ProfileCardDialog(model, it) { card = null } }
    val rows = model.directory.values.filter { it.displayName.contains(filter.trim(), ignoreCase = true) }.sortedBy { it.displayName.lowercase() }
    Sheet("People", onDismiss, model, wide = true, actions = { TextButton(onDismiss) { Text("Close") } }) {
        OutlinedTextField(filter, { filter = it }, Modifier.fillMaxWidth(), placeholder = { Text("Search by name") }, singleLine = true, shape = RoundedCornerShape(6.dp))
        for (u in rows) Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable { card = u.id }, verticalAlignment = Alignment.CenterVertically) {
            Avatar(u.displayName, 32.dp, model.dot(u.id))
            Column(Modifier.padding(start = 12.dp)) {
                Text(u.displayName + if (u.id == model.me?.id) " (you)" else "", fontWeight = FontWeight.Bold)
                if (u.title.isNotEmpty()) Text(u.title, style = MaterialTheme.typography.bodySmall, color = LocalPal.current.muted)
            }
        }
        if (rows.isEmpty()) Text("No one matches “${filter.trim()}”.", Modifier.padding(top = 8.dp), color = LocalPal.current.muted)
    }
}

/** Forwards one message into another conversation, with an optional note, as the web's. */
@Composable
internal fun ForwardDialog(model: ConnectModel, m: Message, onDismiss: () -> Unit) {
    var filter by remember { mutableStateOf("") }
    var to by remember { mutableStateOf<Long?>(null) }
    var note by remember { mutableStateOf("") }
    val pal = LocalPal.current
    val rows = model.conversations.filter { !it.archived }.map { it.id to title(it, model) }.filter { it.second.contains(filter.trim(), ignoreCase = true) }.sortedBy { it.second.lowercase() }.take(50)
    Sheet("Forward message", onDismiss, model, actions = {
        TextButton(onDismiss) { Text("Cancel") }
        Button({ to?.let { model.forward(m, it, note); onDismiss() } }, enabled = to != null) { Text("Forward") }
    }) {
        Text("Forward to", Modifier.padding(top = 4.dp), fontWeight = FontWeight.Bold)
        OutlinedTextField(filter, { filter = it }, Modifier.fillMaxWidth().padding(top = 4.dp), placeholder = { Text("Search for a channel or person") }, singleLine = true, shape = RoundedCornerShape(6.dp))
        Column(Modifier.fillMaxWidth().padding(top = 8.dp).border(1.dp, pal.border, RoundedCornerShape(6.dp)).heightIn(max = 200.dp).verticalScroll(rememberScrollState())) {
            for ((id, name) in rows) Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).selectable(to == id, role = Role.RadioButton) { to = id }.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                RadioButton(to == id, null); Text("  $name")
            }
            if (rows.isEmpty()) Text("No conversation matches.", Modifier.padding(12.dp), color = pal.muted)
        }
        Text("Add a message", Modifier.padding(top = 12.dp), fontWeight = FontWeight.Bold)
        OutlinedTextField(note, { note = it }, Modifier.fillMaxWidth().padding(top = 4.dp), placeholder = { Text("Optional") }, minLines = 2, maxLines = 4, shape = RoundedCornerShape(6.dp))
        Row(Modifier.padding(top = 10.dp).height(IntrinsicSize.Min)) {
            Box(Modifier.width(3.dp).fillMaxHeight().background(pal.border))
            Text(if (m.body.isEmpty()) "(a file)" else snippet(m.body, 280), Modifier.padding(start = 10.dp))
        }
    }
}

/** The "when?" picker for reminders and scheduled messages; [onPick] gets the API's UTC time text. */
@Composable
internal fun WhenDialog(title: String, onPick: (String) -> Unit, onDismiss: () -> Unit) {
    val fmt = DateTimeFormatter.ofPattern("EEE d MMM, HH:mm")
    Sheet(title, onDismiss) {
        for ((label, t) in presets(ZonedDateTime.now())) TextButton({ onPick(t.toInstant().truncatedTo(java.time.temporal.ChronoUnit.SECONDS).toString()); onDismiss() }, Modifier.fillMaxWidth()) {
            Text("$label  (${t.format(fmt)})", Modifier.fillMaxWidth())
        }
        TextButton(onDismiss) { Text("Cancel") }
    }
}
