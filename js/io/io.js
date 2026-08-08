/* ============================================================
   io.js - save, load, export, autosave

   Exports re-render the flowgraph into a detached SVG at 1:1 with no
   grid, no selection and no interaction hit-shapes, so the file stands
   on its own without any of the app's CSS.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var catalog = App.catalog;
  var store = App.store;
  var svg = util.svg;

  var STORAGE_KEY = 'sketch-flowgraph.v1';
  var EXPORT_PAD = 34;

  /* classes that exist only for interaction and must never be exported */
  var STRIP_CLASSES = ['block-hit', 'wire-hit', 'block-ring', 'port-halo'];

  /* ============================================================
     SVG SNAPSHOT
     ============================================================ */

  function snapshot(options) {
    options = options || {};
    if (store.isEmpty()) return null;

    var theme = App.paper.theme();
    var root = util.svg('svg', { version: '1.1' });
    var defs = util.svg('defs');

    var layers = {
      margin: util.svg('g'),
      wires: util.svg('g'),
      blocks: util.svg('g'),
      overlay: util.svg('g')
    };

    var bg = util.svg('rect', {
      x: 0, y: 0, width: 10, height: 10,
      fill: options.transparent ? 'none' : theme.paper
    });
    var content = util.svg('g');

    root.appendChild(defs);
    root.appendChild(bg);
    root.appendChild(content);

    /* draw with nothing selected and no transient state */
    var savedSelection = store.selection().slice();
    store.get().selection = [];

    var ctx = {
      theme: theme,
      layers: layers,
      view: { tx: 0, ty: 0, k: 1 },
      settings: store.settings(),
      dragging: null,
      dropTarget: null,
      hoverPort: null
    };

    try {
      App.blocks.render(ctx);
      App.wires.render(ctx);
    } finally {
      store.get().selection = savedSelection;
    }

    /* ruled paper behind the sketch, if the user has it on */
    var bounds = combinedBounds();
    if (!bounds) { App.renderer.render(); return null; }

    var x = bounds.x - EXPORT_PAD;
    var y = bounds.y - EXPORT_PAD;
    var w = Math.max(1, bounds.w + EXPORT_PAD * 2);
    var h = Math.max(1, bounds.h + EXPORT_PAD * 2);

    if (options.rules !== false && store.settings().showRules && !options.transparent) {
      content.appendChild(ruledBackdrop(x, y, w, h, theme));
    }

    ['margin', 'wires', 'blocks', 'overlay'].forEach(function (key) {
      content.appendChild(layers[key]);
    });

    sanitize(root);

    root.setAttribute('viewBox',
      util.round(x, 1) + ' ' + util.round(y, 1) + ' ' + util.round(w, 1) + ' ' + util.round(h, 1));
    root.setAttribute('width', Math.ceil(w));
    root.setAttribute('height', Math.ceil(h));

    bg.setAttribute('x', util.round(x, 1));
    bg.setAttribute('y', util.round(y, 1));
    bg.setAttribute('width', util.round(w, 1));
    bg.setAttribute('height', util.round(h, 1));

    /* the offscreen pass clobbered the live geometry caches: repaint */
    App.renderer.render();

    return { el: root, width: Math.ceil(w), height: Math.ceil(h) };
  }

  /** Explicit ruled lines for the export, since patterns need defs plumbing. */
  function ruledBackdrop(x, y, w, h, theme) {
    var g = svg('g', { 'pointer-events': 'none' });
    var spacing = App.paper.RULE_SPACING;
    var first = Math.ceil(y / spacing) * spacing;
    var d = '';
    for (var ly = first; ly < y + h; ly += spacing) {
      d += 'M' + util.round(x, 1) + ',' + util.round(ly, 1) + 'H' + util.round(x + w, 1);
    }
    if (d) {
      g.appendChild(svg('path', {
        d: d, stroke: theme.rule, 'stroke-width': 1, fill: 'none'
      }));
    }
    return g;
  }

  function combinedBounds() {
    var a = App.blocks.contentBounds();
    var b = App.wires.contentBounds();
    if (!a) return b;
    if (!b) return a;
    return util.bboxOf([a, b]);
  }

  /** Drop interaction-only elements, then strip editor attributes. */
  function sanitize(root) {
    var all = root.querySelectorAll('*');
    var doomed = [];

    for (var i = 0; i < all.length; i++) {
      var cls = all[i].getAttribute && all[i].getAttribute('class');
      if (!cls) continue;
      var names = cls.split(/\s+/);
      for (var j = 0; j < names.length; j++) {
        if (STRIP_CLASSES.indexOf(names[j]) >= 0) { doomed.push(all[i]); break; }
      }
    }
    doomed.forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });

    /* transparent hit circles inside port groups have no class of their own */
    var circles = root.querySelectorAll('circle[fill="transparent"]');
    for (var c = 0; c < circles.length; c++) {
      if (circles[c].parentNode) circles[c].parentNode.removeChild(circles[c]);
    }

    var rest = root.querySelectorAll('*');
    for (var r = 0; r < rest.length; r++) {
      rest[r].removeAttribute('class');
      rest[r].removeAttribute('style');
      rest[r].removeAttribute('data-id');
      rest[r].removeAttribute('data-kind');
      rest[r].removeAttribute('data-port');
      rest[r].removeAttribute('data-side');
      rest[r].removeAttribute('data-type');
    }
  }

  function serialize(el) {
    var text = new XMLSerializer().serializeToString(el);
    if (text.indexOf('xmlns=') < 0) {
      text = text.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    return '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' + text;
  }

  function baseName() { return util.slug(store.get().name) + '-flowgraph'; }

  /* ============================================================
     EXPORTS
     ============================================================ */

  function exportSVG() {
    var snap = snapshot();
    if (!snap) { App.commands.status('The page is still blank', 'warn'); return; }
    util.download(baseName() + '.svg',
      new Blob([serialize(snap.el)], { type: 'image/svg+xml;charset=utf-8' }));
    App.commands.status('Saved SVG (' + snap.width + '\u00d7' + snap.height + ')', 'ok');
  }

  function exportPNG(scale) {
    var snap = snapshot();
    if (!snap) { App.commands.status('The page is still blank', 'warn'); return; }

    var factor = scale || 2;
    var text = serialize(snap.el);
    var url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
    var theme = App.paper.theme();

    var img = new Image();
    img.onload = function () {
      var cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(snap.width * factor));
      cv.height = Math.max(1, Math.round(snap.height * factor));

      var g = cv.getContext('2d');
      g.fillStyle = theme.paper;
      g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(img, 0, 0, cv.width, cv.height);

      var done = function (blob) {
        if (!blob) { App.commands.status('Could not make a PNG', 'err'); return; }
        util.download(baseName() + '.png', blob);
        App.commands.status('Saved PNG (' + cv.width + '\u00d7' + cv.height + ')', 'ok');
      };
      if (cv.toBlob) cv.toBlob(done, 'image/png');
      else done(dataURLtoBlob(cv.toDataURL('image/png')));
    };
    img.onerror = function () {
      App.commands.status('Could not rasterise \u2014 try SVG instead', 'err');
    };
    img.src = url;
  }

  function dataURLtoBlob(dataUrl) {
    var parts = dataUrl.split(',');
    var binary = atob(parts[1]);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: 'image/png' });
  }

  function documentPayload() {
    var state = store.get();
    return {
      format: 'sketch-flowgraph',
      version: store.VERSION,
      savedAt: new Date().toISOString(),
      name: state.name,
      settings: util.clone(state.settings),
      doc: util.clone(state.doc)
    };
  }

  function exportJSON() {
    var text = JSON.stringify(documentPayload(), null, 2);
    util.download(baseName() + '.json', new Blob([text], { type: 'application/json' }));
    App.commands.status('Saved ' + baseName() + '.json', 'ok');
  }

  /* ============================================================
     IMPORT
     ============================================================ */

  function pickImportFile() {
    var input = util.$('#fileInput');
    if (!input) return;
    input.value = '';
    input.click();
  }

  function wireFileInput() {
    var input = util.$('#fileInput');
    if (!input) return;
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      readFile(file);
    });
  }

  function readFile(file) {
    var reader = new FileReader();
    reader.onload = function () { importText(String(reader.result), file.name); };
    reader.onerror = function () { App.commands.status('Could not read that file', 'err'); };
    reader.readAsText(file);
  }

  function importText(text, filename) {
    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      App.commands.status('That is not a valid JSON flowgraph', 'err');
      return false;
    }
    return loadPayload(parsed, filename);
  }

  function loadPayload(parsed, filename) {
    if (!parsed || typeof parsed !== 'object' || !parsed.doc) {
      App.commands.status('Unrecognised flowgraph file', 'err');
      return false;
    }

    store.replaceState({
      name: parsed.name || (filename ? filename.replace(/\.json$/i, '') : 'Imported flowgraph'),
      settings: parsed.settings,
      doc: repairDoc(parsed.doc)
    }, { reason: 'replace' });

    App.wires.resetAnimations();
    App.renderer.render();
    if (!store.isEmpty()) App.renderer.fit();
    App.commands.status('Opened \u201c' + store.get().name + '\u201d', 'ok');
    return true;
  }

  /**
   * Repair a document so a hand-edited or older file cannot break drawing:
   * unknown block types become Custom Blocks, parameters are filtered to
   * what the catalog knows, and wires with dangling ends are dropped.
   */
  function repairDoc(raw) {
    var out = store.emptyDoc();
    if (!raw || typeof raw !== 'object') return out;

    var seen = {};

    (Array.isArray(raw.blocks) ? raw.blocks : []).forEach(function (b) {
      if (!b || typeof b !== 'object') return;
      var type = catalog.exists(b.type) ? b.type : 'custom';
      var d = catalog.def(type);
      var id = typeof b.id === 'string' && b.id && !seen[b.id] ? b.id : util.uid('b');
      seen[id] = true;

      var params = {};
      d.params.forEach(function (p) {
        var given = b.params && Object.prototype.hasOwnProperty.call(b.params, p.key)
          ? b.params[p.key] : undefined;
        if (given === undefined || given === null) { params[p.key] = p.value; return; }
        if (p.kind === 'number') params[p.key] = util.num(given, p.value);
        else if (p.kind === 'toggle') params[p.key] = !!given;
        else if (p.kind === 'choice') {
          params[p.key] = p.options.indexOf(String(given)) >= 0 ? String(given) : p.value;
        } else params[p.key] = String(given);
      });

      out.blocks.push({
        id: id,
        type: type,
        x: util.num(b.x, 0),
        y: util.num(b.y, 0),
        label: b.label == null ? d.name : String(b.label).slice(0, 60),
        params: params,
        expanded: b.expanded !== false,
        enabled: b.enabled !== false,
        accent: util.normalizeHex(b.accent) || null
      });
    });

    var byId = {};
    out.blocks.forEach(function (b) { byId[b.id] = b; });

    var usedInputs = {};
    (Array.isArray(raw.wires) ? raw.wires : []).forEach(function (w) {
      if (!w || typeof w !== 'object') return;
      var from = byId[w.from];
      var to = byId[w.to];
      if (!from || !to || from === to) return;

      var ports = {
        out: catalog.portsOf(from).outputs,
        in: catalog.portsOf(to).inputs
      };
      var hasOut = ports.out.some(function (p) { return p.name === w.fromPort; });
      var hasIn = ports.in.some(function (p) { return p.name === w.toPort; });
      if (!hasOut || !hasIn) return;

      var key = w.to + '|' + w.toPort;
      if (usedInputs[key]) return;        // an input takes one source
      usedInputs[key] = true;

      var id = typeof w.id === 'string' && w.id && !seen[w.id] ? w.id : util.uid('w');
      seen[id] = true;

      out.wires.push({
        id: id,
        from: w.from,
        fromPort: String(w.fromPort),
        to: w.to,
        toPort: String(w.toPort),
        enabled: w.enabled !== false
      });
    });

    if (raw.view && typeof raw.view === 'object') {
      out.view = {
        tx: util.num(raw.view.tx, 0),
        ty: util.num(raw.view.ty, 0),
        k: util.clamp(util.num(raw.view.k, 1) || 1, 0.2, 4)
      };
    }
    return out;
  }

  /* ============================================================
     AUTOSAVE
     ============================================================ */

  function saveNow() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(documentPayload()));
    } catch (err) {
      /* private mode, quota, or a file:// origin that blocks storage */
    }
  }
  var save = util.debounce(saveNow, 550);

  function restore() {
    var text = null;
    try {
      text = localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      return false;
    }
    if (!text) return false;
    try {
      var parsed = JSON.parse(text);
      if (!parsed || !parsed.doc) return false;
      store.replaceState({
        name: parsed.name,
        settings: parsed.settings,
        doc: repairDoc(parsed.doc)
      }, { reason: 'restore' });
      return !store.isEmpty();
    } catch (err) {
      return false;
    }
  }

  function clearSaved() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (err) { /* ignore */ }
  }

  function init() {
    wireFileInput();
    store.subscribe(function (state, reason) {
      if (reason === 'view') return;   // panning is not worth a write
      save();
    });
    window.addEventListener('beforeunload', saveNow);
  }

  App.io = {
    init: init,
    snapshot: snapshot,
    serialize: serialize,
    exportSVG: exportSVG,
    exportPNG: exportPNG,
    exportJSON: exportJSON,
    documentPayload: documentPayload,
    pickImportFile: pickImportFile,
    readFile: readFile,
    importText: importText,
    loadPayload: loadPayload,
    repairDoc: repairDoc,
    restore: restore,
    save: save,
    saveNow: saveNow,
    clearSaved: clearSaved
  };
})(window.App = window.App || {});
