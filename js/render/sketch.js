/* ============================================================
   sketch.js - hand-drawn geometry

   Produces SVG path data that looks pencil-drawn: every straight line
   becomes a slightly bowed cubic with jittered endpoints, and each
   outline is stroked TWICE with different jitter, which is what gives
   the characteristic sketched double-stroke.

   All randomness comes from a seeded generator (see core/rng.js), so a
   shape drawn from the same seed is pixel-identical every repaint.

   Every function returns either a `d` string or an array of `d` strings
   (one per pencil pass).
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;

  var DEFAULTS = {
    roughness: 1.1,     // how far strokes wander
    bowing: 1.4,        // how much straight lines bend
    passes: 2,          // pencil strokes per outline
    curveSteps: 11      // samples around an ellipse
  };

  function opts(o) {
    o = o || {};
    return {
      rng: o.rng || App.rng.make('sketch'),
      roughness: o.roughness === undefined ? DEFAULTS.roughness : o.roughness,
      bowing: o.bowing === undefined ? DEFAULTS.bowing : o.bowing,
      passes: o.passes === undefined ? DEFAULTS.passes : o.passes,
      curveSteps: o.curveSteps || DEFAULTS.curveSteps
    };
  }

  function n(v) { return util.round(v, 2); }

  /* ---------------------------------------------------------- jitter */

  /** Random offset in [-amount, amount], scaled by roughness. */
  function jitter(o, amount, gain) {
    return o.roughness * (gain === undefined ? 1 : gain) * (o.rng() * 2 - 1) * amount;
  }

  /**
   * Long strokes should not wobble proportionally as much as short ones,
   * otherwise a 600px line looks like a snake.
   */
  function gainFor(length) {
    if (length < 200) return 1;
    if (length > 500) return 0.4;
    return -0.0016668 * length + 1.233334;
  }

  /* ---------------------------------------------------------- lines */

  /**
   * One pencil stroke from (x1,y1) to (x2,y2) as a bowed cubic.
   * `pass` 0 is the confident stroke, 1+ are lighter overlay strokes
   * with tighter jitter.
   */
  function strokeSegment(o, x1, y1, x2, y2, pass, moveTo) {
    var dx = x2 - x1, dy = y2 - y1;
    var lenSq = dx * dx + dy * dy;
    var len = Math.sqrt(lenSq);
    var gain = gainFor(len);

    var offset = 2;
    if (offset * offset * 100 > lenSq) offset = len / 10;
    var half = offset / 2;
    var amount = pass === 0 ? offset : half;

    // where along the line the bow peaks
    var diverge = 0.2 + o.rng() * 0.2;
    var bowX = o.bowing * offset * dy / 200;
    var bowY = o.bowing * offset * -dx / 200;
    bowX += jitter(o, Math.abs(bowX) + 0.6, gain);
    bowY += jitter(o, Math.abs(bowY) + 0.6, gain);

    var j = function () { return jitter(o, amount, gain); };

    var d = '';
    if (moveTo) d += 'M' + n(x1 + j()) + ',' + n(y1 + j());
    d += 'C' + n(bowX + x1 + dx * diverge + j()) + ',' + n(bowY + y1 + dy * diverge + j()) +
         ' ' + n(bowX + x1 + dx * diverge * 2 + j()) + ',' + n(bowY + y1 + dy * diverge * 2 + j()) +
         ' ' + n(x2 + j()) + ',' + n(y2 + j());
    return d;
  }

  /** Hand-drawn line. Returns one `d` per pencil pass. */
  function line(x1, y1, x2, y2, o) {
    var c = opts(o);
    var out = [];
    for (var p = 0; p < c.passes; p++) {
      out.push(strokeSegment(c, x1, y1, x2, y2, p, true));
    }
    return out;
  }

  /** Single-pass line, handy for hatching and small ticks. */
  function thinLine(x1, y1, x2, y2, o) {
    return strokeSegment(opts(o), x1, y1, x2, y2, 0, true);
  }

  /* ---------------------------------------------------------- polylines */

  /**
   * Hand-drawn polyline. Corners stay put (each segment is its own
   * stroke) which keeps rectangles reading as rectangles.
   */
  function poly(points, closed, o) {
    var c = opts(o);
    var out = [];
    for (var p = 0; p < c.passes; p++) {
      var d = '';
      for (var i = 0; i < points.length - 1; i++) {
        d += strokeSegment(c, points[i].x, points[i].y, points[i + 1].x, points[i + 1].y, p, i === 0);
      }
      if (closed && points.length > 2) {
        var last = points[points.length - 1], first = points[0];
        d += strokeSegment(c, last.x, last.y, first.x, first.y, p, false);
      }
      out.push(d);
    }
    return out;
  }

  /** Hand-drawn rectangle. */
  function rect(x, y, w, h, o) {
    return poly([
      { x: x, y: y },
      { x: x + w, y: y },
      { x: x + w, y: y + h },
      { x: x, y: y + h }
    ], true, o);
  }

  /**
   * Rectangle with softened corners: the pencil rounds corners naturally,
   * so this overshoots each corner slightly for a more relaxed feel.
   */
  function softRect(x, y, w, h, r, o) {
    var c = opts(o);
    r = Math.min(r === undefined ? 6 : r, w / 2, h / 2);
    var out = [];

    for (var p = 0; p < c.passes; p++) {
      var d = 'M' + n(x + r + jitter(c, 1)) + ',' + n(y + jitter(c, 1));
      d += strokeSegment(c, x + r, y, x + w - r, y, p, false);
      d += 'Q' + n(x + w + jitter(c, 1.2)) + ',' + n(y + jitter(c, 1.2)) +
           ' ' + n(x + w) + ',' + n(y + r);
      d += strokeSegment(c, x + w, y + r, x + w, y + h - r, p, false);
      d += 'Q' + n(x + w + jitter(c, 1.2)) + ',' + n(y + h + jitter(c, 1.2)) +
           ' ' + n(x + w - r) + ',' + n(y + h);
      d += strokeSegment(c, x + w - r, y + h, x + r, y + h, p, false);
      d += 'Q' + n(x + jitter(c, 1.2)) + ',' + n(y + h + jitter(c, 1.2)) +
           ' ' + n(x) + ',' + n(y + h - r);
      d += strokeSegment(c, x, y + h - r, x, y + r, p, false);
      d += 'Q' + n(x + jitter(c, 1.2)) + ',' + n(y + jitter(c, 1.2)) +
           ' ' + n(x + r) + ',' + n(y);
      out.push(d);
    }
    return out;
  }

  /* ---------------------------------------------------------- curves */

  /** Catmull-Rom through the given points, emitted as cubic beziers. */
  function through(points, closed) {
    if (!points || points.length < 2) return '';
    var pts = points.slice();
    if (closed) pts = [pts[pts.length - 1]].concat(pts, [pts[0], pts[1]]);
    else pts = [pts[0]].concat(pts, [pts[pts.length - 1]]);

    var d = 'M' + n(pts[1].x) + ',' + n(pts[1].y);
    for (var i = 1; i < pts.length - 2; i++) {
      var p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2];
      d += 'C' + n(p1.x + (p2.x - p0.x) / 6) + ',' + n(p1.y + (p2.y - p0.y) / 6) +
           ' ' + n(p2.x - (p3.x - p1.x) / 6) + ',' + n(p2.y - (p3.y - p1.y) / 6) +
           ' ' + n(p2.x) + ',' + n(p2.y);
    }
    if (closed) d += 'Z';
    return d;
  }

  /**
   * Wobbly freehand curve through waypoints: samples the smooth spline
   * then nudges each sample, so the result reads as drawn by hand rather
   * than plotted.
   */
  function freehand(points, o) {
    var c = opts(o);
    if (points.length < 2) return [''];
    var out = [];

    for (var p = 0; p < c.passes; p++) {
      var amount = p === 0 ? 1.5 : 1;
      var wobbled = points.map(function (pt, i) {
        // keep the first and last point anchored so wires meet their ports
        var lock = i === 0 || i === points.length - 1;
        return {
          x: pt.x + (lock ? 0 : jitter(c, amount * 1.6)),
          y: pt.y + (lock ? 0 : jitter(c, amount * 1.6))
        };
      });
      out.push(through(wobbled, false));
    }
    return out;
  }

  /* ---------------------------------------------------------- ellipses */

  function ellipse(cx, cy, rx, ry, o) {
    var c = opts(o);
    var out = [];
    var steps = Math.max(6, c.curveSteps);

    for (var p = 0; p < c.passes; p++) {
      var amount = p === 0 ? 1 : 0.7;
      var pts = [];
      // start at a random angle so the seam is not always on the right
      var phase = c.rng() * Math.PI * 2;
      for (var i = 0; i < steps; i++) {
        var a = phase + (i / steps) * Math.PI * 2 + jitter(c, 0.08);
        pts.push({
          x: cx + Math.cos(a) * (rx + jitter(c, rx * 0.06 + amount * 0.7)),
          y: cy + Math.sin(a) * (ry + jitter(c, ry * 0.06 + amount * 0.7))
        });
      }
      out.push(through(pts, true));
    }
    return out;
  }

  function circle(cx, cy, r, o) {
    return ellipse(cx, cy, r, r, o);
  }

  /* ---------------------------------------------------------- fills */

  /** Liang-Barsky clip of a segment against an axis-aligned rect. */
  function clipToRect(x1, y1, x2, y2, rx, ry, rw, rh) {
    var t0 = 0, t1 = 1;
    var dx = x2 - x1, dy = y2 - y1;
    var edges = [
      { p: -dx, q: x1 - rx },
      { p: dx, q: rx + rw - x1 },
      { p: -dy, q: y1 - ry },
      { p: dy, q: ry + rh - y1 }
    ];

    for (var i = 0; i < 4; i++) {
      var p = edges[i].p, q = edges[i].q;
      if (Math.abs(p) < 1e-9) {
        if (q < 0) return null;      // parallel and outside
        continue;
      }
      var t = q / p;
      if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
      else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
    return {
      x1: x1 + t0 * dx, y1: y1 + t0 * dy,
      x2: x1 + t1 * dx, y2: y1 + t1 * dy
    };
  }

  /**
   * Parallel pencil strokes filling a rect - the classic sketch shading.
   * `angle` in degrees, `gap` in px. Returns a single `d`.
   */
  function hachure(x, y, w, h, o) {
    var c = opts(o);
    var angle = (o && o.angle !== undefined ? o.angle : -41) * Math.PI / 180;
    var gap = (o && o.gap) || 8;

    var dirX = Math.cos(angle), dirY = Math.sin(angle);
    var normX = -dirY, normY = dirX;
    var cx = x + w / 2, cy = y + h / 2;
    var reach = Math.sqrt(w * w + h * h);
    var span = Math.ceil(reach / gap / 2) + 1;

    var d = '';
    for (var i = -span; i <= span; i++) {
      var offset = i * gap + jitter(c, gap * 0.16);
      var mx = cx + normX * offset;
      var my = cy + normY * offset;
      var seg = clipToRect(
        mx - dirX * reach, my - dirY * reach,
        mx + dirX * reach, my + dirY * reach,
        x, y, w, h
      );
      if (!seg) continue;
      // pull the ends in a touch so strokes do not perfectly touch the edge
      var shrink = 0.06;
      var sx = seg.x1 + (seg.x2 - seg.x1) * shrink;
      var sy = seg.y1 + (seg.y2 - seg.y1) * shrink;
      var ex = seg.x2 - (seg.x2 - seg.x1) * shrink;
      var ey = seg.y2 - (seg.y2 - seg.y1) * shrink;
      d += strokeSegment(c, sx, sy, ex, ey, 0, true);
    }
    return d;
  }

  /** Two hachure passes at opposing angles. */
  function crosshatch(x, y, w, h, o) {
    var base = o || {};
    var a = base.angle === undefined ? -41 : base.angle;
    var one = hachure(x, y, w, h, Object.assign({}, base, { angle: a }));
    var two = hachure(x, y, w, h, Object.assign({}, base, { angle: a + 84 }));
    return one + two;
  }

  /* ---------------------------------------------------------- glyphs */

  /** Hand-drawn plus sign. */
  function plus(cx, cy, r, o) {
    var c = opts(o);
    return strokeSegment(c, cx - r, cy, cx + r, cy, 0, true) +
           strokeSegment(c, cx, cy - r, cx, cy + r, 0, true);
  }

  /** Hand-drawn minus sign. */
  function minus(cx, cy, r, o) {
    return strokeSegment(opts(o), cx - r, cy, cx + r, cy, 0, true);
  }

  /** Hand-drawn cross / x. */
  function cross(cx, cy, r, o) {
    var c = opts(o);
    return strokeSegment(c, cx - r, cy - r, cx + r, cy + r, 0, true) +
           strokeSegment(c, cx + r, cy - r, cx - r, cy + r, 0, true);
  }

  /** Hand-drawn arrowhead pointing along (dx,dy). */
  function arrowHead(x, y, dx, dy, size, o) {
    var c = opts(o);
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / len, uy = dy / len;
    var s = size === undefined ? 8 : size;
    var spread = 0.52;

    var lx = x - (ux * Math.cos(spread) - uy * Math.sin(spread)) * s;
    var ly = y - (uy * Math.cos(spread) + ux * Math.sin(spread)) * s;
    var rx = x - (ux * Math.cos(-spread) - uy * Math.sin(-spread)) * s;
    var ry = y - (uy * Math.cos(-spread) + ux * Math.sin(-spread)) * s;

    return strokeSegment(c, lx, ly, x, y, 0, true) +
           strokeSegment(c, rx, ry, x, y, 0, true);
  }

  /** Wavy underline, for handwritten emphasis. */
  function underline(x1, x2, y, o) {
    var c = opts(o);
    var steps = Math.max(3, Math.round((x2 - x1) / 14));
    var pts = [];
    for (var i = 0; i <= steps; i++) {
      pts.push({
        x: x1 + (x2 - x1) * (i / steps),
        y: y + Math.sin(i * 1.3 + c.rng() * 0.4) * 1.1 + jitter(c, 0.5)
      });
    }
    return through(pts, false);
  }

  App.sketch = {
    DEFAULTS: DEFAULTS,
    line: line,
    thinLine: thinLine,
    poly: poly,
    rect: rect,
    softRect: softRect,
    freehand: freehand,
    through: through,
    ellipse: ellipse,
    circle: circle,
    hachure: hachure,
    crosshatch: crosshatch,
    clipToRect: clipToRect,
    plus: plus,
    minus: minus,
    cross: cross,
    arrowHead: arrowHead,
    underline: underline
  };
})(window.App = window.App || {});
