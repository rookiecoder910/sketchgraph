/* ============================================================
   interactions.js - all canvas input

   Ghost dragging
   --------------
   Per the design brief, dragging a block does NOT move it live. The
   original dims in place, a translucent ghost follows the cursor, and
   the block lands on release. That keeps the document untouched during
   the gesture, so the whole drag is one undo step and no repaint work
   happens per frame beyond the ghost itself.

   Wiring
   ------
   Drag from an output handle to an input handle. A pencil ghost trails
   the cursor and the candidate port lights up. Validity is checked on
   release; a type mismatch is allowed but drawn as invalid.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var store = App.store;
  var sketch = App.sketch;
  var svg = util.svg;

  var THRESHOLD = 3;

  var canvas = null;
  var ghostLayer = null;
  var gesture = null;
  var spaceDown = false;
  var clipboard = null;
  var hoverPort = null;

  function init() {
    canvas = util.$('#canvas');
    ghostLayer = util.$('#layerGhost');

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onHoverMove);
    canvas.addEventListener('pointerleave', onHoverLeave);
    canvas.addEventListener('dblclick', onDoubleClick);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', function () { setSpace(false); });
    window.addEventListener('resize', util.debounce(function () {
      App.renderer.schedule();
    }, 120));
  }

  /* ============================================================
     HELPERS
     ============================================================ */

  function world(ev) { return App.renderer.screenToWorld(ev.clientX, ev.clientY); }

  /** Walk up from the event target to the nearest element with data-kind. */
  function resolveTarget(ev) {
    var el = ev.target;
    while (el && el !== canvas) {
      if (el.dataset && el.dataset.kind) {
        return {
          kind: el.dataset.kind,
          id: el.dataset.id,
          port: el.dataset.port,
          side: el.dataset.side,
          type: el.dataset.type,
          el: el
        };
      }
      el = el.parentNode;
    }
    return { kind: 'canvas' };
  }

  function clearGhost() { util.clear(ghostLayer); }

  function setSpace(down) {
    if (spaceDown === down) return;
    spaceDown = down;
    canvas.classList.toggle('is-pan-ready', down);
  }

  function rectFrom(a, b) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(b.x - a.x),
      h: Math.abs(b.y - a.y)
    };
  }

  /* ============================================================
     HOVER (port highlight)
     ============================================================ */

  function onHoverMove(ev) {
    if (gesture) return;
    var target = resolveTarget(ev);
    var next = target.kind === 'port'
      ? { block: target.id, port: target.port, side: target.side }
      : null;

    var changed = (!next && hoverPort) || (next && !hoverPort) ||
      (next && hoverPort && (next.block !== hoverPort.block ||
                             next.port !== hoverPort.port ||
                             next.side !== hoverPort.side));
    if (!changed) return;

    hoverPort = next;
    App.renderer.setTransient({ hoverPort: hoverPort });
    App.renderer.schedule();
  }

  function onHoverLeave() {
    if (!hoverPort) return;
    hoverPort = null;
    App.renderer.setTransient({ hoverPort: null });
    App.renderer.schedule();
  }

  /* ============================================================
     POINTER DOWN
     ============================================================ */

  function onPointerDown(ev) {
    if (ev.button === 2) return;              // handled by contextmenu
    App.contextMenu.close();
    App.toolbar.closeMenu();
    canvas.focus({ preventScroll: true });

    var start = world(ev);

    // pan: middle button, space held, or alt-drag
    if (ev.button === 1 || spaceDown || ev.altKey) {
      begin({
        type: 'pan',
        startClient: { x: ev.clientX, y: ev.clientY },
        startView: { tx: store.view().tx, ty: store.view().ty }
      }, ev);
      canvas.classList.add('is-panning');
      return;
    }
    if (ev.button !== 0) return;

    var target = resolveTarget(ev);

    /* the +/- glyph on a block title */
    if (target.kind === 'toggle') {
      App.commands.toggleExpanded(target.id);
      return;
    }

    /* start a wire from a port */
    if (target.kind === 'port') {
      var anchor = App.blocks.portPoint(target.id, target.port, target.side);
      if (!anchor) return;
      begin({
        type: 'wire',
        from: {
          block: target.id,
          port: target.port,
          side: target.side,
          type: anchor.type,
          x: anchor.x,
          y: anchor.y
        },
        cursor: start
      }, ev);
      canvas.classList.add('is-wiring');
      return;
    }

    /* drag a block by its face */
    if (target.kind === 'block') {
      applyClickSelection(target.id, ev);
      var ids = store.isSelected(target.id) ? store.selectedBlocks().map(idOf) : [target.id];
      begin({
        type: 'block',
        ids: ids,
        start: start,
        origins: captureOrigins(ids)
      }, ev);
      return;
    }

    /* select a wire */
    if (target.kind === 'wire') {
      applyClickSelection(target.id, ev);
      begin({ type: 'tap' }, ev);
      return;
    }

    /* bare paper: marquee */
    begin({
      type: 'marquee',
      start: start,
      additive: ev.shiftKey || ev.ctrlKey || ev.metaKey,
      base: store.selection().slice()
    }, ev);
  }

  function idOf(item) { return item.id; }

  function applyClickSelection(id, ev) {
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) store.toggleSelection(id);
    else if (!store.isSelected(id)) store.setSelection([id]);
  }

  function captureOrigins(ids) {
    var out = {};
    ids.forEach(function (id) {
      var b = store.blockById(id);
      if (b) out[id] = { x: b.x, y: b.y };
    });
    return out;
  }

  function begin(g, ev) {
    gesture = g;
    gesture.active = false;
    gesture.startClient = gesture.startClient || { x: ev.clientX, y: ev.clientY };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    ev.preventDefault();
  }

  function detach() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
  }

  /* ============================================================
     POINTER MOVE
     ============================================================ */

  function onPointerMove(ev) {
    if (!gesture) return;

    if (!gesture.active) {
      var moved = util.dist(gesture.startClient.x, gesture.startClient.y, ev.clientX, ev.clientY);
      if (moved < THRESHOLD) return;
      gesture.active = true;
      if (gesture.type === 'block') startBlockGhost();
    }

    var w = world(ev);

    switch (gesture.type) {
      case 'pan':      dragPan(ev); break;
      case 'block':    dragBlock(w, ev); break;
      case 'wire':     dragWire(w, ev); break;
      case 'marquee':  dragMarquee(w); break;
    }
  }

  /* ---------------------------------------------------------- pan */

  function dragPan(ev) {
    store.setView({
      tx: gesture.startView.tx + (ev.clientX - gesture.startClient.x),
      ty: gesture.startView.ty + (ev.clientY - gesture.startClient.y)
    });
  }

  /* ---------------------------------------------------------- block ghost */

  /**
   * Dim the blocks being dragged.
   *
   * This deliberately does NOT re-render: a repaint would replace the very
   * DOM nodes the pointer is interacting with, which is both wasteful and
   * fragile. The class is applied to the live groups, and the transient
   * flag is recorded so any repaint triggered from elsewhere mid-drag
   * keeps them dim.
   */
  function startBlockGhost() {
    var dim = {};
    gesture.dimmed = [];

    gesture.ids.forEach(function (id) {
      dim[id] = true;
      var el = document.querySelector('#layerBlocks [data-kind="block"][data-id="' + id + '"]');
      if (el) {
        el.classList.add('is-dimmed');
        gesture.dimmed.push(el);
      }
    });

    App.renderer.setTransient({ dragging: dim });
    canvas.classList.add('is-dragging-block');
  }

  function endBlockGhost(g) {
    if (!g || !g.dimmed) return;
    g.dimmed.forEach(function (el) { el.classList.remove('is-dimmed'); });
    g.dimmed = null;
  }

  function dragBlock(w, ev) {
    var grid = ev.shiftKey ? 0 : store.gridStep();
    var dx = w.x - gesture.start.x;
    var dy = w.y - gesture.start.y;

    // snap based on the anchor block so the group keeps its relative spacing
    var anchorId = gesture.ids[0];
    var anchor = gesture.origins[anchorId];
    if (anchor && grid) {
      dx = util.snap(anchor.x + dx, grid) - anchor.x;
      dy = util.snap(anchor.y + dy, grid) - anchor.y;
    }
    gesture.delta = { x: dx, y: dy };

    clearGhost();
    var theme = App.paper.theme();

    gesture.ids.forEach(function (id) {
      var block = store.blockById(id);
      var origin = gesture.origins[id];
      if (!block || !origin) return;

      var phantom = Object.assign({}, block, {
        x: util.round(origin.x + dx, 1),
        y: util.round(origin.y + dy, 1)
      });
      var drawn = App.blocks.draw(phantom, theme, {});
      drawn.group.setAttribute('class', 'block block-ghost');
      drawn.group.setAttribute('pointer-events', 'none');
      ghostLayer.appendChild(drawn.group);
    });

    // a dashed trail from where it started to where it is going
    if (anchor) {
      var g0 = App.blocks.geometryOf(anchorId);
      if (g0) {
        ghostLayer.appendChild(svg('path', {
          d: sketch.thinLine(
            g0.x + g0.w / 2, g0.y + g0.h / 2,
            g0.x + g0.w / 2 + dx, g0.y + g0.h / 2 + dy,
            { rng: App.rng.make('trail'), roughness: 1, bowing: 0.6 }),
          stroke: theme.orange,
          'stroke-width': 1.4,
          'stroke-dasharray': '7 6',
          fill: 'none',
          opacity: '.6',
          'pointer-events': 'none'
        }));
      }
    }
  }

  /* ---------------------------------------------------------- wire */

  function dragWire(w, ev) {
    gesture.cursor = w;
    var from = gesture.from;
    var theme = App.paper.theme();

    // look for a port to land on, preferring the opposite side
    var wanted = from.side === 'out' ? 'in' : 'out';
    var candidate = App.blocks.portAt(w.x, w.y, 20, wanted);
    if (candidate && candidate.block === from.block) candidate = null;
    gesture.to = candidate;

    var target = candidate
      ? { x: candidate.x, y: candidate.y }
      : { x: w.x, y: w.y };

    // route out -> in whichever way round the user started
    var a = from.side === 'out' ? from : target;
    var b = from.side === 'out' ? target : from;

    var check = candidate
      ? App.wires.validateConnection(
          from.side === 'out' ? from : candidate,
          from.side === 'out' ? candidate : from)
      : { ok: false, typeMatch: true };

    var color = !candidate ? theme.orange
      : (!check.ok ? theme.invalid
        : (check.typeMatch ? theme.teal : theme.orange));

    clearGhost();
    ghostLayer.appendChild(svg('path', {
      d: App.wires.ghostPath(a, b),
      fill: 'none',
      stroke: color,
      'stroke-width': 2.2,
      'stroke-linecap': 'round',
      'stroke-dasharray': candidate && check.ok ? null : '8 6',
      opacity: '.9',
      'pointer-events': 'none'
    }));

    // a little circle marking the free end
    if (!candidate) {
      ghostLayer.appendChild(svg('path', {
        d: sketch.circle(w.x, w.y, 4.5, {
          rng: App.rng.make('wire-tip'), roughness: 1, passes: 1, curveSteps: 8
        })[0],
        fill: 'none', stroke: theme.orange, 'stroke-width': 1.8,
        'pointer-events': 'none'
      }));
    }

    App.renderer.setTransient({
      dropTarget: candidate && check.ok
        ? { block: candidate.block, port: candidate.port }
        : null
    });
    App.renderer.schedule();

    if (candidate && !check.ok && check.reason) {
      App.commands.status(check.reason, 'warn');
    }
  }

  /* ---------------------------------------------------------- marquee */

  function dragMarquee(w) {
    var r = rectFrom(gesture.start, w);
    var theme = App.paper.theme();

    clearGhost();
    ghostLayer.appendChild(svg('path', {
      d: sketch.softRect(r.x, r.y, Math.max(r.w, 1), Math.max(r.h, 1), 4, {
        rng: App.rng.make('marquee'), roughness: 1.4, bowing: 1.2, passes: 1
      })[0],
      fill: theme.teal,
      'fill-opacity': '.07',
      stroke: theme.teal,
      'stroke-width': 1.5,
      'stroke-dasharray': '9 6',
      'pointer-events': 'none'
    }));

    var hits = App.renderer.idsInRect(r);
    store.setSelection(gesture.additive ? gesture.base.concat(hits) : hits, 'marquee');
  }

  /* ============================================================
     POINTER UP
     ============================================================ */

  function onPointerUp(ev) {
    if (!gesture) return;
    var g = gesture;
    gesture = null;
    detach();

    canvas.classList.remove('is-panning', 'is-wiring', 'is-dragging-block');
    clearGhost();
    endBlockGhost(g);
    App.renderer.clearTransient();

    if (!g.active) {
      if (g.type === 'marquee' && !g.additive) store.clearSelection();
      if (g.type === 'wire') {
        App.commands.status('Drag from this port to another block\u2019s port', 'warn');
      }
      App.renderer.schedule();
      return;
    }

    if (g.type === 'block') finishBlockDrag(g);
    else if (g.type === 'wire') finishWire(g);

    App.renderer.schedule();
  }

  function finishBlockDrag(g) {
    var delta = g.delta;
    if (!delta || (Math.abs(delta.x) < 0.01 && Math.abs(delta.y) < 0.01)) return;

    store.transact('move block', function () {
      g.ids.forEach(function (id) {
        var block = store.blockById(id);
        var origin = g.origins[id];
        if (!block || !origin) return;
        block.x = util.round(origin.x + delta.x, 1);
        block.y = util.round(origin.y + delta.y, 1);
      });
    });
  }

  function finishWire(g) {
    var candidate = g.to;
    if (!candidate) {
      App.commands.status('No port there \u2014 the wire went nowhere', 'warn');
      return;
    }
    var from = g.from.side === 'out' ? g.from : candidate;
    var to = g.from.side === 'out' ? candidate : g.from;
    App.commands.connect(from, to);
  }

  function onPointerCancel() {
    if (!gesture) return;
    var g = gesture;
    gesture = null;
    detach();
    clearGhost();
    endBlockGhost(g);
    App.renderer.clearTransient();
    canvas.classList.remove('is-panning', 'is-wiring', 'is-dragging-block');
    App.renderer.schedule();
  }

  /* ============================================================
     WHEEL / CONTEXT MENU / DOUBLE CLICK
     ============================================================ */

  function onWheel(ev) {
    ev.preventDefault();
    if (ev.ctrlKey || ev.metaKey) {
      App.renderer.zoomBy(ev.deltaY < 0 ? 1.12 : 1 / 1.12, ev.clientX, ev.clientY);
      return;
    }
    var unit = ev.deltaMode === 1 ? 18 : (ev.deltaMode === 2 ? 380 : 1);
    App.renderer.panBy(-ev.deltaX * unit, -ev.deltaY * unit);
  }

  function onContextMenu(ev) {
    ev.preventDefault();
    var target = resolveTarget(ev);
    var w = world(ev);

    // ports and toggles belong to their block for menu purposes
    if (target.kind === 'port' || target.kind === 'toggle') {
      target = { kind: 'block', id: target.id };
    }
    if (target.kind === 'block' && !store.isSelected(target.id)) {
      store.setSelection([target.id]);
    }
    if (target.kind === 'wire' && !store.isSelected(target.id)) {
      store.setSelection([target.id]);
    }
    App.contextMenu.show(ev.clientX, ev.clientY, target, w);
  }

  function onDoubleClick(ev) {
    var target = resolveTarget(ev);

    if (target.kind === 'block' || target.kind === 'toggle' || target.kind === 'port') {
      App.dialog.open(target.id);
      return;
    }
    if (target.kind === 'wire') {
      var wire = store.wireById(target.id);
      if (wire) store.setSelection([wire.from, wire.to]);
      return;
    }

    var w = world(ev);
    App.commands.addBlock('custom', w.x, w.y, { centred: true });
  }

  /* ============================================================
     CLIPBOARD
     ============================================================ */

  function copySelection() {
    var blocks = store.selectedBlocks();
    if (!blocks.length) return false;

    var ids = {};
    blocks.forEach(function (b) { ids[b.id] = true; });
    clipboard = {
      blocks: blocks.map(util.clone),
      wires: store.wires().filter(function (w) {
        return ids[w.from] && ids[w.to];
      }).map(util.clone)
    };
    App.commands.status('Copied ' + blocks.length + ' block' + (blocks.length === 1 ? '' : 's'));
    return true;
  }

  function hasClipboard() {
    return !!(clipboard && clipboard.blocks && clipboard.blocks.length);
  }

  /** Paste at a world point, or offset from the originals when omitted. */
  function paste(at) {
    if (!hasClipboard()) {
      App.commands.status('Nothing to paste', 'warn');
      return;
    }

    var box = util.bboxOf(clipboard.blocks.map(function (b) {
      var g = App.blocks.measure(b);
      return { x: b.x, y: b.y, w: g.w, h: g.h };
    }));
    var offset = at
      ? { x: at.x - box.x - box.w / 2, y: at.y - box.y - box.h / 2 }
      : { x: 30, y: 30 };

    var map = {};
    var newBlocks = clipboard.blocks.map(function (b) {
      var copy = util.clone(b);
      copy.id = util.uid('b');
      copy.label = App.commands.uniqueLabel(b.label);
      copy.x = App.commands.snapVal(util.round(b.x + offset.x, 1));
      copy.y = App.commands.snapVal(util.round(b.y + offset.y, 1));
      map[b.id] = copy.id;
      return copy;
    });
    var newWires = clipboard.wires.map(function (w) {
      var copy = util.clone(w);
      copy.id = util.uid('w');
      copy.from = map[w.from];
      copy.to = map[w.to];
      return copy;
    }).filter(function (w) { return w.from && w.to; });

    store.transact('paste', function () {
      newBlocks.forEach(function (b) { store.blocks().push(b); });
      newWires.forEach(function (w) { store.wires().push(w); });
      store.setSelection(newBlocks.map(function (b) { return b.id; }));
    });
    App.commands.status('Pasted ' + newBlocks.length + ' block' +
      (newBlocks.length === 1 ? '' : 's'), 'ok');
  }

  function cutSelection() {
    if (copySelection()) App.commands.deleteSelection();
  }

  /* ============================================================
     KEYBOARD
     ============================================================ */

  function typingInField(ev) {
    var t = ev.target;
    if (!t || !t.tagName) return false;
    var tag = t.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') {
      if (App.toolbar.helpVisible()) { App.toolbar.showHelp(false); return; }
      if (App.contextMenu.isOpen()) { App.contextMenu.close(); return; }
      if (App.dialog.isOpen()) { App.dialog.close(); return; }
      if (gesture) { onPointerCancel(); return; }
      if (!typingInField(ev)) store.clearSelection();
      return;
    }
    if (typingInField(ev)) return;

    var ctrl = ev.ctrlKey || ev.metaKey;

    if (ev.key === ' ' && !ctrl) {
      setSpace(true);
      ev.preventDefault();
      return;
    }

    if (ctrl) {
      switch (ev.key.toLowerCase()) {
        case 'z':
          ev.preventDefault();
          if (ev.shiftKey) App.commands.redo(); else App.commands.undo();
          return;
        case 'y': ev.preventDefault(); App.commands.redo(); return;
        case 'c': ev.preventDefault(); copySelection(); return;
        case 'x': ev.preventDefault(); cutSelection(); return;
        case 'v': ev.preventDefault(); paste(); return;
        case 'd': ev.preventDefault(); App.commands.duplicateSelection(); return;
        case 'a': ev.preventDefault(); App.commands.selectAll(); return;
        case 'l': ev.preventDefault(); App.commands.autoLayout(); return;
        case 's': ev.preventDefault(); App.io.exportJSON(); return;
        case '0': ev.preventDefault(); App.renderer.setZoom(1, true); return;
        case '1': ev.preventDefault(); App.renderer.fit(); return;
        case '=':
        case '+': ev.preventDefault(); App.renderer.zoomBy(1.2); return;
        case '-': ev.preventDefault(); App.renderer.zoomBy(1 / 1.2); return;
      }
      return;
    }

    switch (ev.key) {
      case 'Delete':
      case 'Backspace':
        ev.preventDefault();
        App.commands.deleteSelection();
        return;

      case 'Enter': {
        var sel = store.selectedBlocks();
        if (sel.length === 1) {
          ev.preventDefault();
          App.dialog.open(sel[0].id);
        }
        return;
      }

      case '+':
      case '=': {
        var blocks = store.selectedBlocks();
        if (!blocks.length) return;
        ev.preventDefault();
        App.commands.patch(blocks.map(idOf), { expanded: true }, 'expand');
        return;
      }
      case '-':
      case '_': {
        var collapse = store.selectedBlocks();
        if (!collapse.length) return;
        ev.preventDefault();
        App.commands.patch(collapse.map(idOf), { expanded: false }, 'collapse');
        return;
      }

      case 'e':
      case 'E':
        if (store.selectedBlocks().length) {
          ev.preventDefault();
          App.commands.toggleEnabled(store.selection());
        }
        return;

      case 'd':
      case 'D':
        ev.preventDefault();
        App.commands.toggleSetting('dark');
        return;

      case 'g':
      case 'G':
        ev.preventDefault();
        App.commands.toggleSetting('showGrid');
        return;

      case '?':
        ev.preventDefault();
        App.toolbar.showHelp(true);
        return;

      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!store.selectedBlocks().length) return;
        ev.preventDefault();
        var step = ev.shiftKey ? (store.settings().grid || 10) : 1;
        App.commands.nudge(
          ev.key === 'ArrowLeft' ? -step : (ev.key === 'ArrowRight' ? step : 0),
          ev.key === 'ArrowUp' ? -step : (ev.key === 'ArrowDown' ? step : 0)
        );
        return;
      }
    }
  }

  function onKeyUp(ev) {
    if (ev.key === ' ') setSpace(false);
  }

  App.interactions = {
    init: init,
    copySelection: copySelection,
    cutSelection: cutSelection,
    paste: paste,
    hasClipboard: hasClipboard
  };
})(window.App = window.App || {});
