// Parametric relief. Keep one smooth B-spline face per motif, regardless of how many
// veins, petals or beads it has. Adjacent panels share their boundary control points.
#include "shim.hpp"
#include "occt/src/lib.rs.h"

#include <algorithm>
#include <cmath>
#include <stdexcept>
#include <string>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeSolid.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_Sewing.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepLib.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BSplineSurface.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Solid.hxx>

namespace simplecad {
namespace {
constexpr double pi = 3.14159265358979323846;
double sq(double x) { return x * x; }
double unit(double x) { return std::clamp(x, 0., 1.); }
double ridge(double x) { return std::sqrt(unit(1 - x * x)); }
double bead(double x, double y) { return std::sqrt(unit(1 - x * x - y * y)); }

// Tapered, curved leaf. A sunken midrib and diagonal secondary veins divide each blade.
double leaf(double x, double y, double ax, double ay, double bx, double by, double width, double bend,
            bool veined = true) {
  const double dx = bx - ax, dy = by - ay, len = std::hypot(dx, dy);
  const double t = ((x - ax) * dx + (y - ay) * dy) / (len * len);
  if (t <= 0 || t >= 1)
    return 0;
  const double arc = std::sin(pi * t);
  const double v = ((y - ay) * dx - (x - ax) * dy) / len - bend * arc;
  const double q = std::abs(v) / (width * std::pow(arc, 0.72));
  if (q >= 1)
    return 0;
  const double vein = veined ? .31 * std::exp(-sq(q * 6)) + .13 * sq(std::cos(pi * (4 * t - q))) : 0;
  return std::sqrt(arc) * ridge(q) * (1 - vein);
}

// A coiled ribbon, ending in a round eye. Signed Y mirrors the winding.
double scroll(double x, double y) {
  const double r = std::hypot(x, y);
  double a = std::atan2(y, x);
  if (a < 0)
    a += 2 * pi;
  double h = .84 * bead(x / .22, y / .22);
  for (int turn = 0; turn < 2; ++turn, a += 2 * pi) {
    const double t = a / (3.25 * pi);
    if (t > 1)
      break;
    const double q = (r - (.98 - .83 * t)) / (.22 - .11 * t);
    h = std::max(h, ridge(q) * unit(t * 10) * (1 - .22 * std::exp(-sq((q + .52) * 7))));
  }
  return h;
}

double flower(double x, double y, int petals) {
  const double r = std::hypot(x, y), a = std::atan2(y, x);
  const double lobe = std::cos(petals * a + .9 * r);
  const double petal = ridge((r - .53) / (.4 + .09 * lobe)) * (.68 + .19 * lobe);
  return std::max({petal, bead(x / .24, y / .24), .8 * ridge((r - .27) / .06)});
}

struct Knots {
  NCollection_Array1<double> values;
  NCollection_Array1<int> mult;
  int degree;
  explicit Knots(int n)
      : values(1, n - std::min(3, n - 1) + 1), mult(1, values.Length()), degree(std::min(3, n - 1)) {
    for (int i = 1; i <= values.Length(); ++i) {
      values(i) = double(i - 1);
      mult(i) = i == 1 || i == values.Length() ? degree + 1 : 1;
    }
  }
};

using Grid = NCollection_Array2<gp_Pnt>;
void surface(BRepBuilderAPI_Sewing &shell, const Grid &points) {
  Knots u(points.NbRows()), v(points.NbColumns());
  const occ::handle<Geom_BSplineSurface> patch =
      new Geom_BSplineSurface(points, u.values, v.values, u.mult, v.mult, u.degree, v.degree);
  shell.Add(BRepBuilderAPI_MakeFace(patch, 1e-7).Face());
}

TopoDS_Edge edge(const NCollection_Array1<gp_Pnt> &line) {
  Knots k(line.Length());
  return BRepBuilderAPI_MakeEdge(new Geom_BSplineCurve(line, k.values, k.mult, k.degree)).Edge();
}

TopoDS_Solid close_shell(BRepBuilderAPI_Sewing &shell) {
  shell.Perform();
  const auto &result = shell.SewedShape();
  if (result.IsNull() || result.ShapeType() != TopAbs_SHELL || shell.NbFreeEdges() != 0)
    throw std::runtime_error("The relief panels did not close.");
  auto solid = BRepBuilderAPI_MakeSolid(TopoDS::Shell(result)).Solid();
  if (!BRepLib::OrientClosedSolid(solid))
    throw std::runtime_error("Could not orient the carving.");
  return solid;
}

enum Sides { Bottom = 1, Right = 2, Top = 4, Left = 8, All = 15 };

// Stitch the carved surface to a planar mounting face. Omit sides where panels meet.
template <class Map> void panel(BRepBuilderAPI_Sewing &shell, int m, int n, int sides, Map point) {
  Grid grid(0, m, 0, n);
  for (int i = 0; i <= m; ++i)
    for (int j = 0; j <= n; ++j)
      grid(i, j) = point(double(i) / m, double(j) / n);
  surface(shell, grid);
  BRepBuilderAPI_MakeWire back;
  for (int side : {Bottom, Right, Top, Left}) {
    const int count = (side == Bottom || side == Top) ? m : n;
    Grid wall(0, count, 0, 1);
    NCollection_Array1<gp_Pnt> line(0, count);
    for (int i = 0; i <= count; ++i) {
      auto p = side == Bottom  ? grid(i, 0)
               : side == Right ? grid(m, i)
               : side == Top   ? grid(m - i, n)
                               : grid(0, n - i);
      wall(i, 1) = p;
      p.SetZ(0);
      line(i) = wall(i, 0) = p;
    }
    // Preserve exact planar walls around the picture and straight edges for snapping.
    bool flat = true;
    for (int i = 1; i <= count; ++i)
      flat &= wall(i, 1).Z() == wall(0, 1).Z() &&
              line(i).Distance(line(0).Translated(gp_Vec(line(0), line(count)) * (double(i) / count))) < 1e-8;
    if (sides & side) {
      if (flat) {
        auto wire = BRepBuilderAPI_MakePolygon(line(0), line(count), wall(count, 1), wall(0, 1), true).Wire();
        shell.Add(BRepBuilderAPI_MakeFace(wire).Face());
      } else {
        surface(shell, wall);
      }
    }
    back.Add(flat ? BRepBuilderAPI_MakeEdge(line(0), line(count)).Edge() : edge(line));
  }
  shell.Add(BRepBuilderAPI_MakeFace(back.Wire(), true).Face());
}

TopoDS_Shape block(double w, double d, double z, double h) {
  return BRepPrimAPI_MakeBox(gp_Pnt(-w / 2, -d / 2, z), w, d, h).Shape();
}

// A symmetrical acanthus fan with alternating long and short blades.
double fan(double x, double y) {
  x = std::abs(x);
  return std::max({leaf(x, y, 0, .01, 0, .98, .13, 0), .96 * leaf(x, y, .03, .03, .32, .92, .113, .09),
                   .87 * leaf(x, y, .06, .02, .47, .68, .103, .066),
                   .74 * leaf(x, y, .05, .01, .5, .39, .09, .032),
                   .7 * leaf(x, y, .03, .01, .49, .18, .06, 0, false)});
}

TopoDS_Shape molding(const Ornament &s) {
  BRepBuilderAPI_Sewing shell;
  for (unsigned i = 0; i < s.repeats; ++i) {
    panel(shell, 44, 60, Top | Bottom | (i == 0 ? Left : 0) | (i + 1 == s.repeats ? Right : 0),
          [&](double u, double v) {
            const double beads = bead(std::remainder(5 * u, 1.) / .43, (v - .155) / .063);
            const double h = std::max({.53 * ridge((v - .041) / .04), .66 * beads, .44 * ridge((v - .25) / .029),
                                       .65 * ridge((v - .939) / .056), fan(u - .5, (v - .28) / .6),
                                       .35 * ridge((v - .863) / .017)});
            return gp_Pnt(s.length * ((i + u) / s.repeats - .5), s.width * (v - .5), s.thickness + s.relief * h);
          });
  }
  return close_shell(shell);
}

// v runs from the outside edge to the photo. Continue the rail cross-section
// through each mitre, including the bead centred on the joint.
double trim(double v, double u) {
  return std::max({.38 * ridge((v - .035) / .033), .48 * ridge((v - .788) / .028), .71 * ridge((v - .862) / .049),
                   .42 * bead(std::remainder(u, 1.) / .44, (v - .95) / .034)});
}

TopoDS_Shape frame(const Ornament &s) {
  BRepBuilderAPI_Sewing shell;
  const double b = s.border;
  constexpr int across = 54;
  for (int sign : {-1, 1}) {
    for (bool vertical : {false, true}) {
      const unsigned count = vertical ? s.repeats : s.across;
      const double length = vertical ? s.length : s.width;
      const double half = (vertical ? s.width : s.length) / 2;
      for (unsigned i = 0; i < count; ++i) {
        panel(shell, 60, across, Bottom | Top, [&](double u, double v) {
          const double x = std::abs(u - .5), y = (v - .07) / .68;
          const double scrollwork = std::max(
              {.93 * scroll((x - .278) / .17, (y - .49) / .378), .86 * leaf(x, y, .03, .93, .49, .65, .10, -.092),
               .88 * leaf(x, y, 0, .89, .32, .04, .083, -.08), .82 * leaf(x, y, 0, .95, .05, .04, .085, 0),
               .76 * leaf(x, y, .15, .13, .5, .27, .068, -.03)});
          const double z =
              std::max(trim(v, u * 12), scrollwork * unit(y * 14) * unit((1 - y) * 14) * unit((.5 - x) * 30));
          const double a = length * ((i + u) / count - .5), d = sign * (half + (1 - v) * b);
          return gp_Pnt(vertical ? d : a, vertical ? a : d, s.thickness + z * s.relief);
        });
      }
    }
    for (int other : {-1, 1}) {
      panel(shell, across, across, Bottom | Left, [&](double u, double v) {
        const double x = std::min(u, v), y = std::max(u, v);
        const double curl = .95 * scroll((x - .32) / .225, (y - .64) / .265);
        const double carving =
            std::max({curl, leaf(x, y, .1, .1, .73, .73, .18, 0), .91 * leaf(x, y, .09, .1, .13, .89, .074, .021),
                      .83 * leaf(x, y, .14, .15, .24, .85, .074, -.053)});
        const double h = std::max(trim(x, 0), carving * unit((1 - y) * 18) * unit(x * 18));
        return gp_Pnt(sign * (s.width / 2 + b * (1 - u)), other * (s.length / 2 + b * (1 - v)),
                      s.thickness + s.relief * h);
      });
    }
  }
  auto solid = close_shell(shell);
  return BRepAlgoAPI_Cut(solid, block(s.width + 6.5, s.length + 6.5, -1, s.recess + 1)).Shape();
}

// One scalloped corner with two tapering fronds. Swap the axes for the other arm.
TopoDS_Shape corner(const Ornament &s, bool floral) {
  BRepBuilderAPI_Sewing shell;
  auto point = [&](double x, double y, double h) {
    return gp_Pnt((x - .5) * s.length, (.5 - y) * s.length, s.thickness + s.relief * h);
  };
  const double span = floral ? .42 : .34;
  // The stem turns through a quarter circle. The first row on each arm
  // continues that cross-section, so the frond flows across the joint.
  auto stem = [&](double t) {
    return floral ? .48 * ridge((t - .54) / .079)
                  : std::max(.85 * ridge((t - .61) / .129), .52 * ridge((t - .78) / .057));
  };
  panel(shell, 64, 64, Bottom | Left, [&](double u, double v) {
    auto scallop = [](double t) { return .072 * sq(std::sin(2 * pi * t)) + .22 * std::pow(t, 6); };
    const double x = std::min(u, v), y = std::max(u, v);
    const double bloom = std::max(
        {flower((u - .34) / .31, (v - .34) / .31, 7), .88 * flower((x - .33) / .27, (y - .79) / .23, 5),
         .82 * leaf(x, y, .58, .64, .68, 1., .108, -.072), .91 * leaf(x, y, .59, .61, .94, .94, .135, .015)});
    const double carving =
        std::max({scroll((x - .33) / .246, (y - .66) / .269), .9 * leaf(x, y, .02, .02, .61, .61, .157, 0),
                  .83 * leaf(x, y, .07, .08, .12, .58, .09, .04), fan((u - v) * .86, (2 - u - v) * .9)});
    const double join = stem(1 - std::hypot(1 - u, 1 - v));
    const double h = std::max((floral ? bloom : carving) * unit((1 - y) * 14), join);
    return point(span * (u + (1 - u) * scallop(v)), span * (v + (1 - v) * scallop(u)), h);
  });
  for (bool swap : {false, true}) {
    panel(shell, 88, 64, Bottom | Right | Top, [&](double t, double v) {
      const double x = span + (1 - span) * t;
      const double mid = .61 - .13 * std::sin(pi * t) - .109 * t;
      const double lobes = sq(std::sin((floral ? 4 : 5) * pi * t));
      const double half =
          .39 * (1 - .54 * t) * (1 - (floral ? .36 : .18) * lobes) * (.19 + .81 * ridge(unit((t - .87) / .13)));
      const double y = span * (mid + (2 * v - 1) * half);
      double h = stem(v);
      if (floral) {
        // Buds, pointed paired leaves and a curled tendril at the tip.
        h = std::max(
            {h, flower((t - .146) / .135, (v - .31) / .3, 6), .86 * leaf(t, v, .02, .55, .27, .98, .12, -.045),
             .91 * leaf(t, v, .18, .56, .53, .018, .113, .021), .89 * leaf(t, v, .28, .54, .56, .95, .125, -.02),
             .86 * leaf(t, v, .39, .48, .79, .69, .126, -.036), .72 * leaf(t, v, .49, .41, .73, .04, .12, .034),
             .83 * scroll((t - .864) / .115, (v - .45) / .392)});
      } else {
        h = std::max(h, .89 * scroll((t - .169) / .145, (v - .277) / .244));
        for (int i = 0; i < 3; ++i) {
          const double a = .155 * i;
          h = std::max({h, leaf(t, v, .23 + a, .51, .55 + a, .025, .111, .033),
                        .72 * leaf(t, v, .12 + a, .77, .48 + a, .977, .083, -.016, false)});
        }
        h = std::max(h, .91 * leaf(t, v, .66, .47, .999, .48, .272, -.032));
      }
      h = std::max(stem(v), h * unit(t * 20)) * unit((1 - t) * 14);
      return swap ? point(y, x, h) : point(x, y, h);
    });
  }
  return close_shell(shell);
}

// A fluted cylinder with a continuous rounded cross-section. The second style
// picks out a vertical string of almond-shaped ornaments inside each flute.
TopoDS_Shape shaft(const Ornament &s, double low, double high) {
  BRepBuilderAPI_Sewing shell;
  BRepBuilderAPI_MakeWire base, top;
  const int n = s.relief > 0 ? std::clamp(int((high - low) / s.diameter * 1.5), 2, 14) * 8 : 1;
  for (unsigned k = 0; k < s.repeats; ++k) {
    constexpr int m = 10;
    Grid grid(0, m, 0, n);
    NCollection_Array1<gp_Pnt> bottom(0, m), end(0, m);
    for (int i = 0; i <= m; ++i) {
      double t = double(i) / m, a = 2 * pi * (k + t) / s.repeats;
      for (int j = 0; j <= n; ++j) {
        const double z = double(j) / n;
        const double carving = s.relief * bead((t - .5) * 2.75, (std::remainder(z * n / 8 + .5, 1.)) / .44);
        const double r = s.diameter * (.5 - .28 * ridge((t - .5) / .42) / s.repeats * 3) + carving;
        grid(i, j) = gp_Pnt(r * std::cos(a), r * std::sin(a), low + z * (high - low));
      }
      bottom(i) = grid(i, 0);
      end(i) = grid(i, n);
    }
    surface(shell, grid);
    base.Add(edge(bottom));
    top.Add(edge(end));
  }
  shell.Add(BRepBuilderAPI_MakeFace(base.Wire(), true).Face());
  shell.Add(BRepBuilderAPI_MakeFace(top.Wire(), true).Face());
  return close_shell(shell);
}

TopoDS_Shape pillar(const Ornament &s) {
  const double d = s.diameter, foot = s.foot > 0 ? .105 * d : 0;
  const double z = foot + .39 * d, neck = s.length - .5 * d;
  auto column = shaft(s, z + .22 * d, neck - .14 * d);
  TopoDS_Shape solid = block(s.width, s.width, foot, .4 * d);
  auto add = [&](const TopoDS_Shape &part) { solid = BRepAlgoAPI_Fuse(solid, part).Shape(); };
  auto collar = [&](double at, double r, double h) {
    add(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, at), gp::DZ()), r, h).Shape());
  };
  auto ring = [&](double at, double r, double tube) {
    add(BRepPrimAPI_MakeTorus(gp_Ax2(gp_Pnt(0, 0, at), gp::DZ()), r, tube).Shape());
  };
  collar(z - .02 * d, .54 * d, .24 * d);
  ring(z + .074 * d, .545 * d, .071 * d);
  ring(z + .175 * d, .534 * d, .037 * d);

  if (foot > 0)
    collar(0, s.foot / 2, foot + .015 * d);
  auto pedestal = solid;
  solid = block(1.49 * d, 1.13 * d, neck, .39 * d);
  collar(neck - .14 * d, .55 * d, .18 * d);
  ring(neck - .083 * d, .55 * d, .05 * d);

  add(block(1.59 * d, 1.25 * d, neck + .37 * d, .13 * d));
  // Two volutes on each face of the capital, with an egg-and-dart band between.
  BRepBuilderAPI_Sewing shell;
  panel(shell, 106, 38, All, [&](double u, double v) {
    const double x = std::abs(2 * u - 1);
    const double spiral = scroll((.717 - x) / .24, (v - .49) / .424);
    const double eggs = bead(std::remainder(x, .16) / .075, (v - .47) / .31) * unit((.473 - x) * 20);
    const double band = s.foot > 0 ? .78 * fan(x, (v - .045) / .77) : .45 * eggs;
    const double h = std::max({spiral, band, .45 * ridge((v - .887) / .074)});
    return gp_Pnt(.745 * d * (2 * u - 1), .39 * d * v, d * (.031 + .103 * h));
  });
  auto front = close_shell(shell);
  for (int side : {-1, 1}) {
    gp_Trsf pose;
    pose.SetValues(side, 0, 0, 0, 0, 0, -side, -side * .551 * d, 0, 1, 0, neck);
    add(BRepBuilderAPI_Transform(front, pose, true).Shape());
  }
  add(column);
  add(pedestal);
  return solid;
}
} // namespace

std::unique_ptr<Shape> ornament(rust::Str kind, const Ornament &s) {
  const std::string name(kind);
  TopoDS_Shape result;
  if (name == "ornate_frame")
    result = frame(s);
  else if (name == "ornate_molding")
    result = molding(s);
  else if (name == "scroll_corner" || name == "floral_corner")
    result = corner(s, name == "floral_corner");
  else if (name == "ionic_pillar" || name == "ornate_pillar")
    result = pillar(s);
  else
    throw std::runtime_error("Unknown carving.");
  TopExp_Explorer solids(result, TopAbs_SOLID);
  if (!solids.More())
    throw std::runtime_error("The carving has no solid.");
  auto body = solids.Current();
  solids.Next();
  if (solids.More() || !BRepCheck_Analyzer(body).IsValid())
    throw std::runtime_error("The carving did not form one valid solid. Try different dimensions.");
  return std::make_unique<Shape>(body);
}
} // namespace simplecad
