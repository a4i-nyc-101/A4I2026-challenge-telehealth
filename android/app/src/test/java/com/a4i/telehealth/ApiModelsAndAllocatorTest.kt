package com.a4i.telehealth

import com.a4i.telehealth.data.model.StateOverviewResponse
import com.a4i.telehealth.domain.BudgetAllocator
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiModelsAndAllocatorTest {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    @Test
    fun decodesCloudRunPayloadAndPreservesLeadingZeroFips() {
        val sampleJson = """
        {
          "meta": {
            "code": "CA",
            "name": "California",
            "fips": "06",
            "dataset": "a4i_telehealth_ca",
            "hasBqmlModel": true
          },
          "summary": {
            "totalTracts": 2,
            "ruralTracts": 1,
            "urbanTracts": 1,
            "doubleJeopardyCount": 1
          },
          "provenance": { "cdc": "CDC PLACES" },
          "tractsGeoJson": {
            "type": "FeatureCollection",
            "features": [
              {
                "type": "Feature",
                "id": "06039000102",
                "geometry": {
                  "type": "Polygon",
                  "coordinates": [[[-119.5, 36.8], [-119.4, 36.8], [-119.4, 36.9], [-119.5, 36.8]]]
                },
                "properties": {
                  "census_tract_geoid": "06039000102",
                  "state_code": "CA",
                  "county_fips": "06039",
                  "county_name": "Madera County",
                  "rural_urban_context": "Rural",
                  "total_population": 4200,
                  "checkup_gap_pct_pts": 3.8,
                  "bqml_predicted_gap": 3.4,
                  "intervention_tier": "mobile_van",
                  "intervention_label": "Mobile Clinic Van & NEMT",
                  "intervention_short": "Mobile Clinic Van",
                  "intervention_rationale": "Offline desert.",
                  "primary_barrier": "Unserved Broadband",
                  "is_double_jeopardy": true
                }
              },
              {
                "type": "Feature",
                "id": "06085500100",
                "geometry": {
                  "type": "GeometryCollection",
                  "geometries": [
                    {
                      "type": "LineString",
                      "coordinates": [[-121.9, 37.3], [-121.85, 37.35]]
                    },
                    {
                      "type": "Polygon",
                      "coordinates": [[[-121.9, 37.3], [-121.8, 37.3], [-121.8, 37.4], [-121.9, 37.3]]]
                    }
                  ]
                },
                "properties": {
                  "census_tract_geoid": "06085500100",
                  "state_code": "CA",
                  "county_fips": "06085",
                  "county_name": "Santa Clara County",
                  "rural_urban_context": "Urban Comparator",
                  "total_population": 5100,
                  "checkup_gap_pct_pts": 1.2,
                  "bqml_predicted_gap": 1.0,
                  "intervention_tier": "tablet_kit",
                  "intervention_label": "Cellular-Enabled Tablet Lending Kits",
                  "intervention_short": "Cellular Tablet Kits",
                  "intervention_rationale": "Device gap.",
                  "primary_barrier": "No Home Computing Device",
                  "is_double_jeopardy": false
                }
              }
            ]
          },
          "facilities": [],
          "closures": []
        }
        """.trimIndent()

        val overview = json.decodeFromString<StateOverviewResponse>(sampleJson)
        assertEquals("06", overview.meta.fips)
        assertEquals("06039000102", overview.resolvedTracts.first().censusTractGeoid)
        assertEquals(1, overview.tractsGeoJson!!.features[0].geometry.extractOuterRings().size)
        assertEquals(1, overview.tractsGeoJson!!.features[1].geometry.extractOuterRings().size)

        val plan = BudgetAllocator.allocate(overview, budgetUsd = 200_000.0, ruralOnly = false)
        assertEquals(1, plan.fundedTractCount)
        assertEquals(165_000.0, plan.spentUsd, 0.01)
        assertEquals(35_000.0, plan.remainingUsd, 0.01)
        assertTrue(plan.memoMarkdown.contains("06039000102"))
    }
}
