package com.techomato.connect

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/** The web app's colours (src/theme.css: the "slack" theme for light, "dark" for dark), so the app looks like the web app. */
internal class Pal(
    val chrome: Color, val side: Color, val sideActive: Color, val sideActiveText: Color, // the channel list
    val on: Color, // text and icons on the chrome and the channel list: white on the dark ones, dark on the pale Light theme
    val bg: Color, val surface: Color, val raised: Color, val text: Color, val muted: Color,
    val border: Color, val field: Color,
    val primary: Color, // send, create, save
    val brand: Color, // titles
    val dim: Color, val warn: Color, // text on the channel list: secondary, and a warning that stays readable there
    val link: Color, val highlight: Color, val errorText: Color, val badge: Color, val chip: Color, val chipText: Color,
)

private val White = Color(0xFFFFFFFF)
private val Ink = Color(0xFF1D1C1D)

/** Light, the default: pale chrome, Techomato orange where Slack uses blue. */
internal val LightPal = Pal(
    chrome = Color(0xFFEBEAEB), on = Ink, dim = Color(0xB31D1C1D), warn = Color(0xFFC01343), side = Color(0xFFF8F8F8), sideActive = Color(0xFFC8452D), sideActiveText = White,
    bg = White, surface = White, raised = Color(0xFFF8F8F8), text = Ink, muted = Color(0xFF616061),
    border = Color(0xFFDDDDDD), field = Color(0xFF8D8D8D), primary = Color(0xFF007A5A), brand = Color(0xFFC8452D),
    link = Color(0xFFB03A26), highlight = Color(0xFFB03A26), errorText = Color(0xFFE01E5A), badge = Color(0xFFCD2553),
    chip = Color(0xFFFBE9E4), chipText = Ink,
)

/** Aubergine: the purple sidebar. */
internal val AubergPal = Pal(
    chrome = Color(0xFF3F0E40), on = White, dim = Color(0xB3FFFFFF), warn = Color(0xFFFFC1D3), side = Color(0xFF4A154B), sideActive = Color(0xFFEDE8ED), sideActiveText = Color(0xFF39063A),
    bg = White, surface = White, raised = Color(0xFFF8F8F8), text = Ink, muted = Color(0xFF616061),
    border = Color(0xFFDDDDDD), field = Color(0xFF8D8D8D), primary = Color(0xFF007A5A), brand = Color(0xFF611F69),
    link = Color(0xFF1264A3), highlight = Color(0xFF1164A3), errorText = Color(0xFFE01E5A), badge = Color(0xFFCD2553),
    chip = Color(0xFFE8F5FA), chipText = Ink,
)

/** Techomato: dark neutral bars, with Techomato orange. */
internal val TechomatoPal = Pal(
    chrome = Color(0xFF121316), on = White, dim = Color(0xB3FFFFFF), warn = Color(0xFFFFC1D3), side = Color(0xFF1A1B1F), sideActive = Color(0xFFC8452D), sideActiveText = White,
    bg = Color(0xFF1A1D21), surface = Color(0xFF222529), raised = Color(0xFF27292D), text = Color(0xFFD1D2D3), muted = Color(0xFFABABAD),
    border = Color(0xFF35373B), field = Color(0xFF737578), primary = Color(0xFFC8452D), brand = Color(0xFFC8452D),
    link = Color(0xFFF0806A), highlight = Color(0xFFC8452D), errorText = Color(0xFFF4729A), badge = Color(0xFFC8452D),
    chip = Color(0xFF3B2019), chipText = Color(0xFFD1D2D3),
)

/** Dark: everything dark, as Slack's dark mode. */
internal val DarkPal = Pal(
    chrome = Color(0xFF121016), on = White, dim = Color(0xB3FFFFFF), warn = Color(0xFFFFC1D3), side = Color(0xFF19171D), sideActive = Color(0xFF1164A3), sideActiveText = White,
    bg = Color(0xFF1A1D21), surface = Color(0xFF222529), raised = Color(0xFF27292D), text = Color(0xFFD1D2D3), muted = Color(0xFFABABAD),
    border = Color(0xFF35373B), field = Color(0xFF737578), primary = Color(0xFF007A5A), brand = Color(0xFF1164A3),
    link = Color(0xFF1D9BD1), highlight = Color(0xFF1164A3), errorText = Color(0xFFF4729A), badge = Color(0xFFCD2553),
    chip = Color(0xFF1F3744), chipText = Color(0xFFD1D2D3),
)

/** The web app's themes (src/theme.ts), in the order Preferences lists them. */
internal class Theme(val id: String, val name: String, val pal: Pal, val dark: Boolean)
internal val Themes = listOf(Theme("light", "Light", LightPal, false), Theme("slack", "Aubergine", AubergPal, false), Theme("techomato", "Techomato", TechomatoPal, true), Theme("dark", "Dark", DarkPal, true))
internal fun themeOf(id: String) = Themes.firstOrNull { it.id == id } ?: Themes[0] // an old "system" falls back to the default

internal val LocalPal = staticCompositionLocalOf { LightPal }

internal fun scheme(p: Pal, dark: Boolean): ColorScheme =
    if (dark) darkColorScheme(
        primary = p.primary, onPrimary = Color.White, primaryContainer = p.chip, onPrimaryContainer = p.chipText,
        secondary = p.highlight, tertiary = p.link, background = p.bg, onBackground = p.text, surface = p.surface, onSurface = p.text,
        surfaceVariant = p.raised, onSurfaceVariant = p.muted, outline = p.field, outlineVariant = p.border, error = p.errorText,
    ) else lightColorScheme(
        primary = p.primary, onPrimary = Color.White, primaryContainer = p.chip, onPrimaryContainer = p.chipText,
        secondary = p.highlight, tertiary = p.link, background = p.bg, onBackground = p.text, surface = p.surface, onSurface = p.text,
        surfaceVariant = p.raised, onSurfaceVariant = p.muted, outline = p.field, outlineVariant = p.border, error = p.errorText,
    )
