/* ============================================================
   contextmenu.js - right-click menu, drawn as a torn paper slip

   Contents depend on what was clicked: a block, a wire, or bare paper.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var store = App.store;

  var root = null;
  var open = false;

  function init() {
    root = util.$('#contextMenu');

    document.addEventListener('pointerdown', function (ev) {
      if (open && root && !root.contains(ev.target)) close();
    }, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') close();
    });
    if (root) {
      root.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    }
  }

  /* ---------------------------------------------------------- items */

  function item(label, action, opts) {
    opts = opts || {};
    return {
      label: label,
      action: action,
      hint: opts.hint || '',
      danger: !!opts.danger,
      disabled: !!opts.disabled
    };
  }

  function separator() { return { separator: true }; }

  function blockItems(id) {
    var block = store.blockById(id);
    if (!block) return [];
    var selectedCount = store.selectedBlocks().length;
    var many = selectedCount > 1 && store.isSelected(id);

    return [
      item('Edit properties\u2026', function () { App.dialog.open(id); }, { hint: 'Enter' }),
      item('Rename\u2026', function () { App.dialog.open(id, 'general'); }),
      separator(),
      item(block.expanded ? 'Hide settings' : 'Show settings', function () {
        App.commands.toggleExpanded(id);
      }, { hint: '+' }),
      item(block.enabled ? 'Disable block' : 'Enable block', function () {
        App.commands.toggleEnabled(many ? store.selection() : id);
      }, { hint: 'E' }),
      separator(),
      item(many ? 'Duplicate selection' : 'Duplicate', function () {
        if (!store.isSelected(id)) store.setSelection([id]);
        App.commands.duplicateSelection();
      }, { hint: 'Ctrl+D' }),
      item('Bring to front', function () {
        if (!store.isSelected(id)) store.setSelection([id]);
        App.commands.bringToFront();
      }),
      item('Send to back', function () {
        if (!store.isSelected(id)) store.setSelection([id]);
        App.commands.sendToBack();
      }),
      separator(),
      item(many ? 'Delete ' + selectedCount + ' blocks' : 'Delete block', function () {
        App.commands.deleteIds(many ? store.selection().slice() : [id]);
      }, { danger: true, hint: 'Del' })
    ];
  }

  function wireItems(id) {
    var wire = store.wireById(id);
    if (!wire) return [];
    var info = App.wires.geometryOf(id);
    var from = store.blockById(wire.from);
    var to = store.blockById(wire.to);

    var items = [];
    if (from && to) {
      items.push({
        caption: from.label + ' \u2192 ' + to.label +
                 (info ? '  (' + info.fromType + ' \u2192 ' + info.toType + ')' : '')
      });
      items.push(separator());
    }
    if (info && !info.valid) {
      items.push({ caption: '\u26a0 the port types do not match' });
      items.push(separator());
    }

    items.push(item(wire.enabled ? 'Disable connection' : 'Enable connection', function () {
      App.commands.patch(id, { enabled: !wire.enabled }, 'toggle wire');
    }));
    items.push(item('Select both blocks', function () {
      store.setSelection([wire.from, wire.to]);
    }));
    items.push(separator());
    items.push(item('Delete connection', function () {
      App.commands.deleteIds([id]);
    }, { danger: true, hint: 'Del' }));
    return items;
  }

  function canvasItems(world) {
    var settings = store.settings();
    return [
      item('Add Signal Source', function () {
        App.commands.addBlock('signal_source', world.x, world.y, { centred: true });
      }),
      item('Add Custom Block', function () {
        App.commands.addBlock('custom', world.x, world.y, { centred: true });
      }),
      item('Add Sticky Note', function () {
        App.commands.addBlock('note', world.x, world.y, { centred: true });
      }),
      separator(),
      item('Paste', function () { App.interactions.paste(world); }, {
        hint: 'Ctrl+V',
        disabled: !App.interactions.hasClipboard()
      }),
      item('Select all', function () { App.commands.selectAll(); }, { hint: 'Ctrl+A' }),
      separator(),
      item('Tidy up layout', function () { App.commands.autoLayout(); }, { hint: 'Ctrl+L' }),
      item('Fit to page', function () { App.renderer.fit(); }, { hint: 'Ctrl+1' }),
      separator(),
      item(settings.showRules ? 'Plain paper' : 'Ruled paper', function () {
        App.commands.toggleSetting('showRules');
      }),
      item(settings.showGrid ? 'Hide grid' : 'Show grid', function () {
        App.commands.toggleSetting('showGrid');
      })
    ];
  }

  /* ---------------------------------------------------------- open */

  /**
   * Show the menu at a client position.
   * `target` is { kind, id } from the canvas hit test.
   */
  function show(clientX, clientY, target, world) {
    if (!root) return;
    var items;

    if (target && target.kind === 'block') items = blockItems(target.id);
    else if (target && target.kind === 'wire') items = wireItems(target.id);
    else items = canvasItems(world || { x: 0, y: 0 });

    if (!items.length) { close(); return; }

    util.clear(root);
    root.appendChild(util.h('div', { class: 'menu-tear' }));

    items.forEach(function (entry) {
      if (entry.separator) {
        root.appendChild(util.h('div', { class: 'menu-rule' }));
        return;
      }
      if (entry.caption) {
        root.appendChild(util.h('div', { class: 'menu-caption', text: entry.caption }));
        return;
      }

      var btn = util.h('button', {
        type: 'button',
        class: 'menu-item' + (entry.danger ? ' is-danger' : ''),
        disabled: entry.disabled ? 'disabled' : null
      }, [
        util.h('span', { text: entry.label }),
        entry.hint ? util.h('kbd', { text: entry.hint }) : null
      ]);

      if (!entry.disabled) {
        btn.addEventListener('click', function () {
          close();
          entry.action();
        });
      }
      root.appendChild(btn);
    });

    // place it, then nudge back inside the window
    root.hidden = false;
    root.style.left = '0px';
    root.style.top = '0px';
    var rect = root.getBoundingClientRect();
    var x = Math.min(clientX, window.innerWidth - rect.width - 10);
    var y = Math.min(clientY, window.innerHeight - rect.height - 10);
    root.style.left = Math.max(8, x) + 'px';
    root.style.top = Math.max(8, y) + 'px';

    root.classList.remove('is-open');
    // force a reflow so the entrance animation replays each time
    void root.offsetWidth;
    root.classList.add('is-open');
    open = true;
  }

  function close() {
    if (!root || !open) return;
    root.classList.remove('is-open');
    root.hidden = true;
    open = false;
  }

  function isOpen() { return open; }

  App.contextMenu = { init: init, show: show, close: close, isOpen: isOpen };
})(window.App = window.App || {});
