/* ============================================================
   dialog.js - block configuration, as a paper card that slides in

   Enters from the right with a small overshoot bounce. Organised into
   skeuomorphic paper tabs: General, Parameters, Connections.

   Edits are live (so the block on the canvas updates as you type) but
   land on the undo stack as a single step per field, using the same
   rollback-then-reapply trick as the rest of the app.
   ============================================================ */
(function (App) {
  'use strict';

  var util = App.util;
  var catalog = App.catalog;
  var store = App.store;

  var root = null;
  var titleEl = null;
  var tabsEl = null;
  var bodyEl = null;
  var subtitleEl = null;

  var current = null;   // block id
  var activeTab = 'params';
  var openBefore = {};  // field key -> value at the time editing started

  var TABS = [
    { id: 'params', label: 'Parameters' },
    { id: 'general', label: 'General' },
    { id: 'links', label: 'Connections' }
  ];

  function init() {
    root = util.$('#blockDialog');
    titleEl = util.$('#dialogTitle');
    subtitleEl = util.$('#dialogSubtitle');
    tabsEl = util.$('#dialogTabs');
    bodyEl = util.$('#dialogBody');

    util.$$('#blockDialog [data-dialog-close]').forEach(function (btn) {
      btn.addEventListener('click', close);
    });

    root.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); close(); }
    });

    store.subscribe(function (state, reason) {
      if (!current) return;
      if (reason === 'dialog') return;           // our own live edit
      if (!store.blockById(current)) { close(); return; }
      if (reason === 'settings' || reason === 'undo' || reason === 'redo' ||
          reason === 'set ' || reason === 'expand') refresh();
    });
  }

  /* ---------------------------------------------------------- open / close */

  function open(blockId, tab) {
    var block = store.blockById(blockId);
    if (!block) return;

    current = blockId;
    activeTab = tab || activeTab || 'params';
    openBefore = {};

    if (!store.isSelected(blockId)) store.setSelection([blockId]);

    root.hidden = false;
    root.classList.remove('is-open');
    void root.offsetWidth;      // replay the entrance animation
    root.classList.add('is-open');

    refresh();

    var first = root.querySelector('.field-input');
    if (first && first.focus) {
      setTimeout(function () { first.focus(); first.select && first.select(); }, 240);
    }
  }

  function close() {
    if (!current) return;
    current = null;
    root.classList.remove('is-open');
    root.classList.add('is-closing');
    setTimeout(function () {
      root.classList.remove('is-closing');
      root.hidden = true;
    }, 200);
    var canvas = util.$('#canvas');
    if (canvas) canvas.focus({ preventScroll: true });
  }

  function isOpen() { return !!current; }

  function currentId() { return current; }

  /* ---------------------------------------------------------- build */

  function refresh() {
    if (!current) return;
    var block = store.blockById(current);
    if (!block) { close(); return; }
    var d = catalog.def(block.type);

    titleEl.textContent = block.label;
    subtitleEl.textContent = d.name + '  \u00b7  ' + d.category;

    /* tabs */
    util.clear(tabsEl);
    TABS.forEach(function (tab) {
      var btn = util.h('button', {
        type: 'button',
        class: 'paper-tab' + (tab.id === activeTab ? ' is-active' : ''),
        text: tab.label,
        role: 'tab',
        'aria-selected': tab.id === activeTab ? 'true' : 'false'
      });
      btn.addEventListener('click', function () {
        activeTab = tab.id;
        refresh();
      });
      tabsEl.appendChild(btn);
    });

    /* body */
    var scroll = bodyEl.scrollTop;
    util.clear(bodyEl);
    if (activeTab === 'params') buildParams(block, d);
    else if (activeTab === 'general') buildGeneral(block, d);
    else buildLinks(block, d);
    bodyEl.scrollTop = scroll;
  }

  /* ---------------------------------------------------------- fields */

  function fieldRow(label, control, note) {
    return util.h('label', { class: 'field' }, [
      util.h('span', { class: 'field-label', text: label }),
      control,
      note ? util.h('em', { class: 'field-note', text: note }) : null
    ]);
  }

  /**
   * Commit a value as one undo step: put the pre-edit value back
   * silently, then apply the new one inside a transaction.
   */
  function commitParam(blockId, key, value) {
    if (!Object.prototype.hasOwnProperty.call(openBefore, key)) {
      App.commands.setParam(blockId, key, value, true);
      return;
    }
    var before = openBefore[key];
    delete openBefore[key];
    if (before === value) return;
    App.commands.setParam(blockId, key, before, false);
    App.commands.setParam(blockId, key, value, true);
  }

  function rememberBefore(blockId, key) {
    if (!Object.prototype.hasOwnProperty.call(openBefore, key)) {
      openBefore[key] = catalog.paramValue(store.blockById(blockId), key);
    }
  }

  function buildParams(block, d) {
    if (d.customUI && block.type === 'code_block') {
      buildCodeBlock(block, d);
      return;
    }

    if (!d.params.length) {
      bodyEl.appendChild(util.h('p', { class: 'dialog-empty', text: 'This block has no settings.' }));
      return;
    }

    var form = util.h('div', { class: 'field-set' });

    d.params.forEach(function (p) {
      var value = catalog.paramValue(block, p.key);
      var control;

      if (p.kind === 'choice') {
        control = util.h('select', { class: 'field-input' });
        p.options.forEach(function (opt) {
          control.appendChild(util.h('option', {
            value: opt, text: opt, selected: String(opt) === String(value) ? 'selected' : null
          }));
        });
        control.value = value;
        control.addEventListener('change', function () {
          App.commands.setParam(block.id, p.key, control.value, true);
        });

      } else if (p.kind === 'toggle') {
        control = util.h('input', { type: 'checkbox', class: 'field-input field-check' });
        control.checked = !!value;
        control.addEventListener('change', function () {
          App.commands.setParam(block.id, p.key, control.checked, true);
        });

      } else if (p.kind === 'number') {
        control = util.h('input', { type: 'text', class: 'field-input', value: String(value) });
        control.addEventListener('focus', function () { rememberBefore(block.id, p.key); });
        control.addEventListener('input', function () {
          var n = parseFloat(control.value);
          if (isFinite(n)) App.commands.setParam(block.id, p.key, n, false);
        });
        control.addEventListener('change', function () {
          var n = parseFloat(control.value);
          if (!isFinite(n)) { control.value = String(catalog.paramValue(store.blockById(block.id), p.key)); return; }
          commitParam(block.id, p.key, n);
        });

      } else {
        var multiline = p.key === 'body' || p.key === 'notes';
        control = multiline
          ? util.h('textarea', { class: 'field-input field-area', rows: 3, spellcheck: 'false' })
          : util.h('input', { type: 'text', class: 'field-input', spellcheck: 'false' });
        control.value = value == null ? '' : String(value);
        control.addEventListener('focus', function () { rememberBefore(block.id, p.key); });
        control.addEventListener('input', function () {
          App.commands.setParam(block.id, p.key, control.value, false);
        });
        control.addEventListener('change', function () {
          commitParam(block.id, p.key, control.value);
        });
        control.addEventListener('blur', function () {
          commitParam(block.id, p.key, control.value);
        });
      }

      var unit = p.kind === 'number' && p.unit ? p.unit : '';
      form.appendChild(fieldRow(p.label, control, unit));
    });

    bodyEl.appendChild(form);

    var d2 = catalog.def(block.type);
    bodyEl.appendChild(util.h('div', { class: 'dialog-actions' }, [
      pill('Reset to defaults', function () {
        var defaults = {};
        d2.params.forEach(function (p) { defaults[p.key] = p.value; });
        store.transact('reset params', function () {
          var b = store.blockById(block.id);
          if (b) b.params = defaults;
        });
        App.commands.pruneImpossibleWires(block.id);
        App.commands.status('Settings reset');
        refresh();
      })
    ]));
  }

  /* ---------------------------------------------------------- code block */

  /**
   * The Code Block gets a bespoke panel instead of the generic fields:
   * a language picker, a prompt + Generate (local LLM), a code editor,
   * and Summarise / Run actions with an output area.
   */
  function buildCodeBlock(block, d) {
    var llm = App.llm;
    var id = block.id;

    var wrap = util.h('div', { class: 'code-panel' });

    /* language */
    var langSel = util.h('select', { class: 'field-input' });
    var langDef = catalog.paramDef('code_block', 'language');
    var curLang = catalog.paramValue(block, 'language');
    (langDef ? langDef.options : []).forEach(function (opt) {
      langSel.appendChild(util.h('option', {
        value: opt,
        text: llm ? llm.langName(opt) : opt,
        selected: String(opt) === String(curLang) ? 'selected' : null
      }));
    });
    langSel.value = curLang;
    langSel.addEventListener('change', function () {
      App.commands.setParam(id, 'language', langSel.value, true);
    });
    wrap.appendChild(fieldRow('Language', langSel));

    /* prompt + generate */
    var prompt = util.h('input', {
      type: 'text', class: 'field-input', spellcheck: 'false',
      placeholder: 'e.g. reverse a string and print it'
    });
    prompt.value = catalog.paramValue(block, 'prompt') || '';
    prompt.addEventListener('input', function () {
      App.commands.setParam(id, 'prompt', prompt.value, false);
    });
    prompt.addEventListener('change', function () {
      App.commands.setParam(id, 'prompt', prompt.value, true);
    });

    var genBtn = pill('Generate', function () { doGenerate(); });
    genBtn.classList.add('is-primary');
    prompt.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); doGenerate(); }
    });

    var promptRow = util.h('div', { class: 'code-prompt' }, [prompt, genBtn]);
    wrap.appendChild(fieldRow('Describe the code', promptRow,
      llm ? 'Uses the local model (' + llm.config.model + ')' : ''));

    /* code editor */
    var editor = util.h('textarea', {
      class: 'field-input field-area code-editor', rows: 10, spellcheck: 'false',
      placeholder: '// generated or hand-written code goes here'
    });
    editor.value = catalog.paramValue(block, 'code') || '';
    editor.addEventListener('focus', function () { rememberBefore(id, 'code'); });
    editor.addEventListener('input', function () {
      App.commands.setParam(id, 'code', editor.value, false);
    });
    editor.addEventListener('change', function () { commitParam(id, 'code', editor.value); });
    editor.addEventListener('blur', function () { commitParam(id, 'code', editor.value); });
    wrap.appendChild(fieldRow('Code', editor));

    /* actions */
    var sumBtn = pill('Summarise', function () { doSummarize(); });
    var runBtn = pill('Run', function () { doRun(); });
    runBtn.classList.add('is-primary');
    wrap.appendChild(util.h('div', { class: 'dialog-actions' }, [sumBtn, runBtn]));

    /* summary */
    var summaryText = catalog.paramValue(block, 'summary') || '';
    var summaryEl = util.h('div', {
      class: 'code-summary' + (summaryText ? '' : ' is-empty')
    }, [
      util.h('h4', { text: 'Summary' }),
      util.h('p', { class: 'code-summary-body', text: summaryText || 'No summary yet.' })
    ]);
    wrap.appendChild(summaryEl);

    /* output */
    var outEl = util.h('pre', { class: 'code-output' });
    outEl.textContent = catalog.paramValue(block, 'output') || '';
    wrap.appendChild(util.h('div', { class: 'code-output-wrap' }, [
      util.h('h4', { text: 'Output' }),
      outEl
    ]));

    bodyEl.appendChild(wrap);

    /* ---- helpers bound to the controls above ---- */

    function busy(btn, label, promise) {
      var old = btn.textContent;
      btn.disabled = true;
      btn.classList.add('is-busy');
      btn.textContent = label;
      return promise.then(
        function (v) { return v; },
        function (err) { throw err; }
      ).finally(function () {
        btn.disabled = false;
        btn.classList.remove('is-busy');
        btn.textContent = old;
      });
    }

    function setOutput(text, kind) {
      outEl.textContent = text || '';
      outEl.classList.remove('is-err', 'is-ok');
      if (kind) outEl.classList.add(kind === 'err' ? 'is-err' : 'is-ok');
      App.commands.setParam(id, 'output', text || '', false);
    }

    function needLLM() {
      if (!llm) { App.commands.status('The AI module did not load.', 'err'); return false; }
      return true;
    }

    function doGenerate() {
      if (!needLLM()) return;
      var desc = prompt.value.trim();
      if (!desc) { App.commands.status('Describe what the code should do first.', 'warn'); return; }
      App.commands.status('Generating code with ' + llm.config.model + '\u2026');
      setOutput('Generating\u2026');
      busy(genBtn, 'Working\u2026', llm.generate(desc, langSel.value)).then(function (code) {
        editor.value = code;
        commitParam(id, 'code', code);
        setOutput('Code generated. Review it, then Run.', 'ok');
        App.commands.status('Code generated', 'ok');
      }).catch(function (err) {
        setOutput(err.message, 'err');
        App.commands.status('Generate failed', 'err');
      });
    }

    function doSummarize() {
      if (!needLLM()) return;
      var code = editor.value.trim();
      if (!code) { App.commands.status('There is no code to summarise yet.', 'warn'); return; }
      App.commands.status('Summarising\u2026');
      busy(sumBtn, 'Working\u2026', llm.summarize(code, langSel.value)).then(function (text) {
        App.commands.setParam(id, 'summary', text, true);
        summaryEl.classList.remove('is-empty');
        summaryEl.querySelector('.code-summary-body').textContent = text;
        App.commands.status('Summary ready', 'ok');
      }).catch(function (err) {
        setOutput(err.message, 'err');
        App.commands.status('Summarise failed', 'err');
      });
    }

    function doRun() {
      var code = editor.value.trim();
      if (!code) { App.commands.status('There is no code to run yet.', 'warn'); return; }
      App.commands.status('Running via Piston\u2026');
      setOutput('Running\u2026');
      busy(runBtn, 'Running\u2026', llm.run(editor.value, langSel.value)).then(function (res) {
        var text = res.stdout || '';
        if (res.stderr) text += (text ? '\n' : '') + res.stderr;
        if (!text) text = '(no output)';
        var failed = !!res.stderr || (res.code !== null && res.code !== 0);
        setOutput(text, failed ? 'err' : 'ok');
        App.commands.status(failed ? 'Finished with errors' : 'Ran cleanly',
                            failed ? 'warn' : 'ok');
      }).catch(function (err) {
        setOutput(err.message, 'err');
        App.commands.status('Run failed', 'err');
      });
    }
  }

  function buildGeneral(block, d) {
    var form = util.h('div', { class: 'field-set' });

    var name = util.h('input', { type: 'text', class: 'field-input', spellcheck: 'false' });
    name.value = block.label;
    name.addEventListener('input', function () {
      App.commands.patch(block.id, { label: name.value }, 'rename', false);
      titleEl.textContent = name.value;
    });
    name.addEventListener('change', function () {
      App.commands.patch(block.id, { label: block.label }, 'rename', false);
      App.commands.rename(block.id, name.value);
    });
    form.appendChild(fieldRow('Name', name));

    var enabled = util.h('input', { type: 'checkbox', class: 'field-input field-check' });
    enabled.checked = block.enabled !== false;
    enabled.addEventListener('change', function () {
      App.commands.patch(block.id, { enabled: enabled.checked }, 'toggle block');
    });
    form.appendChild(fieldRow('Enabled', enabled));

    var expanded = util.h('input', { type: 'checkbox', class: 'field-input field-check' });
    expanded.checked = !!block.expanded;
    expanded.addEventListener('change', function () {
      App.commands.patch(block.id, { expanded: expanded.checked }, 'expand');
    });
    form.appendChild(fieldRow('Show settings on block', expanded));

    var g = App.blocks.ensureGeometry(block);
    var px = util.h('input', { type: 'number', class: 'field-input field-num', value: Math.round(block.x) });
    var py = util.h('input', { type: 'number', class: 'field-input field-num', value: Math.round(block.y) });
    px.addEventListener('change', function () {
      App.commands.patch(block.id, { x: util.num(px.value, block.x) }, 'move');
    });
    py.addEventListener('change', function () {
      App.commands.patch(block.id, { y: util.num(py.value, block.y) }, 'move');
    });
    form.appendChild(fieldRow('Position', util.h('span', { class: 'field-pair' }, [px, py])));

    bodyEl.appendChild(form);

    bodyEl.appendChild(util.h('div', { class: 'dialog-note' }, [
      util.h('strong', { text: d.name }),
      util.h('span', {
        text: ' is ' + Math.round(g.w) + '\u00d7' + Math.round(g.h) +
              ' on the page. Blocks size themselves to fit their settings.'
      })
    ]));

    bodyEl.appendChild(util.h('div', { class: 'dialog-actions' }, [
      pill('Duplicate', function () {
        store.setSelection([block.id]);
        App.commands.duplicateSelection();
        close();
      }),
      pill('Delete block', function () {
        var id = block.id;
        close();
        App.commands.deleteIds([id]);
      }, true)
    ]));
  }

  function buildLinks(block, d) {
    var ports = catalog.portsOf(block);
    var wires = store.wiresFor(block.id);

    var section = function (title, list, side) {
      var wrap = util.h('div', { class: 'link-group' }, [util.h('h4', { text: title })]);
      if (!list.length) {
        wrap.appendChild(util.h('p', { class: 'dialog-empty', text: 'None' }));
        return wrap;
      }
      list.forEach(function (p) {
        var wire = side === 'in'
          ? store.wireIntoPort(block.id, p.name)
          : wires.filter(function (w) { return w.from === block.id && w.fromPort === p.name; })[0];

        var other = wire ? store.blockById(side === 'in' ? wire.from : wire.to) : null;
        var info = wire ? App.wires.geometryOf(wire.id) : null;
        var bad = info && !info.valid;

        var row = util.h('div', { class: 'link-row' + (bad ? ' is-bad' : '') }, [
          util.h('i', {
            class: 'pdot',
            style: { background: catalog.portType(p.type).color },
            title: p.type
          }),
          util.h('span', { class: 'link-port', text: p.name }),
          util.h('em', { class: 'link-type', text: p.type }),
          util.h('span', {
            class: 'link-target',
            text: other ? (side === 'in' ? '\u2190 ' : '\u2192 ') + other.label : 'not connected'
          })
        ]);

        if (wire) {
          var cut = util.h('button', { type: 'button', class: 'link-cut', text: '\u00d7', title: 'Remove this connection' });
          cut.addEventListener('click', function () {
            App.commands.deleteIds([wire.id]);
            refresh();
          });
          row.appendChild(cut);
        }
        wrap.appendChild(row);
      });
      return wrap;
    };

    bodyEl.appendChild(section('Inputs', ports.inputs, 'in'));
    bodyEl.appendChild(section('Outputs', ports.outputs, 'out'));

    if (catalog.def(block.type).dynamicPorts) {
      bodyEl.appendChild(util.h('p', {
        class: 'dialog-note',
        text: 'Change the Inputs and Outputs counts on the Parameters tab to add or remove ports.'
      }));
    }
  }

  function pill(label, onClick, danger) {
    var b = util.h('button', {
      type: 'button',
      class: 'pill' + (danger ? ' is-danger' : ''),
      text: label
    });
    b.addEventListener('click', onClick);
    return b;
  }

  App.dialog = {
    init: init,
    open: open,
    close: close,
    refresh: refresh,
    isOpen: isOpen,
    currentId: currentId
  };
})(window.App = window.App || {});
