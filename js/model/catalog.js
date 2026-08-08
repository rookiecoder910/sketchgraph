/* ============================================================
   catalog.js - the block library, GNU Radio flavoured

   A block definition declares its ports and parameters; instances only
   store their position and the parameter values they have overridden.
   Block SIZE is always derived from content (see render/blocks.js), the
   way GNU Radio auto-sizes its blocks, so there is nothing to resize.

   Port data types carry colours, and a wire between mismatched types is
   drawn as invalid rather than being refused - you can sketch a wrong
   idea and fix it after.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;

  /* ---------------------------------------------------------- port types */

  var TYPES = {
    complex: { label: 'complex', short: 'c', color: '#4A7C5E', darkColor: '#7FBF9A' },
    float:   { label: 'float',   short: 'f', color: '#DFAE62', darkColor: '#F0C88A' },
    int:     { label: 'int',     short: 'i', color: '#6E86A8', darkColor: '#9DB6D6' },
    byte:    { label: 'byte',    short: 'b', color: '#9C7BA5', darkColor: '#C4A7CC' },
    message: { label: 'message', short: 'm', color: '#8A8A8A', darkColor: '#B4B0A8' },
    any:     { label: 'any',     short: '*', color: '#8A8A8A', darkColor: '#B4B0A8' }
  };

  function portType(id) { return TYPES[id] || TYPES.any; }

  function portColor(id) {
    var t = portType(id);
    return App.store.get().settings.dark ? t.darkColor : t.color;
  }

  /** Two ports are compatible when either side is generic. */
  function typesCompatible(a, b) {
    if (!a || !b) return true;
    if (a === b) return true;
    if (a === 'any' || b === 'any') return true;
    return false;
  }

  /* ---------------------------------------------------------- helpers */

  function out(type, name) { return { name: name || 'out', type: type }; }
  function inp(type, name) { return { name: name || 'in', type: type }; }

  function num(key, label, value, unit) {
    return { key: key, label: label, kind: 'number', value: value, unit: unit || '' };
  }
  function text(key, label, value) {
    return { key: key, label: label, kind: 'text', value: value };
  }
  function choice(key, label, value, options) {
    return { key: key, label: label, kind: 'choice', value: value, options: options };
  }
  function toggle(key, label, value) {
    return { key: key, label: label, kind: 'toggle', value: value };
  }

  var DTYPE = ['complex', 'float', 'int', 'byte'];

  /* ---------------------------------------------------------- catalog */

  /*  summary  = which params show on the block face when expanded
      accent   = 'teal' | 'orange' | 'ink'  (drives the outline tint)   */
  var BLOCKS = {

    /* ---- sources ---- */
    signal_source: {
      name: 'Signal Source', category: 'Sources', accent: 'teal',
      inputs: [], outputs: [out('complex')],
      params: [
        num('samp_rate', 'Sample Rate', 32000, 'Hz'),
        choice('waveform', 'Waveform', 'Cosine', ['Cosine', 'Sine', 'Square', 'Triangle', 'Saw', 'Constant']),
        num('freq', 'Frequency', 1000, 'Hz'),
        num('amplitude', 'Amplitude', 1),
        num('offset', 'Offset', 0),
        choice('type', 'Output Type', 'complex', DTYPE)
      ],
      summary: ['waveform', 'freq', 'amplitude']
    },
    noise_source: {
      name: 'Noise Source', category: 'Sources', accent: 'teal',
      inputs: [], outputs: [out('complex')],
      params: [
        choice('noise_type', 'Noise Type', 'Gaussian', ['Uniform', 'Gaussian', 'Laplacian', 'Impulse']),
        num('amplitude', 'Amplitude', 1),
        num('seed', 'Seed', 0),
        choice('type', 'Output Type', 'complex', DTYPE)
      ],
      summary: ['noise_type', 'amplitude']
    },
    file_source: {
      name: 'File Source', category: 'Sources', accent: 'teal',
      inputs: [], outputs: [out('complex')],
      params: [
        text('file', 'File', 'capture.iq'),
        toggle('repeat', 'Repeat', true),
        choice('type', 'Output Type', 'complex', DTYPE)
      ],
      summary: ['file', 'repeat']
    },
    osmocom_source: {
      name: 'RTL-SDR Source', category: 'Sources', accent: 'teal',
      inputs: [], outputs: [out('complex')],
      params: [
        num('samp_rate', 'Sample Rate', 2400000, 'Hz'),
        num('center_freq', 'Centre Freq', 100000000, 'Hz'),
        num('gain', 'RF Gain', 30, 'dB'),
        text('args', 'Device Args', 'rtl=0')
      ],
      summary: ['center_freq', 'samp_rate', 'gain']
    },

    /* ---- filters ---- */
    low_pass: {
      name: 'Low Pass Filter', category: 'Filters', accent: 'orange',
      inputs: [inp('complex')], outputs: [out('complex')],
      params: [
        num('decim', 'Decimation', 1),
        num('gain', 'Gain', 1),
        num('samp_rate', 'Sample Rate', 32000, 'Hz'),
        num('cutoff', 'Cutoff Freq', 5000, 'Hz'),
        num('transition', 'Transition Width', 1000, 'Hz'),
        choice('window', 'Window', 'Hamming', ['Hamming', 'Hann', 'Blackman', 'Rectangular', 'Kaiser'])
      ],
      summary: ['cutoff', 'transition', 'decim']
    },
    high_pass: {
      name: 'High Pass Filter', category: 'Filters', accent: 'orange',
      inputs: [inp('complex')], outputs: [out('complex')],
      params: [
        num('decim', 'Decimation', 1),
        num('gain', 'Gain', 1),
        num('samp_rate', 'Sample Rate', 32000, 'Hz'),
        num('cutoff', 'Cutoff Freq', 2000, 'Hz'),
        num('transition', 'Transition Width', 500, 'Hz')
      ],
      summary: ['cutoff', 'transition']
    },
    band_pass: {
      name: 'Band Pass Filter', category: 'Filters', accent: 'orange',
      inputs: [inp('complex')], outputs: [out('complex')],
      params: [
        num('low_cutoff', 'Low Cutoff', 1000, 'Hz'),
        num('high_cutoff', 'High Cutoff', 8000, 'Hz'),
        num('transition', 'Transition Width', 500, 'Hz'),
        num('samp_rate', 'Sample Rate', 32000, 'Hz')
      ],
      summary: ['low_cutoff', 'high_cutoff']
    },
    rational_resampler: {
      name: 'Rational Resampler', category: 'Filters', accent: 'orange',
      inputs: [inp('complex')], outputs: [out('complex')],
      params: [
        num('interp', 'Interpolation', 1),
        num('decim', 'Decimation', 1),
        num('fractional_bw', 'Fractional BW', 0)
      ],
      summary: ['interp', 'decim']
    },

    /* ---- maths ---- */
    multiply: {
      name: 'Multiply', category: 'Maths', accent: 'ink',
      inputs: [inp('complex', 'in0'), inp('complex', 'in1')], outputs: [out('complex')],
      params: [choice('type', 'IO Type', 'complex', DTYPE), num('vlen', 'Vec Length', 1)],
      summary: []
    },
    add: {
      name: 'Add', category: 'Maths', accent: 'ink',
      inputs: [inp('complex', 'in0'), inp('complex', 'in1')], outputs: [out('complex')],
      params: [choice('type', 'IO Type', 'complex', DTYPE), num('vlen', 'Vec Length', 1)],
      summary: []
    },
    multiply_const: {
      name: 'Multiply Const', category: 'Maths', accent: 'ink',
      inputs: [inp('complex')], outputs: [out('complex')],
      params: [num('constant', 'Constant', 1), choice('type', 'IO Type', 'complex', DTYPE)],
      summary: ['constant']
    },
    quad_demod: {
      name: 'Quadrature Demod', category: 'Maths', accent: 'ink',
      inputs: [inp('complex')], outputs: [out('float')],
      params: [num('gain', 'Gain', 1)],
      summary: ['gain']
    },
    complex_to_mag: {
      name: 'Complex to Mag', category: 'Maths', accent: 'ink',
      inputs: [inp('complex')], outputs: [out('float')],
      params: [num('vlen', 'Vec Length', 1)],
      summary: []
    },

    /* ---- flow control ---- */
    throttle: {
      name: 'Throttle', category: 'Flow', accent: 'ink',
      inputs: [inp('complex')], outputs: [out('complex')],
      params: [
        num('samp_rate', 'Sample Rate', 32000, 'Hz'),
        choice('type', 'IO Type', 'complex', DTYPE)
      ],
      summary: ['samp_rate']
    },
    head: {
      name: 'Head', category: 'Flow', accent: 'ink',
      inputs: [inp('complex')], outputs: [out('complex')],
      params: [num('num_items', 'Num Items', 1024)],
      summary: ['num_items']
    },
    selector: {
      name: 'Selector', category: 'Flow', accent: 'ink',
      inputs: [inp('complex', 'in0'), inp('complex', 'in1')],
      outputs: [out('complex', 'out0')],
      params: [num('input_index', 'Input Index', 0), num('output_index', 'Output Index', 0)],
      summary: ['input_index']
    },

    /* ---- sinks ---- */
    time_sink: {
      name: 'QT GUI Time Sink', category: 'Sinks', accent: 'teal',
      inputs: [inp('complex')], outputs: [],
      params: [
        num('num_points', 'Num Points', 1024),
        num('samp_rate', 'Sample Rate', 32000, 'Hz'),
        text('title', 'Title', 'Time Domain'),
        toggle('autoscale', 'Autoscale', false)
      ],
      summary: ['title', 'num_points']
    },
    freq_sink: {
      name: 'QT GUI Freq Sink', category: 'Sinks', accent: 'teal',
      inputs: [inp('complex')], outputs: [],
      params: [
        num('fft_size', 'FFT Size', 1024),
        num('samp_rate', 'Sample Rate', 32000, 'Hz'),
        text('title', 'Title', 'Spectrum'),
        num('center_freq', 'Centre Freq', 0, 'Hz')
      ],
      summary: ['title', 'fft_size']
    },
    waterfall_sink: {
      name: 'Waterfall Sink', category: 'Sinks', accent: 'teal',
      inputs: [inp('complex')], outputs: [],
      params: [
        num('fft_size', 'FFT Size', 1024),
        num('samp_rate', 'Sample Rate', 32000, 'Hz'),
        choice('colour', 'Colour Map', 'Inferno', ['Inferno', 'Viridis', 'Grey', 'Cool'])
      ],
      summary: ['fft_size']
    },
    audio_sink: {
      name: 'Audio Sink', category: 'Sinks', accent: 'teal',
      inputs: [inp('float')], outputs: [],
      params: [
        num('samp_rate', 'Sample Rate', 48000, 'Hz'),
        text('device', 'Device', 'default')
      ],
      summary: ['samp_rate']
    },
    file_sink: {
      name: 'File Sink', category: 'Sinks', accent: 'teal',
      inputs: [inp('complex')], outputs: [],
      params: [
        text('file', 'File', 'out.iq'),
        toggle('unbuffered', 'Unbuffered', false),
        choice('type', 'Input Type', 'complex', DTYPE)
      ],
      summary: ['file']
    },
    null_sink: {
      name: 'Null Sink', category: 'Sinks', accent: 'ink',
      inputs: [inp('complex')], outputs: [],
      params: [choice('type', 'Input Type', 'complex', DTYPE)],
      summary: []
    },

    /* ---- custom ---- */
    custom: {
      name: 'Custom Block', category: 'Custom', accent: 'orange',
      inputs: [inp('any')], outputs: [out('any')],
      params: [
        text('id', 'Block Id', 'my_block'),
        text('module', 'Module', 'my_module'),
        text('notes', 'Notes', ''),
        num('in_count', 'Inputs', 1),
        num('out_count', 'Outputs', 1)
      ],
      summary: ['module'],
      dynamicPorts: true
    },
    code_block: {
      name: 'Code Block', category: 'Custom', accent: 'ink',
      inputs: [inp('any')], outputs: [out('any')],
      params: [
        choice('language', 'Language', 'python',
          ['python', 'javascript', 'typescript', 'c', 'cpp', 'java', 'go', 'rust', 'ruby', 'php', 'bash']),
        text('prompt', 'Describe the code', ''),
        text('code', 'Code', ''),
        text('summary', 'Summary', ''),
        text('output', 'Last output', '')
      ],
      summary: ['language'],
      customUI: true
    },
    note: {
      name: 'Sticky Note', category: 'Custom', accent: 'orange',
      inputs: [], outputs: [],
      params: [text('body', 'Text', 'Remember to check\nthe sample rate!')],
      summary: ['body'],
      isNote: true
    },
    variable: {
      name: 'Variable', category: 'Custom', accent: 'ink',
      inputs: [], outputs: [],
      params: [text('id', 'Name', 'samp_rate'), text('value', 'Value', '32000')],
      summary: ['id', 'value'],
      isVariable: true
    }
  };

  var CATEGORY_ORDER = ['Sources', 'Filters', 'Maths', 'Flow', 'Sinks', 'Custom'];

  function def(type) { return BLOCKS[type] || BLOCKS.custom; }

  function exists(type) { return Object.prototype.hasOwnProperty.call(BLOCKS, type); }

  function categories() {
    var groups = {};
    Object.keys(BLOCKS).forEach(function (key) {
      var cat = BLOCKS[key].category || 'Custom';
      (groups[cat] = groups[cat] || []).push(key);
    });
    return CATEGORY_ORDER
      .filter(function (c) { return groups[c]; })
      .map(function (c) { return { title: c, items: groups[c] }; });
  }

  /* ---------------------------------------------------------- instances */

  function makeBlock(type, x, y, overrides) {
    var d = def(exists(type) ? type : 'custom');
    var block = {
      id: util.uid('b'),
      type: exists(type) ? type : 'custom',
      x: util.round(x || 0, 1),
      y: util.round(y || 0, 1),
      label: d.name,
      params: {},
      expanded: true,
      enabled: true
    };
    // instances only carry values, defaults stay in the catalog
    d.params.forEach(function (p) { block.params[p.key] = p.value; });
    if (overrides) Object.keys(overrides).forEach(function (k) { block[k] = overrides[k]; });
    return block;
  }

  /** Effective value of a parameter, falling back to the catalog default. */
  function paramValue(block, key) {
    if (block.params && Object.prototype.hasOwnProperty.call(block.params, key)) {
      return block.params[key];
    }
    var list = def(block.type).params;
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i].value;
    return undefined;
  }

  function paramDef(type, key) {
    var list = def(type).params;
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }

  /**
   * Ports of an instance. Most blocks inherit the catalog's ports, but a
   * Custom Block grows and shrinks with its Inputs/Outputs parameters and
   * blocks with a `type` parameter retype their ports to match.
   */
  function portsOf(block) {
    var d = def(block.type);
    var inputs = d.inputs.slice();
    var outputs = d.outputs.slice();

    if (d.dynamicPorts) {
      var ins = util.clamp(Math.round(util.num(paramValue(block, 'in_count'), 1)), 0, 8);
      var outs = util.clamp(Math.round(util.num(paramValue(block, 'out_count'), 1)), 0, 8);
      inputs = [];
      outputs = [];
      for (var i = 0; i < ins; i++) inputs.push(inp('any', 'in' + i));
      for (var o = 0; o < outs; o++) outputs.push(out('any', 'out' + o));
    }

    // A block that exposes a `type` parameter retypes all of its ports to
    // match. Blocks with fixed conversions (e.g. Quadrature Demod, complex
    // in / float out) declare no `type` param and are left alone.
    if (paramDef(block.type, 'type')) {
      var chosen = paramValue(block, 'type');
      if (TYPES[chosen]) {
        var retype = function (p) { return { name: p.name, type: chosen }; };
        inputs = inputs.map(retype);
        outputs = outputs.map(retype);
      }
    }

    return { inputs: inputs, outputs: outputs };
  }

  function inputPort(block, name) {
    var list = portsOf(block).inputs;
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return { port: list[i], index: i };
    return null;
  }

  function outputPort(block, name) {
    var list = portsOf(block).outputs;
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return { port: list[i], index: i };
    return null;
  }

  /* ---------------------------------------------------------- wires */

  function makeWire(fromBlock, fromPort, toBlock, toPort, overrides) {
    var wire = {
      id: util.uid('w'),
      from: fromBlock,
      fromPort: fromPort,
      to: toBlock,
      toPort: toPort,
      enabled: true
    };
    if (overrides) Object.keys(overrides).forEach(function (k) { wire[k] = overrides[k]; });
    return wire;
  }

  /** Format a parameter for display on the block face. */
  function formatValue(block, key) {
    var pd = paramDef(block.type, key);
    var value = paramValue(block, key);
    if (value === undefined || value === null || value === '') return '';
    if (pd && pd.kind === 'toggle') return value ? 'yes' : 'no';
    if (pd && pd.kind === 'number') return compactNumber(value) + (pd.unit ? ' ' + pd.unit : '');
    return String(value).split(/\r?\n/)[0];
  }

  /** 2400000 -> 2.4 M, so blocks stay narrow. */
  function compactNumber(v) {
    var n = util.num(v, NaN);
    if (!isFinite(n)) return String(v);
    var abs = Math.abs(n);
    if (abs >= 1e9) return trim(n / 1e9) + ' G';
    if (abs >= 1e6) return trim(n / 1e6) + ' M';
    if (abs >= 1e3) return trim(n / 1e3) + ' k';
    return trim(n);
  }

  function trim(n) {
    return String(Math.round(n * 1000) / 1000);
  }

  App.catalog = {
    TYPES: TYPES,
    BLOCKS: BLOCKS,
    CATEGORY_ORDER: CATEGORY_ORDER,
    DTYPE: DTYPE,
    def: def,
    exists: exists,
    categories: categories,
    portType: portType,
    portColor: portColor,
    typesCompatible: typesCompatible,
    makeBlock: makeBlock,
    makeWire: makeWire,
    paramValue: paramValue,
    paramDef: paramDef,
    portsOf: portsOf,
    inputPort: inputPort,
    outputPort: outputPort,
    formatValue: formatValue,
    compactNumber: compactNumber
  };
})(window.App = window.App || {});
