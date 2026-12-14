package com.techomato.connect

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
private const val RING_MS = 30_000L

/** Starts a huddle after asking for the microphone; a refusal still lets you listen. */
@Composable
internal fun rememberStartHuddle(model: ConnectModel): (Long) -> Unit {
    val context = LocalContext.current
    var pending by remember { mutableStateOf<Long?>(null) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pending?.let { model.startHuddle(it, granted) }
        pending = null
    }
    return { id ->
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) model.startHuddle(id, true)
        else { pending = id; ask.launch(Manifest.permission.RECORD_AUDIO) }
    }
}

/** The bar shown over every screen while I am in a huddle. */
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
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton({ model.muteHuddle(!call.muted) }, enabled = call.connected) { Text(if (call.muted) "Unmute" else "Mute") }
            TextButton({ model.leaveHuddle() }) { Text("Leave", color = pal.errorText) }
        }
    }
}

/** Someone is calling me in a direct message. */
@Composable
internal fun RingDialog(model: ConnectModel, start: (Long) -> Unit) {
    val (conversation, from) = model.ringing ?: return
    LaunchedEffect(conversation) { delay(RING_MS); if (model.ringing?.first == conversation) model.dismissRing() }
    AlertDialog(
        onDismissRequest = { model.dismissRing() },
        title = { Text("Incoming huddle") },
        text = { Text("${model.people[from] ?: "Someone"} is calling you") },
        confirmButton = { TextButton({ model.open(conversation); start(conversation) }, enabled = model.call == null) { Text("Join") } },
        dismissButton = { TextButton({ model.declineRing() }) { Text("Decline") } },
    )
}
