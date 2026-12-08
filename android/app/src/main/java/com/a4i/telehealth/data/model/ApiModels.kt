package com.a4i.telehealth.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive

@Serializable
data class StatesConfigResponse(
    val apiVersion: String? = null,
    val projectId: String = "",
    val bqLocation: String = "US",
    val datasetPrefix: String = "a4i_telehealth",
    val defaultState: String = "MS",
    val states: List<StateCatalogItem> = emptyList(),
    val tierCatalog: Map<String, TierCatalogItem>? = null,
    val featureLabels: Map<String, String>? = null,
)

@Serializable
data class StateCatalogItem(
    val code: String,
    val name: String,
    /** Leading-zero FIPS kept strictly as String (e.g. "01", "06"). */
    val fips: String = "",
    val dataset: String = "",
    val focusArea: String = "",
    val highlight: String = "",
    val loaded: Boolean = true,
    val isDefault: Boolean = false,
)

@Serializable
data class TierCatalogItem(
    val id: String,
    val label: String,
    val shortLabel: String,
    val color: String,
    val unitCostUsd: Double,
)

@Serializable
data class StateOverviewResponse(
    val meta: StateMeta,
    val bqml: BqmlInfo? = null,
    val summary: StateSummary,
    val provenance: ProvenanceInfo,
    val equityAudit: EquityAudit? = null,
    val countyDecisions: List<CountyDecision> = emptyList(),
    val tracts: List<TractRecord>? = null,
    val tractsGeoJson: GeoJsonFeatureCollection? = null,
    val facilities: List<FacilityRecord> = emptyList(),
    val closures: List<ClosureRecord> = emptyList(),
) {
    /** Unified tract list whether returned directly in `tracts` or inside `tractsGeoJson`. */
    val resolvedTracts: List<TractRecord>
        get() = if (!tracts.isNullOrEmpty()) tracts else tractsGeoJson?.features?.map { it.properties }.orEmpty()
}

@Serializable
data class StateMeta(
    val code: String,
    val name: String,
    val fips: String = "",
    val dataset: String = "",
    val focusArea: String = "",
    val highlight: String = "",
    val center: List<Double>? = null,
    val zoom: Double? = null,
    val projectId: String = "",
    val hasBqmlModel: Boolean = false,
    val fetchedAt: String = "",
    val bqBytesProcessed: Long? = null,
)

@Serializable
data class BqmlInfo(
    val modelName: String,
    val modelType: String = "",
    val evaluation: BqmlEvaluation? = null,
    val globalExplain: List<FeatureAttribution> = emptyList(),
    val trainedFeatures: List<String> = emptyList(),
    val zeroAuditColumnsVerified: Boolean = false,
    val zeroLeakageColumnsVerified: Boolean? = null,
)

@Serializable
data class BqmlEvaluation(
    val mae: Double? = null,
    val rmse: Double? = null,
    @SerialName("r2_score") val r2Score: Double? = null,
    @SerialName("explained_variance") val explainedVariance: Double? = null,
)

@Serializable
data class FeatureAttribution(
    val feature: String,
    val attribution: Double,
)

@Serializable
data class StateSummary(
    val totalTracts: Int = 0,
    val ruralTracts: Int = 0,
    val urbanTracts: Int = 0,
    val counties: List<String> = emptyList(),
    val stateMeanCheckupPct: Double = 0.0,
    val minCheckupGapPts: Double = 0.0,
    val maxCheckupGapPts: Double = 0.0,
    val gapSpreadPts: Double = 0.0,
    val avgUnservedBslShare: Double = 0.0,
    val avgNoInternetShare: Double = 0.0,
    val avgNoDeviceShare: Double = 0.0,
    val doubleJeopardyCount: Int = 0,
    val activeFacilitiesCount: Int = 0,
    val safetyNetCount: Int = 0,
    val closuresCount: Int = 0,
    val tierCounts: Map<String, Int> = emptyMap(),
)

@Serializable
data class ProvenanceInfo(
    val cdc: String = "",
    val acs: String = "",
    val fcc: String = "",
    val facilities: String = "",
    val closures: String = "",
)

@Serializable
data class EquityAudit(
    val note: String = "",
    val stateBaseline: EquityGroupSummary,
    val topQuartileGap: EquityGroupSummary,
    val doubleJeopardy: EquityGroupSummary,
)

@Serializable
data class EquityGroupSummary(
    val count: Int = 0,
    val totalPopulation: Int = 0,
    val ruralShare: Double = 0.0,
    val avgCheckupGap: Double = 0.0,
    val avgPovertyRate: Double = 0.0,
    val avgNoVehicleRate: Double = 0.0,
    val avgNoInternetShare: Double = 0.0,
    val avgUnservedBslShare: Double = 0.0,
    val auditBlackShare: Double = 0.0,
    val auditHispanicShare: Double = 0.0,
    val auditWhiteShare: Double = 0.0,
    val auditAsianShare: Double = 0.0,
    val auditIndigenousShare: Double = 0.0,
)

@Serializable
data class CountyDecision(
    val countyName: String,
    val context: String = "Rural",
    val tractCount: Int = 0,
    val totalPopulation: Int = 0,
    val avgActualGap: Double = 0.0,
    val avgPredictedGap: Double = 0.0,
    val closuresWithin25km: Int = 0,
    val track1: TrackSummary,
    val track2: TrackSummary,
    val track3: TrackSummary,
)

@Serializable
data class TrackSummary(
    val winner: String,
    val recommendation: String,
    val confidence: Int,
    val tractsA: Int = 0,
    val tractsB: Int = 0,
    val consensusPct: Int = 0,
)

@Serializable
data class TractRecord(
    /** 11-character census tract GEOID kept strictly as String (leading-zero safe). */
    @SerialName("census_tract_geoid") val censusTractGeoid: String,
    @SerialName("state_code") val stateCode: String = "",
    @SerialName("county_fips") val countyFips: String = "",
    @SerialName("county_name") val countyName: String = "",
    @SerialName("rural_urban_context") val ruralUrbanContext: String = "Rural",
    @SerialName("total_population") val totalPopulation: Int? = null,
    @SerialName("checkup_gap_pct_pts") val checkupGapPctPts: Double = 0.0,
    @SerialName("uninsured_adults_pct") val uninsuredAdultsPct: Double? = null,
    @SerialName("poverty_rate") val povertyRate: Double? = null,
    @SerialName("no_vehicle_rate") val noVehicleRate: Double? = null,
    @SerialName("no_internet_share") val noInternetShare: Double? = null,
    @SerialName("cellular_only_share") val cellularOnlyShare: Double? = null,
    @SerialName("no_device_share") val noDeviceShare: Double? = null,
    @SerialName("unserved_bsl_share") val unservedBslShare: Double? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    @SerialName("nearest_safety_net_km") val nearestSafetyNetKm: Double? = null,
    @SerialName("nearest_closure_km") val nearestClosureKm: Double? = null,
    @SerialName("closures_within_25km") val closuresWithin25km: Int? = null,
    @SerialName("intervention_tier") val interventionTier: String = "baseline_monitor",
    @SerialName("intervention_label") val interventionLabel: String = "",
    @SerialName("intervention_short") val interventionShort: String = "",
    @SerialName("intervention_rationale") val interventionRationale: String = "",
    @SerialName("primary_barrier") val primaryBarrier: String = "",
    @SerialName("is_double_jeopardy") val isDoubleJeopardy: Boolean = false,
    @SerialName("bqml_predicted_gap") val bqmlPredictedGap: Double? = null,
    @SerialName("bqml_residual") val bqmlResidual: Double? = null,
    @SerialName("bqml_top_attributions") val bqmlTopAttributions: List<FeatureAttribution>? = null,
    @SerialName("track1_choice") val track1Choice: String = "A",
    @SerialName("track1_label") val track1Label: String = "",
    @SerialName("track1_conf") val track1Conf: Int = 50,
    @SerialName("track2_choice") val track2Choice: String = "A",
    @SerialName("track2_label") val track2Label: String = "",
    @SerialName("track2_conf") val track2Conf: Int = 50,
    @SerialName("track3_choice") val track3Choice: String = "A",
    @SerialName("track3_label") val track3Label: String = "",
    @SerialName("track3_conf") val track3Conf: Int = 50,
) {
    val effectiveGap: Double
        get() = bqmlPredictedGap ?: checkupGapPctPts
}

@Serializable
data class FacilityRecord(
    @SerialName("facility_npi") val facilityNpi: String,
    @SerialName("facility_name") val facilityName: String = "",
    @SerialName("facility_type") val facilityType: String? = null,
    @SerialName("is_statutory_safety_net_clinic") val isStatutorySafetyNetClinic: Boolean = false,
    val latitude: Double? = null,
    val longitude: Double? = null,
)

@Serializable
data class ClosureRecord(
    @SerialName("closure_event_id") val closureEventId: String,
    @SerialName("facility_name") val facilityName: String = "",
    @SerialName("prior_facility_type") val priorFacilityType: String? = null,
    @SerialName("closure_year") val closureYear: Int? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
)

@Serializable
data class GeoJsonFeatureCollection(
    val type: String = "FeatureCollection",
    val features: List<GeoJsonTractFeature> = emptyList(),
)

@Serializable
data class GeoJsonTractFeature(
    val type: String = "Feature",
    val id: String = "",
    val geometry: GeoJsonGeometry,
    val properties: TractRecord,
)

@Serializable
data class GeoJsonGeometry(
    val type: String,
    val coordinates: JsonElement? = null,
    val geometries: List<GeoJsonGeometry>? = null,
) {
    /**
     * Normalizes GeoJSON `Polygon`, `MultiPolygon`, and `GeometryCollection` (produced by BigQuery
     * `ST_ASGEOJSON` when tract boundaries contain sliver artifacts) into a list of outer rings,
     * where each point is (lon, lat).
     */
    fun extractOuterRings(): List<List<Pair<Double, Double>>> {
        val result = mutableListOf<List<Pair<Double, Double>>>()

        if (type == "GeometryCollection") {
            geometries.orEmpty().forEach { child ->
                result.addAll(child.extractOuterRings())
            }
            return result
        }

        val array = coordinates as? JsonArray ?: return result

        fun parseRing(ringElem: JsonElement): List<Pair<Double, Double>> {
            val pts = mutableListOf<Pair<Double, Double>>()
            for (ptElem in ringElem.jsonArray) {
                val arr = ptElem.jsonArray
                if (arr.size >= 2) {
                    val lon = arr[0].jsonPrimitive.doubleOrNull
                    val lat = arr[1].jsonPrimitive.doubleOrNull
                    if (lon != null && lat != null) pts.add(lon to lat)
                }
            }
            return pts
        }

        when (type) {
            "Polygon" -> {
                array.firstOrNull()?.let { outer ->
                    val pts = parseRing(outer)
                    if (pts.size >= 3) result.add(pts)
                }
            }
            "MultiPolygon" -> {
                for (polyElem in array) {
                    polyElem.jsonArray.firstOrNull()?.let { outer ->
                        val pts = parseRing(outer)
                        if (pts.size >= 3) result.add(pts)
                    }
                }
            }
        }
        return result
    }
}

@Serializable
data class AllocationRequest(
    val budgetUsd: Double,
    val ruralOnly: Boolean = false,
)

@Serializable
data class AllocationPlanResponse(
    val stateCode: String? = null,
    val stateName: String? = null,
    val budgetUsd: Double,
    val spentUsd: Double,
    val remainingUsd: Double,
    val fundedTractCount: Int,
    val totalCandidateTracts: Int,
    val fundedPopulation: Int,
    val fundedRuralPct: Int,
    val doubleJeopardyFunded: Int,
    val tierBreakdown: List<TierAllocationBreakdown>,
    val fundedTracts: List<FundedTractItem>,
    val memoMarkdown: String,
)

@Serializable
data class TierAllocationBreakdown(
    val tier: String,
    val label: String,
    val shortLabel: String,
    val unitCostUsd: Double,
    val count: Int,
    val subtotalUsd: Double,
)

@Serializable
data class FundedTractItem(
    @SerialName("census_tract_geoid") val censusTractGeoid: String,
    @SerialName("county_name") val countyName: String,
    @SerialName("rural_urban_context") val ruralUrbanContext: String,
    @SerialName("total_population") val totalPopulation: Int,
    @SerialName("checkup_gap_pct_pts") val checkupGapPctPts: Double,
    @SerialName("bqml_predicted_gap") val bqmlPredictedGap: Double? = null,
    @SerialName("intervention_tier") val interventionTier: String,
    @SerialName("intervention_label") val interventionLabel: String,
    @SerialName("is_double_jeopardy") val isDoubleJeopardy: Boolean,
    @SerialName("top_driver") val topDriver: String,
    @SerialName("unit_cost_usd") val unitCostUsd: Double,
)

@Serializable
data class AgentChatRequest(
    val prompt: String,
    val stateCode: String,
    val budgetUsd: Double? = null,
    val ruralOnly: Boolean? = null,
    val selectedGeoid: String? = null,
)

@Serializable
data class AgentChatResponse(
    val response: String? = null,
    val responseText: String? = null,
    val agentSource: String? = null,
    val memoMarkdown: String? = null,
    val stateCode: String? = null,
    val grounded: Boolean? = null,
    val ok: Boolean? = null,
)
