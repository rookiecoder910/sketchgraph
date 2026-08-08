/* ============================================================
   app.js - bootstrap

   Wires the modules together, restores the previous session (or sketches
   the example on a first visit) and starts the render loop.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;

  var REQUIRED = [
    'util', 'rng', 'store', 'catalog', 'sketch', 'paper',
    'blocks', 'wires', 'renderer', 'commands', 'palette',
    'contextMenu', 'dialog', 'toolbar', 'interactions', 'io', 'examples', 'llm'
  ];

  function boot() {
    var missing = REQUIRED.filter(function (name) { return !App[name]; });
    if (missing.length) {
      fatal('These modules did not load: ' + missing.join(', ') +
            '. Check that the js/ folder sits next to index.html.');
      return;
    }

    App.renderer.init();

    var restored = App.io.restore();
    var seeded = false;
    if (!restored) {
      App.examples.load('fm');
      seeded = true;
    }

    App.palette.init();
    App.contextMenu.init();
    App.dialog.init();
    App.toolbar.init();
    App.interactions.init();
    App.io.init();
    App.llm.init();

    App.store.subscribe(function () { App.renderer.schedule(); });

    wireDocName();
    wirePaletteResize();
    wireFileDrop();

    requestAnimationFrame(function () {
      App.renderer.render();
      if (!App.store.isEmpty()) App.renderer.fit();

      var canvas = util.$('#canvas');
      if (canvas) canvas.focus({ preventScroll: true });

      if (seeded) App.commands.status('Example sketched \u2014 File \u203a New starts a blank page');
      else if (restored) App.commands.status('Picked up where you left off');
    });
  }

  /* ---------------------------------------------------------- title */

  function wireDocName() {
    var input = util.$('#docName');
    if (!input) return;
    input.value = App.store.get().name;
    input.addEventListener('change', function () { App.store.setName(input.value); });
    input.addEventListener('blur', function () { App.store.setName(input.value); });
    input.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); }
      if (ev.key === 'Escape') { input.value = App.store.get().name; input.blur(); }
    });
  }

  /* ---------------------------------------------------------- palette width */

  function wirePaletteResize() {
    var handle = util.$('#paletteResize');
    var shell = util.$('#app');
    if (!handle || !shell) return;

    var drag = null;

    handle.addEventListener('pointerdown', function (ev) {
      drag = {
        startX: ev.clientX,
        startWidth: util.$('#palette').getBoundingClientRect().width
      };
      handle.setPointerCapture && handle.setPointerCapture(ev.pointerId);
      document.body.classList.add('is-resizing');
      ev.preventDefault();
    });

    handle.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      var next = util.clamp(drag.startWidth + (ev.clientX - drag.startX), 168, 420);
      shell.style.setProperty('--palette-w', Math.round(next) + 'px');
      App.renderer.schedule();
    });

    var stop = function () {
      if (!drag) return;
      drag = null;
      document.body.classList.remove('is-resizing');
      App.renderer.schedule();
    };
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
    handle.addEventListener('dblclick', function () {
      shell.style.removeProperty('--palette-w');
      App.renderer.schedule();
    });
  }

  /* ---------------------------------------------------------- file drop */

  function wireFileDrop() {
    var stage = util.$('#stage');
    if (!stage) return;

    ['dragenter', 'dragover'].forEach(function (type) {
      window.addEventListener(type, function (ev) {
        if (!hasFiles(ev)) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'copy';
        stage.classList.add('is-drop-target');
      });
    });

    ['dragleave', 'dragend'].forEach(function (type) {
      window.addEventListener(type, function () { stage.classList.remove('is-drop-target'); });
    });

    window.addEventListener('drop', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      stage.classList.remove('is-drop-target');

      var file = ev.dataTransfer.files[0];
      if (!file) return;
      if (!/\.json$/i.test(file.name)) {
        App.commands.status('Only .json flowgraphs can be opened', 'warn');
        return;
      }
      App.io.readFile(file);
    });
  }

  function hasFiles(ev) {
    return !!(ev.dataTransfer && ev.dataTransfer.types &&
              Array.prototype.indexOf.call(ev.dataTransfer.types, 'Files') >= 0);
  }

  /* ---------------------------------------------------------- failure */

  function fatal(message) {
    var stage = document.getElementById('stage');
    var box = document.createElement('div');
    box.setAttribute('style',
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;' +
      'padding:32px;text-align:center;font:15px/1.7 "Segoe Print",cursive;color:#8a3a32;' +
      'background:#fdf4f2;');
    box.textContent = message;
    (stage || document.body).appendChild(box);
    console.error('[app]', message);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  App.app = { boot: boot };
})(window.App = window.App || {});
