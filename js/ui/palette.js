/* ============================================================
   palette.js - the block library as a wall of sticky notes

   Each entry is a doodled sticky note with a slight random tilt (seeded
   from the block type, so it never re-shuffles). Dragging one onto the
   canvas drops a block; clicking drops it in the middle of the view.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var catalog = App.catalog;
  var sketch = App.sketch;
  var svg = util.svg;

  var body = null;
  var searchInput = null;
  var ghost = null;
  var drag = null;
  var DRAG_THRESHOLD = 4;
  var query = '';

  function init() {
    body = util.$('#paletteBody');
    searchInput = util.$('#paletteSearch');

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        query = searchInput.value.trim().toLowerCase();
        refresh();
      });
      searchInput.addEventListener('keydown', function (ev) {
        ev.stopPropagation();
        if (ev.key === 'Escape') {
          searchInput.value = '';
          query = '';
          refresh();
        }
      });
    }

    refresh();

    App.store.subscribe(function (state, reason) {
      if (reason === 'settings' || reason === 'replace') refresh();
    });
  }

  /* ---------------------------------------------------------- build */

  function matches(type) {
    if (!query) return true;
    var d = catalog.def(type);
    return (d.name + ' ' + d.category + ' ' + type).toLowerCase().indexOf(query) >= 0;
  }

  function refresh() {
    if (!body) return;
    util.clear(body);

    var groups = catalog.categories();
    var shown = 0;

    groups.forEach(function (group) {
      var items = group.items.filter(matches);
      if (!items.length) return;
      shown += items.length;

      var list = util.h('div', { class: 'pal-list' });
      items.forEach(function (type) { list.appendChild(stickyNote(type)); });

      body.appendChild(util.h('section', { class: 'pal-group' }, [
        util.h('h3', {}, [
          util.h('span', { text: group.title }),
          util.h('em', { text: String(items.length) })
        ]),
        list
      ]));
    });

    if (!shown) {
      body.appendChild(util.h('p', {
        class: 'pal-empty',
        text: 'Nothing matches \u201c' + query + '\u201d'
      }));
    }
  }

  function stickyNote(type) {
    var d = catalog.def(type);
    var rng = App.rng.make('sticky:' + type);
    var tilt = util.round(rng.range(-1.9, 1.9), 2);

    var note = util.h('div', {
      class: 'sticky',
      tabindex: '0',
      role: 'button',
      title: d.name + ' \u2014 drag onto the paper, or click to drop it in the middle',
      'aria-label': 'Add ' + d.name,
      dataset: { type: type, accent: d.accent || 'ink' },
      style: { '--tilt': tilt + 'deg' }
    }, [
      noteOutline(type, rng),
      util.h('div', { class: 'sticky-body' }, [
        util.h('strong', { text: d.name }),
        portSummary(d)
      ])
    ]);

    note.addEventListener('pointerdown', onPointerDown);
    note.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        dropInCentre(type);
      }
    });
    return note;
  }

  /** The doodled outline behind each sticky note. */
  function noteOutline(type, rng) {
    var w = 100, h = 46;
    var wrap = svg('svg', {
      class: 'sticky-outline',
      viewBox: '0 0 ' + w + ' ' + h,
      preserveAspectRatio: 'none',
      'aria-hidden': 'true'
    });
    sketch.softRect(2.5, 2.5, w - 5, h - 5, 4, {
      rng: App.rng.make('sticky-shape:' + type), roughness: 1.3, bowing: 1.6
    }).forEach(function (d, i) {
      wrap.appendChild(svg('path', {
        d: d,
        fill: i === 0 ? 'var(--sticky-fill)' : 'none',
        stroke: 'currentColor',
        'stroke-width': i === 0 ? 1.5 : 0.9,
        'stroke-linecap': 'round',
        opacity: i === 0 ? '1' : '.5',
        'vector-effect': 'non-scaling-stroke'
      }));
    });
    return wrap;
  }

  /** Little coloured dots showing the port signature, e.g. "c -> c". */
  function portSummary(d) {
    var wrap = util.h('span', { class: 'sticky-ports' });

    var add = function (list, side) {
      list.forEach(function (p) {
        wrap.appendChild(util.h('i', {
          class: 'pdot pdot-' + side,
          title: side + ' \u00b7 ' + p.type,
          style: { background: catalog.portType(p.type).color }
        }));
      });
    };

    if (!d.inputs.length && !d.outputs.length) {
      wrap.appendChild(util.h('em', { text: 'no ports' }));
      return wrap;
    }

    add(d.inputs, 'in');
    wrap.appendChild(util.h('span', { class: 'pdash', text: '\u2192' }));
    add(d.outputs, 'out');
    return wrap;
  }

  /* ---------------------------------------------------------- dragging */

  function onPointerDown(ev) {
    if (ev.button !== 0) return;
    var el = ev.currentTarget;
    drag = {
      type: el.dataset.type,
      el: el,
      startX: ev.clientX,
      startY: ev.clientY,
      active: false
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', cleanup);
    ev.preventDefault();
  }

  function onPointerMove(ev) {
    if (!drag) return;

    if (!drag.active) {
      if (util.dist(drag.startX, drag.startY, ev.clientX, ev.clientY) < DRAG_THRESHOLD) return;
      drag.active = true;
      drag.el.classList.add('is-dragging');
      showGhost(drag.type);
    }

    moveGhost(ev.clientX, ev.clientY);
    if (ghost) ghost.classList.toggle('is-over', overCanvas(ev.clientX, ev.clientY));
  }

  function onPointerUp(ev) {
    if (!drag) return;
    var type = drag.type;
    var wasDragging = drag.active;
    cleanup();

    if (!wasDragging) {
      dropInCentre(type);
      return;
    }
    if (overCanvas(ev.clientX, ev.clientY)) {
      var world = App.renderer.screenToWorld(ev.clientX, ev.clientY);
      App.commands.addBlock(type, world.x, world.y, { centred: true });
    }
  }

  function cleanup() {
    if (drag && drag.el) drag.el.classList.remove('is-dragging');
    drag = null;
    hideGhost();
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', cleanup);
  }

  function overCanvas(clientX, clientY) {
    var r = App.renderer.canvasRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }

  function dropInCentre(type) {
    var c = App.renderer.viewCenterWorld();
    App.commands.addBlock(type, c.x, c.y, { centred: true });
  }

  /* ---------------------------------------------------------- ghost */

  /** A translucent sketch of the block, following the cursor. */
  function showGhost(type) {
    hideGhost();
    var stub = catalog.makeBlock(type, 0, 0);
    var g = App.blocks.measure(stub);
    var k = util.clamp(App.store.view().k, 0.5, 1.5);
    var w = Math.round(g.w * k);
    var h = Math.round(g.h * k);

    var svgEl = svg('svg', {
      width: w, height: h,
      viewBox: '0 0 ' + g.w + ' ' + g.h
    });
    var inner = App.blocks.draw(
      Object.assign({}, stub, { x: 0, y: 0 }),
      App.paper.theme(),
      {}
    );
    svgEl.appendChild(inner.group);

    ghost = util.h('div', {
      class: 'drag-ghost',
      style: { width: w + 'px', height: h + 'px' }
    }, svgEl);
    document.body.appendChild(ghost);
  }

  function moveGhost(clientX, clientY) {
    if (!ghost) return;
    ghost.style.transform = 'translate(' +
      Math.round(clientX - ghost.offsetWidth / 2) + 'px,' +
      Math.round(clientY - ghost.offsetHeight / 2) + 'px) rotate(-1.4deg)';
  }

  function hideGhost() {
    if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
    ghost = null;
  }

  App.palette = { init: init, refresh: refresh };
})(window.App = window.App || {});
