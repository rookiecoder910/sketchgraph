/* ============================================================
   store.js - single source of truth + undo/redo + change events

   State
   -----
   {
     version, name,
     doc: { blocks[], wires[], view:{tx,ty,k} },
     selection: [id, ...],
     settings: { grid, snap, showGrid, showRules, dark, roughness }
   }

   History snapshots `doc` + `selection` only, so flipping dark mode or
   toggling the grid never lands on the undo stack.

   Write API
   ---------
   store.transact(label, fn)             one atomic, undoable change
   store.begin(label) ... store.end()    gestures: many frames, one entry
   store.update(fn, reason)              repaint without touching history
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var VERSION = 1;
  var HISTORY_LIMIT = 140;

  function emptyDoc() {
    return { blocks: [], wires: [], view: { tx: 0, ty: 0, k: 1 } };
  }

  function initialState() {
    return {
      version: VERSION,
      name: 'Untitled flowgraph',
      doc: emptyDoc(),
      selection: [],
      settings: {
        grid: 10,
        snap: true,
        showGrid: false,
        showRules: true,
        dark: false,
        roughness: 1.1
      }
    };
  }

  var state = initialState();
  var past = [];
  var future = [];
  var listeners = [];

  var txDepth = 0;
  var txLabel = '';
  var txSnapshot = null;
  var txDirty = false;

  /* ---------------------------------------------------------- events */

  function subscribe(fn) {
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  function emit(reason) {
    var snapshot = listeners.slice();   // a listener may unsubscribe mid-loop
    for (var i = 0; i < snapshot.length; i++) {
      try {
        snapshot[i](state, reason);
      } catch (err) {
        console.error('[store] listener failed', err);
      }
    }
  }

  /* ---------------------------------------------------------- reads */

  function get() { return state; }
  function doc() { return state.doc; }
  function blocks() { return state.doc.blocks; }
  function wires() { return state.doc.wires; }
  function view() { return state.doc.view; }
  function settings() { return state.settings; }

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function blockById(id) { return byId(state.doc.blocks, id); }
  function wireById(id) { return byId(state.doc.wires, id); }
  function anyById(id) { return blockById(id) || wireById(id); }

  function kindOf(id) {
    if (blockById(id)) return 'block';
    if (wireById(id)) return 'wire';
    return null;
  }

  function isEmpty() {
    return state.doc.blocks.length === 0 && state.doc.wires.length === 0;
  }

  /** Wires touching a block, in either direction. */
  function wiresFor(blockId) {
    return state.doc.wires.filter(function (w) {
      return w.from === blockId || w.to === blockId;
    });
  }

  /** Is this input port already fed? GNU Radio allows only one source. */
  function wireIntoPort(blockId, portName) {
    for (var i = 0; i < state.doc.wires.length; i++) {
      var w = state.doc.wires[i];
      if (w.to === blockId && w.toPort === portName) return w;
    }
    return null;
  }

  /* ---------------------------------------------------------- history */

  function snapshot() {
    return JSON.stringify({ doc: state.doc, selection: state.selection });
  }

  function restore(json) {
    var parsed = JSON.parse(json);
    state.doc = parsed.doc;
    state.selection = parsed.selection || [];
  }

  function pushHistory(before) {
    past.push(before);
    if (past.length > HISTORY_LIMIT) past.shift();
    future.length = 0;
  }

  function begin(label) {
    txDepth += 1;
    if (txDepth === 1) {
      txLabel = label || 'edit';
      txSnapshot = snapshot();
      txDirty = false;
    }
    return txSnapshot;
  }

  function end(options) {
    if (txDepth === 0) return;
    txDepth -= 1;
    if (txDepth > 0) return;

    var changed = txSnapshot !== null && txSnapshot !== snapshot();
    if (changed) pushHistory(txSnapshot);
    txSnapshot = null;

    if (changed || txDirty || (options && options.force)) emit(txLabel);
    txDirty = false;
    txLabel = '';
  }

  /** Abandon the in-flight transaction and roll the document back. */
  function cancel() {
    if (txDepth === 0) return;
    if (txSnapshot !== null) restore(txSnapshot);
    txDepth = 0;
    txSnapshot = null;
    txDirty = false;
    txLabel = '';
    emit('cancel');
  }

  function transact(label, fn) {
    begin(label);
    var result;
    try {
      result = fn(state);
    } catch (err) {
      cancel();
      throw err;
    }
    end();
    return result;
  }

  function update(fn, reason) {
    fn(state);
    if (txDepth > 0) txDirty = true;
    emit(reason || 'update');
  }

  function undo() {
    if (txDepth > 0) end();
    if (!past.length) return false;
    var current = snapshot();
    restore(past.pop());
    future.push(current);
    pruneSelection();
    emit('undo');
    return true;
  }

  function redo() {
    if (txDepth > 0) end();
    if (!future.length) return false;
    var current = snapshot();
    restore(future.pop());
    past.push(current);
    pruneSelection();
    emit('redo');
    return true;
  }

  function canUndo() { return past.length > 0; }
  function canRedo() { return future.length > 0; }
  function historyDepth() { return past.length; }
  function resetHistory() { past.length = 0; future.length = 0; }

  /* ---------------------------------------------------------- selection */

  function selection() { return state.selection; }

  function selected() { return state.selection.map(anyById).filter(Boolean); }
  function selectedBlocks() { return state.selection.map(blockById).filter(Boolean); }
  function selectedWires() { return state.selection.map(wireById).filter(Boolean); }
  function isSelected(id) { return state.selection.indexOf(id) >= 0; }

  function sameSelection(ids) {
    if (ids.length !== state.selection.length) return false;
    for (var i = 0; i < ids.length; i++) if (state.selection[i] !== ids[i]) return false;
    return true;
  }

  function setSelection(ids, reason) {
    var list = (Array.isArray(ids) ? ids : [ids]).filter(function (id) {
      return id && anyById(id);
    });
    var seen = {};
    list = list.filter(function (id) {
      if (seen[id]) return false;
      seen[id] = true;
      return true;
    });
    if (sameSelection(list)) return;
    state.selection = list;
    emit(reason || 'selection');
  }

  function addToSelection(ids) {
    setSelection(state.selection.concat(Array.isArray(ids) ? ids : [ids]));
  }

  function toggleSelection(id) {
    if (isSelected(id)) {
      setSelection(state.selection.filter(function (x) { return x !== id; }));
    } else {
      addToSelection(id);
    }
  }

  function clearSelection() { setSelection([]); }

  function pruneSelection() {
    var kept = state.selection.filter(function (id) { return !!anyById(id); });
    if (kept.length !== state.selection.length) state.selection = kept;
  }

  /* ---------------------------------------------------------- settings */

  function setName(name) {
    state.name = String(name || '').slice(0, 120) || 'Untitled flowgraph';
    emit('name');
  }

  function setSettings(patch) {
    Object.keys(patch).forEach(function (k) { state.settings[k] = patch[k]; });
    emit('settings');
  }

  function setView(patch) {
    var v = state.doc.view;
    if (patch.tx !== undefined) v.tx = patch.tx;
    if (patch.ty !== undefined) v.ty = patch.ty;
    if (patch.k !== undefined) v.k = util.clamp(patch.k, 0.2, 4);
    emit('view');
  }

  function gridStep() {
    return state.settings.snap ? state.settings.grid : 0;
  }

  /** Replace the whole document (new / import / example). Clears history. */
  function replaceState(next, options) {
    var base = initialState();
    var incoming = next || {};
    state = {
      version: VERSION,
      name: incoming.name || base.name,
      doc: normalizeDoc(incoming.doc),
      selection: [],
      settings: {
        grid: util.num(incoming.settings && incoming.settings.grid, base.settings.grid) || 10,
        snap: incoming.settings ? incoming.settings.snap !== false : base.settings.snap,
        showGrid: !!(incoming.settings && incoming.settings.showGrid),
        showRules: incoming.settings ? incoming.settings.showRules !== false : base.settings.showRules,
        dark: !!(incoming.settings && incoming.settings.dark),
        roughness: util.clamp(
          util.num(incoming.settings && incoming.settings.roughness, base.settings.roughness),
          0, 3)
      }
    };
    resetHistory();
    emit((options && options.reason) || 'replace');
  }

  function normalizeDoc(d) {
    var out = emptyDoc();
    if (!d || typeof d !== 'object') return out;
    out.blocks = Array.isArray(d.blocks) ? d.blocks : [];
    out.wires = Array.isArray(d.wires) ? d.wires : [];
    if (d.view && typeof d.view === 'object') {
      out.view = {
        tx: util.num(d.view.tx, 0),
        ty: util.num(d.view.ty, 0),
        k: util.clamp(util.num(d.view.k, 1) || 1, 0.2, 4)
      };
    }
    return out;
  }

  App.store = {
    VERSION: VERSION,
    emptyDoc: emptyDoc,
    initialState: initialState,

    subscribe: subscribe,
    emit: emit,

    get: get,
    doc: doc,
    blocks: blocks,
    wires: wires,
    view: view,
    settings: settings,
    blockById: blockById,
    wireById: wireById,
    anyById: anyById,
    kindOf: kindOf,
    isEmpty: isEmpty,
    wiresFor: wiresFor,
    wireIntoPort: wireIntoPort,

    begin: begin,
    end: end,
    cancel: cancel,
    transact: transact,
    update: update,
    undo: undo,
    redo: redo,
    canUndo: canUndo,
    canRedo: canRedo,
    historyDepth: historyDepth,
    resetHistory: resetHistory,

    selection: selection,
    selected: selected,
    selectedBlocks: selectedBlocks,
    selectedWires: selectedWires,
    isSelected: isSelected,
    setSelection: setSelection,
    addToSelection: addToSelection,
    toggleSelection: toggleSelection,
    clearSelection: clearSelection,
    pruneSelection: pruneSelection,

    setName: setName,
    setSettings: setSettings,
    setView: setView,
    gridStep: gridStep,
    replaceState: replaceState
  };
})(window.App = window.App || {});
