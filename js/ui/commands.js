/* ============================================================
   commands.js - every mutating action in one place

   Toolbar, keyboard, palette, context menu and the config dialog all
   route through here so behaviour and undo grouping stay consistent.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var catalog = App.catalog;
  var store = App.store;

  var statusTimer = null;

  /** Transient message in the status bar. kind: '' | 'warn' | 'err' | 'ok' */
  function status(text, kind) {
    var el = util.$('#statusMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = kind || '';
    clearTimeout(statusTimer);
    if (text) {
      statusTimer = setTimeout(function () {
        el.textContent = '';
        el.className = '';
      }, 3400);
    }
  }

  function snapVal(v) { return util.snap(v, store.gridStep()); }

  /* ============================================================
     CREATE
     ============================================================ */

  /**
   * Drop a block on the canvas. opts.centred treats x,y as the centre.
   * The new block's size is not known until it is measured, so centring
   * uses a measured stand-in.
   */
  function addBlock(type, x, y, opts) {
    opts = opts || {};
    var block = catalog.makeBlock(type, 0, 0);
    block.label = uniqueLabel(catalog.def(block.type).name);

    var size = App.blocks.measure(block);
    var nx = opts.centred ? x - size.w / 2 : x;
    var ny = opts.centred ? y - size.h / 2 : y;
    block.x = snapVal(util.round(nx, 1));
    block.y = snapVal(util.round(ny, 1));

    store.transact('add block', function () {
      store.blocks().push(block);
      store.setSelection([block.id]);
    });
    status('Added ' + catalog.def(type).name, 'ok');
    return block;
  }

  /** GNU Radio appends _0, _1 ... to keep block ids unique. */
  function uniqueLabel(base) {
    var taken = {};
    store.blocks().forEach(function (b) { taken[b.label] = true; });
    if (!taken[base]) return base;
    for (var i = 1; i < 500; i++) {
      if (!taken[base + ' ' + i]) return base + ' ' + i;
    }
    return base;
  }

  /**
   * Connect two ports. `from` and `to` are port descriptors from
   * App.blocks.portAt: { block, port, side, type }.
   */
  function connect(from, to) {
    var check = App.wires.validateConnection(from, to);
    if (!check.ok) {
      status(check.reason, 'warn');
      return null;
    }

    var wire = catalog.makeWire(from.block, from.port, to.block, to.port);
    store.transact('connect', function () {
      store.wires().push(wire);
      store.setSelection([wire.id]);
    });

    if (check.typeMatch) status('Connected', 'ok');
    else status('Connected, but the port types differ', 'warn');
    return wire;
  }

  /* ============================================================
     DELETE / DUPLICATE
     ============================================================ */

  function deleteSelection() {
    var ids = store.selection().slice();
    if (!ids.length) return;
    deleteIds(ids);
  }

  function deleteIds(ids) {
    var kill = {};
    ids.forEach(function (id) { kill[id] = true; });
    var removedBlocks = 0, removedWires = 0;

    store.transact('delete', function (state) {
      var doc = state.doc;
      doc.blocks.forEach(function (b) { if (kill[b.id]) removedBlocks += 1; });
      doc.blocks = doc.blocks.filter(function (b) { return !kill[b.id]; });

      // a wire cannot outlive either of its blocks
      var before = doc.wires.length;
      doc.wires = doc.wires.filter(function (w) {
        return !kill[w.id] && !kill[w.from] && !kill[w.to];
      });
      removedWires = before - doc.wires.length;
      state.selection = [];
    });

    var parts = [];
    if (removedBlocks) parts.push(removedBlocks + ' block' + (removedBlocks === 1 ? '' : 's'));
    if (removedWires) parts.push(removedWires + ' connection' + (removedWires === 1 ? '' : 's'));
    status('Rubbed out ' + (parts.join(' and ') || 'nothing'));
  }

  function duplicateSelection() {
    var blocks = store.selectedBlocks();
    if (!blocks.length) {
      status('Select a block first', 'warn');
      return;
    }

    var offset = Math.max(store.settings().grid, 20) * 2;
    var map = {};
    var copies = blocks.map(function (b) {
      var copy = util.clone(b);
      copy.id = util.uid('b');
      copy.label = uniqueLabel(b.label);
      copy.x = snapVal(b.x + offset);
      copy.y = snapVal(b.y + offset);
      map[b.id] = copy.id;
      return copy;
    });

    // keep wires that live entirely inside the copied set
    var wireCopies = [];
    store.wires().forEach(function (w) {
      if (map[w.from] && map[w.to]) {
        var copy = util.clone(w);
        copy.id = util.uid('w');
        copy.from = map[w.from];
        copy.to = map[w.to];
        wireCopies.push(copy);
      }
    });

    store.transact('duplicate', function () {
      copies.forEach(function (c) { store.blocks().push(c); });
      wireCopies.forEach(function (w) { store.wires().push(w); });
      store.setSelection(copies.map(function (c) { return c.id; }));
    });
    status('Copied ' + copies.length + ' block' + (copies.length === 1 ? '' : 's'), 'ok');
  }

  function selectAll() {
    var doc = store.doc();
    store.setSelection(
      doc.blocks.map(function (b) { return b.id; })
        .concat(doc.wires.map(function (w) { return w.id; }))
    );
  }

  /* ============================================================
     EDIT
     ============================================================ */

  /** history === false keeps the change off the undo stack (live typing). */
  function patch(ids, changes, label, history) {
    var list = Array.isArray(ids) ? ids : [ids];
    var apply = function () {
      list.forEach(function (id) {
        var item = store.anyById(id);
        if (!item) return;
        Object.keys(changes).forEach(function (key) { item[key] = changes[key]; });
      });
    };
    if (history === false) store.update(apply, 'dialog');
    else store.transact(label || 'edit', apply);
  }

  /** Set one parameter on one block. */
  function setParam(blockId, key, value, history) {
    var block = store.blockById(blockId);
    if (!block) return;
    var apply = function () {
      var b = store.blockById(blockId);
      if (!b) return;
      if (!b.params) b.params = {};
      b.params[key] = value;
    };
    if (history === false) store.update(apply, 'dialog');
    else store.transact('set ' + key, apply);

    // Retyping ports or shrinking a Custom Block can orphan wires.
    pruneImpossibleWires(blockId);
  }

  /**
   * After a port count change, drop wires whose ports no longer exist.
   * Type mismatches are left alone - they render as invalid, which is
   * more useful than silently deleting the user's work.
   */
  function pruneImpossibleWires(blockId) {
    var block = store.blockById(blockId);
    if (!block) return;
    var ports = catalog.portsOf(block);
    var ins = {}, outs = {};
    ports.inputs.forEach(function (p) { ins[p.name] = true; });
    ports.outputs.forEach(function (p) { outs[p.name] = true; });

    var doomed = store.wires().filter(function (w) {
      if (w.from === blockId && !outs[w.fromPort]) return true;
      if (w.to === blockId && !ins[w.toPort]) return true;
      return false;
    });
    if (!doomed.length) return;

    store.transact('tidy connections', function (state) {
      var kill = {};
      doomed.forEach(function (w) { kill[w.id] = true; });
      state.doc.wires = state.doc.wires.filter(function (w) { return !kill[w.id]; });
    });
    status(doomed.length + ' connection' + (doomed.length === 1 ? '' : 's') +
           ' removed - the port went away', 'warn');
  }

  function rename(blockId, label) {
    patch(blockId, { label: String(label || '').slice(0, 60) || 'Block' }, 'rename');
  }

  function toggleExpanded(blockId) {
    var block = store.blockById(blockId);
    if (!block) return;
    patch(blockId, { expanded: !block.expanded }, 'expand');
  }

  function expandAll(expanded) {
    var ids = store.blocks().map(function (b) { return b.id; });
    if (!ids.length) return;
    patch(ids, { expanded: !!expanded }, expanded ? 'expand all' : 'collapse all');
    status(expanded ? 'All settings shown' : 'All settings tucked away');
  }

  function toggleEnabled(ids) {
    var list = (Array.isArray(ids) ? ids : [ids]).filter(function (id) {
      return !!store.blockById(id);
    });
    if (!list.length) return;
    var first = store.blockById(list[0]);
    var next = !first.enabled;
    patch(list, { enabled: next }, next ? 'enable' : 'disable');
    status(next ? 'Block enabled' : 'Block disabled');
  }

  /* ============================================================
     ARRANGE
     ============================================================ */

  function nudge(dx, dy) {
    var blocks = store.selectedBlocks();
    if (!blocks.length) return;
    store.transact('move', function () {
      blocks.forEach(function (b) {
        b.x = util.round(b.x + dx, 1);
        b.y = util.round(b.y + dy, 1);
      });
    });
  }

  function bringToFront() {
    var ids = store.selection();
    if (!ids.length) return;
    store.transact('bring to front', function (state) {
      var moving = state.doc.blocks.filter(function (b) { return ids.indexOf(b.id) >= 0; });
      state.doc.blocks = state.doc.blocks
        .filter(function (b) { return ids.indexOf(b.id) < 0; })
        .concat(moving);
    });
  }

  function sendToBack() {
    var ids = store.selection();
    if (!ids.length) return;
    store.transact('send to back', function (state) {
      var moving = state.doc.blocks.filter(function (b) { return ids.indexOf(b.id) >= 0; });
      state.doc.blocks = moving.concat(
        state.doc.blocks.filter(function (b) { return ids.indexOf(b.id) < 0; }));
    });
  }

  function align(kind) {
    var blocks = store.selectedBlocks();
    if (blocks.length < 2) {
      status('Select two or more blocks to line up', 'warn');
      return;
    }
    var boxes = blocks.map(App.blocks.ensureGeometry);
    var b = util.bboxOf(boxes);

    store.transact('align', function () {
      blocks.forEach(function (block, i) {
        var g = boxes[i];
        switch (kind) {
          case 'left':    block.x = b.x; break;
          case 'right':   block.x = b.x2 - g.w; break;
          case 'hcenter': block.x = b.x + b.w / 2 - g.w / 2; break;
          case 'top':     block.y = b.y; break;
          case 'bottom':  block.y = b.y2 - g.h; break;
          case 'vcenter': block.y = b.y + b.h / 2 - g.h / 2; break;
        }
        block.x = util.round(block.x, 1);
        block.y = util.round(block.y, 1);
      });
    });
    status('Lined up ' + blocks.length + ' blocks');
  }

  /**
   * Arrange the graph left to right by signal flow: sources on the left,
   * sinks on the right, one column per depth.
   */
  function autoLayout() {
    var blocks = store.blocks();
    if (blocks.length < 2) {
      status('Add a couple of connected blocks first', 'warn');
      return;
    }

    var index = {};
    blocks.forEach(function (b) { index[b.id] = b; });

    var preds = {}, succs = {}, indeg = {};
    blocks.forEach(function (b) { preds[b.id] = []; succs[b.id] = []; indeg[b.id] = 0; });
    store.wires().forEach(function (w) {
      if (!index[w.from] || !index[w.to] || w.from === w.to) return;
      succs[w.from].push(w.to);
      preds[w.to].push(w.from);
      indeg[w.to] += 1;
    });

    // Kahn order; anything left over (a cycle) keeps document order
    var queue = blocks.filter(function (b) { return indeg[b.id] === 0; })
                      .map(function (b) { return b.id; });
    if (!queue.length) queue = [blocks[0].id];
    var deg = {};
    Object.keys(indeg).forEach(function (k) { deg[k] = indeg[k]; });

    var order = [], seen = {};
    while (queue.length) {
      var id = queue.shift();
      if (seen[id]) continue;
      seen[id] = true;
      order.push(id);
      succs[id].forEach(function (next) {
        deg[next] -= 1;
        if (deg[next] <= 0 && !seen[next]) queue.push(next);
      });
    }
    blocks.forEach(function (b) { if (!seen[b.id]) order.push(b.id); });

    // longest path from any source decides the column
    var col = {};
    order.forEach(function (id) {
      var best = 0;
      preds[id].forEach(function (p) {
        if (col[p] !== undefined) best = Math.max(best, col[p] + 1);
      });
      col[id] = best;
    });

    var columns = [];
    order.forEach(function (id) {
      var c = col[id];
      (columns[c] = columns[c] || []).push(id);
    });

    // one barycentre sweep so wires cross less
    for (var ci = 1; ci < columns.length; ci++) {
      if (!columns[ci]) continue;
      var prev = columns[ci - 1] || [];
      var pos = {};
      prev.forEach(function (id, i) { pos[id] = i; });
      var seed = {};
      columns[ci].forEach(function (id, i) { seed[id] = i; });
      columns[ci].sort(function (a, b) {
        return bary(preds[a], pos, seed[a]) - bary(preds[b], pos, seed[b]);
      });
    }

    var COL_GAP = 92;
    var ROW_GAP = 40;
    var startX = 60, startY = 70;

    store.transact('tidy up', function () {
      var x = startX;
      columns.forEach(function (column) {
        if (!column || !column.length) return;
        var widest = 0;
        var totalH = 0;
        var sizes = column.map(function (id) {
          var g = App.blocks.measure(index[id]);
          widest = Math.max(widest, g.w);
          totalH += g.h;
          return g;
        });
        totalH += ROW_GAP * (column.length - 1);

        var y = startY;
        column.forEach(function (id, i) {
          var block = index[id];
          block.x = snapVal(x + (widest - sizes[i].w) / 2);
          block.y = snapVal(y);
          y += sizes[i].h + ROW_GAP;
        });
        x += widest + COL_GAP;
      });
    });

    App.renderer.fit();
    status('Tidied ' + blocks.length + ' blocks into ' + columns.length + ' columns', 'ok');
  }

  function bary(list, positions, fallback) {
    if (!list || !list.length) return fallback;
    var sum = 0, count = 0;
    list.forEach(function (id) {
      if (positions[id] !== undefined) { sum += positions[id]; count += 1; }
    });
    return count ? sum / count : fallback;
  }

  /* ============================================================
     DOCUMENT / VIEW
     ============================================================ */

  function toggleSetting(key) {
    var s = store.settings();
    var next = {};
    next[key] = !s[key];
    store.setSettings(next);

    if (key === 'dark') status(next.dark ? 'Lights out' : 'Back to paper');
    if (key === 'snap') status(next.snap ? 'Snapping to grid' : 'Free placement');
    if (key === 'showGrid') status(next.showGrid ? 'Grid on' : 'Grid off');
    if (key === 'showRules') status(next.showRules ? 'Ruled paper' : 'Plain paper');
  }

  function setRoughness(value) {
    store.setSettings({ roughness: util.clamp(value, 0, 3) });
  }

  function newDiagram() {
    store.replaceState({ name: 'Untitled flowgraph', settings: store.settings() });
    App.wires.resetAnimations();
    App.renderer.render();
    status('Fresh sheet of paper');
  }

  function undo() {
    if (store.undo()) status('Undone');
    else status('Nothing left to undo', 'warn');
  }

  function redo() {
    if (store.redo()) status('Redone');
    else status('Nothing to redo', 'warn');
  }

  App.commands = {
    status: status,
    snapVal: snapVal,

    addBlock: addBlock,
    uniqueLabel: uniqueLabel,
    connect: connect,

    deleteSelection: deleteSelection,
    deleteIds: deleteIds,
    duplicateSelection: duplicateSelection,
    selectAll: selectAll,

    patch: patch,
    setParam: setParam,
    pruneImpossibleWires: pruneImpossibleWires,
    rename: rename,
    toggleExpanded: toggleExpanded,
    expandAll: expandAll,
    toggleEnabled: toggleEnabled,

    nudge: nudge,
    bringToFront: bringToFront,
    sendToBack: sendToBack,
    align: align,
    autoLayout: autoLayout,

    toggleSetting: toggleSetting,
    setRoughness: setRoughness,
    newDiagram: newDiagram,
    undo: undo,
    redo: redo
  };
})(window.App = window.App || {});
