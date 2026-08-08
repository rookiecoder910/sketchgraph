/* ============================================================
   examples.js - a worked flowgraph to open on first run

   A narrowband FM receiver: the classic GNU Radio starter graph, with
   an audio branch and a spectrum branch so there is something to see on
   both sides of the page.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var catalog = App.catalog;
  var store = App.store;

  function fmReceiver() {
    var blocks = [];
    var wires = [];
    var byKey = {};

    function block(key, type, x, y, params, label) {
      var b = catalog.makeBlock(type, x, y);
      if (label) b.label = label;
      if (params) Object.keys(params).forEach(function (k) { b.params[k] = params[k]; });
      blocks.push(b);
      byKey[key] = b;
      return b;
    }

    function wire(fromKey, fromPort, toKey, toPort) {
      var w = catalog.makeWire(byKey[fromKey].id, fromPort, byKey[toKey].id, toPort);
      wires.push(w);
      return w;
    }

    /* ---- the signal chain, left to right ---- */

    block('rate', 'variable', 40, 40, {
      id: 'samp_rate', value: '2400000'
    }, 'samp_rate');

    block('radio', 'osmocom_source', 40, 130, {
      samp_rate: 2400000,
      center_freq: 98500000,
      gain: 34,
      args: 'rtl=0'
    }, 'RTL-SDR Source');

    block('lpf', 'low_pass', 300, 130, {
      decim: 10,
      gain: 1,
      samp_rate: 2400000,
      cutoff: 100000,
      transition: 25000,
      window: 'Hamming'
    }, 'Channel Filter');

    block('demod', 'quad_demod', 560, 150, {
      gain: 1.2
    }, 'FM Demod');

    block('resamp', 'rational_resampler', 560, 260, {
      interp: 1,
      decim: 5,
      fractional_bw: 0
    }, 'Audio Resampler');

    block('deemph', 'low_pass', 800, 260, {
      decim: 1,
      gain: 1,
      samp_rate: 48000,
      cutoff: 15000,
      transition: 2000,
      window: 'Hann'
    }, 'De-emphasis');

    block('volume', 'multiply_const', 800, 400, {
      constant: 0.4,
      type: 'float'
    }, 'Volume');

    block('audio', 'audio_sink', 1040, 400, {
      samp_rate: 48000,
      device: 'default'
    }, 'Audio Sink');

    block('spectrum', 'freq_sink', 800, 60, {
      fft_size: 2048,
      samp_rate: 240000,
      title: 'Channel Spectrum',
      center_freq: 98500000
    }, 'Spectrum');

    block('waterfall', 'waterfall_sink', 1040, 150, {
      fft_size: 1024,
      samp_rate: 240000,
      colour: 'Inferno'
    }, 'Waterfall');

    block('note', 'note', 300, 400, {
      body: 'Decimate 2.4 M by 10\nto land on 240 k,\nthen by 5 for 48 k audio.'
    }, 'Sticky Note');

    /* ---- wiring ---- */

    wire('radio', 'out', 'lpf', 'in');
    wire('lpf', 'out', 'demod', 'in');
    wire('demod', 'out', 'resamp', 'in');
    wire('resamp', 'out', 'deemph', 'in');
    wire('deemph', 'out', 'volume', 'in');
    wire('volume', 'out', 'audio', 'in');

    /* the demod output is float, the resampler chain carries it along.
       Retype those blocks so the graph is type-clean end to end. */
    byKey.resamp.params.type = 'float';
    byKey.deemph.params.type = 'float';

    return { blocks: blocks, wires: wires, view: { tx: 0, ty: 0, k: 1 } };
  }

  /** A tiny two-block graph, handy for a quick start. */
  function toneTest() {
    var blocks = [];
    var wires = [];

    var src = catalog.makeBlock('signal_source', 80, 120);
    src.label = 'Test Tone';
    src.params.freq = 440;
    src.params.samp_rate = 48000;
    src.params.type = 'float';

    var throttle = catalog.makeBlock('throttle', 330, 130);
    throttle.params.samp_rate = 48000;
    throttle.params.type = 'float';

    var sink = catalog.makeBlock('time_sink', 560, 120);
    sink.label = 'Scope';
    sink.params.samp_rate = 48000;
    sink.params.title = 'Test Tone';

    blocks.push(src, throttle, sink);
    wires.push(
      catalog.makeWire(src.id, 'out', throttle.id, 'in'),
      catalog.makeWire(throttle.id, 'out', sink.id, 'in')
    );

    return { blocks: blocks, wires: wires, view: { tx: 0, ty: 0, k: 1 } };
  }

  var GRAPHS = {
    fm: { name: 'FM Receiver', build: fmReceiver },
    tone: { name: 'Tone Test', build: toneTest }
  };

  /** Replace the document with an example and fit it to the page. */
  function load(which) {
    var key = GRAPHS[which] ? which : 'fm';
    var entry = GRAPHS[key];

    store.replaceState({
      name: entry.name,
      settings: util.clone(store.settings()),
      doc: entry.build()
    }, { reason: 'replace' });

    App.wires.resetAnimations();   // let the wires draw themselves on
    App.renderer.render();
    App.renderer.fit();
    App.commands.status('Sketched the ' + entry.name + ' example', 'ok');
  }

  App.examples = {
    load: load,
    fmReceiver: fmReceiver,
    toneTest: toneTest,
    GRAPHS: GRAPHS
  };
})(window.App = window.App || {});
