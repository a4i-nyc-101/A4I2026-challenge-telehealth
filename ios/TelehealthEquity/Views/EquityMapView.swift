import SwiftUI
import MapKit

struct EquityMapView: View {
    @Bindable var viewModel: EquityViewModel

    var body: some View {
        NavigationStack {
            ZStack(alignment: .bottom) {
                if let overview = viewModel.overview {
                    TractChoroplethMapRepresentable(
                        overview: overview,
                        mode: viewModel.mapMode,
                        showFacilities: viewModel.showFacilities,
                        showClosures: viewModel.showClosures,
                        onSelectTract: { geoid in
                            viewModel.selectTract(byGeoid: geoid)
                        }
                    )
                    .ignoresSafeArea(edges: .bottom)

                    controlsOverlay
                } else {
                    ProgressView("Loading geospatial tracts...")
                }
            }
            .navigationTitle("Choropleth Map")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    StatePickerMenu(viewModel: viewModel)
                }
            }
        }
    }

    private var controlsOverlay: some View {
        VStack(spacing: 8) {
            Picker("Layer", selection: $viewModel.mapMode) {
                ForEach(MapLayerMode.allCases) { mode in
                    Text(mode.rawValue).tag(mode)
                }
            }
            .pickerStyle(.segmented)

            HStack {
                Toggle("Clinics", isOn: $viewModel.showFacilities)
                    .toggleStyle(.button)
                    .font(.caption)
                Toggle("Closures", isOn: $viewModel.showClosures)
                    .toggleStyle(.button)
                    .tint(.red)
                    .font(.caption)
                Spacer()
                Text("Tap a tract to inspect")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(12)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16))
        .padding()
    }
}

final class FacilityPointAnnotation: MKPointAnnotation {
    var isClosure = false
    var isSafetyNet = false
}

/// Native Apple MapKit view rendering census tract GeoJSON polygons + active clinics & 10-year closures.
/// Uses Apple MapKit directly (zero Google Maps mobile SDK API key required).
struct TractChoroplethMapRepresentable: UIViewRepresentable {
    let overview: StateOverviewResponse
    let mode: MapLayerMode
    let showFacilities: Bool
    let showClosures: Bool
    let onSelectTract: (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeUIView(context: Context) -> MKMapView {
        let mapView = MKMapView(frame: .zero)
        mapView.delegate = context.coordinator
        mapView.showsCompass = true
        mapView.showsScale = true

        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.handleTap(_:)))
        mapView.addGestureRecognizer(tap)
        return mapView
    }

    func updateUIView(_ mapView: MKMapView, context: Context) {
        let coordinator = context.coordinator
        coordinator.parent = self

        let stateChanged = coordinator.renderedStateCode != overview.meta.code
        let modeChanged = coordinator.renderedMode != mode

        if stateChanged || modeChanged {
            mapView.removeOverlays(mapView.overlays)
            var overlays: [TractPolygonOverlay] = []
            var tractMap: [String: TractRecord] = [:]

            for feature in overview.tractsGeoJson?.features ?? [] {
                let p = feature.properties
                tractMap[p.census_tract_geoid] = p
                overlays.append(
                    contentsOf: feature.geometry.makeMKPolygons(
                        tractGeoid: p.census_tract_geoid,
                        tier: p.intervention_tier,
                        gap: p.effectiveGap
                    )
                )
            }
            coordinator.tractsByGeoid = tractMap
            coordinator.renderedMode = mode
            mapView.addOverlays(overlays, level: .aboveRoads)

            if stateChanged {
                coordinator.renderedStateCode = overview.meta.code
                let unionRect = overlays.reduce(MKMapRect.null) { $0.union($1.boundingMapRect) }
                if !unionRect.isNull && !unionRect.isEmpty {
                    mapView.setVisibleMapRect(
                        unionRect,
                        edgePadding: UIEdgeInsets(top: 40, left: 24, bottom: 140, right: 24),
                        animated: true
                    )
                } else if let center = overview.meta.center, center.count == 2 {
                    let coord = CLLocationCoordinate2D(latitude: center[1], longitude: center[0])
                    let region = MKCoordinateRegion(
                        center: coord,
                        span: MKCoordinateSpan(latitudeDelta: 3.4, longitudeDelta: 3.4)
                    )
                    mapView.setRegion(region, animated: true)
                }
            }
        }

        if stateChanged || coordinator.renderedFacilities != showFacilities || coordinator.renderedClosures != showClosures {
            mapView.removeAnnotations(mapView.annotations)
            var annotations: [FacilityPointAnnotation] = []

            if showFacilities {
                for fac in overview.facilities where fac.is_statutory_safety_net_clinic {
                    guard let lat = fac.latitude, let lon = fac.longitude else { continue }
                    let pin = FacilityPointAnnotation()
                    pin.coordinate = CLLocationCoordinate2D(latitude: lat, longitude: lon)
                    pin.title = fac.facility_name
                    pin.subtitle = fac.facility_type ?? "Safety-Net Clinic"
                    pin.isSafetyNet = true
                    annotations.append(pin)
                }
            }
            if showClosures {
                for cls in overview.closures {
                    guard let lat = cls.latitude, let lon = cls.longitude else { continue }
                    let pin = FacilityPointAnnotation()
                    pin.coordinate = CLLocationCoordinate2D(latitude: lat, longitude: lon)
                    pin.title = cls.facility_name
                    pin.subtitle = "Closed \(cls.closure_year.map(String.init) ?? "") · \(cls.prior_facility_type ?? "")"
                    pin.isClosure = true
                    annotations.append(pin)
                }
            }

            coordinator.renderedFacilities = showFacilities
            coordinator.renderedClosures = showClosures
            mapView.addAnnotations(annotations)
        }
    }

    final class Coordinator: NSObject, MKMapViewDelegate {
        var parent: TractChoroplethMapRepresentable
        var renderedStateCode: String?
        var renderedMode: MapLayerMode?
        var renderedFacilities = false
        var renderedClosures = false
        var tractsByGeoid: [String: TractRecord] = [:]

        init(_ parent: TractChoroplethMapRepresentable) {
            self.parent = parent
        }

        func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
            guard let poly = overlay as? TractPolygonOverlay else {
                return MKOverlayRenderer(overlay: overlay)
            }
            let renderer = MKPolygonRenderer(polygon: poly)
            let tract = tractsByGeoid[poly.tractGeoid]
            let baseColor: UIColor
            switch parent.mode {
            case .interventionTier:
                baseColor = TierStyle.uiColor(for: poly.tier)
            case .predictedGap:
                baseColor = TierStyle.gapUIColor(for: poly.predictedGap)
            case .unservedBroadband:
                baseColor = TierStyle.unservedUIColor(for: tract?.unserved_bsl_share ?? 0)
            }
            renderer.fillColor = baseColor.withAlphaComponent(0.55)
            renderer.strokeColor = UIColor.white.withAlphaComponent(0.85)
            renderer.lineWidth = 1.0
            return renderer
        }

        func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
            guard let pin = annotation as? FacilityPointAnnotation else { return nil }
            let id = pin.isClosure ? "closurePin" : "clinicPin"
            let view = mapView.dequeueReusableAnnotationView(withIdentifier: id) as? MKMarkerAnnotationView
                ?? MKMarkerAnnotationView(annotation: annotation, reuseIdentifier: id)
            view.canShowCallout = true
            if pin.isClosure {
                view.markerTintColor = .systemRed
                view.glyphImage = UIImage(systemName: "xmark.circle.fill")
                view.displayPriority = .required
            } else {
                view.markerTintColor = .systemTeal
                view.glyphImage = UIImage(systemName: "cross.case.fill")
                view.displayPriority = .defaultLow
            }
            return view
        }

        @objc func handleTap(_ gesture: UITapGestureRecognizer) {
            guard let mapView = gesture.view as? MKMapView else { return }
            let point = gesture.location(in: mapView)
            let coord = mapView.convert(point, toCoordinateFrom: mapView)
            let mapPoint = MKMapPoint(coord)

            for overlay in mapView.overlays {
                guard let poly = overlay as? TractPolygonOverlay,
                      let renderer = mapView.renderer(for: poly) as? MKPolygonRenderer else { continue }
                let rendererPoint = renderer.point(for: mapPoint)
                if renderer.path.contains(rendererPoint) {
                    parent.onSelectTract(poly.tractGeoid)
                    return
                }
            }
        }
    }
}
