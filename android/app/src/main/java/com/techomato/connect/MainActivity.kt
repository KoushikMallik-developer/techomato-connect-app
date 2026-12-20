package com.techomato.connect

import androidx.compose.ui.semantics.heading
import androidx.compose.foundation.layout.BoxWithConstraints
import android.Manifest
import android.content.Intent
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
import kotlinx.coroutines.launch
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
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.key
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.gestures.detectTransformGestures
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
import androidx.compose.ui.semantics.Role
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.border
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.LocalContentColor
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
import androidx.compose.ui.graphics.luminance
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

    override fun onStart() { super.onStart(); Visible.on = true; model.shown(true) }
    override fun onStop() { super.onStop(); if (!isChangingConfigurations) { Visible.on = false; model.shown(false) } }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); tapped(intent) }

    /** A tapped notification asks for its conversation; the model opens it once the workspace has loaded. */
    private fun tapped(intent: Intent?) { intent?.getLongExtra(EXTRA_CONVERSATION, 0L)?.takeIf { it > 0 }?.let { model.pendingOpen = it } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        tapped(intent)
        // Android 13+ asks before the first notification; a refusal just means no huddle pings.
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            registerForActivityResult(ActivityResultContracts.RequestPermission()) {}.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        setContent {
            val theme = themeOf(if (model.me == null && !model.restoring) "light" else model.theme) // the sign-in page is always Light
            val dark = theme.dark
            val pal = theme.pal
            CompositionLocalProvider(LocalPal provides pal, LocalContentColor provides pal.text) { MaterialTheme(colorScheme = scheme(pal, dark), typography = SlackType) {
                val startHuddle = rememberStartHuddle(model)
                val wide = LocalConfiguration.current.screenWidthDp >= 600 // tablet or landscape: list and chat side by side
                val listOnly = false // phones keep the list in a side drawer, so the chat is never under a purple bar
                SideEffect { // light status-bar icons over the purple list, dark ones over white
                    WindowCompat.getInsetsController(window, window.decorView).apply {
                        isAppearanceLightStatusBars = if (listOnly) pal.on.luminance() < 0.5f else !dark // dark icons over a pale bar
                        isAppearanceLightNavigationBars = !dark // the phone's own setting must not decide this
                    }
                }
                Column(Modifier.fillMaxSize().background(if (listOnly) pal.chrome else MaterialTheme.colorScheme.background).safeDrawingPadding().imePadding()) {
                    if (model.me != null) { LaunchedEffect(model.pendingOpen) { model.pendingOpen?.let { id -> if (model.conversations.any { it.id == id }) { model.open(id); model.notificationOpens++ }; model.pendingOpen = null } }; if (!model.stageOpen) HuddleStrip(model); RingDialog(model, startHuddle); LaunchedEffect(Unit) { model.autoCheckUpdate() }; if (model.showUpdate) UpdateDialog(model); model.viewing?.let { f -> ImagePreview(model, f) { model.viewing = null } } }
                    when {
                        model.me != null && model.stageOpen && model.call != null -> HuddleStage(model)
                        model.restoring -> Restoring()
                        model.me == null -> SignIn(model)
                        wide -> Row(Modifier.fillMaxSize()) {
                            Column(Modifier.width(320.dp).fillMaxHeight()) { Conversations(model) }
                            Column(Modifier.weight(1f).fillMaxHeight()) {
                                if (model.open == null) Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                                    Logo(64.dp)
                                    Text("Pick a conversation", Modifier.padding(top = 12.dp), color = pal.muted, fontWeight = FontWeight.Bold)
                                } else Chat(model, wide = true)
                            }
                            if (model.thread != null) Column(Modifier.width(360.dp).fillMaxHeight()) { Thread(model) }
                        }
                        else -> PhoneShell(model)
                    }
                }
            } }
        }
    }
}

/** The phone layout: the open conversation fills the screen and the channel list is a side drawer, as Slack's. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun PhoneShell(model: ConnectModel) {
    val pal = LocalPal.current
    val drawer = androidx.compose.material3.rememberDrawerState(androidx.compose.material3.DrawerValue.Closed)
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val openMenu = { scope.launch { drawer.open() }; Unit }
    val hub = remember { Hub() }
    HubDialogs(model, hub)
    LaunchedEffect(Unit) { if (model.open == null && model.thread == null) drawer.open() } // nothing open yet: show the list first
    LaunchedEffect(model.notificationOpens) { if (model.notificationOpens > 0) drawer.close() } // a tapped notification goes straight to its chat
    // the tabs sit outside the drawer, so the list slides over the chat but never hides them
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f)) {
            androidx.compose.material3.ModalNavigationDrawer(drawerState = drawer, drawerContent = {
                androidx.compose.material3.ModalDrawerSheet(Modifier.widthIn(max = 340.dp), drawerShape = androidx.compose.ui.graphics.RectangleShape, drawerContainerColor = pal.side, windowInsets = androidx.compose.foundation.layout.WindowInsets(0)) {
                    Conversations(model, hub, wide = false) { scope.launch { drawer.close() } }
                }
            }) {
                Column(Modifier.fillMaxSize()) {
                    when {
                        model.thread != null -> Thread(model)
                        model.open == null -> {
                            Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(48.dp).tap("Conversations") { openMenu() }, contentAlignment = Alignment.Center) { Ic(R.drawable.ic_menu, pal.text, 22.dp) }
                            }
                            Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                                Logo(64.dp)
                                Text("Pick a conversation", Modifier.padding(top = 12.dp), color = pal.muted, fontWeight = FontWeight.Bold)
                                TextButton({ openMenu() }) { Text("Open conversations", color = pal.link) }
                            }
                        }
                        else -> Chat(model, wide = false, onMenu = { openMenu() })
                    }
                }
            }
        }
        // the keyboard takes the room while typing; the tabs come back with it closed
        if (!androidx.compose.foundation.layout.WindowInsets.isImeVisible) BottomTabs(model, hub, { hub.onlyDms = false; hub.onlyUnread = false; openMenu() }, { hub.onlyDms = true; openMenu() })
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
    var hint by rememberSaveable { mutableStateOf(false) }
    var tried by rememberSaveable { mutableStateOf(false) } // a failed session restore at start-up is not shown on the form
    val ready = !model.busy && email.isNotBlank() && password.isNotEmpty()
    val submit = { if (ready) model.signIn(email, password) }
    val pal = LocalPal.current
    val field = OutlinedTextFieldDefaults.colors(focusedBorderColor = pal.link, unfocusedBorderColor = pal.field, focusedTextColor = pal.text, unfocusedTextColor = pal.text, focusedLabelColor = pal.link, cursorColor = pal.link)
    val shape = RoundedCornerShape(12.dp)
    // centred while there is room; with the keyboard up (or on a small phone) it scrolls instead, and the button stays in reach
    BoxWithConstraints(Modifier.fillMaxSize().background(pal.bg)) {
        val room = maxHeight
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
            Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().heightIn(min = room).padding(horizontal = 24.dp, vertical = 16.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                Logo(64.dp)
                Text("Sign in to Techomato", Modifier.padding(top = 16.dp).semantics { heading() }, color = pal.text, fontWeight = FontWeight.Black, fontSize = 26.sp, textAlign = TextAlign.Center)
                Text("Use your email address and mail password.", Modifier.padding(top = 6.dp, bottom = 24.dp), color = pal.muted, fontSize = 15.sp, textAlign = TextAlign.Center)
                OutlinedTextField(email, { email = it; model.error = "" }, Modifier.fillMaxWidth().semantics { contentType = ContentType.EmailAddress },
                    label = { Text("Email") }, placeholder = { Text("name@techomato.com") }, singleLine = true, shape = shape, colors = field,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next))
                OutlinedTextField(password, { password = it; model.error = "" }, Modifier.fillMaxWidth().padding(top = 12.dp).semantics { contentType = ContentType.Password },
                    label = { Text("Password") }, singleLine = true, shape = shape, colors = field,
                    visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = { TextButton({ show = !show }, Modifier.semantics { contentDescription = if (show) "Hide password" else "Show password" }) { Text(if (show) "Hide" else "Show", color = pal.link) } },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { submit() }))
                Text(buildAnnotatedString {
                    withLink(LinkAnnotation.Url("https://email.techomato.com/forgot-password", TextLinkStyles(SpanStyle(color = pal.link)))) { append("Forgot password?") }
                }, Modifier.align(Alignment.End).padding(top = 12.dp, bottom = 16.dp), fontSize = 14.sp)
                if (tried && model.error.isNotEmpty()) Text(model.error, Modifier.fillMaxWidth().padding(bottom = 12.dp), color = pal.errorText, textAlign = TextAlign.Center)
                if (hint && !ready && !model.busy) Text("Enter your email and password.", Modifier.fillMaxWidth().padding(bottom = 12.dp), color = pal.errorText, textAlign = TextAlign.Center)
                Button({ tried = true; if (ready) submit() else hint = true }, Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = !model.busy, shape = shape,
                    colors = ButtonDefaults.buttonColors(containerColor = pal.brand, contentColor = Color.White)) {
                    Text(if (model.busy) "Signing in…" else "Sign in", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                }
                Text("Trouble signing in? Ask your Techomato admin.", Modifier.padding(top = 16.dp), color = pal.muted, fontSize = 13.sp, textAlign = TextAlign.Center)
            }
        }
    }
}

@Composable
private fun SideRow(text: String, selected: Boolean = false, strong: Boolean = false, quiet: Boolean = false, count: Int = 0, onClick: () -> Unit, lead: @Composable (Color) -> Unit) {
    val pal = LocalPal.current
    val tint = if (selected) pal.sideActiveText else if (quiet) pal.on.copy(alpha = 0.55f) else pal.on
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp).background(if (selected) pal.sideActive else Color.Transparent, RoundedCornerShape(6.dp))
        .tap(selected = selected, onClick = onClick).padding(horizontal = 10.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
        lead(tint)
        Spacer(Modifier.width(10.dp))
        Text(text, Modifier.weight(1f), color = tint, fontWeight = if (strong) FontWeight.Bold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (count > 0) Text("$count", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold,
            modifier = Modifier.semantics { contentDescription = "$count unread" }.background(if (quiet) Color.Gray else pal.badge, RoundedCornerShape(10.dp)).padding(horizontal = 7.dp, vertical = 1.dp))
    }
}

/** What the tabs and the dialogs behind them share: the drawer's list and the phone's bottom bar are two views of one. */
private class Hub {
    var dialog by mutableStateOf("") // "dm", "channel", "browse", "search", "lists0" ... "sections"
    var settings by mutableStateOf(false) // the Settings page is up
    var pausing by mutableStateOf(false)
    var confirm by mutableStateOf(false)
    var onlyUnread by mutableStateOf(false)
    var onlyDms by mutableStateOf(false)
}

/** The dialogs the tabs, the menus and the list open. */
@Composable
private fun HubDialogs(model: ConnectModel, hub: Hub) {
    var dialog by hub::dialog
    var pausing by hub::pausing
    var confirm by hub::confirm
    if (hub.settings) SettingsPage(model, hub) // before the rest, so what it opens shows on top of it
    when (dialog) {
        "dm" -> PeopleDialog(model, "New message", setOf(), 8, "Start", { model.startDm(it) }, { dialog = "" })
        "channel" -> NewChannelDialog(model) { dialog = "" }
        "browse" -> BrowseDialog(model) { dialog = "" }
        "search" -> SearchDialog(model) { dialog = "" }
        "lists0", "lists2", "lists3", "lists4" -> ListsDialog(model, dialog.last().digitToInt()) { dialog = "" }
        "profile" -> ProfileDialog(model) { dialog = "" }
        "people" -> PeopleDirectoryDialog(model) { dialog = "" }
        "prefs" -> PreferencesDialog(model) { dialog = "" }
        "groups" -> GroupsDialog(model) { dialog = "" }
        "sections" -> SectionsDialog(model) { dialog = "" }
    }
    if (pausing) WhenDialog("Pause notifications until", { model.pauseNotifications(it) }, { pausing = false })
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text("Sign out?") },
        text = { Text("You will need your password to sign back in.") },
        confirmButton = { TextButton({ confirm = false; model.signOut() }) { Text("Sign out") } },
        dismissButton = { TextButton({ confirm = false }) { Text("Cancel") } },
    )
}

/** Everything that is not a conversation, by section. */
@Composable
private fun SettingsPage(model: ConnectModel, hub: Hub) {
    val pal = LocalPal.current
    val close = { hub.settings = false }
    val opened = remember { model.notificationOpens }
    LaunchedEffect(model.notificationOpens) { if (model.notificationOpens != opened) close() } // a tapped notification goes to its chat
    val paused = model.me.pausedNow()
    val away = model.me?.awayManual == true
    androidx.compose.ui.window.Dialog(onDismissRequest = close, properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        // a page, not a pop-up: no grey over the system bars, and their icons follow the theme
        val view = androidx.compose.ui.platform.LocalView.current
        LaunchedEffect(pal) { // once the window is on screen
            val window = (view.parent as androidx.compose.ui.window.DialogWindowProvider).window
            window.setDimAmount(0f)
            WindowCompat.getInsetsController(window, view).apply { isAppearanceLightStatusBars = pal.bg.luminance() > 0.5f; isAppearanceLightNavigationBars = pal.bg.luminance() > 0.5f }
        }
        androidx.compose.material3.Surface(Modifier.fillMaxSize(), color = pal.bg) {
            Column(Modifier.safeDrawingPadding()) {
                Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(48.dp).tap("Back") { close() }, contentAlignment = Alignment.Center) { Ic(R.drawable.ic_back, pal.text, 22.dp) }
                    Text("Settings", Modifier.padding(start = 4.dp).semantics { heading() }, color = pal.text, fontSize = 20.sp, fontWeight = FontWeight.Black)
                }
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                    @Composable fun Section(name: String) = Text(name, Modifier.padding(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 4.dp).semantics { heading() }, color = pal.muted, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    @Composable fun Item(label: String, onClick: () -> Unit) = Box(Modifier.fillMaxWidth().tap(onClick = onClick).heightIn(min = 52.dp).padding(horizontal = 20.dp), contentAlignment = Alignment.CenterStart) { Text(label, color = pal.text) }
                    val show = { d: String -> hub.dialog = d } // opens over this page, and comes back to it
                    val leave = { d: String -> close(); hub.dialog = d } // for those that can lead to a conversation

                    Section("Account")
                    Item("Your profile") { show("profile") }
                    Item(if (away) "Set yourself as active" else "Set yourself as away") { model.setAway(!away) }
                    Section("Notifications")
                    Item(if (paused) "Resume notifications" else "Pause notifications") { if (paused) model.pauseNotifications(null) else hub.pausing = true }
                    Section("Channels")
                    Item("Browse channels") { leave("browse") }
                    Item("New channel") { leave("channel") }
                    Item("Sidebar sections") { show("sections") }
                    Section("People")
                    Item("People") { leave("people") }
                    Item("User groups") { show("groups") }
                    Section("Your items")
                    Item("Saved items and activity") { leave("lists0") }
                    Section("App")
                    Item("Preferences") { show("prefs") }
                    Item("Check for updates (${model.version})") { model.checkUpdate(true) }
                    androidx.compose.material3.HorizontalDivider(Modifier.padding(top = 12.dp), color = pal.border)
                    Item("Sign out (${model.me?.displayName.orEmpty()})") { hub.confirm = true }
                }
            }
        }
    }
}

/** Home, DMs, Activity, Later and Settings; [onHome] and [onDms] decide what the first two do (the phone opens its drawer). */
@Composable
private fun BottomTabs(model: ConnectModel, hub: Hub, onHome: () -> Unit, onDms: () -> Unit) {
    val pal = LocalPal.current
    val dim = pal.dim
    var dialog by hub::dialog
    var onlyDms by hub::onlyDms
    Row(Modifier.fillMaxWidth().background(pal.chrome).padding(vertical = 6.dp)) {
            @Composable fun RowScope.Tab(icon: Int, label: String, active: Boolean, onClick: () -> Unit) {
                Column(Modifier.weight(1f).tap(role = Role.Tab, selected = active, onClick = onClick).padding(vertical = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Ic(icon, if (active) pal.on else dim, 22.dp)
                    Text(label, color = if (active) pal.on else dim, fontSize = 11.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Normal)
                }
            }
            Tab(R.drawable.ic_home, "Home", !onlyDms, onHome)
            Tab(R.drawable.ic_message, "DMs", onlyDms, onDms)
            Tab(R.drawable.ic_bell, "Activity", false) { dialog = "lists4" }
            Tab(R.drawable.ic_bookmark, "Later", false) { dialog = "lists0" }
            Tab(R.drawable.ic_settings, "Settings", false) { hub.settings = true }
        }
}

@Composable
private fun Conversations(model: ConnectModel, hub: Hub = remember { Hub() }, wide: Boolean = true, onPicked: () -> Unit = {}) {
    var dialog by hub::dialog
    var onlyUnread by hub::onlyUnread
    var onlyDms by hub::onlyDms
    if (wide) HubDialogs(model, hub) // on the phone the screen around the drawer shows them
    var closed by rememberSaveable { mutableStateOf(setOf<String>()) }
    val pal = LocalPal.current
    val dim = pal.dim
    val warn = pal.warn
    Column(Modifier.fillMaxSize().background(pal.side)) {
        Column(Modifier.fillMaxWidth().background(pal.chrome).padding(start = 12.dp, end = 12.dp, bottom = 10.dp)) {
            Row(Modifier.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Logo(26.dp)
                Text("  techomato", color = pal.on, fontWeight = FontWeight.Black, fontSize = 18.sp)
                Text(" connect", color = pal.on, fontSize = 18.sp)
            }
            Row(Modifier.fillMaxWidth().heightIn(min = 38.dp).background(pal.on.copy(alpha = 0.18f), RoundedCornerShape(6.dp)).tap("Search Techomato") { dialog = "search" }.padding(horizontal = 10.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Ic(R.drawable.ic_search, dim, 16.dp)
                Text("  Search Techomato", color = dim, fontSize = 14.sp)
            }
        }
        if (!model.online) Text("Reconnecting… new messages may be late", Modifier.padding(horizontal = 16.dp, vertical = 4.dp), color = warn, style = MaterialTheme.typography.labelMedium)
        if (model.error.isNotEmpty()) Text(model.error, Modifier.padding(horizontal = 16.dp), color = warn)
        val shown = model.conversations.filter { (!onlyUnread || it.unread > 0) && (!onlyDms || it.kind != "channel") }
        LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
            item(key = "new") {
                Row(Modifier.fillMaxWidth().padding(8.dp).background(pal.on.copy(alpha = 0.16f), RoundedCornerShape(6.dp)).tap("New message") { dialog = "dm" }.padding(vertical = 10.dp),
                    horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                    Ic(R.drawable.ic_compose, pal.on, 18.dp)
                    Text("  New message", color = pal.on, fontWeight = FontWeight.Bold)
                }
            }
            item(key = "unreads") { SideRow("All unreads", selected = onlyUnread, strong = true, onClick = { onlyUnread = !onlyUnread }) { Ic(R.drawable.ic_inbox, it, 18.dp) } }
            item(key = "threads") { SideRow("Threads", onClick = { dialog = "lists3" }) { Ic(R.drawable.ic_threads, it, 18.dp) } }
            item(key = "drafts") { SideRow("Drafts & sent", onClick = { dialog = "lists2" }) { Ic(R.drawable.ic_send, it, 18.dp) } }
            item(key = "people") { SideRow("People groups", onClick = { dialog = "groups" }) { Ic(R.drawable.ic_people, it, 18.dp) } }
            if (model.conversations.isEmpty()) item(key = "empty") { Text("No conversations yet.", Modifier.padding(16.dp), color = dim) }
            for ((heading, rows) in sidebarBlocks(shown, model.sections)) {
                val isChannels = heading == "Channels"
                val isDms = heading == "Direct messages"
                if (rows.isEmpty() && !isChannels && !isDms) continue
                val open = heading !in closed
                item(key = "h-$heading") {
                    Row(Modifier.fillMaxWidth().tap(selected = open, onClick = { closed = if (open) closed + heading else closed - heading }).padding(start = 16.dp, top = 14.dp, bottom = 4.dp, end = 16.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Ic(R.drawable.ic_chevron, dim, 14.dp, Modifier.rotate(if (open) 0f else -90f))
                        Text("  $heading", color = pal.on, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }
                }
                if (open) items(rows, key = { it.id }) { c ->
                    // a muted conversation stays quiet: not bold, dim count
                    val label = if (c.kind == "channel") c.name.orEmpty() else title(c, model)
                    SideRow(label, selected = model.open == c.id, strong = c.unread > 0 && !c.muted, quiet = c.muted, count = c.unread, onClick = { model.open(c.id); onPicked() }) { tint ->
                        if (c.kind == "channel") Ic(if (c.isPrivate) R.drawable.ic_lock else R.drawable.ic_hash, tint, 18.dp) else Avatar(label, 22.dp, model.dot(c.memberIds.firstOrNull { it != model.me?.id } ?: c.memberIds.firstOrNull() ?: 0L))
                    }
                }
                if (open && isChannels) item(key = "add-channels") { SideRow("Add channels", quiet = true, onClick = { dialog = "browse" }) { Ic(R.drawable.ic_plus, it, 18.dp) } }
                if (open && isDms) item(key = "add-dm") { SideRow("Message a coworker", quiet = true, onClick = { dialog = "dm" }) { Ic(R.drawable.ic_plus, it, 18.dp) } }
            }
            item(key = "section") { SideRow("Create a section", quiet = true, onClick = { dialog = "sections" }) { Ic(R.drawable.ic_plus, it, 18.dp) } }
        }
        if (wide) BottomTabs(model, hub, { onlyDms = false; onlyUnread = false }, { onlyDms = !onlyDms })
    }
}

/** The capital letter and one of six colour slots for a name's avatar; the same name always gives the same pair. */
internal fun avatarOf(name: String): Pair<Char, Int> =
    (name.firstOrNull { it.isLetterOrDigit() }?.uppercaseChar() ?: '?') to name.sumOf { it.code } % 6

/** "840 B", "12 KB", "3.4 MB". */
internal fun sizeLabel(bytes: Long): String = when {
    bytes < 1024 -> "$bytes B"
    bytes < 1024 * 1024 -> "${(bytes + 512) / 1024} KB"
    else -> "%.1f MB".format(java.util.Locale.ROOT, bytes / (1024.0 * 1024.0))
}

private val clock = DateTimeFormatter.ofLocalizedTime(java.time.format.FormatStyle.SHORT) // 9:54 PM or 21:54, as the phone's language does it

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
    var card by remember { mutableStateOf(false) }
    if (card) ProfileCardDialog(model, m.userId) { card = false }
    var forwarding by remember { mutableStateOf(false) }
    if (forwarding) ForwardDialog(model, m) { forwarding = false }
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
        Row(Modifier.fillMaxWidth().padding(top = if (header) 4.dp else 0.dp).combinedClickable(onClick = {}, onLongClick = { menu = true })) {
          if (header) Box(Modifier.tap("Profile of ${model.people[m.userId] ?: "someone"}") { card = true }) { Avatar(model.people[m.userId] ?: "Someone") } else Spacer(Modifier.size(36.dp))
          Spacer(Modifier.width(10.dp))
          Column(Modifier.weight(1f)) {
            if (header) Row(verticalAlignment = Alignment.CenterVertically) {
                Text(model.people[m.userId] ?: "Someone", fontWeight = FontWeight.Black, fontSize = 15.sp)
                at(m)?.let { Text("  " + clock.format(it), fontSize = 12.sp, color = muted) }
                Spacer(Modifier.weight(1f))
                Box(Modifier.size(width = 48.dp, height = 32.dp).tap("Message actions") { menu = true }, contentAlignment = Alignment.Center) { Ic(R.drawable.ic_dots, muted, 18.dp) }
            }
            if (m.body.isNotEmpty()) MessageText(m.body, model.people, LocalPal.current)
            for (f in m.files) {
                val bitmap = model.images[f.id]
                if (f.mime.startsWith("image/")) {
                    LaunchedEffect(f.id) { model.loadImage(f) }
                    if (bitmap != null) Image(bitmap, f.name, Modifier.padding(top = 4.dp).widthIn(max = 280.dp).heightIn(max = 280.dp).clickable(onClickLabel = "Open picture") { model.viewing = f })
                    else Text("Loading picture…", style = MaterialTheme.typography.bodySmall, color = muted)
                } else TextButton({ model.download(f) }) { Text("${f.name} (${sizeLabel(f.size)})") }
            }
            m.preview?.let { p ->
                val uri = LocalUriHandler.current
                Column(Modifier.padding(top = 6.dp).fillMaxWidth().border(1.dp, LocalPal.current.border, RoundedCornerShape(8.dp)).padding(10.dp)) {
                    Row(verticalAlignment = Alignment.Top) {
                        Column(Modifier.weight(1f)) {
                            p.site?.let { Text(it, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = muted) }
                            p.title?.let { Text(it, Modifier.clickable { runCatching { uri.openUri(p.url) } }, color = LocalPal.current.link, fontWeight = FontWeight.Bold) }
                            p.description?.let { Text(snippet(it, 200), fontSize = 14.sp) }
                        }
                        if (mine) Box(Modifier.size(32.dp).tap("Remove preview") { model.removePreview(m) }, contentAlignment = Alignment.Center) { Ic(R.drawable.ic_close, muted, 16.dp) }
                    }
                }
            }
            if (m.kept) Text("Kept: not deleted after 30 days", style = MaterialTheme.typography.bodySmall, color = muted)
            if (m.edited) Text("(edited)", style = MaterialTheme.typography.bodySmall, color = muted)
            if (pinned) Text("(pinned)", style = MaterialTheme.typography.bodySmall, color = muted)
            if (m.reactions.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()).padding(top = 2.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (r in m.reactions) {
                    val on = model.me?.id in r.userIds
                    Box(Modifier.minimumInteractiveComponentSize().tap("${r.emoji} ${r.count}", selected = on) { model.react(m, r.emoji) }) {
                        Text("${r.emoji} ${r.count}", Modifier.heightIn(min = 32.dp)
                            .background(if (on) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(16.dp))
                            .border(1.dp, if (on) LocalPal.current.link else Color.Transparent, RoundedCornerShape(16.dp))
                            .padding(horizontal = 10.dp, vertical = 6.dp), style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
            if (!inThread && m.replyCount > 0) TextButton({ model.openThread(m) }) {
                Text("${m.replyCount} ${if (m.replyCount == 1) "reply" else "replies"}", color = LocalPal.current.link)
            }
          }
        }
        DropdownMenu(menu, { menu = false }) {
            Row(Modifier.horizontalScroll(rememberScrollState())) {
                for (e in quick) TextButton({ menu = false; model.react(m, e) }) { Text(e) }
            }
            DropdownMenuItem({ Text("More reactions…") }, { menu = false; more = true })
            if (!inThread) DropdownMenuItem({ Text("Reply in thread") }, { menu = false; model.openThread(m) })
            DropdownMenuItem({ Text("Copy text") }, { menu = false; clipboard.setText(AnnotatedString(m.body)) })
            DropdownMenuItem({ Text("Copy link") }, { menu = false; clipboard.setText(AnnotatedString(model.webLink(m))) })
            DropdownMenuItem({ Text("Forward message") }, { menu = false; forwarding = true })
            if (!inThread) DropdownMenuItem({ Text(if (pinned) "Unpin from conversation" else "Pin to conversation") }, { menu = false; model.pin(m, !pinned) })
            DropdownMenuItem({ Text(if (saved) "Remove from saved" else "Save for later") }, { menu = false; model.save(m, !saved) })
            DropdownMenuItem({ Text("Remind me about this") }, { menu = false; reminding = true })
            DropdownMenuItem({ Text(if (m.kept) "Stop keeping message" else "Keep message") }, { menu = false; model.keep(m, !m.kept) })
            if (!inThread && (m.parentId == null || m.alsoInChannel)) DropdownMenuItem({ Text("Mark unread") }, { menu = false; model.markUnread(m) })
            if (mine) {
                DropdownMenuItem({ Text("Edit message") }, { menu = false; model.editing = m })
                DropdownMenuItem({ Text("Delete message") }, { menu = false; confirm = true })
            }
        }
    }
}

/** A picture full screen: pinch to zoom, drag to move, back or the cross to close; saving it is a button. */
@Composable
private fun ImagePreview(model: ConnectModel, f: FileRef, close: () -> Unit) {
    androidx.compose.ui.window.Dialog(onDismissRequest = close, properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        val view = androidx.compose.ui.platform.LocalView.current
        LaunchedEffect(Unit) { // white system bar icons on the black page
            val window = (view.parent as androidx.compose.ui.window.DialogWindowProvider).window
            WindowCompat.getInsetsController(window, view).apply { isAppearanceLightStatusBars = false; isAppearanceLightNavigationBars = false }
        }
        var scale by remember { mutableStateOf(1f) }
        var offset by remember { mutableStateOf(androidx.compose.ui.geometry.Offset.Zero) }
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            // shortcut: shows the copy already loaded (at most 1200 px wide); Download gets the original
            model.images[f.id]?.let { bitmap ->
                Image(bitmap, f.name, Modifier.fillMaxSize()
                    .pointerInput(Unit) {
                        detectTransformGestures { _, pan, zoom, _ ->
                            scale = (scale * zoom).coerceIn(1f, 6f)
                            val x = size.width * (scale - 1) / 2
                            val y = size.height * (scale - 1) / 2
                            offset = androidx.compose.ui.geometry.Offset((offset.x + pan.x).coerceIn(-x, x), (offset.y + pan.y).coerceIn(-y, y))
                        }
                    }
                    .graphicsLayer { scaleX = scale; scaleY = scale; translationX = offset.x; translationY = offset.y })
            }
            Row(Modifier.fillMaxWidth().safeDrawingPadding().background(Color.Black.copy(alpha = 0.5f)).padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(48.dp).tap("Close") { close() }, contentAlignment = Alignment.Center) { Ic(R.drawable.ic_close, Color.White, 22.dp) }
                Text(f.name, Modifier.weight(1f).padding(horizontal = 4.dp), color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                TextButton({ model.download(f) }) { Text("Download", color = Color.White) }
            }
        }
    }
}

@Composable
private fun ColumnScope.Chat(model: ConnectModel, wide: Boolean, onMenu: () -> Unit = {}) {
    BackHandler(enabled = !wide) { onMenu() } // back opens the list, as it used to go back to it
    val id = model.open!!
    val list = model.messages[id].orEmpty().filter { !it.deleted }
    val state = key(id) { rememberLazyListState() }
    var tf by rememberSaveable(id, stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue("")) }
    val draft = tf.text
    val setDraft = { v: String -> tf = TextFieldValue(v, TextRange(v.length)) }
    // Start at the first unread, else the latest; then follow new messages only when at the bottom or when it is my own.
    var placed by rememberSaveable(id, model.visit) { mutableStateOf(false) } // saved, so turning the phone keeps the place
    var stick by rememberSaveable(id) { mutableStateOf(true) }
    val older = if (model.hasOlder[id] == true) 1 else 0 // the "Load earlier messages" row comes first
    suspend fun toEnd() = state.scrollToItem(list.lastIndex + older, 100_000) // clamped to the very end
    LaunchedEffect(model.arrived, list.size) {
        if (list.isEmpty()) return@LaunchedEffect
        if (!placed && model.arrived == id) {
            placed = true
            val after = model.dividerAfter
            val unread = if (after == null) -1 else list.indexOfFirst { it.id > after && it.userId != model.me?.id }
            if (unread >= 0) { stick = false; state.scrollToItem(unread + older) } else { stick = true; toEnd() }
        } else if (stick || list.last().userId == model.me?.id) toEnd()
    }
    LaunchedEffect(state) {
        androidx.compose.runtime.snapshotFlow { state.isScrollInProgress }.collect { if (!it && state.layoutInfo.totalItemsCount > 0) stick = !state.canScrollForward }
    }
    // a picture that finishes loading grows the list; stay at the latest
    val loaded = list.sumOf { m -> m.files.count { model.images[it.id] != null } }
    LaunchedEffect(loaded) { if (stick && list.isNotEmpty()) toEnd() }
    LaunchedEffect(model.notice) { if (model.notice.isNotEmpty()) { delay(6000); model.notice = "" } }
    val conv = model.conversations.firstOrNull { it.id == id }
    var details by remember(id) { mutableStateOf(false) }
    if (details && conv != null) DetailsDialog(model, conv) { details = false }
    val pal = LocalPal.current
    val startHuddle = rememberStartHuddle(model)
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        if (!wide) Box(Modifier.size(48.dp).tap("Conversations") { onMenu() }, contentAlignment = Alignment.Center) { Ic(R.drawable.ic_menu, pal.text, 22.dp) }
        else Spacer(Modifier.width(12.dp))
        Row(Modifier.weight(1f).tap("Channel details") { details = true }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (conv?.kind == "channel") Ic(if (conv.isPrivate) R.drawable.ic_lock else R.drawable.ic_hash, pal.text, 18.dp)
            Text(" " + conv?.let { if (it.kind == "channel") it.name.orEmpty() else title(it, model) }.orEmpty(), color = pal.text, fontWeight = FontWeight.Black, fontSize = 18.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Ic(R.drawable.ic_chevron, pal.muted, 16.dp)
        }
        val active = model.huddles[id].orEmpty().size
        if (model.call == null) Row(Modifier.heightIn(min = 48.dp).tap(if (active > 0) "Join huddle ($active)" else "Start huddle") { startHuddle(id, false) }.padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Ic(R.drawable.ic_headphones, if (active > 0) pal.primary else pal.text, 22.dp)
            if (active > 0) Text(" $active", color = pal.primary, fontWeight = FontWeight.Bold)
        }
        if (model.call == null) Box(Modifier.size(48.dp).tap(if (active > 0) "Join with video" else "Start video huddle") { startHuddle(id, true) }, contentAlignment = Alignment.Center) {
            Ic(R.drawable.ic_video, pal.text, 22.dp)
        }
        Box(Modifier.size(48.dp).tap("Details") { details = true }, contentAlignment = Alignment.Center) { Ic(R.drawable.ic_info, pal.text, 22.dp) }
    }
    if (conv != null && conv.topic.isNotEmpty()) Text(conv.topic, Modifier.padding(horizontal = 16.dp, vertical = 2.dp), style = MaterialTheme.typography.bodySmall, color = pal.muted)
    // under a one-to-one chat's name: when they were last here
    val other = conv?.takeIf { it.kind == "dm" && it.memberIds.size == 2 }?.memberIds?.firstOrNull { it != model.me?.id }
    if (other != null && model.dot(other) == "offline") LastSeen(model.directory[other]?.lastSeenAt.orEmpty(), Modifier.padding(horizontal = 16.dp, vertical = 2.dp), MaterialTheme.typography.bodySmall)
    HorizontalDivider(color = pal.border)
    val today = LocalDate.now(ZoneId.systemDefault())
    val joinAt = if (model.call != null || model.huddles[id].isNullOrEmpty()) null else list.lastOrNull { it.kind.startsWith("huddle") }?.takeIf { it.kind == "huddle_started" }?.id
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
                    Box(Modifier.fillMaxWidth().padding(vertical = 10.dp), contentAlignment = Alignment.Center) {
                        Text(dayLabel(when_.toLocalDate(), today), Modifier.border(1.dp, pal.border, RoundedCornerShape(16.dp)).padding(horizontal = 12.dp, vertical = 3.dp),
                            fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    }
                }
                val after = model.dividerAfter
                if (after != null && m.id > after && (prev == null || prev.id <= after) && m.userId != model.me?.id) {
                    Text("New messages", Modifier.fillMaxWidth().padding(vertical = 6.dp), color = LocalPal.current.errorText,
                        style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center)
                }
                if (m.system) Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(m.body, Modifier.weight(1f, fill = false).padding(vertical = 4.dp), style = MaterialTheme.typography.bodySmall)
                    if (m.id == joinAt) Button({ startHuddle(id, false) }, Modifier.padding(start = 12.dp)) { Text("Join huddle") }
                }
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
        if (scheduling) WhenDialog("Send this later", { at -> model.schedule(id, draft.trim(), at); setDraft("") }, { scheduling = false })
        val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri -> if (uri != null) model.attach(id, uri) }
        var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
        LaunchedEffect(Unit) { while (true) { delay(1000); now = System.currentTimeMillis() } }
        val typers = model.whoIsTyping(id, now)
        if (showEmoji) EmojiPicker({ tf = wrapSelection(tf, it, ""); showEmoji = false }, { showEmoji = false })
        if (typers.isNotEmpty()) Text(typingLine(typers), Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall)
        if (model.notice.isNotEmpty()) Text(model.notice, Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall)
        for (f in files) Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("${f.name} (${sizeLabel(f.size)})", Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
            TextButton({ model.unattach(id, f) }) { Text("Remove") }
        }
        if (id in model.uploading) Text("Uploading…", Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall)
        val can = (draft.isNotBlank() || files.isNotEmpty()) && id !in model.uploading
        var sendMenu by remember { mutableStateOf(false) }
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp).border(1.dp, pal.field, RoundedCornerShape(8.dp))) {
            FormatTools(tf) { tf = it }
            TextField(tf, { tf = it; if (it.text.isNotEmpty()) model.typingNotice(id) }, Modifier.fillMaxWidth(),
                placeholder = { Text("Message " + conv?.let { if (it.kind == "channel") "#" + it.name.orEmpty() else title(it, model) }.orEmpty(), color = pal.muted) }, maxLines = 5,
                colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent,
                    focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
            Row(Modifier.padding(start = 4.dp, end = 8.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Tool(R.drawable.ic_paperclip, "Attach a file") { picker.launch("*/*") }
                Tool(R.drawable.ic_smile, "Emoji") { showEmoji = true }
                Tool(R.drawable.ic_at, "Mention someone") { tf = wrapSelection(tf, "@", "") }
                Spacer(Modifier.weight(1f))
                Box {
                    Box(Modifier.size(48.dp).tap("More ways to send") { sendMenu = true }, contentAlignment = Alignment.Center) { Ic(R.drawable.ic_chevron, pal.muted, 16.dp) }
                    DropdownMenu(sendMenu, { sendMenu = false }) {
                        DropdownMenuItem({ Text("Send later…") }, { sendMenu = false; scheduling = true }, enabled = draft.isNotBlank() && files.isEmpty())
                    }
                }
                Box(Modifier.size(48.dp).tap("Send", enabled = can) {
                    val text = draft.trim()
                    setDraft("")
                    model.send(text) { if (tf.text.isEmpty()) setDraft(text) }
                }, contentAlignment = Alignment.Center) {
                    Box(Modifier.size(width = 40.dp, height = 32.dp).background(if (can) pal.primary else pal.raised, RoundedCornerShape(6.dp)), contentAlignment = Alignment.Center) {
                        Ic(R.drawable.ic_send, if (can) Color.White else pal.muted, 18.dp)
                    }
                }
            }
        }
    }
}

@Composable
private fun Tool(icon: Int, desc: String, act: () -> Unit) =
    Box(Modifier.size(48.dp).tap(desc, onClick = act), contentAlignment = Alignment.Center) { Ic(icon, LocalPal.current.muted, 20.dp) }

/** The markdown toolbar above a message box: bold, italic, link, lists, code. */
@Composable
private fun FormatTools(tf: TextFieldValue, set: (TextFieldValue) -> Unit) =
    Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Tool(R.drawable.ic_bold, "Bold") { set(wrapSelection(tf, "**", "**")) }
        Tool(R.drawable.ic_italic, "Italic") { set(wrapSelection(tf, "*", "*")) }
        Tool(R.drawable.ic_strike, "Strikethrough") { set(wrapSelection(tf, "~~", "~~")) }
        Tool(R.drawable.ic_link, "Link") { set(wrapSelection(tf, "[", "](https://)")) }
        Tool(R.drawable.ic_list, "Bulleted list") { set(linePrefix(tf, "- ")) }
        Tool(R.drawable.ic_olist, "Numbered list") { set(linePrefix(tf, "1. ")) }
        Tool(R.drawable.ic_quote, "Quote") { set(linePrefix(tf, "> ")) }
        Tool(R.drawable.ic_code, "Code") { set(wrapSelection(tf, "`", "`")) }
        Tool(R.drawable.ic_codeblock, "Code block") { set(wrapSelection(tf, "```\n", "\n```")) }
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
    var tf by rememberSaveable(parent.id, stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue("")) }
    val draft = tf.text
    var also by remember(parent.id) { mutableStateOf(false) }
    val replies = model.replies.filter { !it.deleted }
    Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(48.dp).tap("Back") { model.closeThread() }, contentAlignment = Alignment.Center) { Ic(R.drawable.ic_back, LocalPal.current.text, 22.dp) }
        Text("Thread", fontWeight = FontWeight.Black, fontSize = 18.sp)
        model.conversations.firstOrNull { it.id == parent.conversationId }?.let { Text("  " + title(it, model), color = LocalPal.current.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false)) }
        Spacer(Modifier.weight(1f))
        val follows = model.following[parent.id] ?: (parent.userId == model.me?.id || model.me?.id in parent.replyUserIds)
        androidx.compose.material3.OutlinedButton({ model.follow(parent, !follows) }, shape = RoundedCornerShape(6.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp)) { Text(if (follows) "Unfollow" else "Follow", color = LocalPal.current.text) }
    }
    LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp)) {
        item(key = "parent") {
            MessageRow(model, parent, header = true, inThread = true)
            Text("${replies.size} ${if (replies.size == 1) "reply" else "replies"}", Modifier.padding(vertical = 8.dp), style = MaterialTheme.typography.labelLarge)
        }
        items(replies, key = { it.id }) { r -> Column(Modifier.padding(vertical = 2.dp)) { MessageRow(model, r, header = true, inThread = true) } }
    }
    if (model.error.isNotEmpty()) Text(model.error, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp))
    val pal = LocalPal.current
    val can = draft.isNotBlank()
    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp).border(1.dp, pal.field, RoundedCornerShape(8.dp))) {
        FormatTools(tf) { tf = it }
        Row(verticalAlignment = Alignment.Bottom) {
            TextField(tf, { tf = it }, Modifier.weight(1f), placeholder = { Text("Message reply", color = pal.muted) }, maxLines = 5,
                colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent,
                    focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
            Box(Modifier.size(48.dp).tap("Send reply", enabled = can) {
                val text = draft.trim()
                tf = TextFieldValue("")
                model.sendReply(text, also) { if (tf.text.isEmpty()) tf = TextFieldValue(text, TextRange(text.length)) }
            }, contentAlignment = Alignment.Center) {
                Box(Modifier.size(width = 40.dp, height = 32.dp).background(if (can) pal.primary else pal.raised, RoundedCornerShape(6.dp)), contentAlignment = Alignment.Center) {
                    Ic(R.drawable.ic_send, if (can) Color.White else pal.muted, 18.dp)
                }
            }
        }
    }
    val chan = model.conversations.firstOrNull { it.id == parent.conversationId }
    if (chan?.kind == "channel") Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(horizontal = 12.dp).toggleable(also, role = Role.Checkbox) { also = it }, verticalAlignment = Alignment.CenterVertically) {
        androidx.compose.material3.Checkbox(also, null); Text("  Also send to #${chan.name.orEmpty()}")
    }
}
