/* ============================================================
   rng.js - deterministic pseudo-randomness

   Every hand-drawn shape needs jitter, but that jitter must be STABLE:
   if it were re-rolled on each repaint the whole sketch would shiver.
   So each element derives its own generator from its id, and the same
   id always produces the same wobble.
   ============================================================ */
(function (App) {
  'use strict';

  /** FNV-1a: small, fast, well-spread string hash. */
  function hash(str) {
    var h = 2166136261;
    var s = String(str == null ? '' : str);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /** Mulberry32: 32-bit PRNG, good enough for visual noise. */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), 1 | t);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Generator seeded from any key (string or number). */
  function from(key) {
    return mulberry32(typeof key === 'number' ? (key >>> 0) : hash(key));
  }

  /**
   * A generator plus helpers, seeded from `key`.
   *   r()            0..1
   *   r.range(a, b)  a..b
   *   r.pick(list)   random element
   *   r.sign()       -1 or 1
   */
  function make(key) {
    var next = from(key);
    var r = function () { return next(); };
    r.range = function (a, b) { return a + next() * (b - a); };
    r.pick = function (list) { return list[Math.floor(next() * list.length) % list.length]; };
    r.sign = function () { return next() < 0.5 ? -1 : 1; };
    return r;
  }

  App.rng = { hash: hash, mulberry32: mulberry32, from: from, make: make };
})(window.App = window.App || {});
