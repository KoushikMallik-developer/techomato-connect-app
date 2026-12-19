package com.techomato.connect

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.unit.Dp
import io.livekit.android.renderer.TextureViewRenderer
import io.livekit.android.room.track.VideoTrack
import livekit.org.webrtc.RendererCommon
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

/** How long a call rings, as on the web. */

private fun Context.may(permission: String) = checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

/** Starts a huddle (with my camera on for a video one) after asking for what is missing; a refused microphone still lets you listen. */
@Composable
internal fun rememberStartHuddle(model: ConnectModel): (Long, Boolean) -> Unit {
    val context = LocalContext.current
    var pending by remember { mutableStateOf<Pair<Long, Boolean>?>(null) }
    fun start(id: Long, video: Boolean) = model.startHuddle(id, context.may(Manifest.permission.RECORD_AUDIO), video)
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        pending?.let { (id, video) -> start(id, video) }
        pending = null
    }
    return { id, video ->
        val missing = listOfNotNull(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA.takeIf { video }).filterNot { context.may(it) }
        if (missing.isEmpty()) start(id, video) else { pending = id to video; ask.launch(missing.toTypedArray()) }
    }
}

/** My camera and my screen, on or off. */
@Composable
private fun ShareButtons(model: ConnectModel, call: Call, color: Color = Color.Unspecified) {
    val context = LocalContext.current
    val askCamera = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { model.setCamera(true) } // says so if refused
    val askScreen = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK) model.shareScreen(result.data)
    }
    TextButton({
        if (call.camera || context.may(Manifest.permission.CAMERA)) model.setCamera(!call.camera) else askCamera.launch(Manifest.permission.CAMERA)
    }, enabled = call.connected) { Text(if (call.camera) "Stop video" else "Video", color = color) }
    TextButton({
        if (call.sharing) model.shareScreen(null) else askScreen.launch(context.getSystemService(MediaProjectionManager::class.java).createScreenCaptureIntent())
    }, enabled = call.connected) { Text(if (call.sharing) "Stop sharing" else "Share screen", color = color) }
}

/** The bar shown over every screen while I am in a huddle. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun HuddleStrip(model: ConnectModel) {
    val call = model.call ?: return
    val pal = LocalPal.current
    val place = model.conversations.firstOrNull { it.id == call.conversationId }?.let { title(it, model) }.orEmpty()
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).padding(horizontal = 16.dp, vertical = 8.dp)) {
        Text("Huddle · $place", fontWeight = FontWeight.Bold)
        Text(if (!call.connected || call.members.isEmpty()) "Connecting…" else call.members.joinToString("  ") {
            (if (it.me) "You" else it.name) + if (it.muted) " (muted)" else if (it.speaking) " ●" else ""
        }, style = MaterialTheme.typography.bodySmall, color = if (call.members.any { it.speaking && !it.muted }) pal.primary else MaterialTheme.colorScheme.onSurfaceVariant)
        if (call.note.isNotEmpty()) Text(call.note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.Center, itemVerticalAlignment = Alignment.CenterVertically) {
            TextButton({ model.muteHuddle(!call.muted) }, enabled = call.connected) { Text(if (call.muted) "Unmute" else "Mute") }
            ShareButtons(model, call)
            TextButton({ model.toggleStage() }, enabled = call.connected) { Text("Open huddle") }
            LeaveButton(model)
        }
        call.members.firstOrNull { it.screen != null }?.let { // a share is offered, never forced on me
            TextButton({ model.toggleStage() }) { Text("${if (it.me) "You are" else it.name + " is"} sharing a screen · Watch", color = pal.link) }
        }
    }
}

/** Which tile gets the big stage: the one I picked, else a shared screen, else none (everyone in a grid). "grid" means I asked for the grid. */
internal fun focusKey(keys: List<String>, screens: List<String>, pinned: String?): String? = when {
    pinned == "grid" -> null
    pinned != null && pinned in keys -> pinned
    else -> screens.firstOrNull()
}

private class Tile(val key: String, val name: String, val track: VideoTrack?, val screen: Boolean, val speaking: Boolean, val muted: Boolean)

private fun tiles(members: List<Member>): List<Tile> =
    members.filter { it.screen != null }.map { Tile(it.id + ":screen", it.name + " (screen)", it.screen, true, false, false) } +
        members.map { Tile(it.id + ":camera", if (it.me) "You" else it.name, it.camera, false, it.speaking && !it.muted, it.muted) }

/** A picture of a camera or shared screen. A screen is never cropped; a camera fills its tile. */
@Composable
private fun VideoView(model: ConnectModel, track: VideoTrack, fit: Boolean, mirror: Boolean, modifier: Modifier) {
    var view by remember { mutableStateOf<TextureViewRenderer?>(null) }
    AndroidView(
        factory = { c -> TextureViewRenderer(c).also { model.initRenderer(it); view = it } },
        modifier = modifier,
        update = { it.setMirror(mirror); it.setScalingType(if (fit) RendererCommon.ScalingType.SCALE_ASPECT_FIT else RendererCommon.ScalingType.SCALE_ASPECT_FILL) },
        onRelease = { it.release() },
    )
    DisposableEffect(track, view) {
        val v = view
        if (v != null) track.addRenderer(v)
        onDispose { if (v != null) track.removeRenderer(v) }
    }
}

@Composable
private fun TileView(model: ConnectModel, t: Tile, big: Boolean, modifier: Modifier, onClick: (() -> Unit)?) {
    val pal = LocalPal.current
    Box(
        modifier.clip(RoundedCornerShape(12.dp)).background(if (t.screen) pal.raised else pal.surface)
            .border(1.dp, pal.border, RoundedCornerShape(12.dp))
            .then(if (t.speaking) Modifier.border(3.dp, pal.primary, RoundedCornerShape(12.dp)) else Modifier)
            .then(if (onClick != null) Modifier.tap("Focus ${t.name}" + if (t.speaking) ", speaking" else "", onClick = onClick) else Modifier.semantics { contentDescription = t.name + if (t.speaking) ", speaking" else "" }),
        contentAlignment = Alignment.Center,
    ) {
        if (t.track != null) VideoView(model, t.track, fit = t.screen || big, mirror = t.key == "me:camera", Modifier.fillMaxSize()) // my own face as in a mirror
        else Avatar(t.name, if (big) 96.dp else 44.dp)
        Text(
            if (t.muted) "${t.name} · muted" else t.name, color = pal.on, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
            modifier = Modifier.align(Alignment.BottomStart).padding(8.dp).background(pal.chrome.copy(alpha = 0.8f), RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 2.dp),
        )
    }
}

/** The huddle window: the shared screen (or whoever I pick) big, everyone else in a strip, and a full-screen button. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun HuddleStage(model: ConnectModel) {
    val call = model.call ?: return
    val activity = LocalContext.current as? android.app.Activity
    val all = tiles(call.members)
    val focus = focusKey(all.map { it.key }, all.filter { it.screen }.map { it.key }, model.stagePick)
    val max = model.maximized
    val screenOnStage = all.firstOrNull { it.key == focus }?.screen == true
    DisposableEffect(max, screenOnStage) { // full screen hides the system bars and turns the phone sideways
        val w = activity?.window
        val bars = w?.let { androidx.core.view.WindowCompat.getInsetsController(it, it.decorView) }
        if (max) { bars?.hide(androidx.core.view.WindowInsetsCompat.Type.systemBars()); if (screenOnStage) activity?.requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE }
        onDispose { bars?.show(androidx.core.view.WindowInsetsCompat.Type.systemBars()); activity?.requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
    }
    androidx.activity.compose.BackHandler { if (max) model.maximized = false else model.toggleStage() }
    Column(Modifier.fillMaxSize().background(LocalPal.current.bg).padding(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (call.note.isNotEmpty()) Text(call.note, style = MaterialTheme.typography.bodySmall, color = LocalPal.current.errorText)
        if (max) Row(Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) { // the controls stay in reach in every full-screen view
            StageButton(if (call.muted) "Unmute" else "Mute") { model.muteHuddle(!call.muted) }
            if (focus != null && all.size > 1) StageButton("Show everyone") { model.stagePick = "grid" }
            StageButton("Exit full screen") { model.maximized = false }
            StageButton("Leave") { model.leaveHuddle() }
            if (focus != null) all.filter { it.key != focus }.forEach { t -> StageButton(t.name) { model.stagePick = t.key } } // switch focus without leaving full screen
        }
        val main = all.firstOrNull { it.key == focus }
        if (main != null) {
            Box(Modifier.weight(1f).fillMaxWidth()) {
                TileView(model, main, true, Modifier.fillMaxSize(), null)
                if (!max) Row(Modifier.align(Alignment.TopEnd).padding(8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (all.size > 1) StageButton("Show everyone") { model.stagePick = "grid" }
                    Box(Modifier.size(48.dp).background(LocalPal.current.chrome.copy(alpha = 0.8f), RoundedCornerShape(8.dp)).tap(if (max) "Exit full screen" else "Full screen") { model.maximized = !max }, contentAlignment = Alignment.Center) {
                        Ic(R.drawable.ic_expand, LocalPal.current.on, 20.dp)
                    }
                }
            }
            if (all.size > 1 && !max) LazyRow(Modifier.fillMaxWidth().height(96.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(all.filter { it.key != focus }, key = { it.key }) { t -> TileView(model, t, false, Modifier.size(150.dp, 96.dp)) { model.stagePick = t.key } }
            }
        } else {
            val cols = if (all.size <= 1) 1 else if (all.size <= 4) 2 else 3
            Column(Modifier.weight(1f).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                all.chunked(cols).forEach { row ->
                    Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        row.forEach { t -> TileView(model, t, false, Modifier.weight(1f).fillMaxSize()) { if (all.size > 1) model.stagePick = t.key } }
                        if (row.size < cols) Box(Modifier.weight(1f))
                    }
                }
            }
        }
        if (call.note.isNotEmpty()) Text(call.note, Modifier.fillMaxWidth(), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        if (all.size <= 1 && call.connected) Text("Waiting for others to join…", Modifier.fillMaxWidth(), color = LocalPal.current.muted, style = MaterialTheme.typography.bodyMedium, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        if (!max) FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, itemVerticalAlignment = Alignment.CenterVertically) {
            TextButton({ model.muteHuddle(!call.muted) }, enabled = call.connected) { Text(if (call.muted) "Unmute" else "Mute", color = LocalPal.current.text) }
            ShareButtons(model, call, LocalPal.current.text)
            if (focus == null) TextButton({ model.maximized = true }) { Text("Full screen", color = LocalPal.current.text) }
            TextButton({ model.toggleStage() }) { Text("Back to chat", color = LocalPal.current.text) }
            LeaveButton(model)
        }
    }
}

/** White on the badge red keeps its contrast in both themes. */
@Composable
private fun LeaveButton(model: ConnectModel) =
    androidx.compose.material3.Button({ model.leaveHuddle() }, colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = LocalPal.current.badge, contentColor = Color.White)) { Text("Leave") }

@Composable
private fun StageButton(label: String, onClick: () -> Unit) =
    Text(label, color = LocalPal.current.on, style = MaterialTheme.typography.labelLarge,
        modifier = Modifier.height(48.dp).background(LocalPal.current.chrome.copy(alpha = 0.8f), RoundedCornerShape(8.dp)).tap(onClick = onClick).padding(horizontal = 12.dp, vertical = 14.dp))

/** Someone is calling me in a direct message. */
@Composable
internal fun RingDialog(model: ConnectModel, start: (Long, Boolean) -> Unit) {
    val (conversation, from) = model.ringing ?: return
    LaunchedEffect(conversation) { delay(RING_MS); if (model.ringing?.first == conversation) model.dismissRing() }
    AlertDialog(
        onDismissRequest = { model.dismissRing() },
        title = { Text("Incoming huddle") },
        text = { Text("${model.people[from] ?: "Someone"} is calling you") },
        confirmButton = { TextButton({ model.open(conversation); start(conversation, false) }, enabled = model.call == null) { Text("Join") } },
        dismissButton = { TextButton({ model.declineRing() }) { Text("Decline") } },
    )
}
