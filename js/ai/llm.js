/* ============================================================
   llm.js - AI helpers for the Code Block

   Three jobs, all reachable from the block's config card:
     - generate(description, language)  -> code   (local LLM via Ollama)
     - summarize(code, language)        -> prose  (local LLM via Ollama)
     - run(code, language, stdin)       -> output (Piston, online sandbox)

   Networking goes through the Electron main process when available
   (window.sketchBridge, set up in preload.js) which sidesteps browser
   CORS entirely. When the app runs in a plain browser it falls back to
   window.fetch, so the same code works in both places.

   Nothing here is GNU-Radio specific; it is a small, reusable client.
   ============================================================ */
(function (App) {
  'use strict';

  /* ---------------------------------------------------------- config */

  var config = {
    // Local, offline LLM served by Ollama (https://ollama.com).
    //   ollama pull qwen2.5-coder:7b   then   ollama serve
    // Must name a model you actually have - `ollama list` shows them.
    // Ollama answers 404 for a model it cannot find.
    ollamaUrl: 'http://localhost:11434',
    model: 'qwen2.5-coder:7b',
    // Public, sandboxed code runner (no key needed).
    pistonUrl: 'https://emkc.org/api/v2/piston'
  };

  // id must match the catalog `language` choice options.
  var LANGS = [
    { id: 'python',     name: 'Python',     piston: 'python' },
    { id: 'javascript', name: 'JavaScript', piston: 'javascript' },
    { id: 'typescript', name: 'TypeScript', piston: 'typescript' },
    { id: 'c',          name: 'C',          piston: 'c' },
    { id: 'cpp',        name: 'C++',        piston: 'c++' },
    { id: 'java',       name: 'Java',       piston: 'java' },
    { id: 'go',         name: 'Go',         piston: 'go' },
    { id: 'rust',       name: 'Rust',       piston: 'rust' },
    { id: 'ruby',       name: 'Ruby',       piston: 'ruby' },
    { id: 'php',        name: 'PHP',        piston: 'php' },
    { id: 'bash',       name: 'Bash',       piston: 'bash' }
  ];

  function lang(id) {
    for (var i = 0; i < LANGS.length; i++) if (LANGS[i].id === id) return LANGS[i];
    return { id: id, name: id, piston: id };
  }
  function langName(id) { return lang(id).name; }
  function pistonLang(id) { return lang(id).piston; }

  /* ---------------------------------------------------------- transport */

  function friendlyNetError(url, err) {
    if (/11434/.test(url)) {
      return 'Could not reach Ollama at ' + config.ollamaUrl +
             '. Start it with "ollama serve" and make sure the model is pulled ' +
             '("ollama pull ' + config.model + '").';
    }
    if (/piston/.test(url)) {
      return 'Could not reach the Piston code runner. This step needs an internet connection.';
    }
    return (err && err.message) ? err.message : 'Network request failed.';
  }

  function parseJSON(body) {
    if (body == null) return null;
    if (typeof body !== 'string') return body;
    try { return JSON.parse(body); }
    catch (e) { throw new Error('Unexpected (non-JSON) response from the server.'); }
  }

  /** Dig the server's own error text out of a failed response body. */
  function errorText(body) {
    var data;
    try { data = (typeof body === 'string') ? JSON.parse(body) : body; }
    catch (e) { return String(body || '').trim().slice(0, 300); }
    if (!data) return '';
    if (typeof data.error === 'string') return data.error;
    if (data.error && data.error.message) return data.error.message;
    if (data.message) return data.message;
    return '';
  }

  /**
   * Turn a non-2xx response into a message worth reading. Without this a
   * missing model shows up as a bare "404 Not Found", which says nothing.
   */
  function httpError(url, status, statusText, body) {
    var detail = errorText(body);
    if (/11434/.test(url) && status === 404) {
      return new Error((detail || 'Model "' + config.model + '" not found') +
                       '. Pull it with "ollama pull ' + config.model +
                       '", or point config.model in js/ai/llm.js at a model ' +
                       'you already have ("ollama list").');
    }
    return new Error('Server responded ' + status +
                     (statusText ? ' ' + statusText : '') +
                     (detail ? ' \u2014 ' + detail : ''));
  }

  /** POST JSON and return the parsed response, via the bridge or fetch. */
  function requestJSON(url, payload) {
    var options = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    };

    if (App._bridge && typeof App._bridge.request === 'function') {
      return App._bridge.request(url, options).then(function (res) {
        if (!res || !res.ok) {
          throw httpError(url, res ? res.status : '?', res && res.statusText, res && res.body);
        }
        return parseJSON(res.body);
      }, function (err) {
        throw new Error(friendlyNetError(url, err));
      });
    }

    return fetch(url, options).then(function (res) {
      return res.text().then(function (body) {
        if (!res.ok) throw httpError(url, res.status, res.statusText, body);
        return parseJSON(body);
      });
    }, function (err) {
      throw new Error(friendlyNetError(url, err));
    });
  }

  /* ---------------------------------------------------------- ollama */

  function ollamaChat(prompt) {
    // Ollama's OpenAI-compatible endpoint keeps the payload familiar.
    return requestJSON(config.ollamaUrl + '/v1/chat/completions', {
      model: config.model,
      messages: [{ role: 'user', content: prompt }],
      stream: false,
      temperature: 0.2
    }).then(function (data) {
      var choice = data && data.choices && data.choices[0];
      if (!choice || !choice.message) {
        throw new Error('Ollama returned an unexpected response. Is the model "' +
                        config.model + '" pulled?');
      }
      return choice.message.content || '';
    });
  }

  /** Strip a leading ```lang fence and trailing ``` the model may add. */
  function stripFences(text) {
    var t = String(text).trim();
    var fenced = t.match(/^```[a-zA-Z0-9+#.\-]*\s*\n([\s\S]*?)\n?```$/);
    if (fenced) return fenced[1].trim();
    return t.replace(/^```[a-zA-Z0-9+#.\-]*\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
  }

  function generate(description, language) {
    var desc = String(description || '').trim();
    if (!desc) return Promise.reject(new Error('Describe what the code should do first.'));
    var prompt =
      'You are a coding assistant. Write ' + langName(language) + ' code for the request below. ' +
      'Reply with ONLY the code - no explanation, no comments about the task, no markdown fences.\n\n' +
      'Request: ' + desc;
    return ollamaChat(prompt).then(stripFences);
  }

  function summarize(code, language) {
    var src = String(code || '').trim();
    if (!src) return Promise.reject(new Error('There is no code to summarise yet.'));
    var prompt =
      'Summarise what the following ' + langName(language) + ' code does in 2-3 plain-English ' +
      'sentences. Do not repeat the code.\n\n```\n' + src + '\n```';
    return ollamaChat(prompt).then(function (t) { return String(t).trim(); });
  }

  /* ---------------------------------------------------------- piston */

  function run(code, language, stdin) {
    var src = String(code || '');
    if (!src.trim()) return Promise.reject(new Error('There is no code to run yet.'));
    return requestJSON(config.pistonUrl + '/execute', {
      language: pistonLang(language),
      version: '*',
      files: [{ content: src }],
      stdin: stdin || ''
    }).then(function (data) {
      if (data && data.message && !data.run) {
        // Piston sends { message } for bad language/version etc.
        throw new Error(data.message);
      }
      var r = (data && data.run) || {};
      var compile = data && data.compile;
      var errText = '';
      if (compile && compile.stderr) errText += compile.stderr;
      if (r.stderr) errText += r.stderr;
      return {
        stdout: r.stdout || '',
        stderr: errText,
        code: (typeof r.code === 'number') ? r.code : null
      };
    });
  }

  /* ---------------------------------------------------------- init */

  function init() {
    // Adopt the Electron bridge if the preload script exposed it.
    if (typeof window !== 'undefined' && window.sketchBridge) {
      App._bridge = window.sketchBridge;
    }
  }

  App.llm = {
    init: init,
    config: config,
    LANGS: LANGS,
    langName: langName,
    generate: generate,
    summarize: summarize,
    run: run
  };
})(window.App = window.App || {});
