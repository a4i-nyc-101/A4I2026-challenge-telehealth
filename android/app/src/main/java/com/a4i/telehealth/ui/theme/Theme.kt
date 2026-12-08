package com.a4i.telehealth.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val PrimaryBlue = Color(0xFF1D4ED8)
val MobileVanRed = Color(0xFFDC2626)
val WirelineAmber = Color(0xFFD97706)
val TabletBlue = Color(0xFF2563EB)
val KioskPurple = Color(0xFF7C3AED)
val BaselineTeal = Color(0xFF0D9488)
val SurfaceMuted = Color(0xFFF8FAFC)

fun tierColor(tier: String): Color = when (tier) {
    "mobile_van" -> MobileVanRed
    "wireline_subsidy" -> WirelineAmber
    "tablet_kit" -> TabletBlue
    "telehealth_kiosk" -> KioskPurple
    else -> BaselineTeal
}

fun gapColor(gap: Double): Color = when {
    gap < -0.8 -> Color(0xFF0F766E)
    gap < 0.0 -> Color(0xFF5EEAD4)
    gap < 1.0 -> Color(0xFFFDBA74)
    gap < 2.2 -> Color(0xFFF97316)
    else -> Color(0xFFB91C1C)
}

fun unservedColor(share: Double): Color = when {
    share < 0.10 -> Color(0xFFE2E8F0)
    share < 0.20 -> Color(0xFFFDE68A)
    share < 0.35 -> Color(0xFFF59E0B)
    else -> Color(0xFFDC2626)
}

private val LightColorScheme = lightColorScheme(
    primary = PrimaryBlue,
    secondary = BaselineTeal,
    error = MobileVanRed,
    background = SurfaceMuted,
    surface = Color.White,
    surfaceVariant = Color(0xFFF1F5F9),
)

@Composable
fun TelehealthEquityTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = LightColorScheme,
        content = content,
    )
}
