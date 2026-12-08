package com.a4i.telehealth.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.a4i.telehealth.data.model.StateOverviewResponse
import com.a4i.telehealth.data.model.TractRecord
import com.a4i.telehealth.ui.MapLayerMode
import com.a4i.telehealth.ui.theme.gapColor
import com.a4i.telehealth.ui.theme.tierColor
import com.a4i.telehealth.ui.theme.unservedColor
import kotlin.math.cos
import kotlin.math.min

private data class ProjectedTract(
    val tract: TractRecord,
    val rings: List<List<Pair<Double, Double>>>,
)

private data class GeoBounds(
    val minLon: Double,
    val maxLon: Double,
    val minLat: Double,
    val maxLat: Double,
)

/**
 * Interactive vector GeoJSON choropleth map built natively with Jetpack Compose Canvas.
 * Supports pinch-to-zoom, pan, tap-to-inspect census tracts, and clinic/closure overlays
 * with zero Google Maps Android API key setup required.
 */
@Composable
fun EquityMapScreen(
    overview: StateOverviewResponse,
    mode: MapLayerMode,
    showFacilities: Boolean,
    showClosures: Boolean,
    onModeChange: (MapLayerMode) -> Unit,
    onToggleFacilities: () -> Unit,
    onToggleClosures: () -> Unit,
    onSelectTract: (String) -> Unit,
) {
    val projected = remember(overview.meta.code) {
        overview.tractsGeoJson?.features.orEmpty().map { f ->
            ProjectedTract(f.properties, f.geometry.extractOuterRings())
        }
    }

    val bounds = remember(projected) {
        var minLon = Double.POSITIVE_INFINITY
        var maxLon = Double.NEGATIVE_INFINITY
        var minLat = Double.POSITIVE_INFINITY
        var maxLat = Double.NEGATIVE_INFINITY
        for (item in projected) {
            for (ring in item.rings) {
                for ((lon, lat) in ring) {
                    if (lon < minLon) minLon = lon
                    if (lon > maxLon) maxLon = lon
                    if (lat < minLat) minLat = lat
                    if (lat > maxLat) maxLat = lat
                }
            }
        }
        if (minLon.isInfinite()) GeoBounds(-91.0, -88.0, 31.0, 35.0)
        else GeoBounds(minLon, maxLon, minLat, maxLat)
    }

    var scale by remember(overview.meta.code) { mutableFloatStateOf(1f) }
    var pan by remember(overview.meta.code) { mutableStateOf(Offset.Zero) }
    var canvasWidth by remember { mutableFloatStateOf(1f) }
    var canvasHeight by remember { mutableFloatStateOf(1f) }

    val cosLat = remember(bounds) {
        cos(Math.toRadians((bounds.minLat + bounds.maxLat) / 2.0)).coerceAtLeast(0.2)
    }

    fun projectPoint(lon: Double, lat: Double, w: Float, h: Float): Offset {
        val pad = 32f
        val availW = (w - pad * 2).coerceAtLeast(1f)
        val availH = (h - pad * 2).coerceAtLeast(1f)
        val spanLon = ((bounds.maxLon - bounds.minLon) * cosLat).coerceAtLeast(1e-5)
        val spanLat = (bounds.maxLat - bounds.minLat).coerceAtLeast(1e-5)
        val k = min(availW / spanLon.toFloat(), availH / spanLat.toFloat())

        val baseX = pad + (((lon - bounds.minLon) * cosLat).toFloat() * k) + (availW - spanLon.toFloat() * k) / 2f
        val baseY = pad + ((bounds.maxLat - lat).toFloat() * k) + (availH - spanLat.toFloat() * k) / 2f

        val cx = w / 2f
        val cy = h / 2f
        return Offset(
            x = cx + (baseX - cx) * scale + pan.x,
            y = cy + (baseY - cy) * scale + pan.y,
        )
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFFEFF6FF)),
    ) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(overview.meta.code) {
                    detectTransformGestures { _, gesturePan, gestureZoom, _ ->
                        scale = (scale * gestureZoom).coerceIn(0.8f, 8f)
                        pan += gesturePan
                    }
                }
                .pointerInput(projected, scale, pan, canvasWidth, canvasHeight) {
                    detectTapGestures { tapOffset ->
                        for (item in projected) {
                            for (ring in item.rings) {
                                val screenPts = ring.map { (lon, lat) ->
                                    projectPoint(lon, lat, canvasWidth, canvasHeight)
                                }
                                if (pointInPolygon(tapOffset, screenPts)) {
                                    onSelectTract(item.tract.censusTractGeoid)
                                    return@detectTapGestures
                                }
                            }
                        }
                    }
                },
        ) {
            canvasWidth = size.width
            canvasHeight = size.height

            for (item in projected) {
                val fill = when (mode) {
                    MapLayerMode.INTERVENTION_TIER -> tierColor(item.tract.interventionTier)
                    MapLayerMode.PREDICTED_GAP -> gapColor(item.tract.effectiveGap)
                    MapLayerMode.UNSERVED_BROADBAND -> unservedColor(item.tract.unservedBslShare ?: 0.0)
                }

                for (ring in item.rings) {
                    val path = Path()
                    ring.forEachIndexed { idx, (lon, lat) ->
                        val pt = projectPoint(lon, lat, size.width, size.height)
                        if (idx == 0) path.moveTo(pt.x, pt.y) else path.lineTo(pt.x, pt.y)
                    }
                    path.close()
                    drawPath(path = path, color = fill.copy(alpha = 0.72f))
                    drawPath(path = path, color = Color.White.copy(alpha = 0.9f), style = Stroke(width = 1.4f))
                }
            }

            if (showFacilities) {
                for (fac in overview.facilities) {
                    if (!fac.isStatutorySafetyNetClinic) continue
                    val lat = fac.latitude ?: continue
                    val lon = fac.longitude ?: continue
                    val pt = projectPoint(lon, lat, size.width, size.height)
                    drawCircle(color = Color(0xFF0D9488), radius = 6f, center = pt)
                    drawCircle(color = Color.White, radius = 6f, center = pt, style = Stroke(width = 1.5f))
                }
            }

            if (showClosures) {
                for (cls in overview.closures) {
                    val lat = cls.latitude ?: continue
                    val lon = cls.longitude ?: continue
                    val pt = projectPoint(lon, lat, size.width, size.height)
                    drawCircle(color = Color(0xFFDC2626), radius = 8f, center = pt)
                    drawCircle(color = Color.White, radius = 8f, center = pt, style = Stroke(width = 2f))
                }
            }
        }

        Card(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .padding(12.dp),
            colors = CardDefaults.cardColors(containerColor = Color.White.copy(alpha = 0.95f)),
            shape = RoundedCornerShape(16.dp),
            elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        ) {
            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MapLayerMode.entries.forEach { m ->
                        FilterChip(
                            selected = mode == m,
                            onClick = { onModeChange(m) },
                            label = { Text(m.label) },
                        )
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = showFacilities,
                            onClick = onToggleFacilities,
                            label = { Text("Clinics") },
                        )
                        FilterChip(
                            selected = showClosures,
                            onClick = onToggleClosures,
                            label = { Text("Closures") },
                        )
                    }
                    Text(
                        "Pinch/pan · Tap tract",
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Medium),
                        color = Color(0xFF64748B),
                    )
                }
            }
        }
    }
}

private fun pointInPolygon(point: Offset, polygon: List<Offset>): Boolean {
    if (polygon.size < 3) return false
    var inside = false
    var j = polygon.lastIndex
    for (i in polygon.indices) {
        val pi = polygon[i]
        val pj = polygon[j]
        val intersects = ((pi.y > point.y) != (pj.y > point.y)) &&
            (point.x < (pj.x - pi.x) * (point.y - pi.y) / ((pj.y - pi.y) + 1e-6f) + pi.x)
        if (intersects) inside = !inside
        j = i
    }
    return inside
}
