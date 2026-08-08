/* ============================================================
   paper.js - the notebook surface everything is drawn on

   Builds the <defs> the canvas needs: ruled-line and grid patterns
   that scroll and scale with the viewport, a paper-grain filter, and
   the soft pencil shadow used on hover.

   Theme colours live in one place here so light and dark mode stay in
   step with the CSS custom properties.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var svg = util.svg;

  /* ---------------------------------------------------------- theme */

  var THEME = {
    light: {
      paper: '#FAF8F2',
      rule: '#E6E5E5',
      ruleStrong: '#DCDAD4',
      margin: '#E4A9A9',
      grid: '#EDEBE4',
      ink: '#343434',
      inkSoft: '#6B6864',
      teal: '#4A7C5E',
      orange: '#DFAE62',
      invalid: '#C0574B',
      blockFill: '#FFFDF7',
      noteFill: '#FCF3D8',
      shadow: 'rgba(52, 52, 52, .22)',
      grain: 0.055
    },
    dark: {
      paper: '#2C2C2C',
      rule: '#3A3A38',
      ruleStrong: '#454542',
      margin: '#7A4E4E',
      grid: '#353533',
      ink: '#EDEAE3',
      inkSoft: '#A9A49B',
      teal: '#7FBF9A',
      orange: '#F0C88A',
      invalid: '#E8837A',
      blockFill: '#333331',
      noteFill: '#3E3A2E',
      shadow: 'rgba(0, 0, 0, .5)',
      grain: 0.075
    }
  };

  function theme() {
    return App.store.get().settings.dark ? THEME.dark : THEME.light;
  }

  /* ---------------------------------------------------------- geometry */

  var RULE_SPACING = 30;   // notebook line spacing in world units
  var MARGIN_X = -46;      // where the pink margin rules sit

  /**
   * Ruled notebook lines. Lives in a pattern so it tiles infinitely;
   * the caller applies a patternTransform to make it follow the view.
   */
  function ruledPattern(t) {
    return svg('pattern', {
      id: 'paperRules',
      width: 240,
      height: RULE_SPACING,
      patternUnits: 'userSpaceOnUse'
    }, [
      svg('path', {
        d: 'M0,' + (RULE_SPACING - 0.5) + 'H240',
        stroke: t.rule,
        'stroke-width': 1,
        fill: 'none'
      })
    ]);
  }

  /** Optional square grid overlay, denser than the rules. */
  function gridPattern(t, step) {
    var s = step || 20;
    return svg('pattern', {
      id: 'paperGrid',
      width: s,
      height: s,
      patternUnits: 'userSpaceOnUse'
    }, [
      svg('path', {
        d: 'M' + s + ',0V' + s + 'M0,' + s + 'H' + s,
        stroke: t.grid,
        'stroke-width': 1,
        fill: 'none'
      })
    ]);
  }

  /**
   * Paper grain. feTurbulence at a high frequency reads as fibre when
   * desaturated and knocked back to a few percent opacity.
   */
  function grainFilter(t) {
    return svg('filter', {
      id: 'paperGrain',
      x: '0%', y: '0%', width: '100%', height: '100%',
      filterUnits: 'objectBoundingBox'
    }, [
      svg('feTurbulence', {
        type: 'fractalNoise',
        baseFrequency: '0.9',
        numOctaves: '4',
        seed: '11',
        stitchTiles: 'stitch',
        result: 'noise'
      }),
      svg('feColorMatrix', { in: 'noise', type: 'saturate', values: '0', result: 'mono' }),
      svg('feComponentTransfer', { in: 'mono', result: 'faded' }, [
        svg('feFuncA', { type: 'linear', slope: String(t.grain), intercept: '0' })
      ])
    ]);
  }

  /** Soft pencil shadow used when a block is hovered or dragged. */
  function shadowFilter(t) {
    return svg('filter', {
      id: 'pencilShadow',
      x: '-30%', y: '-30%', width: '160%', height: '160%'
    }, [
      svg('feDropShadow', {
        dx: '1.5', dy: '2.5', stdDeviation: '2.2',
        'flood-color': t.shadow, 'flood-opacity': '1'
      })
    ]);
  }

  /** Slightly stronger lift for the block being dragged. */
  function liftFilter(t) {
    return svg('filter', {
      id: 'pencilLift',
      x: '-40%', y: '-40%', width: '180%', height: '180%'
    }, [
      svg('feDropShadow', {
        dx: '3', dy: '5', stdDeviation: '4',
        'flood-color': t.shadow, 'flood-opacity': '1'
      })
    ]);
  }

  /**
   * Populate a <defs> with everything the paper needs.
   * `view` is used to keep the rules glued to the canvas while panning.
   */
  function buildDefs(defs, view, settings) {
    var t = theme();
    util.clear(defs);

    var rules = ruledPattern(t);
    var grid = gridPattern(t, settings.grid > 6 ? settings.grid * 2 : 20);
    var transform = 'translate(' + util.round(view.tx, 2) + ',' + util.round(view.ty, 2) +
                    ') scale(' + util.round(view.k, 4) + ')';
    rules.setAttribute('patternTransform', transform);
    grid.setAttribute('patternTransform', transform);

    defs.appendChild(rules);
    defs.appendChild(grid);
    defs.appendChild(grainFilter(t));
    defs.appendChild(shadowFilter(t));
    defs.appendChild(liftFilter(t));
    return t;
  }

  /**
   * The pink margin rules that make the surface read as a notebook page.
   * Drawn in world space so they travel with the diagram.
   */
  function marginRules(topWorld, bottomWorld) {
    var t = theme();
    var rng = App.rng.make('margin-rules');
    var g = svg('g', { 'pointer-events': 'none' });

    [MARGIN_X, MARGIN_X + 5].forEach(function (x, i) {
      var d = App.sketch.thinLine(x, topWorld, x, bottomWorld, {
        rng: rng, roughness: 0.7, bowing: 0.5
      });
      g.appendChild(svg('path', {
        d: d,
        stroke: t.margin,
        'stroke-width': i === 0 ? 1.6 : 1,
        'stroke-linecap': 'round',
        fill: 'none',
        opacity: i === 0 ? '.75' : '.5'
      }));
    });
    return g;
  }

  App.paper = {
    THEME: THEME,
    theme: theme,
    RULE_SPACING: RULE_SPACING,
    MARGIN_X: MARGIN_X,
    buildDefs: buildDefs,
    marginRules: marginRules,
    ruledPattern: ruledPattern,
    gridPattern: gridPattern
  };
})(window.App = window.App || {});
