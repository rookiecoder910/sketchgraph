/* ============================================================
   blocks.js - drawing a block as a pencil sketch

   Size is derived from content, GNU Radio style: title width, the
   parameter lines shown when expanded, and the number of ports. There
   is nothing to resize, so a block always looks deliberate.

   Layout (world units)
   --------------------
     ┌ TITLE_H ─────────────┐
     │  Signal Source     + │   <- handwritten title + expand glyph
     ├──────────────────────┤   <- sketchy divider
     │  waveform   Cosine   │   \
     │  freq       1 k Hz   │    > one PARAM_H row per summary param
     │  amplitude  1        │   /
     └──────────────────────┘
     ports sit on the left and right edges, evenly spaced
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var sketch = App.sketch;
  var catalog = App.catalog;
  var svg = util.svg;

  var TITLE_H = 30;
  var PARAM_H = 17;
  var PARAM_PAD = 7;
  var MIN_W = 132;
  var MAX_W = 288;
  var PAD_X = 12;
  var PORT_R = 5.5;
  var PORT_GAP = 20;
  var TITLE_SIZE = 13.5;
  var PARAM_SIZE = 11;
  var NOTE_SIZE = 12.5;

  /** Layout cache, rebuilt each render: block id -> geometry. */
  var geom = {};

  /* ============================================================
     MEASURE
     ============================================================ */

  /** Summary rows shown on the face of an expanded block. */
  function summaryRows(block) {
    var d = catalog.def(block.type);
    if (!block.expanded || !d.summary || !d.summary.length) return [];
    return d.summary.map(function (key) {
      var pd = catalog.paramDef(block.type, key);
      return {
        key: key,
        label: pd ? pd.label : key,
        value: catalog.formatValue(block, key)
      };
    }).filter(function (row) { return row.value !== ''; });
  }

  /**
   * Full geometry of a block. Pure function of the block plus theme, so
   * it is safe to call from hit-testing as well as drawing.
   */
  function measure(block) {
    var d = catalog.def(block.type);
    var ports = catalog.portsOf(block);

    if (d.isNote) return measureNote(block);

    var rows = summaryRows(block);
    var titleW = util.textWidth(block.label || d.name, TITLE_SIZE, '700') + 26; // + glyph
    var widest = titleW;

    rows.forEach(function (row) {
      var w = util.textWidth(row.label, PARAM_SIZE, '400') +
              util.textWidth(row.value, PARAM_SIZE, '600') + 22;
      widest = Math.max(widest, w);
    });

    var w = util.clamp(Math.ceil(widest + PAD_X * 2), MIN_W, MAX_W);
    var bodyH = rows.length ? rows.length * PARAM_H + PARAM_PAD * 2 : 0;
    var h = TITLE_H + bodyH;

    // make room for ports even on a collapsed block
    var portRows = Math.max(ports.inputs.length, ports.outputs.length);
    h = Math.max(h, TITLE_H + (portRows > 1 ? (portRows - 1) * PORT_GAP + 18 : 0));
    h = Math.max(h, 38);

    return {
      x: block.x, y: block.y, w: w, h: h,
      titleH: TITLE_H,
      rows: rows,
      inputs: portPositions(block.x, block.y, h, ports.inputs, 'in'),
      outputs: portPositions(block.x + w, block.y, h, ports.outputs, 'out'),
      note: false
    };
  }

  function measureNote(block) {
    var body = String(catalog.paramValue(block, 'body') || '');
    var lines = util.wrapText(body || 'Note', 180, NOTE_SIZE, '400');
    var w = util.clamp(Math.ceil(util.widestLine(lines, NOTE_SIZE, '400') + 30), 120, 240);
    var h = Math.max(74, Math.ceil(lines.length * NOTE_SIZE * 1.42) + 30);
    return {
      x: block.x, y: block.y, w: w, h: h,
      titleH: 0, rows: [], inputs: [], outputs: [],
      note: true, lines: lines
    };
  }

  /** Evenly distribute ports down an edge, below the title strip. */
  function portPositions(edgeX, topY, h, ports, side) {
    if (!ports.length) return [];
    var top = topY + TITLE_H;
    var usable = Math.max(h - TITLE_H, 20);
    var step = ports.length === 1 ? 0 : Math.min(PORT_GAP, (usable - 12) / (ports.length - 1));
    var startY = ports.length === 1
      ? top + usable / 2
      : top + (usable - step * (ports.length - 1)) / 2;

    return ports.map(function (p, i) {
      return {
        name: p.name,
        type: p.type,
        side: side,
        index: i,
        x: edgeX,
        y: util.round(startY + step * i, 2)
      };
    });
  }

  /* ============================================================
     DRAW
     ============================================================ */

  function accentColor(block, t) {
    var d = catalog.def(block.type);
    if (block.accent) return block.accent;
    if (d.accent === 'teal') return t.teal;
    if (d.accent === 'orange') return t.orange;
    return t.ink;
  }

  /**
   * Draw one block into a <g>. `state` carries transient visuals that are
   * not part of the document: { dimmed, dropTarget }.
   */
  function draw(block, t, state) {
    state = state || {};
    var g = measure(block);
    var rng = App.rng.make(block.id);
    var rough = App.store.settings().roughness;
    var d = catalog.def(block.type);
    var selected = App.store.isSelected(block.id);
    var accent = accentColor(block, t);
    var ink = block.enabled ? t.ink : t.inkSoft;

    var group = svg('g', {
      'data-kind': 'block',
      'data-id': block.id,
      class: 'block' + (selected ? ' is-selected' : '') +
             (block.enabled ? '' : ' is-disabled') +
             (state.dimmed ? ' is-dimmed' : '')
    });

    var opt = { rng: rng, roughness: rough, bowing: 1.5 };

    /* --- paper fill: a slightly wonky filled shape under the outline --- */
    var fill = d.isNote ? t.noteFill : t.blockFill;
    var fillPath = sketch.softRect(g.x, g.y, g.w, g.h, d.isNote ? 3 : 5, {
      rng: App.rng.make(block.id + ':fill'), roughness: rough * 0.6, bowing: 0.8, passes: 1
    })[0];
    group.appendChild(svg('path', {
      d: fillPath,
      fill: fill,
      stroke: 'none',
      class: 'block-fill'
    }));

    /* --- disabled blocks get crosshatched out --- */
    if (!block.enabled) {
      group.appendChild(svg('path', {
        d: sketch.crosshatch(g.x + 3, g.y + 3, g.w - 6, g.h - 6, {
          rng: App.rng.make(block.id + ':hatch'), roughness: rough, gap: 11, angle: -38
        }),
        stroke: t.inkSoft, 'stroke-width': 0.7, fill: 'none', opacity: '.45',
        'pointer-events': 'none'
      }));
    }

    /* --- hover ring: outset outline that fades in via CSS --- */
    group.appendChild(svg('path', {
      d: sketch.softRect(g.x - 4, g.y - 4, g.w + 8, g.h + 8, 7, {
        rng: App.rng.make(block.id + ':ring'), roughness: rough * 1.2, bowing: 1.6, passes: 1
      })[0],
      fill: 'none',
      stroke: accent,
      'stroke-width': 1.2,
      'stroke-linecap': 'round',
      class: 'block-ring',
      'pointer-events': 'none'
    }));

    /* --- main outline: two pencil passes --- */
    var outline = sketch.softRect(g.x, g.y, g.w, g.h, d.isNote ? 3 : 5, opt);
    outline.forEach(function (path, i) {
      group.appendChild(svg('path', {
        d: path,
        fill: 'none',
        stroke: selected ? t.teal : ink,
        'stroke-width': selected ? (i === 0 ? 2.4 : 1.5) : (i === 0 ? 1.7 : 1),
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        opacity: i === 0 ? '1' : '.55',
        class: 'block-outline'
      }));
    });

    /* --- selected blocks get a teal underline flourish --- */
    if (selected) {
      group.appendChild(svg('path', {
        d: sketch.underline(g.x + 6, g.x + g.w - 6, g.y + g.h + 6, {
          rng: App.rng.make(block.id + ':sel'), roughness: rough
        }),
        stroke: t.teal, 'stroke-width': 1.8, fill: 'none',
        'stroke-linecap': 'round', opacity: '.8',
        'pointer-events': 'none'
      }));
    }

    if (g.note) {
      drawNoteBody(group, block, g, t);
    } else {
      drawTitle(group, block, g, t, ink, accent, rng, rough);
      drawParams(group, block, g, t);
      drawPorts(group, block, g, t, state);
    }

    /* --- invisible grab surface, so the whole face is draggable --- */
    group.appendChild(svg('rect', {
      x: util.round(g.x, 2), y: util.round(g.y, 2),
      width: util.round(g.w, 2), height: util.round(g.h, 2),
      rx: 6,
      class: 'block-hit'
    }));

    return { group: group, geom: g };
  }

  function drawTitle(group, block, g, t, ink, accent, rng, rough) {
    var d = catalog.def(block.type);
    var hasBody = g.rows.length > 0;

    /* title strip tint */
    group.appendChild(svg('path', {
      d: sketch.hachure(g.x + 2, g.y + 2, g.w - 4, g.titleH - 4, {
        rng: App.rng.make(block.id + ':title'), roughness: rough * 0.8, gap: 5.5, angle: -40
      }),
      stroke: accent,
      'stroke-width': 0.75,
      fill: 'none',
      opacity: block.enabled ? '.2' : '.1',
      'pointer-events': 'none'
    }));

    /* divider under the title */
    if (hasBody) {
      group.appendChild(svg('path', {
        d: sketch.thinLine(g.x + 3, g.y + g.titleH, g.x + g.w - 3, g.y + g.titleH, {
          rng: App.rng.make(block.id + ':div'), roughness: rough * 1.1, bowing: 1.1
        }),
        stroke: ink, 'stroke-width': 1.1, fill: 'none',
        'stroke-linecap': 'round', opacity: '.6',
        'pointer-events': 'none'
      }));
    }

    /* the handwritten name */
    var maxTitle = g.w - PAD_X * 2 - 20;
    var title = truncate(block.label || d.name, maxTitle, TITLE_SIZE, '700');
    var text = svg('text', {
      x: util.round(g.x + PAD_X, 2),
      y: util.round(g.y + g.titleH / 2 + TITLE_SIZE * 0.36, 2),
      'font-family': util.FONT_STACK,
      'font-size': TITLE_SIZE,
      'font-weight': '700',
      fill: ink,
      'pointer-events': 'none'
    }, title);
    group.appendChild(text);

    /* the +/- expand glyph */
    var toggleCx = g.x + g.w - 14;
    var toggleCy = g.y + g.titleH / 2;
    var toggle = svg('g', {
      'data-kind': 'toggle',
      'data-id': block.id,
      class: 'block-toggle'
    });
    toggle.appendChild(svg('circle', {
      cx: util.round(toggleCx, 2), cy: util.round(toggleCy, 2), r: 9,
      fill: 'transparent', stroke: 'none'
    }));
    toggle.appendChild(svg('path', {
      d: sketch.circle(toggleCx, toggleCy, 7.5, {
        rng: App.rng.make(block.id + ':tgl'), roughness: rough * 0.9, passes: 1, curveSteps: 9
      })[0],
      fill: 'none', stroke: ink, 'stroke-width': 1.1, opacity: '.55',
      class: 'toggle-ring', 'pointer-events': 'none'
    }));
    toggle.appendChild(svg('path', {
      d: block.expanded
        ? sketch.minus(toggleCx, toggleCy, 4, { rng: App.rng.make(block.id + ':m'), roughness: rough })
        : sketch.plus(toggleCx, toggleCy, 4, { rng: App.rng.make(block.id + ':p'), roughness: rough }),
      stroke: ink, 'stroke-width': 1.8, fill: 'none', 'stroke-linecap': 'round',
      'pointer-events': 'none'
    }));
    group.appendChild(toggle);
  }

  function drawParams(group, block, g, t) {
    if (!g.rows.length) return;
    var top = g.y + g.titleH + PARAM_PAD;

    g.rows.forEach(function (row, i) {
      var y = util.round(top + i * PARAM_H + PARAM_SIZE * 0.85, 2);
      group.appendChild(svg('text', {
        x: util.round(g.x + PAD_X, 2), y: y,
        'font-family': util.FONT_STACK,
        'font-size': PARAM_SIZE,
        fill: t.inkSoft,
        'pointer-events': 'none'
      }, truncate(row.label, g.w * 0.52, PARAM_SIZE, '400')));

      group.appendChild(svg('text', {
        x: util.round(g.x + g.w - PAD_X, 2), y: y,
        'text-anchor': 'end',
        'font-family': util.FONT_STACK,
        'font-size': PARAM_SIZE,
        'font-weight': '600',
        fill: block.enabled ? t.ink : t.inkSoft,
        'pointer-events': 'none'
      }, truncate(row.value, g.w * 0.46, PARAM_SIZE, '600')));
    });
  }

  function drawNoteBody(group, block, g, t) {
    var rng = App.rng.make(block.id + ':note');
    var rough = App.store.settings().roughness;

    /* folded corner */
    var fold = 16;
    group.appendChild(svg('path', {
      d: sketch.poly([
        { x: g.x + g.w - fold, y: g.y },
        { x: g.x + g.w, y: g.y + fold }
      ], false, { rng: rng, roughness: rough, passes: 1 })[0],
      stroke: t.orange, 'stroke-width': 1.3, fill: 'none', opacity: '.8',
      'pointer-events': 'none'
    }));

    g.lines.forEach(function (line, i) {
      group.appendChild(svg('text', {
        x: util.round(g.x + 14, 2),
        y: util.round(g.y + 22 + i * NOTE_SIZE * 1.42, 2),
        'font-family': util.FONT_STACK,
        'font-size': NOTE_SIZE,
        fill: t.ink,
        'pointer-events': 'none'
      }, line));
    });
  }

  function drawPorts(group, block, g, t, state) {
    var rough = App.store.settings().roughness;
    var hoverKey = state.hoverPort || null;

    g.inputs.concat(g.outputs).forEach(function (p) {
      var color = catalog.portColor(p.type);
      var isHover = hoverKey &&
                    hoverKey.block === block.id &&
                    hoverKey.port === p.name &&
                    hoverKey.side === p.side;
      var isTarget = state.dropTarget &&
                     state.dropTarget.block === block.id &&
                     state.dropTarget.port === p.name;

      var port = svg('g', {
        'data-kind': 'port',
        'data-id': block.id,
        'data-port': p.name,
        'data-side': p.side,
        'data-type': p.type,
        class: 'port' + (isHover ? ' is-hover' : '') + (isTarget ? ' is-target' : '')
      });

      /* generous invisible hit circle */
      port.appendChild(svg('circle', {
        cx: util.round(p.x, 2), cy: util.round(p.y, 2), r: 11,
        fill: 'transparent', stroke: 'none'
      }));

      /* a short stub connecting the circle to the block edge */
      var stubDir = p.side === 'in' ? -1 : 1;
      port.appendChild(svg('path', {
        d: sketch.thinLine(p.x, p.y, p.x + stubDir * 5, p.y, {
          rng: App.rng.make(block.id + p.name + ':stub'), roughness: rough * 0.7
        }),
        stroke: color, 'stroke-width': 1.4, fill: 'none', 'stroke-linecap': 'round',
        'pointer-events': 'none'
      }));

      /* the handle itself */
      var cx = p.x + stubDir * (5 + PORT_R);
      port.appendChild(svg('path', {
        d: sketch.circle(cx, p.y, PORT_R, {
          rng: App.rng.make(block.id + p.name + ':dot'),
          roughness: rough * 0.9, passes: 1, curveSteps: 9
        })[0],
        fill: t.blockFill,
        stroke: color,
        'stroke-width': 1.6,
        class: 'port-dot',
        'pointer-events': 'none'
      }));

      /* hover halo, revealed by CSS */
      port.appendChild(svg('path', {
        d: sketch.circle(cx, p.y, PORT_R + 4, {
          rng: App.rng.make(block.id + p.name + ':halo'),
          roughness: rough, passes: 1, curveSteps: 10
        })[0],
        fill: 'none', stroke: color, 'stroke-width': 1.3,
        class: 'port-halo', 'pointer-events': 'none'
      }));

      /* remember the visual centre so wires attach to the circle */
      p.cx = cx;
      group.appendChild(port);
    });
  }

  function truncate(str, maxWidth, size, weight) {
    var s = String(str == null ? '' : str);
    if (util.textWidth(s, size, weight) <= maxWidth) return s;
    while (s.length > 1 && util.textWidth(s + '\u2026', size, weight) > maxWidth) {
      s = s.slice(0, -1);
    }
    return s + '\u2026';
  }

  /* ============================================================
     RENDER PASS + QUERIES
     ============================================================ */

  function render(ctx) {
    var t = ctx.theme;
    geom = {};

    App.store.blocks().forEach(function (block) {
      var state = {
        dimmed: ctx.dragging && ctx.dragging[block.id],
        dropTarget: ctx.dropTarget,
        hoverPort: ctx.hoverPort
      };
      var result = draw(block, t, state);
      geom[block.id] = result.geom;
      ctx.layers.blocks.appendChild(result.group);
    });
  }

  function geometryOf(id) {
    return geom[id] || null;
  }

  /** Recompute and cache geometry even outside a render pass. */
  function ensureGeometry(block) {
    if (!geom[block.id]) geom[block.id] = measure(block);
    return geom[block.id];
  }

  /**
   * Absolute position of a port's visual centre.
   * `side` is 'in' or 'out'.
   */
  function portPoint(blockId, portName, side) {
    var block = App.store.blockById(blockId);
    if (!block) return null;
    var g = ensureGeometry(block);
    var list = side === 'in' ? g.inputs : g.outputs;
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === portName) {
        var p = list[i];
        var dir = side === 'in' ? -1 : 1;
        return {
          x: p.cx !== undefined ? p.cx : p.x + dir * (5 + PORT_R),
          y: p.y,
          type: p.type,
          dir: dir
        };
      }
    }
    return null;
  }

  /** Topmost block whose box contains the point. */
  function blockAt(x, y, pad) {
    var list = App.store.blocks();
    for (var i = list.length - 1; i >= 0; i--) {
      var g = ensureGeometry(list[i]);
      if (util.pointInRect(x, y, g, pad)) return list[i];
    }
    return null;
  }

  /** Nearest port within `tolerance` world units, or null. */
  function portAt(x, y, tolerance, sideFilter) {
    var tol = tolerance === undefined ? 14 : tolerance;
    var best = null, bestD = tol;
    App.store.blocks().forEach(function (block) {
      var g = ensureGeometry(block);
      g.inputs.concat(g.outputs).forEach(function (p) {
        if (sideFilter && p.side !== sideFilter) return;
        var cx = p.cx !== undefined ? p.cx : p.x + (p.side === 'in' ? -1 : 1) * (5 + PORT_R);
        var d = util.dist(x, y, cx, p.y);
        if (d < bestD) {
          bestD = d;
          best = { block: block.id, port: p.name, side: p.side, type: p.type, x: cx, y: p.y };
        }
      });
    });
    return best;
  }

  function idsInRect(rect) {
    var out = [];
    App.store.blocks().forEach(function (b) {
      if (util.rectsIntersect(rect, ensureGeometry(b))) out.push(b.id);
    });
    return out;
  }

  function contentBounds() {
    var boxes = App.store.blocks().map(ensureGeometry);
    if (!boxes.length) return null;
    return util.bboxOf(boxes);
  }

  App.blocks = {
    TITLE_H: TITLE_H,
    PORT_R: PORT_R,
    MIN_W: MIN_W,
    measure: measure,
    summaryRows: summaryRows,
    draw: draw,
    render: render,
    geometryOf: geometryOf,
    ensureGeometry: ensureGeometry,
    portPoint: portPoint,
    blockAt: blockAt,
    portAt: portAt,
    idsInRect: idsInRect,
    contentBounds: contentBounds,
    accentColor: accentColor,
    truncate: truncate
  };
})(window.App = window.App || {});
