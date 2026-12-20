package com.techomato.connect

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp

/** A run of message text with one look. */
internal data class Span(
    val text: String, val bold: Boolean = false, val italic: Boolean = false, val strike: Boolean = false,
    val code: Boolean = false, val mention: Boolean = false, val link: String? = null,
)

/** One line of a formatted message. */
internal sealed interface Line {
    data class Text(val spans: List<Span>) : Line
    data class Quote(val spans: List<Span>) : Line
    data class Item(val marker: String, val spans: List<Span>) : Line
    data class Code(val text: String) : Line
}

private class Mark(val used: Int, val style: Span? = null, val inner: String = "", val text: String? = null, val link: String? = null, val code: Boolean = false, val mention: Boolean = false)

private val safeLink = listOf("http://", "https://", "mailto:")

private fun mark(r: String, name: (Char, Long) -> String): Mark? {
    if (r.startsWith("`")) {
        val e = r.indexOf('`', 1)
        return if (e > 1 && '\n' !in r.substring(1, e)) Mark(e + 1, text = r.substring(1, e), code = true) else null
    }
    for ((m, style) in listOf("**" to Span("", bold = true), "~~" to Span("", strike = true))) {
        if (!r.startsWith(m)) continue
        var from = 2
        while (true) {
            val e = r.indexOf(m, from).takeIf { it >= 0 } ?: return null
            if (e > 2 && !r.startsWith(m.substring(0, 1), e + 2)) return Mark(e + 2, style = style, inner = r.substring(2, e))
            from = e + 1
        }
    }
    if (r.startsWith("*")) {
        // The closing star is one that is not part of a "**" pair.
        val e = (1 until r.length).firstOrNull { r[it] == '*' && r[it - 1] != '*' && r.getOrNull(it + 1) != '*' } ?: return null
        val inner = r.substring(1, e)
        return if (e == 1 || inner.startsWith(' ') || '\n' in inner) null else Mark(e + 1, style = Span("", italic = true), inner = inner)
    }
    if (r.startsWith("[")) {
        val close = r.indexOf("](").takeIf { it > 1 } ?: return null
        val end = r.indexOf(')', close + 2).takeIf { it >= 0 } ?: return null
        val label = r.substring(1, close)
        val url = r.substring(close + 2, end)
        if ('\n' in label || ']' in label || url.any { it.isWhitespace() } || safeLink.none { url.startsWith(it) }) return null
        return Mark(end + 1, inner = label, link = url)
    }
    if (r.startsWith("http://") || r.startsWith("https://")) {
        var url = r.substring(0, r.indexOfFirst { it.isWhitespace() || it in "<>\"'`" }.let { if (it < 0) r.length else it })
        // A sentence's punctuation is not part of the address; a ")" stays when it closes a "(" in it.
        while (url.last() in ".,;:!?]}'\"*_~)" && !(url.last() == ')' && url.count { it == '(' } >= url.count { it == ')' })) url = url.dropLast(1)
        return Mark(url.length, text = url, link = url)
    }
    if (r.startsWith("<@")) {
        val e = r.indexOf('>').takeIf { it > 2 } ?: return null
        val id = r.substring(2, e).toLongOrNull() ?: return null
        return Mark(e + 1, text = "@" + name('u', id), mention = true)
    }
    if (r.startsWith("<!group:")) {
        val e = r.indexOf('>').takeIf { it > 8 } ?: return null
        val id = r.substring(8, e).toLongOrNull() ?: return null
        return Mark(e + 1, text = "@" + name('g', id), mention = true)
    }
    for (word in listOf("here", "channel")) if (r.startsWith("<!$word>")) return Mark(word.length + 3, text = "@$word", mention = true)
    return null
}

/** Bold `**x**`, italic `*x*`, strike `~~x~~`, code `` `x` ``, `[text](url)`, bare web addresses and mention tokens. */
internal fun inline(s: String, name: (Char, Long) -> String = { _, _ -> "unknown" }): List<Span> = buildList { run(s, Span(""), name, this) }

private fun run(s: String, base: Span, name: (Char, Long) -> String, out: MutableList<Span>) {
    fun add(text: String, extra: Span = Span("")) {
        if (text.isEmpty()) return
        val span = Span(text, base.bold || extra.bold, base.italic || extra.italic, base.strike || extra.strike, extra.code, extra.mention, extra.link ?: base.link)
        val last = out.lastOrNull()
        if (last != null && last.copy(text = "") == span.copy(text = "")) out[out.lastIndex] = last.copy(text = last.text + text) else out.add(span)
    }
    var at = 0
    var from = 0
    while (at < s.length) {
        val m = if (s[at] in "`*~[<h") mark(s.substring(at), name) else null
        if (m == null) { at++; continue }
        add(s.substring(from, at))
        when {
            m.style != null -> run(m.inner, base.copy(bold = base.bold || m.style.bold, italic = base.italic || m.style.italic, strike = base.strike || m.style.strike), name, out)
            m.link != null && m.text == null -> run(m.inner, base.copy(link = m.link), name, out)
            else -> add(m.text!!, Span("", code = m.code, mention = m.mention, link = m.link))
        }
        at += m.used
        from = at
    }
    add(s.substring(from))
}

private val bullet = Regex("""^\s*[-*•]\s+""")
private val numbered = Regex("""^\s*(\d{1,3})[.)]\s+""")

/** A message as lines: ``` fences become code, "> " quotes, "- " / "1. " items; everything else is text. */
internal fun lines(body: String, name: (Char, Long) -> String = { _, _ -> "unknown" }): List<Line> {
    val out = mutableListOf<Line>()
    val it = body.split('\n').iterator()
    while (it.hasNext()) {
        val l = it.next()
        val n = numbered.find(l)
        when {
            l.startsWith("```") -> {
                val code = mutableListOf<String>()
                while (it.hasNext()) { val c = it.next(); if (c.startsWith("```")) break; code.add(c) }
                out.add(Line.Code(code.joinToString("\n")))
            }
            l.startsWith(">") -> out.add(Line.Quote(inline(l.removePrefix(">").removePrefix(" "), name)))
            bullet.containsMatchIn(l) -> out.add(Line.Item("•", inline(l.replace(bullet, ""), name)))
            n != null -> out.add(Line.Item(n.groupValues[1] + ".", inline(l.replace(numbered, ""), name)))
            else -> out.add(Line.Text(inline(l, name)))
        }
    }
    return out
}

/** The spans as styled text; links are tappable. */
internal fun styled(spans: List<Span>, pal: Pal): AnnotatedString = buildAnnotatedString {
    for (s in spans) {
        val style = SpanStyle(
            fontWeight = if (s.bold) FontWeight.Bold else if (s.mention) FontWeight.SemiBold else null, fontStyle = if (s.italic) FontStyle.Italic else null,
            textDecoration = if (s.strike) TextDecoration.LineThrough else null,
            fontFamily = if (s.code) FontFamily.Monospace else null,
            color = if (s.mention) pal.text else if (s.code) pal.errorText else androidx.compose.ui.graphics.Color.Unspecified,
            background = if (s.mention) pal.link.copy(alpha = 0.16f) else if (s.code) pal.raised else androidx.compose.ui.graphics.Color.Unspecified,
        )
        val link = s.link
        if (link != null) withLink(LinkAnnotation.Url(link, TextLinkStyles(style.copy(color = pal.link, textDecoration = TextDecoration.Underline)))) { append(s.text) }
        else withStyle(style) { append(s.text) }
    }
}

/** A message's text drawn with its formatting. */
@Composable
internal fun MessageText(body: String, people: Map<Long, String>, pal: Pal) {
    Column {
        for (line in lines(body) { k, id -> if (k == 'u') people[id] ?: "unknown" else "group" }) when (line) {
            is Line.Text -> Text(styled(line.spans, pal))
            is Line.Quote -> Row { Text("▎ ", color = pal.muted); Text(styled(line.spans, pal)) }
            is Line.Item -> Row { Text(line.marker + " "); Text(styled(line.spans, pal)) }
            is Line.Code -> Text(line.text, fontFamily = FontFamily.Monospace, modifier = Modifier.background(pal.field, RoundedCornerShape(4.dp)).padding(6.dp))
        }
    }
}

/** "Last seen 5 min ago", for someone who is offline; empty when the server never saw them. The web app's words. */
internal fun lastSeen(iso: String, now: java.time.ZonedDateTime = java.time.ZonedDateTime.now()): String {
    val at = runCatching { java.time.Instant.parse(iso).atZone(now.zone) }.getOrNull() ?: return ""
    val min = java.time.Duration.between(at, now).toMinutes()
    if (min < 1) return "Last seen just now"
    if (min < 60) return "Last seen $min min ago"
    val day = if (at.toLocalDate() == now.toLocalDate()) "today" else at.format(java.time.format.DateTimeFormatter.ofPattern("MMM d"))
    return "Last seen $day at " + at.format(java.time.format.DateTimeFormatter.ofLocalizedTime(java.time.format.FormatStyle.SHORT))
}
