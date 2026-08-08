/* ============================================================
   toolbar.js - top bar wiring, dropdown, dark-mode switch, help
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var store = App.store;

  var actions = {};
  var openMenu = null;

  function init() {
    buildActions();
    wireButtons();
    wireMenus();
    wireRoughness();
    wireHelp();

    store.subscribe(function (state, reason) {
      if (reason === 'view') { syncZoom(); return; }
      sync();
    });
    sync();
  }

  function buildActions() {
    var C = App.commands;

    actions = {
      undo: function () { C.undo(); },
      redo: function () { C.redo(); },

      'zoom-in': function () { App.renderer.zoomBy(1.2); },
      'zoom-out': function () { App.renderer.zoomBy(1 / 1.2); },
      'zoom-reset': function () { App.renderer.setZoom(1, true); },
      'zoom-fit': function () { App.renderer.fit(); },

      'toggle-dark': function () { C.toggleSetting('dark'); },
      'toggle-grid': function () { C.toggleSetting('showGrid'); },
      'toggle-rules': function () { C.toggleSetting('showRules'); },
      'toggle-snap': function () { C.toggleSetting('snap'); },

      tidy: function () { C.autoLayout(); },
      'expand-all': function () { C.expandAll(true); },
      'collapse-all': function () { C.expandAll(false); },

      duplicate: function () { C.duplicateSelection(); },
      'delete': function () { C.deleteSelection(); },

      save: function () { App.io.exportJSON(); },
      'new': function () { C.newDiagram(); },
      example: function () { App.examples.load(); },
      'import-json': function () { App.io.pickImportFile(); },
      'export-svg': function () { App.io.exportSVG(); },
      'export-png': function () { App.io.exportPNG(); },

      help: function () { showHelp(true); },
      'help-close': function () { showHelp(false); }
    };
  }

  function wireButtons() {
    util.$$('[data-act]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        var fn = actions[btn.dataset.act];
        if (!fn) return;
        ev.preventDefault();
        closeMenu();
        fn();
      });
    });
  }

  function wireMenus() {
    util.$$('#toolbar [data-menu]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var dd = util.$('#toolbar [data-menu-for="' + btn.dataset.menu + '"]');
        if (!dd) return;
        if (openMenu === dd) { closeMenu(); return; }
        closeMenu();
        dd.classList.add('is-open');
        btn.setAttribute('aria-expanded', 'true');
        openMenu = dd;
      });
    });

    document.addEventListener('click', function (ev) {
      if (openMenu && !openMenu.contains(ev.target)) closeMenu();
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeMenu();
    });
  }

  function closeMenu() {
    if (!openMenu) return;
    openMenu.classList.remove('is-open');
    util.$$('#toolbar [data-menu]').forEach(function (b) {
      b.setAttribute('aria-expanded', 'false');
    });
    openMenu = null;
  }

  /** Slider that controls how scruffy the pencil is. */
  function wireRoughness() {
    var slider = util.$('#roughnessSlider');
    if (!slider) return;
    slider.value = String(store.settings().roughness);
    slider.addEventListener('input', function () {
      App.commands.setRoughness(parseFloat(slider.value));
    });
    slider.addEventListener('keydown', function (ev) { ev.stopPropagation(); });
  }

  /* ---------------------------------------------------------- help */

  function wireHelp() {
    var overlay = util.$('#helpOverlay');
    if (!overlay) return;
    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay) showHelp(false);
    });
  }

  function showHelp(open) {
    var overlay = util.$('#helpOverlay');
    if (!overlay) return;
    overlay.hidden = !open;
    if (open) {
      var close = overlay.querySelector('[data-act="help-close"]');
      if (close) close.focus();
    } else {
      var canvas = util.$('#canvas');
      if (canvas) canvas.focus({ preventScroll: true });
    }
  }

  function helpVisible() {
    var overlay = util.$('#helpOverlay');
    return !!overlay && !overlay.hidden;
  }

  /* ---------------------------------------------------------- sync */

  function setDisabled(act, disabled) {
    var btn = util.$('[data-act="' + act + '"]');
    if (btn) btn.disabled = !!disabled;
  }

  function setPressed(act, on) {
    var btn = util.$('[data-act="' + act + '"]');
    if (!btn) return;
    btn.classList.toggle('is-on', !!on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function syncZoom() {
    var label = util.$('#zoomLabel');
    if (label) label.textContent = Math.round(store.view().k * 100) + '%';
  }

  function sync() {
    var settings = store.settings();
    var selCount = store.selection().length;
    var blockCount = store.selectedBlocks().length;

    setDisabled('undo', !store.canUndo());
    setDisabled('redo', !store.canRedo());
    setDisabled('delete', selCount === 0);
    setDisabled('duplicate', blockCount === 0);
    setDisabled('tidy', store.blocks().length < 2);

    setPressed('toggle-dark', settings.dark);
    setPressed('toggle-grid', settings.showGrid);
    setPressed('toggle-rules', settings.showRules);
    setPressed('toggle-snap', settings.snap);

    var nameInput = util.$('#docName');
    if (nameInput && document.activeElement !== nameInput) {
      nameInput.value = store.get().name;
    }

    var slider = util.$('#roughnessSlider');
    if (slider && document.activeElement !== slider) {
      slider.value = String(settings.roughness);
    }

    syncZoom();
  }

  App.toolbar = {
    init: init,
    sync: sync,
    showHelp: showHelp,
    helpVisible: helpVisible,
    closeMenu: closeMenu,
    run: function (name) { if (actions[name]) actions[name](); }
  };
})(window.App = window.App || {});
