/* Smaran front end. No framework, no build step. All user/AI text is inserted with textContent only. */
(function () {
  'use strict';

  var I18N = window.SmaranI18n;
  var EM = window.SmaranEmergency;

  var CATS = ['medicines', 'food', 'rest', 'warning', 'followup'];
  var STEPS = ['welcome', 'recall', 'checklist', 'questions', 'review'];
  var SPEECH_TAGS = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
  var LANG_LABELS = [['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'English']];
  var CODE_KEYS = {
    live_ai_unavailable: 'errNoAi',
    ai_failed: 'errAiFailed',
    invalid_ai_response: 'errAiInvalid',
    rate_limited: 'errRate',
    too_large: 'errTooLarge',
    empty: 'errEmpty'
  };
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  var state = {
    lang: 'en',
    step: 'welcome',
    transcript: '',
    items: [],
    itemsLang: null,
    mode: null, // 'live' | 'mock'
    dropped: 0,
    urgent: [],
    listening: false,
    busy: false,
    error: null, // { message }
    voiceError: null, // i18n key
    health: null,
    samples: [],
    editingId: null,
    reading: false,
    ttsNote: null
  };
  var rec = null;
  var silenceTimer = null;
  var toastTimer = null;
  var nextId = 1;
  var refs = {};

  /* ---------- helpers ---------- */
  function t(key, vars) {
    var table = I18N[state.lang] || I18N.en;
    var s = table[key] != null ? table[key] : I18N.en[key];
    if (typeof s === 'string' && vars) {
      s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
    }
    return s;
  }

  function appendKids(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { appendKids(el, k); }); return; }
    el.appendChild(typeof kid === 'object' ? kid : document.createTextNode(String(kid)));
  }

  function h(tag, props) {
    var el = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) appendKids(el, arguments[i]);
    return el;
  }

  function svgIcon(pathD) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(ns, 'path');
    p.setAttribute('d', pathD);
    p.setAttribute('fill', 'currentColor');
    svg.appendChild(p);
    return svg;
  }
  var MIC_PATH = 'M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z';
  var STOP_PATH = 'M6 6h12v12H6z';

  function $(id) { return document.getElementById(id); }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
  }

  function categoryLabel(c) { return t('categories')[c]; }
  function statusLabel(s) { return s === 'unclear' ? t('statusUnclear') : t('statusRemembered'); }

  function questionFor(it) {
    if (it.clinic_question && !it.edited) return it.clinic_question;
    return t('fallbackQuestion', { text: it.text });
  }

  /* ---------- text builders ---------- */
  function buildShareText() {
    var lines = [t('shareTitle'), ''];
    CATS.forEach(function (c) {
      var list = state.items.filter(function (i) { return i.category === c; });
      if (!list.length) return;
      lines.push(categoryLabel(c));
      list.forEach(function (i) {
        var line = '- [' + statusLabel(i.status) + '] ' + i.text;
        if (i.status === 'unclear' && i.missing_detail) line += ' (' + t('missing') + ' ' + i.missing_detail + ')';
        lines.push(line);
      });
      lines.push('');
    });
    var qs = state.items.filter(function (i) { return i.status === 'unclear'; });
    if (qs.length) {
      lines.push(t('shareQuestions'));
      qs.forEach(function (i, n) { lines.push((n + 1) + '. ' + questionFor(i)); });
      lines.push('');
    }
    lines.push(t('shareFooter'));
    return lines.join('\n');
  }

  function buildSpokenText() {
    var parts = [];
    CATS.forEach(function (c) {
      var list = state.items.filter(function (i) { return i.category === c; });
      if (!list.length) return;
      parts.push(categoryLabel(c) + '.');
      list.forEach(function (i) {
        var s = statusLabel(i.status) + ': ' + i.text;
        if (i.status === 'unclear' && i.missing_detail) s += ' ' + t('missing') + ' ' + i.missing_detail;
        parts.push(s);
      });
    });
    return parts.join(' ');
  }

  /* ---------- clipboard / share ---------- */
  function copyText(text) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.className = 'sr-copy';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      toast(ok ? t('copied') : t('shareFailed'));
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(t('copied')); }, fallback);
    } else {
      fallback();
    }
  }

  function shareText(title, text) {
    if (navigator.share) {
      navigator.share({ title: title, text: text }).catch(function (e) {
        if (!e || e.name !== 'AbortError') copyText(text);
      });
    } else {
      copyText(text);
    }
  }

  /* ---------- speech: input ---------- */
  function setVoiceError(key) { state.voiceError = key; }

  function clearSilenceTimer() { if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; } }

  function startListening() {
    stopTTS();
    state.voiceError = null;
    if (!SR) { setVoiceError('errNoSupport'); render(); return; }
    if (state.listening) return;
    var base = state.transcript ? state.transcript.replace(/\s+$/, '') + ' ' : '';
    var finals = '';
    try {
      rec = new SR();
      rec.lang = SPEECH_TAGS[state.lang] || 'en-IN';
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;
    } catch (e) { setVoiceError('errGeneric'); render(); return; }

    rec.onresult = function (e) {
      var interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i];
        if (r.isFinal) finals += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      state.transcript = (base + finals + interim).replace(/\s+/g, ' ').trimStart();
      var ta = $('transcript');
      if (ta) ta.value = state.transcript;
      updateUrgent();
      syncOrganiseButton();
      clearSilenceTimer();
      silenceTimer = setTimeout(function () { stopListening(); }, 3500); // stop after ~3.5s of silence
    };
    rec.onerror = function (e) {
      var map = {
        'not-allowed': 'errMic', 'service-not-allowed': 'errMic', 'no-speech': 'errNoSpeech',
        'audio-capture': 'errAudio', 'network': 'errNetwork', 'language-not-supported': 'errLang'
      };
      if (e.error === 'aborted') return;
      setVoiceError(map[e.error] || 'errGeneric');
    };
    rec.onend = function () {
      clearSilenceTimer();
      state.listening = false;
      rec = null;
      render();
    };
    try {
      rec.start();
      state.listening = true;
      render();
    } catch (e) {
      state.listening = false;
      setVoiceError('errGeneric');
      render();
    }
  }

  function stopListening() {
    clearSilenceTimer();
    if (rec) { try { rec.stop(); } catch (e) { /* ignore */ } }
  }

  /* ---------- speech: output ---------- */
  function stopTTS() {
    if ('speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
    state.reading = false;
  }

  function readAloud() {
    state.ttsNote = null;
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      state.ttsNote = 'noTts'; render(); return;
    }
    var voices = window.speechSynthesis.getVoices() || [];
    var prefix = state.lang;
    var voice = null;
    for (var i = 0; i < voices.length; i++) {
      var l = String(voices[i].lang || '').toLowerCase().replace('_', '-').split('-')[0];
      if (l === prefix) { voice = voices[i]; break; }
    }
    if (!voice) { state.ttsNote = 'noVoice'; render(); return; }
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(buildSpokenText());
    u.voice = voice;
    u.lang = voice.lang;
    u.onend = u.onerror = function () { state.reading = false; render(); };
    state.reading = true;
    window.speechSynthesis.speak(u);
    render();
  }

  /* ---------- urgent banner ---------- */
  function updateUrgent() {
    state.urgent = EM.detect(state.transcript);
    renderUrgent();
  }

  function renderUrgent() {
    var box = $('urgent');
    box.textContent = '';
    if (!state.urgent.length) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(h('strong', { text: t('emergencyTitle') }));
    box.appendChild(h('p', { text: EM.MESSAGES[state.lang] || EM.MESSAGES.en }));
    box.appendChild(h('div', { class: 'alert-actions' }, h('a', { class: 'btn btn-danger', href: 'tel:112', text: t('emergencyHow') })));
  }

  /* ---------- extraction ---------- */
  function organise() {
    var text = state.transcript.trim();
    if (!text) { state.error = { message: t('errEmpty') }; render(); return; }
    stopListening();
    stopTTS();
    state.busy = true;
    state.error = null;
    render();
    fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: text, language: state.lang })
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, data: data }; });
      })
      .then(function (r) {
        if (!r.ok) {
          var key = CODE_KEYS[r.data && r.data.error];
          state.error = { message: key ? t(key) : (r.data && r.data.message) || t('errServer') };
        } else {
          state.items = (r.data.items || []).map(function (it) {
            return Object.assign({ id: nextId++, edited: false }, it);
          });
          state.mode = r.data.mode;
          state.dropped = r.data.droppedCount || 0;
          state.itemsLang = state.lang;
          state.editingId = null;
          state.step = 'checklist';
        }
      })
      .catch(function () { state.error = { message: t('errOffline') }; })
      .then(function () { state.busy = false; render(); focusMain(); });
  }

  /* ---------- navigation / state ---------- */
  function focusMain() {
    window.scrollTo(0, 0);
    var app = $('app');
    if (app) app.focus({ preventScroll: true });
  }

  function go(step) {
    if (step !== 'recall') stopListening();
    if (step !== 'review') stopTTS();
    state.step = step;
    state.error = null;
    state.editingId = null;
    render();
    focusMain();
  }

  function setLang(l) {
    state.lang = l;
    try { localStorage.setItem('smaran.lang', l); } catch (e) { /* storage unavailable */ }
    stopListening();
    stopTTS();
    state.voiceError = null;
    state.ttsNote = null;
    updateUrgent();
    render();
    loadSamples();
  }

  function loadSamples() {
    var lang = state.lang;
    fetch('/api/samples?lang=' + encodeURIComponent(lang))
      .then(function (r) { return r.json(); })
      .then(function (d) { if (lang === state.lang) { state.samples = d.samples || []; render(); } })
      .catch(function () { /* samples are optional */ });
  }

  function deleteAll() {
    stopListening();
    stopTTS();
    state.transcript = '';
    state.items = [];
    state.itemsLang = null;
    state.mode = null;
    state.dropped = 0;
    state.urgent = [];
    state.error = null;
    state.voiceError = null;
    state.editingId = null;
    state.ttsNote = null;
    state.step = 'welcome';
    try { localStorage.removeItem('smaran.lang'); } catch (e) { /* ignore */ }
    render();
    focusMain();
    toast(t('deleted'));
  }

  /* ---------- rendering ---------- */
  function renderHeader() {
    var sw = $('lang-switch');
    sw.textContent = '';
    sw.setAttribute('aria-label', t('langLabel'));
    LANG_LABELS.forEach(function (pair) {
      sw.appendChild(h('button', {
        type: 'button',
        lang: pair[0],
        'aria-pressed': String(state.lang === pair[0]),
        text: pair[1],
        onclick: function () { if (state.lang !== pair[0]) setLang(pair[0]); }
      }));
    });
    var pill = $('mode-pill');
    if (state.health) {
      pill.hidden = false;
      pill.className = 'pill ' + (state.health.liveAi ? 'live' : 'demo');
      pill.textContent = state.health.liveAi ? t('modeLive') : t('modeDemo');
    }
  }

  function renderFooter() {
    $('footer-note').textContent = t('notVerified');
    $('delete-all').textContent = t('deleteAll');
  }

  function stepper() {
    var idx = STEPS.indexOf(state.step);
    var dots = h('div', { class: 'stepper-dots', 'aria-hidden': 'true' });
    STEPS.forEach(function (s, i) { dots.appendChild(h('span', { class: i <= idx ? 'done' : '' })); });
    return h('div', { class: 'stepper' },
      h('span', { text: t('step', { n: idx + 1, total: STEPS.length }) + ' · ' + t('stepNames')[idx] }),
      dots);
  }

  function micButton(onclick) {
    var on = state.listening;
    return h('button', {
      type: 'button',
      class: 'mic' + (on ? ' listening' : ''),
      disabled: !SR,
      'aria-label': on ? t('stop') : t('tapToSpeak'),
      'aria-pressed': String(on),
      onclick: onclick
    }, svgIcon(on ? STOP_PATH : MIC_PATH), h('span', { text: on ? t('stop') : t('tapToSpeak') }));
  }

  function aiNote() {
    if (!state.health) return null;
    return state.health.liveAi
      ? h('p', { class: 'notice', text: t('aiNoteLive') })
      : h('p', { class: 'notice demo', text: t('aiNoteDemo') });
  }

  function screenWelcome() {
    return h('section', { class: 'stack' },
      h('p', { class: 'tagline', text: t('tagline') }),
      h('h1', { text: t('welcomeTitle') }),
      h('p', { class: 'lead', text: t('welcomeBody') }),
      micButton(function () { go('recall'); startListening(); }),
      !SR ? h('p', { class: 'notice error', role: 'alert', text: t('errNoSupport') }) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn grow', text: t('typeInstead'), onclick: function () { go('recall'); var ta = $('transcript'); if (ta) ta.focus(); } }),
        h('button', { type: 'button', class: 'btn grow', text: t('trySample'), onclick: function () { go('recall'); } })
      ),
      h('p', { class: 'notice', text: t('notVerified') }),
      h('p', { class: 'notice', text: t('speechNote') }),
      aiNote(),
      h('p', { class: 'muted small', text: t('memoryNote') })
    );
  }

  function syncOrganiseButton() {
    if (refs.organise) refs.organise.disabled = state.busy || !state.transcript.trim();
  }

  function screenRecall() {
    var ta = h('textarea', {
      id: 'transcript',
      rows: '6',
      placeholder: t('transcriptPlaceholder'),
      'aria-label': t('transcriptLabel'),
      maxlength: '4000',
      oninput: function (e) {
        state.transcript = e.target.value;
        updateUrgent();
        syncOrganiseButton();
      }
    });
    ta.value = state.transcript;

    var organiseBtn = h('button', {
      type: 'button',
      class: 'btn btn-primary btn-block',
      onclick: organise
    }, state.busy ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : null, h('span', { text: state.busy ? t('working') : t('organise') }));
    refs.organise = organiseBtn;
    organiseBtn.disabled = state.busy || !state.transcript.trim();

    var errBox = state.error
      ? h('div', { class: 'notice error', role: 'alert' },
          h('p', { text: state.error.message }),
          h('button', { type: 'button', class: 'btn btn-small', text: t('retryNow'), onclick: organise }))
      : null;

    return h('section', { class: 'stack' },
      h('h2', { text: t('recallTitle') }),
      h('p', { class: 'lead', text: t('recallHint') }),
      h('div', { class: 'center' },
        micButton(function () { if (state.listening) stopListening(); else startListening(); }),
        h('p', { class: 'muted', role: 'status', 'aria-live': 'polite', text: state.listening ? t('listening') : '' })
      ),
      !SR ? h('p', { class: 'notice error', text: t('errNoSupport') }) : null,
      state.voiceError ? h('p', { class: 'notice error', role: 'alert', text: t(state.voiceError) }) : null,
      h('p', { class: 'muted small', text: t('hinglishHint') }),
      h('div', null, h('label', { class: 'field', for: 'transcript', text: t('transcriptLabel') }), ta),
      errBox,
      organiseBtn,
      h('div', { class: 'row' },
        h('button', {
          type: 'button', class: 'btn btn-small', text: t('retry'),
          onclick: function () { stopListening(); state.transcript = ''; state.error = null; state.voiceError = null; updateUrgent(); render(); }
        })
      ),
      state.samples.length
        ? h('div', { class: 'card' },
            h('h3', { text: t('samplesTitle') }),
            h('div', { class: 'chips' }, state.samples.map(function (s) {
              return h('button', {
                type: 'button', class: 'chip', text: s.title,
                onclick: function () {
                  stopListening();
                  state.transcript = s.transcript; state.error = null; state.voiceError = null;
                  updateUrgent(); render();
                }
              });
            })))
        : null,
      h('div', { class: 'nav' }, h('button', { type: 'button', class: 'btn', text: t('back'), onclick: function () { go('welcome'); } }))
    );
  }

  function itemCard(it) {
    var unclear = it.status === 'unclear';
    var editing = state.editingId === it.id;
    var card = h('div', { class: 'item' + (unclear ? ' unclear' : ''), 'data-status': it.status });
    card.appendChild(h('div', { class: 'item-head' },
      h('span', { class: 'badge', text: (unclear ? '? ' : '✓ ') + statusLabel(it.status) }),
      it.edited ? h('span', { class: 'tag-edited', text: t('edited') }) : null));

    if (editing) {
      var ta = h('textarea', { rows: '3', 'aria-label': t('edit') });
      ta.value = it.text;
      card.appendChild(ta);
      card.appendChild(h('div', { class: 'item-actions' },
        h('button', {
          type: 'button', class: 'btn btn-small btn-primary', text: t('save'),
          onclick: function () {
            var v = ta.value.trim();
            if (v && v !== it.text) { it.text = v; it.edited = true; }
            state.editingId = null; render();
          }
        }),
        h('button', { type: 'button', class: 'btn btn-small', text: t('cancel'), onclick: function () { state.editingId = null; render(); } })
      ));
      return card;
    }

    card.appendChild(h('p', { class: 'item-text', text: it.text }));
    if (unclear && it.missing_detail) card.appendChild(h('p', { class: 'item-missing', text: t('missing') + ' ' + it.missing_detail }));
    if (it.evidence) card.appendChild(h('p', { class: 'item-evidence', text: t('youSaid') + ' “' + it.evidence + '”' }));
    card.appendChild(h('div', { class: 'item-actions' },
      h('button', { type: 'button', class: 'btn btn-small', text: t('edit'), onclick: function () { state.editingId = it.id; render(); } }),
      h('button', {
        type: 'button', class: 'btn btn-small', text: unclear ? t('markRemembered') : t('markUnclear'),
        onclick: function () { it.status = unclear ? 'remembered' : 'unclear'; render(); }
      })
    ));
    return card;
  }

  function groupedItems(builder) {
    var out = [];
    CATS.forEach(function (c) {
      var list = state.items.filter(function (i) { return i.category === c; });
      if (!list.length) return;
      out.push(h('div', { class: 'cat' }, h('h3', { text: categoryLabel(c) }), list.map(builder)));
    });
    return out;
  }

  function screenChecklist() {
    var langNote = state.items.length && state.itemsLang && state.itemsLang !== state.lang
      ? h('p', { class: 'notice', text: t('listLangNote') }) : null;
    return h('section', { class: 'stack' },
      h('h2', { text: t('checklistTitle') }),
      h('p', { class: 'badge', text: t('patientReported') }),
      state.mode === 'mock'
        ? h('p', { class: 'notice demo', role: 'status', text: t('bannerMock') })
        : h('p', { class: 'notice', text: t('bannerLive') }),
      state.dropped > 0 ? h('p', { class: 'notice demo', text: t('dropped', { n: state.dropped }) }) : null,
      h('p', { class: 'notice', text: t('statusNote') }),
      langNote,
      state.items.length ? groupedItems(itemCard) : h('div', { class: 'card' }, h('p', { text: t('emptyChecklist') })),
      h('div', { class: 'nav' },
        h('button', { type: 'button', class: 'btn', text: t('back'), onclick: function () { go('recall'); } }),
        state.items.length ? h('button', { type: 'button', class: 'btn btn-primary', text: t('toQuestions'), onclick: function () { go('questions'); } }) : null
      )
    );
  }

  function screenQuestions() {
    var unclear = state.items.filter(function (i) { return i.status === 'unclear'; });
    var body;
    if (!unclear.length) {
      body = h('p', { class: 'notice', text: t('noUnclear') });
    } else {
      body = [
        unclear.map(function (it) {
          var q = questionFor(it);
          return h('div', { class: 'question' },
            h('p', { class: 'muted', text: it.text + (it.missing_detail ? ' — ' + it.missing_detail : '') }),
            h('p', { class: 'q', text: q }),
            h('div', { class: 'row' },
              h('button', { type: 'button', class: 'btn btn-small', text: t('copy'), onclick: function () { copyText(q); } }),
              h('button', { type: 'button', class: 'btn btn-small', text: t('share'), onclick: function () { shareText(t('shareQuestions'), q); } })
            ));
        }),
        unclear.length > 1
          ? h('button', {
              type: 'button', class: 'btn btn-small', text: t('copyAll'),
              onclick: function () { copyText(unclear.map(function (i, n) { return (n + 1) + '. ' + questionFor(i); }).join('\n')); }
            })
          : null
      ];
    }
    return h('section', { class: 'stack' },
      h('h2', { text: t('clinicTitle') }),
      h('p', { class: 'lead', text: t('clinicIntro') }),
      body,
      h('div', { class: 'nav' },
        h('button', { type: 'button', class: 'btn', text: t('back'), onclick: function () { go('checklist'); } }),
        h('button', { type: 'button', class: 'btn btn-primary', text: t('toReview'), onclick: function () { go('review'); } })
      )
    );
  }

  function summaryItem(it) {
    var unclear = it.status === 'unclear';
    return h('div', { class: 'item' + (unclear ? ' unclear' : '') },
      h('div', { class: 'item-head' }, h('span', { class: 'badge', text: (unclear ? '? ' : '✓ ') + statusLabel(it.status) })),
      h('p', { class: 'item-text', text: it.text }),
      unclear && it.missing_detail ? h('p', { class: 'item-missing', text: t('missing') + ' ' + it.missing_detail }) : null
    );
  }

  function screenReview() {
    return h('section', { class: 'stack' },
      h('h2', { text: t('reviewTitle') }),
      h('p', { class: 'lead', text: t('reviewIntro' ) }),
      h('p', { class: 'notice', text: t('notVerified') }),
      groupedItems(summaryItem),
      state.ttsNote ? h('p', { class: 'notice demo', role: 'alert', text: t(state.ttsNote) }) : null,
      h('div', { class: 'row' },
        h('button', {
          type: 'button', class: 'btn grow',
          text: state.reading ? t('stopReading') : t('readAloud'),
          onclick: function () { if (state.reading) { stopTTS(); render(); } else readAloud(); }
        }),
        h('button', { type: 'button', class: 'btn btn-primary grow', text: t('shareFamily'), onclick: function () { shareText(t('shareTitle'), buildShareText()); } }),
        h('button', { type: 'button', class: 'btn grow', text: t('copyChecklist'), onclick: function () { copyText(buildShareText()); } })
      ),
      h('div', { class: 'nav' },
        h('button', { type: 'button', class: 'btn', text: t('back'), onclick: function () { go('questions'); } }),
        h('button', { type: 'button', class: 'btn', text: t('startOver'), onclick: deleteAll })
      )
    );
  }

  var SCREENS = {
    welcome: screenWelcome,
    recall: screenRecall,
    checklist: screenChecklist,
    questions: screenQuestions,
    review: screenReview
  };

  function render() {
    document.documentElement.lang = state.lang;
    renderHeader();
    renderUrgent();
    renderFooter();
    var app = $('app');
    app.textContent = '';
    app.appendChild(stepper());
    app.appendChild(SCREENS[state.step]());
  }

  /* ---------- init ---------- */
  function init() {
    try {
      var saved = localStorage.getItem('smaran.lang');
      if (saved && I18N[saved]) state.lang = saved;
    } catch (e) { /* storage unavailable */ }
    $('delete-all').addEventListener('click', deleteAll);
    if ('speechSynthesis' in window && window.speechSynthesis.addEventListener) {
      window.speechSynthesis.addEventListener('voiceschanged', function () { /* voices load lazily */ });
    }
    render();
    fetch('/api/health')
      .then(function (r) { return r.json(); })
      .then(function (d) { state.health = d; render(); })
      .catch(function () { /* pill stays hidden */ });
    loadSamples();
  }

  window.__smaran = { state: state }; // read-only handle for automated checks
  init();
})();
