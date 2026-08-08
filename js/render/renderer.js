/* ============================================================
   renderer.js - render loop, viewport transform, coordinate mapping

   Draw order (bottom to top):
     paper fill -> ruled lines -> grid -> margin rules
     -> wires -> blocks -> selection overlay -> ghost layer
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var svg = util.svg;

  var dom = {};
  var pending = false;
  var suspended = 0;

  /**
   * Transient visuals that are not part of the document. Interactions set
   * these, the renderer reads them, and nothing lands on the undo stack.
   */
  var transient = {
    dragging: null,     // { blockId: true } - dim these while a ghost drags
    dropTarget: null,   // { block, port } - highlight this port
    hoverPort: null     // { block, port, side }
  };

  function init() {
    dom.canvas = util.$('#canvas');
    dom.defs = util.$('#defs');
    dom.paperFill = util.$('#paperFill');
    /* NB: the rect and the <pattern> must not share an id, or url(#...)
       and querySelector both become ambiguous. */
    dom.paperRules = util.$('#paperRulesRect');
    dom.paperGridRect = util.$('#paperGridRect');
    dom.viewport = util.$('#viewport');
    dom.layers = {
      margin: util.$('#layerMargin'),
      wires: util.$('#layerWires'),
      blocks: util.$('#layerBlocks'),
      overlay: util.$('#layerOverlay')
    };
    dom.ghost = util.$('#layerGhost');
    dom.emptyState = util.$('#emptyState');
    dom.zoomLabel = util.$('#zoomLabel');
    dom.statusCounts = util.$('#statusCounts');
    dom.statusHint = util.$('#statusHint');
  }

  function setTransient(patch) {
    Object.keys(patch).forEach(function (k) { transient[k] = patch[k]; });
  }

  function clearTransient() {
    transient.dragging = null;
    transient.dropTarget = null;
    transient.hoverPort = null;
  }

  /* ---------------------------------------------------------- geometry */

  function canvasRect() { return dom.canvas.getBoundingClientRect(); }

  function viewportSize() {
    var r = canvasRect();
    return { w: r.width, h: r.height };
  }

  /** Client (mouse) coordinates -> flowgraph world coordinates. */
  function screenToWorld(clientX, clientY) {
    var r = canvasRect();
    var v = App.store.view();
    return {
      x: (clientX - r.left - v.tx) / v.k,
      y: (clientY - r.top - v.ty) / v.k
    };
  }

  /** World coordinates -> coordinates relative to the stage element. */
  function worldToStage(x, y) {
    var v = App.store.view();
    return { x: x * v.k + v.tx, y: y * v.k + v.ty };
  }

  /** The world rectangle currently visible, padded a little. */
  function visibleWorld(pad) {
    var p = pad || 0;
    var size = viewportSize();
    var a = screenToWorld(canvasRect().left, canvasRect().top);
    var v = App.store.view();
    return {
      x: a.x - p,
      y: a.y - p,
      w: size.w / v.k + p * 2,
      h: size.h / v.k + p * 2
    };
  }

  /* ---------------------------------------------------------- render */

  function suspend() { suspended += 1; }
  function resume() { suspended = Math.max(0, suspended - 1); if (!suspended) schedule(); }

  function schedule() {
    if (pending || suspended) return;
    pending = true;
    requestAnimationFrame(function () {
      pending = false;
      render();
    });
  }

  function render() {
    if (suspended) return;
    var store = App.store;
    var state = store.get();
    var view = store.view();
    var settings = state.settings;

    document.body.setAttribute('data-theme', settings.dark ? 'dark' : 'light');

    var theme = App.paper.buildDefs(dom.defs, view, settings);

    /* paper surface, in screen space so it always covers the canvas */
    dom.paperFill.setAttribute('fill', theme.paper);
    dom.paperRules.setAttribute('fill', settings.showRules ? 'url(#paperRules)' : 'none');
    dom.paperGridRect.setAttribute('fill', settings.showGrid ? 'url(#paperGrid)' : 'none');

    dom.viewport.setAttribute('transform',
      'translate(' + util.round(view.tx, 2) + ',' + util.round(view.ty, 2) +
      ') scale(' + util.round(view.k, 4) + ')');

    Object.keys(dom.layers).forEach(function (key) { util.clear(dom.layers[key]); });

    var ctx = {
      theme: theme,
      layers: dom.layers,
      view: view,
      settings: settings,
      dragging: transient.dragging,
      dropTarget: transient.dropTarget,
      hoverPort: transient.hoverPort
    };

    try {
      if (settings.showRules) {
        var world = visibleWorld(200);
        dom.layers.margin.appendChild(
          App.paper.marginRules(world.y, world.y + world.h));
      }
      // blocks first: wires need port geometry, which measuring provides
      App.blocks.render(ctx);
      App.wires.render(ctx);
      drawSelection(ctx);
    } catch (err) {
      console.error('[renderer] draw failed', err);
    }

    updateChrome(state);
  }

  /**
   * A loose pencil bracket around a multi-selection, so it is obvious the
   * blocks are grouped without drawing a hard marquee.
   */
  function drawSelection(ctx) {
    var store = App.store;
    var selected = store.selectedBlocks();
    if (selected.length < 2) return;

    var boxes = selected.map(App.blocks.ensureGeometry);
    var b = util.bboxOf(boxes);
    if (!b) return;

    var pad = 12;
    var rng = App.rng.make('multi-select-' + selected.length);
    var d = App.sketch.softRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2, 10, {
      rng: rng, roughness: 1.6, bowing: 1.8, passes: 1
    })[0];

    ctx.layers.overlay.appendChild(svg('path', {
      d: d,
      fill: 'none',
      stroke: ctx.theme.teal,
      'stroke-width': 1.6,
      'stroke-dasharray': '10 7',
      'stroke-linecap': 'round',
      opacity: '.75',
      'pointer-events': 'none'
    }));
  }

  function updateChrome(state) {
    var store = App.store;
    var doc = store.doc();

    if (dom.emptyState) dom.emptyState.hidden = !store.isEmpty();
    if (dom.zoomLabel) dom.zoomLabel.textContent = Math.round(store.view().k * 100) + '%';

    if (dom.statusCounts) {
      var invalid = 0;
      doc.wires.forEach(function (w) {
        var info = App.wires.geometryOf(w.id);
        if (info && !info.valid) invalid += 1;
      });
      dom.statusCounts.textContent =
        doc.blocks.length + ' block' + (doc.blocks.length === 1 ? '' : 's') + ' \u00b7 ' +
        doc.wires.length + ' connection' + (doc.wires.length === 1 ? '' : 's') +
        (invalid ? ' \u00b7 ' + invalid + ' type mismatch' + (invalid === 1 ? '' : 'es') : '');
    }

    if (dom.statusHint) {
      var sel = store.selection().length;
      dom.statusHint.textContent = sel
        ? sel + ' selected'
        : 'Drag a block from the left \u00b7 drag port to port to connect';
    }
  }

  /* ---------------------------------------------------------- zoom / pan */

  function contentBounds() {
    var a = App.blocks.contentBounds();
    var b = App.wires.contentBounds();
    if (!a) return b;
    if (!b) return a;
    return util.bboxOf([a, b]);
  }

  function idsInRect(rect) {
    return App.blocks.idsInRect(rect).concat(App.wires.idsInRect(rect));
  }

  /** Zoom by `factor`, keeping the given client point anchored. */
  function zoomBy(factor, clientX, clientY) {
    var v = App.store.view();
    var r = canvasRect();
    var cx = clientX === undefined ? r.left + r.width / 2 : clientX;
    var cy = clientY === undefined ? r.top + r.height / 2 : clientY;

    var k2 = util.clamp(v.k * factor, 0.2, 4);
    if (Math.abs(k2 - v.k) < 1e-6) return;

    var wx = (cx - r.left - v.tx) / v.k;
    var wy = (cy - r.top - v.ty) / v.k;

    App.store.setView({
      k: k2,
      tx: cx - r.left - wx * k2,
      ty: cy - r.top - wy * k2
    });
  }

  function setZoom(k, recentre) {
    var v = App.store.view();
    zoomBy(k / v.k);
    if (recentre) center();
  }

  function panBy(dx, dy) {
    var v = App.store.view();
    App.store.setView({ tx: v.tx + dx, ty: v.ty + dy });
  }

  /** Fit everything into view with a comfortable margin. */
  function fit(maxScale) {
    render();  // make sure geometry is current
    var b = contentBounds();
    var size = viewportSize();

    if (!b || (b.w <= 0 && b.h <= 0)) {
      App.store.setView({ tx: 80, ty: 80, k: 1 });
      return;
    }

    var pad = 56;
    var kx = (size.w - pad * 2) / Math.max(b.w, 1);
    var ky = (size.h - pad * 2) / Math.max(b.h, 1);
    var k = util.clamp(Math.min(kx, ky), 0.2, maxScale === undefined ? 1.4 : maxScale);

    App.store.setView({
      k: k,
      tx: (size.w - b.w * k) / 2 - b.x * k,
      ty: (size.h - b.h * k) / 2 - b.y * k
    });
  }

  function center() {
    var b = contentBounds();
    if (!b) return;
    var size = viewportSize();
    var v = App.store.view();
    App.store.setView({
      tx: (size.w - b.w * v.k) / 2 - b.x * v.k,
      ty: (size.h - b.h * v.k) / 2 - b.y * v.k
    });
  }

  function viewCenterWorld() {
    var size = viewportSize();
    var v = App.store.view();
    return { x: (size.w / 2 - v.tx) / v.k, y: (size.h / 2 - v.ty) / v.k };
  }

  /* ---------------------------------------------------------- ghost layer */

  function ghost() { return dom.ghost; }
  function clearGhost() { util.clear(dom.ghost); }

  App.renderer = {
    init: init,
    render: render,
    schedule: schedule,
    suspend: suspend,
    resume: resume,
    dom: dom,
    setTransient: setTransient,
    clearTransient: clearTransient,
    canvasRect: canvasRect,
    viewportSize: viewportSize,
    screenToWorld: screenToWorld,
    worldToStage: worldToStage,
    visibleWorld: visibleWorld,
    contentBounds: contentBounds,
    idsInRect: idsInRect,
    zoomBy: zoomBy,
    setZoom: setZoom,
    panBy: panBy,
    fit: fit,
    center: center,
    viewCenterWorld: viewCenterWorld,
    ghost: ghost,
    clearGhost: clearGhost
  };
})(window.App = window.App || {});
