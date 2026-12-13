import Foundation
import LineWiseAppleAdapters
import LineWiseApplication
import LineWiseDomain

private let examplePlan = """
  {
    "schema":1, "line":"abc-234", "name":"橙色线路", "model":"hold-v1",
    "width":600, "height":900, "scale":420, "stature":170, "wingspan":175,
    "start":1, "top":2,
    "holds":[{"id":1,"x":210,"y":670,"radius":15},{"id":2,"x":250,"y":350,"radius":12}],
    "poses":[
      {"x":238,"y":720,"tips":[1,1,-1,-2],"label":"起步","duration":1},
      {"x":240,"y":500,"tips":[1,2,-1,-2],"label":"右手向上","duration":1.6}
    ]
  }
  """

@MainActor
func studioSpecifications() -> [(String, () async throws -> Void)] {
  var specs: [(String, () async throws -> Void)] = [
    (
      "Studio imports a suggestion once, preserving contact, timing and attribution",
      {
        let model = LineWiseExperienceViewModel(
          coordinator: try PersistentLineWiseExperienceCoordinator(
            store: MemoryExperienceArchiveStore())
        )
        try expect(model.importStudioPlan(Data(examplePlan.utf8)), "expected a valid Studio import")
        try expect(
          model.importStudioPlan(Data(examplePlan.utf8)), "same import should be idempotent")
        try expect(model.projection.capture.routeCards.count == 1, "retry duplicated a card")
        try expect(model.projection.rehearsals.count == 1, "retry duplicated a plan")
        let link = model.projection.rehearsals[0]
        let plan = link.rehearsal.plan
        try expect(link.routeReadProvenance.isSuggested, "must remain a suggestion")
        try expect(plan.keyframes.count == 2, "keyframes lost")
        try expect(
          plan.keyframes[1].contact(for: .rightHand)?.target == .hold(HoldID("2")), "hand lost")
        try expect(plan.steps[0].effectiveDurationSeconds == 1.6, "duration lost")
        try expect(link.rehearsal.actual.keyframes.isEmpty, "never synthesize an actual")
        try expect(model.projection.capture.attempts.isEmpty, "rehearsal created an attempt")
        let edited = examplePlan.replacingOccurrences(of: "1.6", with: "2.1")
        try expect(model.importStudioPlan(Data(edited.utf8)), "could not import a revision")
        try expect(model.projection.rehearsals.count == 2, "revision overwrote a rehearsal")
        try expect(model.projection.capture.routeCards.count == 1, "revision lost route identity")
      }
    ),
    (
      "Studio preserves the current capture context, even after explicit deselection",
      {
        let model = LineWiseExperienceViewModel(
          coordinator: try PersistentLineWiseExperienceCoordinator(
            store: MemoryExperienceArchiveStore())
        )
        let active = RouteCardID("active")
        try expect(model.createRoute(label: "正在尝试的线路", routeCardID: active), "fixture")
        try expect(model.importStudioPlan(Data(examplePlan.utf8)), "import")
        try expect(
          model.projection.capture.currentRouteCard?.id == active, "capture target changed")
        try expect(model.selectRoute(nil), "could not clear route selection")
        let second = examplePlan.replacingOccurrences(of: "abc-234", with: "second")
        try expect(model.importStudioPlan(Data(second.utf8)), "second import")
        try expect(
          model.projection.capture.currentRouteCard == nil, "explicitly empty target changed")
      }
    ),
    (
      "Studio validates the complete plan before writing the route",
      {
        let model = LineWiseExperienceViewModel(
          coordinator: try PersistentLineWiseExperienceCoordinator(
            store: MemoryExperienceArchiveStore())
        )
        for broken in ["[1,4,-1,-2]", "[1,2,-1]", "[1,2,0,0]", "[1,2,2,2]"] {
          let source = examplePlan.replacingOccurrences(of: "[1,2,-1,-2]", with: broken)
          try expect(!model.importStudioPlan(Data(source.utf8)), "invalid contacts were accepted")
        }
        try expect(model.projection.capture.routeCards.isEmpty, "invalid input created a route")
      }
    ),
  ]
  if let path = ProcessInfo.processInfo.environment["LINEWISE_TEST_STUDIO_PLAN"] {
    specs.append(
      (
        "Browser-generated Studio plan is readable by the native journal",
        {
          let model = LineWiseExperienceViewModel(
            coordinator: try PersistentLineWiseExperienceCoordinator(
              store: MemoryExperienceArchiveStore())
          )
          let data = try Data(contentsOf: URL(fileURLWithPath: path))
          try expect(model.importStudioPlan(data), "Studio emitted an invalid plan")
          let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
          let poses = object?["poses"] as? [[String: Any]]
          let imported = model.projection.rehearsals.first?.rehearsal
          try expect(imported?.plan.keyframes.count == poses?.count, "dropped poses")
          try expect(model.projection.capture.attempts.isEmpty, "Studio emitted an attempt")
        }
      ))
  }
  return specs
}
