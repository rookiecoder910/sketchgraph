/* ============================================================
   util.js - small helpers: ids, math, DOM/SVG builders, text metrics
   ============================================================ */
(function (App) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var seq = 0;

  function uid(prefix) {
    seq += 1;
    return (prefix || 'id') + '-' + seq.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  /* ---------------------------------------------------------- math */

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function snap(v, grid) { return grid > 0 ? Math.round(v / grid) * grid : v; }

  function round(v, dp) {
    var f = Math.pow(10, dp == null ? 2 : dp);
    return Math.round(v * f) / f;
  }

  function num(v, fallback) {
    var n = parseFloat(v);
    return isFinite(n) ? n : (fallback || 0);
  }

  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

  function dist(x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /** Bounding box of a list of {x,y,w,h}. Returns null for an empty list. */
  function bboxOf(items) {
    if (!items || !items.length) return null;
    var x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      x1 = Math.min(x1, it.x);
      y1 = Math.min(y1, it.y);
      x2 = Math.max(x2, it.x + (it.w || 0));
      y2 = Math.max(y2, it.y + (it.h || 0));
    }
    if (x1 === Infinity) return null;
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, x2: x2, y2: y2 };
  }

  function rectsIntersect(a, b) {
    return !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
  }

  function pointInRect(px, py, r, pad) {
    pad = pad || 0;
    return px >= r.x - pad && px <= r.x + r.w + pad && py >= r.y - pad && py <= r.y + r.h + pad;
  }

  /** Shortest distance from a point to the segment (x1,y1)-(x2,y2). */
  function distToSegment(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    var t = len2 === 0 ? 0 : clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1);
    return dist(px, py, x1 + t * dx, y1 + t * dy);
  }

  /* ---------------------------------------------------------- text */

  var measureCtx = null;
  function ctx() {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    return measureCtx;
  }

  var FONT_STACK = '"Ink Free", "Segoe Print", "Bradley Hand", "Chalkboard SE", ' +
                   '"Comic Sans MS", "Comic Neue", cursive';
  var FONT_STACK_NEAT = '"Segoe Print", "Ink Free", "Bradley Hand", "Comic Sans MS", cursive';

  function fontSpec(size, weight) {
    return (weight ? weight + ' ' : '') + (size || 13) + 'px ' + FONT_STACK;
  }

  function textWidth(text, size, weight) {
    if (!text) return 0;
    var c = ctx();
    c.font = fontSpec(size, weight);
    return c.measureText(String(text)).width;
  }

  /**
   * Wrap `text` so no line exceeds maxWidth px. Honours explicit newlines and
   * hard-splits words that cannot fit on a line by themselves.
   */
  function wrapText(text, maxWidth, size, weight) {
    var out = [];
    var paragraphs = String(text == null ? '' : text).split(/\r?\n/);

    for (var p = 0; p < paragraphs.length; p++) {
      var words = paragraphs[p].split(/\s+/).filter(function (w) { return w.length; });
      if (!words.length) { out.push(''); continue; }

      var line = '';
      for (var i = 0; i < words.length; i++) {
        var word = words[i];
        var candidate = line ? line + ' ' + word : word;

        if (textWidth(candidate, size, weight) <= maxWidth || !line) {
          // A single word longer than the line must be broken by character.
          if (!line && textWidth(word, size, weight) > maxWidth) {
            var chunk = '';
            for (var ci = 0; ci < word.length; ci++) {
              if (textWidth(chunk + word[ci], size, weight) > maxWidth && chunk) {
                out.push(chunk);
                chunk = word[ci];
              } else {
                chunk += word[ci];
              }
            }
            line = chunk;
          } else {
            line = candidate;
          }
        } else {
          out.push(line);
          line = word;
        }
      }
      out.push(line);
    }
    return out;
  }

  /** Widest rendered line of a wrapped result. */
  function widestLine(lines, size, weight) {
    var w = 0;
    for (var i = 0; i < lines.length; i++) w = Math.max(w, textWidth(lines[i], size, weight));
    return w;
  }

  function escapeXml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ---------------------------------------------------------- DOM */

  /** Create an SVG element. `attrs` values of null/undefined are skipped. */
  function svg(name, attrs, children) {
    var node = document.createElementNS(SVG_NS, name);
    applyAttrs(node, attrs);
    appendAll(node, children);
    return node;
  }

  /** Create an HTML element. Supports `text`, `html`, `class`, `on*` handlers. */
  function h(name, attrs, children) {
    var node = document.createElement(name);
    applyAttrs(node, attrs);
    appendAll(node, children);
    return node;
  }

  function applyAttrs(node, attrs) {
    if (!attrs) return;
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') { node.textContent = String(v); return; }
      if (k === 'html') { node.innerHTML = String(v); return; }
      if (k === 'class' || k === 'className') { node.setAttribute('class', String(v)); return; }
      if (k === 'dataset') {
        Object.keys(v).forEach(function (dk) { node.dataset[dk] = v[dk]; });
        return;
      }
      if (k === 'style' && typeof v === 'object') {
        Object.keys(v).forEach(function (sk) { node.style[sk] = v[sk]; });
        return;
      }
      if (k.slice(0, 2) === 'on' && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
        return;
      }
      if (v === true) { node.setAttribute(k, ''); return; }
      node.setAttribute(k, String(v));
    });
  }

  function appendAll(node, children) {
    if (children === null || children === undefined) return;
    var list = Array.isArray(children) ? children : [children];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c === null || c === undefined || c === false) continue;
      node.appendChild(typeof c === 'object' && c.nodeType ? c : document.createTextNode(String(c)));
    }
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* ---------------------------------------------------------- colour */

  /** '#rrggbb' -> relative luminance 0..1 (WCAG). */
  function luminance(hex) {
    var c = normalizeHex(hex);
    if (!c) return 1;
    var parts = [
      parseInt(c.substr(1, 2), 16) / 255,
      parseInt(c.substr(3, 2), 16) / 255,
      parseInt(c.substr(5, 2), 16) / 255
    ].map(function (v) {
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
  }

  /** Pick near-black or near-white text so it stays readable on `bg`. */
  function contrastText(bg) {
    return luminance(bg) > 0.45 ? '#11161f' : '#f4f7fb';
  }

  function normalizeHex(hex) {
    if (typeof hex !== 'string') return null;
    var s = hex.trim();
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    }
    return /^#[0-9a-f]{6}$/i.test(s) ? s : null;
  }

  /** Mix `hex` toward black (amount<0) or white (amount>0). amount in -1..1 */
  function shade(hex, amount) {
    var c = normalizeHex(hex);
    if (!c) return hex;
    var target = amount > 0 ? 255 : 0;
    var t = Math.abs(amount);
    var out = '#';
    for (var i = 0; i < 3; i++) {
      var v = parseInt(c.substr(1 + i * 2, 2), 16);
      var mixed = Math.round(v + (target - v) * t);
      out += ('0' + clamp(mixed, 0, 255).toString(16)).slice(-2);
    }
    return out;
  }

  /* ---------------------------------------------------------- misc */

  function debounce(fn, ms) {
    var t = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms || 120);
    };
  }

  /** Batch calls into one animation frame. */
  function raf(fn) {
    var queued = false;
    return function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; fn(); });
    };
  }

  function download(filename, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function slug(s) {
    return String(s || 'diagram')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'diagram';
  }

  function moveInArray(arr, from, to) {
    if (from === to || from < 0 || from >= arr.length) return arr;
    var item = arr.splice(from, 1)[0];
    arr.splice(clamp(to, 0, arr.length), 0, item);
    return arr;
  }

  App.util = {
    SVG_NS: SVG_NS,
    FONT_STACK: FONT_STACK,
    FONT_STACK_NEAT: FONT_STACK_NEAT,
    uid: uid,
    clamp: clamp,
    snap: snap,
    round: round,
    num: num,
    clone: clone,
    dist: dist,
    bboxOf: bboxOf,
    rectsIntersect: rectsIntersect,
    pointInRect: pointInRect,
    distToSegment: distToSegment,
    fontSpec: fontSpec,
    textWidth: textWidth,
    wrapText: wrapText,
    widestLine: widestLine,
    escapeXml: escapeXml,
    svg: svg,
    h: h,
    clear: clear,
    $: $,
    $$: $$,
    luminance: luminance,
    contrastText: contrastText,
    normalizeHex: normalizeHex,
    shade: shade,
    debounce: debounce,
    raf: raf,
    download: download,
    slug: slug,
    moveInArray: moveInArray
  };
})(window.App = window.App || {});
