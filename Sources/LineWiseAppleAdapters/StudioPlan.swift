#if canImport(SwiftUI)
  import CryptoKit
  import Foundation
  import LineWiseDomain

  /// A one-way, explicit copy of a plan. The wire format cannot represent an
  /// attempt, an observed movement, a media URL or a requested file operation.
  struct StudioPlan: Codable {
    struct Point: Codable {
      let id: Int
      let x, y, radius: Double
      let volume: Bool?
    }

    struct Pose: Codable {
      let x, y, duration: Double
      let tips: [Int]
      let label: String
      let manual: Bool?
    }

    enum Invalid: Error { case plan }

    let schema: Int
    let line, name, model: String
    let width, height, scale, stature, wingspan: Double
    let start, top: Int
    let match: Int?
    let holds: [Point]
    let poses: [Pose]

    var routeID: RouteCardID { RouteCardID("studio/" + line) }

    var provenance: RehearsalProvenance {
      if model == "manual" || model == "unavailable" { return .manual }
      return RehearsalProvenance(
        authorship: .suggested, automation: .modelAdapter,
        providerIdentifier: "linewise-mobile-holds", version: model
      )
    }

    private func validate() throws {
      let ids = Set(holds.map(\.id))
      let validName = !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      guard schema == 1, (1...80).contains(line.count),
        line.utf8.allSatisfy({ (97...122).contains($0) || (48...57).contains($0) || $0 == 45 }),
        validName, name.count <= 128, (1...64).contains(model.count),
        (40...4096).contains(width), (40...4096).contains(height),
        (200...800).contains(scale), (120...220).contains(stature), (110...245).contains(wingspan),
        (2...500).contains(holds.count), (2...256).contains(poses.count), ids.count == holds.count,
        start != top, ids.contains(start), ids.contains(top),
        holds.allSatisfy({
          $0.id > 0 && (0...width).contains($0.x) && (0...height).contains($0.y)
            && $0.radius > 0 && $0.radius <= max(width, height)
        })
      else { throw Invalid.plan }
      if let match, match == start || match == top || !ids.contains(match) { throw Invalid.plan }
      for (index, pose) in poses.enumerated() {
        guard pose.tips.count == 4, (0.05...30).contains(pose.duration), pose.label.count <= 128,
          (-width...2 * width).contains(pose.x), (-height...2 * height).contains(pose.y)
        else { throw Invalid.plan }
        for (i, id) in pose.tips.enumerated() where !ids.contains(id) {
          guard (i == 2 && id == -1) || (i == 3 && id == -2) else { throw Invalid.plan }
        }
        if index > 0, zip(pose.tips, poses[index - 1].tips).filter({ $0 != $1 }).count > 1 {
          throw Invalid.plan
        }
      }
    }

    func makeEngine() throws -> RouteRehearsalEngine {
      try validate()
      // Canonicalize before hashing so a retry with different JSON formatting
      // selects the same plan. An edited revision keeps the route identity.
      let encoder = JSONEncoder()
      encoder.outputFormatting = .sortedKeys
      let hash = SHA256.hash(data: try encoder.encode(self))
      let key = routeID.rawValue + "/" + hash.map { String(format: "%02x", $0) }.joined()
      let scene = RouteScene(
        id: RouteSceneID(key + "/scene"), name: name,
        size: SceneSize(width: width, height: height), metersPerSceneUnit: scale / 100 / height,
        holds: holds.map { point in
          Hold(
            id: HoldID(String(point.id)), center: Point2D(x: point.x, y: point.y),
            radius: point.radius, kind: point.volume == true ? .volume : .hold,
            routeRole: point.id == start || point.id == match
              ? .start : point.id == top ? .top : .route
          )
        }
      )
      let h = stature / 100
      let profile = BodyProfile(
        id: BodyProfileID(key + "/body"), heightMeters: h, armSpanMeters: wingspan / 100,
        inseamMeters: h * 0.46, shoulderWidthMeters: h * 0.21, hipWidthMeters: h * 0.15
      )
      let generator = RehearsalProvenance(
        authorship: .suggested, automation: .deterministicLocal,
        providerIdentifier: "linewise-2d", version: "1"
      )
      guard let base = holds.first(where: { $0.id == start }) else { throw Invalid.plan }
      let body = height * stature / scale
      let limbs: [Limb] = [.leftHand, .rightHand, .leftFoot, .rightFoot]
      let frames = poses.enumerated().map { index, pose in
        let contacts = zip(limbs, pose.tips).map { limb, id in
          let x = base.x + (limb == .leftFoot ? -0.16 : 0.16) * body
          let floor = Point2D(x: min(width, max(0, x)), y: min(height * 0.98, base.y + body * 0.52))
          return LimbContact(
            limb: limb, target: id > 0 ? .hold(HoldID(String(id))) : .ground(floor),
            mode: limb.isHand ? .hand : .foot
          )
        }
        return PoseKeyframe(
          id: PoseKeyframeID(key + "/pose/\(index)"), label: pose.label,
          torsoPosition: Point2D(x: pose.x, y: pose.y), contacts: contacts,
          provenance: pose.manual == true ? .manual : generator
        )
      }
      var engine = try RouteRehearsalEngine(
        rehearsalID: RouteRehearsalID(key), scene: scene, bodyProfile: profile,
        planKeyframes: frames
      )
      for i in frames.indices.dropFirst() {
        try engine.setMovementIntent(
          MovementIntent(
            purpose: poses[i].tips.prefix(2).allSatisfy({ $0 == top }) ? .finish : .progress,
            family: .staticMove, expectedDurationSeconds: poses[i].duration, cue: poses[i].label,
            uncertainty: "二维预演，线路与动作有待核对。", provenance: frames[i].provenance
          ),
          from: frames[i - 1].id, to: frames[i].id
        )
      }
      return engine
    }
  }
#endif
