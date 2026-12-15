package com.techomato.connect

import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.Typography
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The web app's font, so the app reads like Slack. */
internal val Lato = FontFamily(Font(R.font.lato_regular, FontWeight.Normal), Font(R.font.lato_bold, FontWeight.Bold), Font(R.font.lato_black, FontWeight.Black))

internal val SlackType = with(Typography()) {
    copy(
        displayLarge = displayLarge.copy(fontFamily = Lato), displayMedium = displayMedium.copy(fontFamily = Lato), displaySmall = displaySmall.copy(fontFamily = Lato),
        headlineLarge = headlineLarge.copy(fontFamily = Lato), headlineMedium = headlineMedium.copy(fontFamily = Lato), headlineSmall = headlineSmall.copy(fontFamily = Lato),
        titleLarge = titleLarge.copy(fontFamily = Lato), titleMedium = titleMedium.copy(fontFamily = Lato), titleSmall = titleSmall.copy(fontFamily = Lato),
        bodyLarge = bodyLarge.copy(fontFamily = Lato, fontSize = 15.sp, lineHeight = 22.sp), bodyMedium = bodyMedium.copy(fontFamily = Lato, fontSize = 15.sp, lineHeight = 22.sp),
        bodySmall = bodySmall.copy(fontFamily = Lato), labelLarge = labelLarge.copy(fontFamily = Lato), labelMedium = labelMedium.copy(fontFamily = Lato),
        labelSmall = labelSmall.copy(fontFamily = Lato),
    )
}

/** A tap target a screen reader can name and operate: a role, an optional label and an optional selected state. */
internal fun Modifier.tap(desc: String? = null, role: Role = Role.Button, selected: Boolean? = null, enabled: Boolean = true, onClick: () -> Unit): Modifier =
    clickable(enabled = enabled, role = role, onClick = onClick).semantics {
        desc?.let { contentDescription = it }
        selected?.let { this.selected = it }
    }

/** One of the line icons (res/drawable/ic_*.xml, the same set as the web app). */
@Composable
internal fun Ic(res: Int, tint: Color, size: Dp = 20.dp, modifier: Modifier = Modifier) =
    Icon(painterResource(res), null, modifier.size(size), tint)

@Composable
internal fun Logo(size: Dp) = Image(painterResource(R.drawable.logo), null, Modifier.size(size))

/** The rounded-square avatar Slack shows next to a name. */
@Composable
internal fun Avatar(name: String, size: Dp = 36.dp, dot: String? = null) {
    val (initial, slot) = avatarOf(name)
    Box(Modifier.size(size)) {
        Box(Modifier.size(size).background(avatarTiles[slot], RoundedCornerShape(size / 6)), contentAlignment = Alignment.Center) {
            Text(initial.toString(), color = Color.White, fontWeight = FontWeight.Bold, fontSize = (size.value * 0.45f).sp)
        }
        if (dot != null) {
            val d = maxOf(8.dp, size * 0.34f)
            val ring = LocalPal.current.bg
            val fill = when (dot) { "online" -> Color(0xFF2BAC76); "away" -> Color(0xFFE8A800); "huddle" -> Color(0xFFE01E5A); else -> Color.Transparent }
            Box(Modifier.align(Alignment.BottomEnd).offset(d / 4, d / 4).size(d).background(ring, CircleShape).padding(1.5.dp)
                .background(fill, CircleShape).then(if (dot == "offline") Modifier.border(1.5.dp, Color(0xFF8D8D8D), CircleShape) else Modifier))
        }
    }
}

internal val avatarTiles = listOf(0xFF367C9A, 0xFF2E8B57, 0xFFB05D1C, 0xFF8A4FA8, 0xFFC0394F, 0xFF4B5BA8).map { Color(it) }

/** Put [before] and [after] round the selection (or round nothing, leaving the cursor between them). */
internal fun wrapSelection(v: TextFieldValue, before: String, after: String): TextFieldValue {
    val a = v.selection.min
    val b = v.selection.max
    val text = v.text.substring(0, a) + before + v.text.substring(a, b) + after + v.text.substring(b)
    return TextFieldValue(text, TextRange(a + before.length, b + before.length))
}

/** Start the cursor's line with [prefix] ("- ", "1. ", "> "). */
internal fun linePrefix(v: TextFieldValue, prefix: String): TextFieldValue {
    val at = v.selection.min
    val start = v.text.lastIndexOf('\n', at - 1) + 1
    return TextFieldValue(v.text.substring(0, start) + prefix + v.text.substring(start), TextRange(v.selection.start + prefix.length, v.selection.end + prefix.length))
}
