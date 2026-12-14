package com.techomato.connect

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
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

@Composable
private fun Sheet(title: String, onDismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(16.dp)) {
            Column(Modifier.padding(16.dp).heightIn(max = 560.dp).verticalScroll(rememberScrollState())) {
                Text(title, style = MaterialTheme.typography.titleMedium, color = LocalPal.current.brand, fontWeight = FontWeight.Black)
                content()
            }
        }
    }
}

/** Pick people from everyone in the workspace (except me and [skip]); [max] caps how many. */
@Composable
internal fun PeopleDialog(model: ConnectModel, title: String, skip: Set<Long>, max: Int, action: String, onDone: (List<Long>) -> Unit, onDismiss: () -> Unit) {
    var picked by remember { mutableStateOf(setOf<Long>()) }
    var filter by remember { mutableStateOf("") }
    val people = model.people.filter { (id, name) -> id != model.me?.id && id !in skip && name.contains(filter.trim(), ignoreCase = true) }
        .entries.sortedBy { it.value.lowercase() }
    Sheet(title, onDismiss) {
        OutlinedTextField(filter, { filter = it }, Modifier.fillMaxWidth().padding(top = 8.dp), placeholder = { Text("Search people") }, singleLine = true)
        for ((id, name) in people) Row(Modifier.fillMaxWidth().clickable {
            picked = if (id in picked) picked - id else if (picked.size < max) picked + id else picked
        }, verticalAlignment = Alignment.CenterVertically) {
            Checkbox(id in picked, null, Modifier.padding(8.dp))
            Text(name)
        }
        Text("${picked.size} chosen (up to $max)", style = MaterialTheme.typography.bodySmall)
        Row {
            TextButton(onDismiss) { Text("Cancel") }
            Button({ onDone(picked.toList()); onDismiss() }, enabled = picked.isNotEmpty()) { Text(action) }
        }
    }
}

@Composable
internal fun NewChannelDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var name by remember { mutableStateOf("") }
    var topic by remember { mutableStateOf("") }
    var private by remember { mutableStateOf(false) }
    val clean = channelName(name)
    Sheet("New channel", onDismiss) {
        OutlinedTextField(name, { name = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("Name") }, placeholder = { Text("design-team") }, singleLine = true)
        if (name.isNotEmpty() && clean != name) Text("It will be called #$clean", style = MaterialTheme.typography.bodySmall)
        OutlinedTextField(topic, { topic = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("Topic (optional)") }, singleLine = true)
        Row(Modifier.fillMaxWidth().clickable { private = !private }, verticalAlignment = Alignment.CenterVertically) {
            Checkbox(private, null, Modifier.padding(8.dp))
            Text("Private: only people you add can see it")
        }
        Row {
            TextButton(onDismiss) { Text("Cancel") }
            Button({ model.newChannel(clean, topic.trim(), private); onDismiss() }, enabled = clean.isNotEmpty()) { Text("Create") }
        }
    }
}

@Composable
internal fun BrowseDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var filter by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { model.loadBrowse() }
    Sheet("Browse channels", onDismiss) {
        OutlinedTextField(filter, { filter = it }, Modifier.fillMaxWidth().padding(top = 8.dp), placeholder = { Text("Filter") }, singleLine = true)
        val list = model.browse
        if (list == null) Text("Loading…", Modifier.padding(top = 8.dp))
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
    Sheet("Search", onDismiss) {
        OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth().padding(top = 8.dp), singleLine = true,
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
    Sheet(title(c, model), onDismiss) {
        if (c.isPrivate && channel) Text("Private channel", style = MaterialTheme.typography.bodySmall)
        if (c.archived) Text("Archived", style = MaterialTheme.typography.bodySmall)
        if (channel) {
            OutlinedTextField(topic, { topic = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("Topic") }, singleLine = true, enabled = !c.archived)
            if (topic.trim() != c.topic) TextButton({ model.setTopic(c, topic.trim()) }) { Text("Save topic") }
        }
        Text("Notifications", Modifier.padding(top = 12.dp), fontWeight = FontWeight.Bold)
        for ((value, label) in listOf("all" to "Every message", "mentions" to "Mentions only", "nothing" to "Nothing")) {
            Row(Modifier.fillMaxWidth().clickable { model.setPrefs(c, notify = value) }, verticalAlignment = Alignment.CenterVertically) {
                RadioButton(c.notify == value, null, Modifier.padding(8.dp)); Text(label)
            }
        }
        Row(Modifier.fillMaxWidth().clickable { model.setPrefs(c, muted = !c.muted) }, verticalAlignment = Alignment.CenterVertically) { Checkbox(c.muted, null, Modifier.padding(8.dp)); Text("Mute") }
        Row(Modifier.fillMaxWidth().clickable { model.setPrefs(c, starred = !c.starred) }, verticalAlignment = Alignment.CenterVertically) { Checkbox(c.starred, null, Modifier.padding(8.dp)); Text("Star") }

        if (model.sections.isNotEmpty()) {
            Text("Sidebar section", Modifier.padding(top = 12.dp), fontWeight = FontWeight.Bold)
            for ((id, label) in listOf<Pair<Long?, String>>(null to "None") + model.sections.map { it.id to it.name }) {
                Row(Modifier.fillMaxWidth().clickable { model.setSection(c, id) }, verticalAlignment = Alignment.CenterVertically) { RadioButton(c.sectionId == id, null, Modifier.padding(8.dp)); Text(label) }
            }
        }
        Text("People (${c.memberIds.size})", Modifier.padding(top = 12.dp), fontWeight = FontWeight.Bold)
        for (id in c.memberIds) Text((model.people[id] ?: "Someone") + if (id == model.me?.id) " (you)" else "")
        if (channel && !c.archived) TextButton({ adding = true }) { Text("Add people") }

        val pins = model.pinList[c.id].orEmpty()
        Text("Pinned (${pins.size})", Modifier.padding(top = 12.dp), fontWeight = FontWeight.Bold)
        for (m in pins) Column(Modifier.padding(vertical = 4.dp)) {
            Text(model.people[m.userId] ?: "Someone", style = MaterialTheme.typography.bodySmall)
            Text(snippet(m.body, 120))
            TextButton({ model.pin(m, false) }) { Text("Unpin") }
        }

        val marks = model.bookmarks[c.id].orEmpty()
        Text("Bookmarks (${marks.size})", Modifier.padding(top = 12.dp), fontWeight = FontWeight.Bold)
        for (b in marks) Row(verticalAlignment = Alignment.CenterVertically) {
            Text(b.title, Modifier.weight(1f).clickable { runCatching { links.openUri(b.url) } }, color = LocalPal.current.link)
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
        if (channel && !general) Row(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton({ model.leave(c); onDismiss() }) { Text("Leave channel") }
            if (!c.archived) TextButton({ archiving = true }) { Text("Archive channel") }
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
private fun MessageLine(model: ConnectModel, m: Message, note: String, button: String, onPress: () -> Unit) {
    val place = model.conversations.firstOrNull { it.id == m.conversationId }
    Column(Modifier.fillMaxWidth().padding(top = 10.dp)) {
        Text("${model.people[m.userId] ?: "Someone"} · ${place?.let { title(it, model) } ?: "a conversation you are not in"} · ${local(m.createdAt)}$note", style = MaterialTheme.typography.bodySmall)
        Text(snippet(m.body, 240))
        if (place != null) TextButton(onPress) { Text(button) }
    }
}

@Composable
internal fun ListsDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var tab by remember { mutableStateOf(0) }
    LaunchedEffect(Unit) { model.loadLists() }
    val close = { model.closeLists(); onDismiss() }
    Sheet("Saved items and activity", close) {
        Row(Modifier.horizontalScroll(rememberScrollState())) {
            for ((i, n) in listOf("Saved", "Reminders", "Scheduled", "Threads", "Mentions").withIndex()) TextButton({ tab = i }) {
                Text(n, fontWeight = if (tab == i) FontWeight.Bold else FontWeight.Normal)
            }
        }
        val l = model.lists
        if (l == null) { Text("Loading…"); return@Sheet }
        when (tab) {
            0 -> { if (l.saved.isEmpty()) Text("Nothing saved. Use a message's menu to save it for later.")
                for (m in l.saved) { MessageLine(model, m, "", "Open") { model.open(m.conversationId); close() }; TextButton({ model.unsave(m) }) { Text("Remove") } } }
            1 -> { if (l.reminders.isEmpty()) Text("No reminders.")
                for (r in l.reminders) { MessageLine(model, r.message, if (r.done) " · reminder went off ${local(r.remindAt)}" else " · reminds you ${local(r.remindAt)}", "Open") { model.open(r.message.conversationId); close() }
                    TextButton({ model.removeReminder(r) }) { Text("Delete") } } }
            2 -> { if (l.scheduled.isEmpty()) Text("No scheduled messages.")
                for (m in l.scheduled) Column(Modifier.padding(top = 10.dp)) {
                    Text("${model.conversations.firstOrNull { it.id == m.conversationId }?.let { title(it, model) }.orEmpty()} · sends ${local(m.sendAt)}", style = MaterialTheme.typography.bodySmall)
                    Text(snippet(m.body, 240))
                    m.error?.let { Text("Could not send: $it", color = MaterialTheme.colorScheme.error) }
                    Row { TextButton({ model.sendScheduled(m) }) { Text("Send now") }; TextButton({ model.cancelScheduled(m) }) { Text("Cancel") } }
                } }
            3 -> { if (l.threads.isEmpty()) Text("No threads with new replies.")
                for (t in l.threads) MessageLine(model, t.message, " · ${t.unread} new", "Open thread") { model.openThreadOf(t.message); close() } }
            else -> { if (l.mentions.isEmpty()) Text("Nobody has mentioned you.")
                for (m in l.mentions) MessageLine(model, m, "", "Open") { model.open(m.conversationId); close() } }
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
    Sheet("Your profile", onDismiss) {
        for ((label, value, set) in listOf<Triple<String, String, (String) -> Unit>>(Triple("Name", name) { name = it }, Triple("Title", title) { title = it },
            Triple("Status", status) { status = it }, Triple("Status emoji (one)", emoji) { emoji = it }))
            OutlinedTextField(value, set, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text(label) }, singleLine = true)
        Row { TextButton({ pick.launch("image/*") }) { Text("Choose picture…") }; TextButton({ model.removeAvatar() }) { Text("Remove picture") } }
        Row {
            TextButton(onDismiss) { Text("Cancel") }
            Button({ model.saveProfile(name.trim(), title.trim(), status.trim(), emoji.trim()); onDismiss() }, enabled = name.isNotBlank()) { Text("Save") }
        }
    }
}

@Composable
internal fun PreferencesDialog(model: ConnectModel, onDismiss: () -> Unit) {
    Sheet("Preferences", onDismiss) {
        Text("Theme", Modifier.padding(top = 8.dp), fontWeight = FontWeight.Bold)
        for ((value, label) in listOf("system" to "Same as the phone", "light" to "Light", "dark" to "Dark")) {
            Row(Modifier.fillMaxWidth().clickable { model.chooseTheme(value) }, verticalAlignment = Alignment.CenterVertically) { RadioButton(model.theme == value, null, Modifier.padding(8.dp)); Text(label) }
        }
        Row(Modifier.fillMaxWidth().clickable { model.chooseNotifications(!model.notifications) }, verticalAlignment = Alignment.CenterVertically) {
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
    Sheet("User groups", onDismiss) {
        val list = model.groups
        if (list == null) Text("Loading…")
        else {
            if (list.isEmpty()) Text("No groups yet. Mention a group as @handle to notify everyone in it.")
            for (g in list) {
                Text("@${g.handle} · ${g.name} (${g.memberIds.size} people)", Modifier.fillMaxWidth().clickable { openGroup = if (openGroup == g.id) null else g.id }.padding(vertical = 10.dp), fontWeight = FontWeight.Bold)
                if (openGroup == g.id) {
                    for ((id, n) in model.people.entries.sortedBy { it.value.lowercase() }) Row(Modifier.fillMaxWidth().clickable { model.groupMember(g, id, id !in g.memberIds) }, verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(id in g.memberIds, null, Modifier.padding(8.dp)); Text(n)
                    }
                    TextButton({ model.deleteGroup(g) }) { Text("Delete group") }
                }
            }
        }
        OutlinedTextField(handle, { handle = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("New group handle") }, singleLine = true)
        OutlinedTextField(name, { name = it }, Modifier.fillMaxWidth().padding(top = 4.dp), label = { Text("Name") }, singleLine = true)
        Button({ model.newGroup(handle.trim().trimStart('@').lowercase(), name.trim()); handle = ""; name = "" }, Modifier.padding(top = 4.dp), enabled = handle.isNotBlank() && name.isNotBlank()) { Text("Create group") }
    }
}

@Composable
internal fun SectionsDialog(model: ConnectModel, onDismiss: () -> Unit) {
    var new by remember { mutableStateOf("") }
    Sheet("Sidebar sections", onDismiss) {
        if (model.sections.isEmpty()) Text("No sections. Add one to group conversations in your list.")
        for (sec in model.sections) {
            var text by remember(sec.id, sec.name) { mutableStateOf(sec.name) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(text, { text = it }, Modifier.weight(1f), singleLine = true)
                if (text.isNotBlank() && text.trim() != sec.name) TextButton({ model.renameSection(sec, text.trim()) }) { Text("Rename") }
                TextButton({ model.deleteSection(sec) }) { Text("Delete") }
            }
        }
        OutlinedTextField(new, { new = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("New section") }, singleLine = true)
        Button({ model.newSection(new.trim()); new = "" }, Modifier.padding(top = 4.dp), enabled = new.isNotBlank()) { Text("Add section") }
        Text("Choose a conversation's section in its Details.", style = MaterialTheme.typography.bodySmall)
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
