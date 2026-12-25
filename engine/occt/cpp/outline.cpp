// The outline of a flat face, and of the openings in it, as solids: what lids, caps, bases and plugs are made from.
#include "shim.hpp"
#include "occt/src/lib.rs.h"

#include <algorithm>
#include <cmath>
#include <stdexcept>
#include <vector>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepGProp.hxx>
#include <BRepLib.hxx>
#include <BRepOffsetAPI_MakeOffset.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepTools.hxx>
#include <GProp_GProps.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Solid.hxx>
#include <gp_Pln.hxx>

namespace simplecad {
namespace {
struct Ring {
  TopoDS_Face filled;
  double area;
};

double area_of(const TopoDS_Shape &shape) {
  GProp_GProps props;
  BRepGProp::SurfaceProperties(shape, props);
  return std::abs(props.Mass());
}

struct Outline {
  gp_Pln plane;
  gp_Dir normal;
  // The outside first, then the openings, the largest first; each filled in.
  std::vector<Ring> rings;
};

Outline outline_of(const Shape &shape, uint32_t index) {
  const TopoDS_Face face = TopoDS::Face(sub_face(shape, index)->shape);
  const BRepAdaptor_Surface surface(face);
  if (surface.GetType() != GeomAbs_Plane) throw std::runtime_error("Pick a flat face.");
  Outline out{surface.Plane(), surface.Plane().Axis().Direction(), {}};
  if (!surface.Plane().Direct()) out.normal.Reverse();
  if (face.Orientation() == TopAbs_REVERSED) out.normal.Reverse();
  const gp_Pln plane(out.plane.Location(), out.normal);
  out.plane = plane;
  const TopoDS_Wire outside = BRepTools::OuterWire(face);
  for (TopExp_Explorer wires(face, TopAbs_WIRE); wires.More(); wires.Next()) {
    const TopoDS_Wire wire = TopoDS::Wire(wires.Current().Oriented(TopAbs_FORWARD));
    const BRepBuilderAPI_MakeFace filled(plane, wire, true);
    if (!filled.IsDone()) throw std::runtime_error("That face's outline could not be followed.");
    Ring ring{filled.Face(), area_of(filled.Face())};
    if (wire.IsSame(outside)) out.rings.insert(out.rings.begin(), ring);
    else out.rings.push_back(ring);
  }
  if (out.rings.size() > 1) {
    std::sort(out.rings.begin() + 1, out.rings.end(), [](const Ring &a, const Ring &b) { return a.area > b.area; });
  }
  return out;
}

// The ring grown (or shrunk) by `by` mm, corners kept sharp where they can be.
TopoDS_Face grown(const Ring &ring, const gp_Pln &plane, double by) {
  if (std::abs(by) < 1e-9) return ring.filled;
  for (const auto join : {GeomAbs_Intersection, GeomAbs_Arc}) {
    try {
      BRepOffsetAPI_MakeOffset offset(ring.filled, join);
      offset.Perform(by);
      if (!offset.IsDone() || offset.Shape().IsNull()) continue;
      std::vector<TopoDS_Wire> wires;
      for (TopExp_Explorer each(offset.Shape(), TopAbs_WIRE); each.More(); each.Next()) wires.push_back(TopoDS::Wire(each.Current()));
      if (wires.size() != 1) continue;
      const BRepBuilderAPI_MakeFace made(plane, wires.front(), true);
      if (!made.IsDone()) continue;
      const double area = area_of(made.Face());
      // An offset that collapsed or turned inside out isn't one.
      if (by > 0 ? area > ring.area : area < ring.area && area > 1e-6) return made.Face();
    } catch (const Standard_Failure &) {
    }
  }
  throw std::runtime_error(by > 0 ? "That outline can't be drawn larger evenly." : "That opening is too narrow for this.");
}
} // namespace

rust::Vec<double> outline_areas(const Shape &shape, uint32_t face) {
  rust::Vec<double> out;
  for (const auto &ring : outline_of(shape, face).rings) out.push_back(ring.area);
  return out;
}

std::unique_ptr<Shape> outline_prism(const Shape &shape, uint32_t face, uint32_t ring, double grow, double from, double to) {
  const auto outline = outline_of(shape, face);
  if (ring >= outline.rings.size()) throw std::runtime_error("That face has no opening.");
  if (!(to > from)) throw std::runtime_error("A length here must be more than zero.");
  gp_Trsf start;
  start.SetTranslation(gp_Vec(outline.normal) * from);
  const TopoDS_Shape base = BRepBuilderAPI_Transform(grown(outline.rings[ring], outline.plane, grow), start, true).Shape();
  BRepPrimAPI_MakePrism prism(base, gp_Vec(outline.normal) * (to - from));
  if (!prism.IsDone()) throw std::runtime_error("That outline could not be drawn out.");
  TopoDS_Solid solid = TopoDS::Solid(TopExp_Explorer(prism.Shape(), TopAbs_SOLID).Current());
  BRepLib::OrientClosedSolid(solid);
  return std::make_unique<Shape>(solid);
}
} // namespace simplecad
