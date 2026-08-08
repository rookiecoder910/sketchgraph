/* ============================================================
   wires.js - free-hand connector lines

   A wire is routed as a few waypoints (straight shot when there is room,
   an elbow around the back when the target sits to the left), resampled,
   then pushed through the sketch engine so it comes out wavy.

   Newly created wires animate on with a pencil-drawing effect. We track
   which ids have already been painted so an existing wire never
   re-animates on an unrelated repaint.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var sketch = App.sketch;
  var catalog = App.catalog;
  var svg = util.svg;

  var STUB = 26;       // how far a wire leaves a port before turning
  var SAMPLES = 14;    // waypoints after resampling
  var DETOUR = 46;     // vertical detour when routing backwards

  var geom = {};                        // wire id -> { points, length, valid }
  var drawn = Object.create(null);      // ids already painted at least once

  /** Forget animation history (after import / new document). */
  function resetAnimations() { drawn = Object.create(null); }

  /* ============================================================
     ROUTING
     ============================================================ */

  /** Waypoints from an output port to an input port. */
  function waypoints(a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;

    if (dx > STUB * 2) {
      // comfortable left-to-right: a relaxed S
      var bend = Math.min(dx * 0.42, 110);
      return [
        { x: a.x, y: a.y },
        { x: a.x + bend, y: a.y + dy * 0.06 },
        { x: b.x - bend, y: b.y - dy * 0.06 },
        { x: b.x, y: b.y }
      ];
    }

    // target is level with or behind the source: loop around
    var outX = a.x + STUB;
    var inX = b.x - STUB;
    var midY = (a.y + b.y) / 2 + (Math.abs(dy) < 24 ? DETOUR : 0);
    return [
      { x: a.x, y: a.y },
      { x: outX, y: a.y },
      { x: outX + 8, y: midY },
      { x: inX - 8, y: midY },
      { x: inX, y: b.y },
      { x: b.x, y: b.y }
    ];
  }

  /** Even samples along a polyline, keeping the endpoints exact. */
  function resample(points, count) {
    if (points.length < 2) return points.slice();
    var segs = [];
    var total = 0;
    for (var i = 1; i < points.length; i++) {
      var len = util.dist(points[i - 1].x, points[i - 1].y, points[i].x, points[i].y);
      segs.push(len);
      total += len;
    }
    if (total === 0) return points.slice();

    var out = [{ x: points[0].x, y: points[0].y }];
    for (var s = 1; s < count - 1; s++) {
      var target = (total * s) / (count - 1);
      var run = 0, idx = 0;
      while (idx < segs.length && run + segs[idx] < target) { run += segs[idx]; idx += 1; }
      if (idx >= segs.length) idx = segs.length - 1;
      var t = segs[idx] === 0 ? 0 : (target - run) / segs[idx];
      out.push({
        x: points[idx].x + (points[idx + 1].x - points[idx].x) * t,
        y: points[idx].y + (points[idx + 1].y - points[idx].y) * t
      });
    }
    out.push({ x: points[points.length - 1].x, y: points[points.length - 1].y });
    return out;
  }

  function polylineLength(points) {
    var total = 0;
    for (var i = 1; i < points.length; i++) {
      total += util.dist(points[i - 1].x, points[i - 1].y, points[i].x, points[i].y);
    }
    return total;
  }

  /**
   * Resolve a wire into drawable geometry.
   * Returns null when either endpoint no longer exists.
   */
  function resolve(wire) {
    var a = App.blocks.portPoint(wire.from, wire.fromPort, 'out');
    var b = App.blocks.portPoint(wire.to, wire.toPort, 'in');
    if (!a || !b) return null;

    var points = resample(waypoints(a, b), SAMPLES);
    return {
      points: points,
      from: a,
      to: b,
      length: polylineLength(points),
      valid: catalog.typesCompatible(a.type, b.type),
      fromType: a.type,
      toType: b.type
    };
  }

  /* ============================================================
     DRAW
     ============================================================ */

  function draw(wire, info, t, index, options) {
    options = options || {};
    var store = App.store;
    var selected = store.isSelected(wire.id);
    var rough = store.settings().roughness;
    var rng = App.rng.make(wire.id);

    var color;
    if (!wire.enabled) color = t.inkSoft;
    else if (!info.valid) color = t.invalid;
    else if (selected) color = t.teal;
    else color = t.ink;

    var group = svg('g', {
      'data-kind': 'wire',
      'data-id': wire.id,
      class: 'wire' + (selected ? ' is-selected' : '') +
             (info.valid ? '' : ' is-invalid') +
             (wire.enabled ? '' : ' is-disabled')
    });

    var strokes = sketch.freehand(info.points, {
      rng: rng, roughness: rough * 1.25, bowing: 1.2
    });

    /* wide invisible hit path */
    group.appendChild(svg('path', {
      d: strokes[0],
      class: 'wire-hit'
    }));

    /* glow under a selected or hovered wire */
    group.appendChild(svg('path', {
      d: strokes[0],
      fill: 'none',
      stroke: selected ? t.teal : t.orange,
      'stroke-width': 7,
      'stroke-linecap': 'round',
      class: 'wire-glow',
      'pointer-events': 'none'
    }));

    var fresh = options.animate;

    strokes.forEach(function (d, i) {
      var path = svg('path', {
        d: d,
        fill: 'none',
        stroke: color,
        'stroke-width': i === 0 ? (selected ? 2.5 : 1.9) : 1.1,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        opacity: i === 0 ? (wire.enabled ? '1' : '.5') : '.45',
        'stroke-dasharray': info.valid ? null : '9 6',
        class: 'wire-path' + (fresh ? ' is-drawing' : ''),
        'pointer-events': 'none'
      });
      if (fresh) {
        var len = Math.ceil(info.length * 1.2) + 20;
        path.style.setProperty('--draw-len', String(len));
        path.style.setProperty('--draw-delay', (index * 55 + i * 90) + 'ms');
      }
      group.appendChild(path);
    });

    /* arrowhead into the input port */
    var last = info.points[info.points.length - 1];
    var prev = info.points[info.points.length - 2] || last;
    var head = svg('path', {
      d: sketch.arrowHead(last.x, last.y, last.x - prev.x, last.y - prev.y, 8, {
        rng: App.rng.make(wire.id + ':head'), roughness: rough
      }),
      fill: 'none',
      stroke: color,
      'stroke-width': selected ? 2.2 : 1.7,
      'stroke-linecap': 'round',
      opacity: wire.enabled ? '1' : '.5',
      class: 'wire-head' + (fresh ? ' is-drawing-head' : ''),
      'pointer-events': 'none'
    });
    if (fresh) head.style.setProperty('--draw-delay', (index * 55 + 200) + 'ms');
    group.appendChild(head);

    /* a small "!" marker where the types disagree */
    if (!info.valid) {
      var mid = info.points[Math.floor(info.points.length / 2)];
      group.appendChild(svg('text', {
        x: util.round(mid.x, 2),
        y: util.round(mid.y - 9, 2),
        'text-anchor': 'middle',
        'font-family': util.FONT_STACK,
        'font-size': 12,
        'font-weight': '700',
        fill: t.invalid,
        'pointer-events': 'none'
      }, info.fromType + ' \u2260 ' + info.toType));
    }

    return group;
  }

  /* ============================================================
     RENDER PASS
     ============================================================ */

  function render(ctx) {
    var t = ctx.theme;
    geom = {};
    var newCount = 0;

    App.store.wires().forEach(function (wire, i) {
      var info = resolve(wire);
      if (!info) return;
      geom[wire.id] = info;

      var animate = !drawn[wire.id];
      if (animate) {
        drawn[wire.id] = true;
        newCount += 1;
      }
      ctx.layers.wires.appendChild(draw(wire, info, t, animate ? newCount - 1 : 0, {
        animate: animate
      }));
    });
  }

  /* ============================================================
     QUERIES
     ============================================================ */

  function geometryOf(id) { return geom[id] || null; }

  function distanceTo(id, x, y) {
    var info = geom[id] || resolve(App.store.wireById(id) || {});
    if (!info) return Infinity;
    var best = Infinity;
    for (var i = 1; i < info.points.length; i++) {
      best = Math.min(best, util.distToSegment(
        x, y, info.points[i - 1].x, info.points[i - 1].y, info.points[i].x, info.points[i].y));
    }
    return best;
  }

  function wireAt(x, y, tolerance) {
    var tol = tolerance === undefined ? 9 : tolerance;
    var best = null, bestD = tol;
    App.store.wires().forEach(function (w) {
      var d = distanceTo(w.id, x, y);
      if (d < bestD) { bestD = d; best = w; }
    });
    return best;
  }

  function idsInRect(rect) {
    var out = [];
    App.store.wires().forEach(function (w) {
      var info = geom[w.id];
      if (!info) return;
      for (var i = 0; i < info.points.length; i++) {
        if (util.pointInRect(info.points[i].x, info.points[i].y, rect)) { out.push(w.id); return; }
      }
    });
    return out;
  }

  function contentBounds() {
    var boxes = [];
    Object.keys(geom).forEach(function (id) {
      geom[id].points.forEach(function (p) { boxes.push({ x: p.x, y: p.y, w: 0, h: 0 }); });
    });
    return boxes.length ? util.bboxOf(boxes) : null;
  }

  /**
   * A wire is legal when it runs output -> input, across two different
   * blocks, and the destination input is still free.
   * Returns { ok, reason }.
   */
  function validateConnection(from, to) {
    if (!from || !to) return { ok: false, reason: 'Needs a start and an end' };
    if (from.side !== 'out') return { ok: false, reason: 'Start from an output port' };
    if (to.side !== 'in') return { ok: false, reason: 'Wires end on an input port' };
    if (from.block === to.block) return { ok: false, reason: 'A block cannot feed itself' };

    var existing = App.store.wireIntoPort(to.block, to.port);
    if (existing) return { ok: false, reason: 'That input already has a source' };

    var duplicate = App.store.wires().some(function (w) {
      return w.from === from.block && w.fromPort === from.port &&
             w.to === to.block && w.toPort === to.port;
    });
    if (duplicate) return { ok: false, reason: 'Those ports are already wired' };

    return {
      ok: true,
      typeMatch: catalog.typesCompatible(from.type, to.type),
      reason: ''
    };
  }

  /** Preview path used while dragging a new wire. */
  function ghostPath(from, cursor) {
    var pts = resample(waypoints(from, { x: cursor.x, y: cursor.y }), 10);
    return sketch.freehand(pts, {
      rng: App.rng.make('ghost'), roughness: 1.4, bowing: 1.2, passes: 1
    })[0];
  }

  App.wires = {
    STUB: STUB,
    waypoints: waypoints,
    resample: resample,
    resolve: resolve,
    draw: draw,
    render: render,
    geometryOf: geometryOf,
    distanceTo: distanceTo,
    wireAt: wireAt,
    idsInRect: idsInRect,
    contentBounds: contentBounds,
    validateConnection: validateConnection,
    ghostPath: ghostPath,
    resetAnimations: resetAnimations
  };
})(window.App = window.App || {});
