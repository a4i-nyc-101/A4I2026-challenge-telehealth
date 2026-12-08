import Foundation
import MapKit

struct GeoJSONFeatureCollection: Codable, Sendable {
    let type: String
    let features: [GeoJSONTractFeature]
}

struct GeoJSONTractFeature: Codable, Identifiable, Sendable {
    let type: String
    let id: String
    let geometry: GeoJSONGeometry
    let properties: TractRecord
}

/// Decodes `Polygon`, `MultiPolygon`, and `GeometryCollection` geometries returned by BigQuery `ST_ASGEOJSON`.
struct GeoJSONGeometry: Codable, Sendable {
    let type: String
    /// Normalized list of polygons; each polygon is a list of rings; each ring is a list of [lon, lat].
    let polygons: [[[[Double]]]]

    private enum CodingKeys: String, CodingKey {
        case type, coordinates, geometries
    }

    init(type: String, polygons: [[[[Double]]]]) {
        self.type = type
        self.polygons = polygons
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let type = try container.decode(String.self, forKey: .type)
        self.type = type

        if type == "Polygon" {
            let rings = try container.decode([[[Double]]].self, forKey: .coordinates)
            self.polygons = [rings]
        } else if type == "MultiPolygon" {
            self.polygons = try container.decode([[[[Double]]]].self, forKey: .coordinates)
        } else if type == "GeometryCollection" {
            let children = try container.decodeIfPresent([GeoJSONGeometry].self, forKey: .geometries) ?? []
            self.polygons = children.flatMap(\.polygons)
        } else {
            self.polygons = []
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(type, forKey: .type)
        if type == "Polygon", let first = polygons.first {
            try container.encode(first, forKey: .coordinates)
        } else {
            try container.encode(polygons, forKey: .coordinates)
        }
    }

    func makeMKPolygons(tractGeoid: String, tier: String, gap: Double) -> [TractPolygonOverlay] {
        var overlays: [TractPolygonOverlay] = []
        for polygonRings in polygons {
            guard let outerRing = polygonRings.first, outerRing.count >= 3 else { continue }
            let outerCoords = outerRing.compactMap { pair -> CLLocationCoordinate2D? in
                guard pair.count >= 2 else { return nil }
                return CLLocationCoordinate2D(latitude: pair[1], longitude: pair[0])
            }
            guard outerCoords.count >= 3 else { continue }

            let interiorPolygons: [MKPolygon] = polygonRings.dropFirst().compactMap { ring in
                let coords = ring.compactMap { pair -> CLLocationCoordinate2D? in
                    guard pair.count >= 2 else { return nil }
                    return CLLocationCoordinate2D(latitude: pair[1], longitude: pair[0])
                }
                guard coords.count >= 3 else { return nil }
                return MKPolygon(coordinates: coords, count: coords.count)
            }

            let overlay = TractPolygonOverlay(
                coordinates: outerCoords,
                count: outerCoords.count,
                interiorPolygons: interiorPolygons
            )
            overlay.tractGeoid = tractGeoid
            overlay.tier = tier
            overlay.predictedGap = gap
            overlays.append(overlay)
        }
        return overlays
    }
}

final class TractPolygonOverlay: MKPolygon {
    var tractGeoid: String = ""
    var tier: String = "baseline_monitor"
    var predictedGap: Double = 0
}
