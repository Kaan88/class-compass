/*
 * Class Points mockups (the "Rethink" of 2026-11-29 in docs/design/class-points-brief.md): ClassDojo-like
 * points with the teacher's rules (plus and minus), rewards at thresholds (a character unlock or a
 * privilege), characters from pictures the teacher uploads, no ranking. Uses the helpers of mockups.js
 * (window.CCMock), which also runs the language, theme, motion and reset buttons.
 *
 * Every live screen on the page shares one fictional class (3-A English); the state is forgotten on
 * reload. The characters are original simple shapes standing in for pictures a teacher would upload.
 */
'use strict';
(() => {
  const M = window.CCMock;
  const { L, A, esc, icon, avatar, mascot, starGlyph, EVERYONE, REASONS, PART } = M;
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  Object.assign(M.ICON_PATHS, {
    image: 'M4 5h16v14H4zM4 16l4.5-4.5 3.5 3.5 3-3 5 5M9 9.5h.01',
    upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
    trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
    reset: 'M5 12a7 7 0 107-7H8M11 2L8 5l3 3',
    layers: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5',
    arrow: 'M5 12h14M13 6l6 6-6 6',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    hand: 'M8 12V6a1.5 1.5 0 013 0v5M11 11V4.5a1.5 1.5 0 013 0V11M14 11V6a1.5 1.5 0 013 0v8c0 4-2.5 7-6 7s-5-2-7-6l-1-2.5a1.4 1.4 0 012.5-1.2L8 14',
  });

  // ------------------------------------------------------------------ fictional data
  /** The teacher's rules: the eight plus rules of the earlier mockups and four minus rules. */
  const RULES = [
    ...REASONS,
    { icon: 'ear', en: 'Did not listen', tr: 'Dinlemedi', v: -1 },
    { icon: 'speech', en: 'Interrupted a friend', tr: 'Arkadaşının sözünü kesti', v: -1 },
    { icon: 'clock', en: 'Did not wait for a turn', tr: 'Sırasını beklemedi', v: -1 },
    { icon: 'pencil', en: 'Came without materials', tr: 'Malzemesini getirmedi', v: -2 },
  ];
  /** The teacher's example ladder: 50 a character, 100 a seat next to a friend, 200 a character. */
  const LADDER = [
    { n: 50, type: 'char' },
    { n: 100, type: 'priv', en: 'A seat next to a friend of your choice', tr: 'Seçtiği arkadaşının yanına oturma hakkı' },
    { n: 200, type: 'char' },
  ];
  /**
   * The teacher's pictures (stand-ins). `open` is -1 for a character every child can choose from the
   * start, otherwise the index of the ladder step that opens it. Seed, Sprout and Tree are one
   * character in three optional stages.
   */
  const CHARS = [
    { id: 'blob', color: 'teal', en: 'Roly', tr: 'Tombiş', open: -1, use: ['3-A', '3-B', '4-A'], n: 5 },
    { id: 'robot', color: 'orange', en: 'Box robot', tr: 'Kutu robot', open: -1, use: ['3-A', '4-A'], n: 4 },
    { id: 'drop', color: 'blue', en: 'Drop', tr: 'Damla', open: -1, use: ['3-A', '3-B'], n: 5 },
    { id: 'seed', color: 'brown', en: 'Seed', tr: 'Tohum', open: -1, stage: 1, use: ['3-A', '3-B'], n: 3 },
    { id: 'cloud', color: 'purple', en: 'Cloud', tr: 'Bulut', open: 0, use: ['3-A'], n: 3 },
    { id: 'cat', color: 'pink', en: 'Whiskers', tr: 'Bıyık', open: 0, use: ['3-A', '4-A'], n: 3 },
    { id: 'sprout', color: 'green', en: 'Sprout', tr: 'Fidan', open: 0, stage: 2, use: ['3-A', '3-B'], n: 2 },
    { id: 'star', color: 'gold', en: 'Twinkle', tr: 'Işıltı', open: 2, use: ['3-A'], n: 0 },
    { id: 'mush', color: 'red', en: 'Mushroom', tr: 'Mantar', open: 2, use: ['3-A', '3-B'], n: 0 },
    { id: 'tree', color: 'green', en: 'Tree', tr: 'Ağaç', open: 2, stage: 3, use: ['3-A', '3-B'], n: 0 },
  ];
  const ARCHIVED = { id: 'balloon', color: 'navy', en: 'Balloon', tr: 'Balon' };
  const CLASSES = ['3-A', '3-B', '4-A'];
  const PTS = { Asya: 62, Çınar: 24, Defne: 48, Ege: 104, 'Elif Su': 36, İpek: 97, Kerem: 18, Nehir: 52, 'Ömer Faruk': 0, Poyraz: 76, Yağmur: 44, 'Zeynep İrem': 122, Alp: 30, Berk: 54, Duru: 66, Eylül: 14, Mert: 40, Selin: 101, 'Toprak Efe': 22 };
  const GROUPS = [['Asya', 'Berk', 'Defne', 'Ege'], ['Alp', 'Çınar', 'Duru', 'Elif Su', 'Eylül'], ['İpek', 'Kerem', 'Mert', 'Nehir', 'Ömer Faruk'], ['Poyraz', 'Selin', 'Toprak Efe', 'Yağmur', 'Zeynep İrem']];
  const ME = 'Defne'; // the child whose student page is shown
  const T = {
    now: { en: 'Just now', tr: 'Şimdi' },
    today: { en: 'Today', tr: 'Bugün' },
    fri: { en: 'Friday', tr: 'Cuma' },
    thu: { en: 'Thursday', tr: 'Perşembe' },
  };
  const DAYS = [
    { en: 'Tuesday 1 December', tr: '1 Aralık Salı' }, { en: 'Wednesday 2 December', tr: '2 Aralık Çarşamba' }, { en: 'Thursday 3 December', tr: '3 Aralık Perşembe' },
    { en: 'Friday 4 December', tr: '4 Aralık Cuma' }, { en: 'Monday 7 December', tr: '7 Aralık Pazartesi' },
  ];

  // ------------------------------------------------------------------ state
  let S;
  const U = {};
  function initState() {
    const kids = M.KIDS0.map((k, i) => {
      const pts = PTS[k.name];
      const reached = new Set(LADDER.map((st, n) => (pts >= st.n ? n : -1)).filter((n) => n >= 0));
      const sets = new Set([...reached].filter((n) => LADDER[n].type === 'char'));
      const pool = CHARS.filter((c) => c.open === (sets.size ? Math.max(...sets) : -1));
      // Children who opened new characters mostly chose one of them; the new child has not chosen yet.
      const char = k.name === 'Ömer Faruk' ? null : pool[i % pool.length].id;
      return { ...k, pts, reached, sets, char, pending: false, taken: [] };
    });
    S = {
      kids,
      seq: 10,
      priv: [
        { id: 1, kid: 'Zeynep İrem', step: 1, state: 'done', reached: { en: '12 November', tr: '12 Kasım' }, when: { en: '20 November', tr: '20 Kasım' } },
        { id: 2, kid: 'Ege', step: 1, state: 'planned', reached: { en: '25 November', tr: '25 Kasım' }, day: 1 },
        { id: 3, kid: 'Selin', step: 1, state: 'owed', reached: { en: '27 November', tr: '27 Kasım' } },
      ],
      hist: [
        { n: 1, ids: ['Defne'], r: 6, t: T.thu },
        { n: 2, ids: ['Poyraz', 'Selin'], r: 1, t: T.fri },
        { n: 3, ids: ['Çınar', 'Defne'], r: 10, t: T.fri },
        { n: 4, ids: ['Defne', 'Ege'], r: 0, t: T.today, lesson: true },
        { n: 5, ids: kids.map((k) => k.id), r: 5, t: T.today, lesson: true },
        { n: 6, ids: ['Kerem'], r: 6, t: T.today, lesson: true },
      ],
    };
  }
  const fresh = (id, kind, form) => ({ id, kind, form, open: false, sel: new Set(), tab: 'points', msg: null, cele: [], choose: null, card: null, showList: false, showMinus: true, planning: null, dlg: null, tick: false });
  function initUI() {
    $$('[data-pinst]').forEach((el) => {
      const u = fresh(el.dataset.pinst, el.dataset.kind, el.dataset.form || 'desk');
      u.open = el.hasAttribute('data-open');
      U[u.id] = u;
    });
  }
  const kid = (id) => S.kids.find((k) => k.id === id);
  const chr = (id) => CHARS.find((c) => c.id === id);
  const isAll = (ids) => ids.length === S.kids.length;
  const names = (ids) => (isAll(ids) ? L(EVERYONE.en, EVERYONE.tr) : esc(ids.join(', ')));
  const sgn = (v) => `${v > 0 ? '+' : '−'}${Math.abs(v)}`;
  const openChars = (k) => CHARS.filter((c) => c.open === -1 || k.sets.has(c.open));
  const nextStep = (k) => LADDER.find((st, i) => !k.reached.has(i)) || null;
  const rewardName = (st) => (st.type === 'char' ? L('New characters', 'Yeni karakterler') : L(st.en, st.tr));
  const lastRec = () => [...S.hist].reverse().find((h) => !h.kind && !h.off) || null;
  const recLine = (h) => `${names(h.ids)}: <b>${sgn(RULES[h.r].v)}</b> ${L(RULES[h.r].en, RULES[h.r].tr)}`;
  /** The change a card shows: the last give, until the next one. */
  const deltaOf = (k) => { const h = lastRec(); return h && h === S.hist[S.hist.length - 1] && h.ids.includes(k.id) ? RULES[h.r] : null; };

  // ------------------------------------------------------------------ drawn parts
  const INK = 'var(--cc-avatar-ink)';
  const face = (x, y) => `<circle cx="${x - 5}" cy="${y}" r="1.9" fill="${INK}"/><circle cx="${x + 5}" cy="${y}" r="1.9" fill="${INK}"/><path d="M${x - 4} ${y + 4.5}q4 3.4 8 0" stroke="${INK}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  const SHAPES = {
    blob: (f) => `<path d="M21 49v5M39 49v5" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><ellipse cx="30" cy="34" rx="19" ry="16.5" ${f}/>${face(30, 31)}`,
    robot: (f) => `<path d="M30 17V9" stroke="${INK}" stroke-width="2"/><circle cx="30" cy="8" r="3" ${f}/><rect x="12" y="17" width="36" height="32" rx="6" ${f}/><path d="M12 30H7M48 30h5" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>${face(30, 30)}`,
    drop: (f) => `<path d="M30 7C40 21 47 30 47 38a17 17 0 01-34 0c0-8 7-17 17-31z" ${f}/>${face(30, 36)}`,
    seed: (f) => `<path d="M9 50h42" stroke="${INK}" stroke-width="2" stroke-linecap="round"/><ellipse cx="30" cy="40" rx="12" ry="9.5" ${f}/>${face(30, 38)}`,
    cloud: (f) => `<path d="M17 47a9.5 9.5 0 01-1-19 12.5 12.5 0 0124-4 11 11 0 014 23z" ${f}/>${face(29, 34)}`,
    cat: (f) => `<path d="M14 26l2-15 11 8zM46 26l-2-15-11 8z" ${f}/><circle cx="30" cy="34" r="17" ${f}/><path d="M12 36h7M41 36h7" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>${face(30, 32)}`,
    sprout: (f) => `<path d="M9 52h42" stroke="${INK}" stroke-width="2" stroke-linecap="round"/><path d="M30 44V24" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M30 28C22 28 17 23 17 15c8 0 13 5 13 13zM30 24c0-7 5-11 12-11 0 7-5 11-12 11z" ${f}/><ellipse cx="30" cy="45" rx="10" ry="7" fill="var(--cc-avatar-brown)" stroke="${INK}" stroke-width="1.5"/>${face(30, 43.5)}`,
    star: (f) => `<path transform="translate(3 4) scale(2.25)" d="${M.ICON_PATHS.star}" ${f} stroke-width=".8"/>${face(30, 30)}`,
    mush: (f) => `<rect x="22" y="30" width="16" height="20" rx="6" fill="var(--cc-surface)" stroke="${INK}" stroke-width="1.5"/><path d="M8 33a22 20 0 0144 0z" ${f}/><circle cx="20" cy="23" r="3" fill="var(--cc-surface)"/><circle cx="36" cy="19" r="3.5" fill="var(--cc-surface)"/>${face(30, 39)}`,
    tree: (f) => `<rect x="26" y="38" width="8" height="15" rx="2" fill="var(--cc-avatar-brown)" stroke="${INK}" stroke-width="1.5"/><path d="M30 6a14 14 0 0113 19 11 11 0 01-8 17H25a11 11 0 01-8-17A14 14 0 0130 6z" ${f}/>${face(30, 26)}`,
    balloon: (f) => `<path d="M30 44c2 4-2 6 0 11" stroke="${INK}" stroke-width="1.5" fill="none"/><ellipse cx="30" cy="26" rx="15" ry="18" ${f}/>${face(30, 24)}`,
  };
  /** A character picture: a rounded square, as an uploaded picture would be shown. */
  function charSvg(c, px = 48, cls = '') {
    const fill = c.color === 'gold' ? 'var(--cc-badge-gold)' : `var(--cc-avatar-${c.color})`;
    return `<svg class="av chr ${cls}" width="${px}" height="${px}" viewBox="0 0 60 60" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="57" height="57" rx="12" fill="var(--cc-art-light)" stroke="var(--cc-border-strong)" stroke-width="1.5"/>${SHAPES[c.id](`fill="${fill}" stroke="${INK}" stroke-width="1.5"`)}</svg>`;
  }
  /** What the class sees for a child: the chosen character, or the child's own avatar until one is chosen. */
  const pic = (k, px = 48) => (k.char ? charSvg(chr(k.char), px) : avatar(k, px));
  const cname = (c) => L(c.en, c.tr);
  const pts = (k, px = 16) => `<span class="pts" role="img" ${A(`${k.pts} points`, `${k.pts} puan`)}>${starGlyph(px)}<b>${k.pts}</b></span>`;
  function delta(r, short = false) {
    const neg = r.v < 0;
    return `<span class="delta ${neg ? 'delta--minus' : 'delta--plus'}">${icon(neg ? 'minus' : 'plus')}<b>${sgn(r.v)}</b>${short ? `<span class="sr">${L(r.en, r.tr)}</span>` : `<span>${L(r.en, r.tr)}</span>`}</span>`;
  }
  const B = (u, g, extra = '', fk = g) => `data-g="${g}" data-i="${u.id}" data-fk="${u.id}-${fk}" ${extra}`;
  const stateChip = (ic, en, tr, cls = '') => `<span class="chip ${cls}">${icon(ic)}${L(en, tr)}</span>`;

  // ------------------------------------------------------------------ the board
  /** A student card with the module on. `mode` 'beside' draws the alternative (avatar and character). */
  function pcard(k, u, compact = false, mode = 'replace') {
    const d = deltaOf(k);
    const picture = mode === 'beside' && k.char ? `<span class="pcard__both">${charSvg(chr(k.char), compact ? 34 : 64)}${avatar(k, compact ? 20 : 34)}</span>` : pic(k, compact ? 36 : 72);
    const todo = k.pending ? `<span class="delta delta--todo">${icon('gift')}<span>${L('Choose a character', 'Karakter seçecek')}</span></span>` : '';
    const change = d ? delta(d, compact) : compact ? '' : todo;
    const main = `<span class="pcard__pic">${picture}</span><span class="pcard__n">${esc(k.name)}</span><span class="pcard__m">${pts(k, compact ? 13 : 16)}<b class="scard__c">0</b><span class="okchip">${L('OK', 'İyi')}</span>${compact ? change : ''}</span>${compact ? '' : `<span class="pcard__d">${change}</span>`}`;
    const tag = u ? `<button type="button" class="pcard__main" ${B(u, 'card', `data-kid="${esc(k.id)}"`, `c-${k.id}`)}>${main}</button>` : `<span class="pcard__main">${main}</span>`;
    return `<li class="pcard ${compact ? 'pcard--compact' : ''}">${tag}<span class="scard__add" aria-hidden="true">${icon('plus')}</span></li>`;
  }
  function grid(u, compact = false, mode = 'replace') {
    return `<div class="box sg pg ${compact ? 'pg--compact' : ''}"><div class="sg__head"><b>${L('19 students', '19 öğrenci')}</b><span class="btn btn--small">${L('Hide students', 'Öğrencileri gizle')}</span><span class="muted">${L('19 present', '19 burada')}</span><span class="muted pg__order">${icon('users')}${L('Name order', 'İsim sırasıyla')}</span></div><ul class="sg__cards pg__cards">${S.kids.map((k) => pcard(k, u, compact, mode)).join('')}</ul></div>`;
  }
  function strip(u) {
    const h = lastRec();
    const body = h
      ? `<span class="pline ${RULES[h.r].v < 0 ? 'pline--neg' : ''}">${icon(RULES[h.r].v < 0 ? 'minus' : 'plus')}<span>${recLine(h)}</span></span>`
      : `<span class="strip-text">${L('No points yet in this lesson', 'Bu derste henüz puan yok')}</span>`;
    const btn = u ? `<button type="button" class="btn btn--icon" ${B(u, 'open', '', 'strip')} ${A('Give points', 'Puan ver')}>${icon('plus')}</button>` : `<span class="btn btn--icon">${icon('plus')}</span>`;
    return `<div class="strip"><span class="ph__t">${icon('star', 'ic--accent')}<h4>${L('Class points', 'Sınıf Puanları')}</h4></span><div class="strip__body">${body}</div>${btn}</div>`;
  }
  function dock(u) {
    const s = (ic, en, tr) => `<span class="btn">${icon(ic)}${L(en, tr)}</span>`;
    const mine = u ? `<button type="button" class="btn btn--new" ${B(u, 'open', '', 'dock')}>${icon('star')}${L('Points and achievements', 'Puan ve başarı')}</button>` : `<span class="btn btn--new">${icon('star')}${L('Points and achievements', 'Puan ve başarı')}</span>`;
    return `<div class="dock">${s('users', 'Attendance', 'Yoklama')}<span class="btn">${icon('star')}${L('Daily Assistant', 'Günlük Yardımcı')} <span class="pill">0 / 4</span></span>${s('mask', 'Secret Students', 'Gizli Öğrenciler')}${s('groups', 'Groups', 'Gruplar')}${s('pencil', 'Homework', 'Ödev')}${mine}<span class="btn btn--end">${icon('flag')}${L('End lesson', 'Dersi bitir')}</span></div>`;
  }
  const LAYOUT = [['routine', 1, 1, 8, 3], ['timer', 1, 9, 4, 3], ['focus', 4, 1, 4, 1], ['NEW', 4, 5, 4, 1], ['counter', 4, 9, 4, 1], ['grid', 5, 1, 12, 7], ['dock', 12, 1, 12, 1]];
  function board(u, overlay = '') {
    const parts = LAYOUT.map(([k, r, c, w, h]) => {
      const style = `grid-area:${r}/${c}/span ${h}/span ${w}`;
      if (k === 'NEW') return `<section class="box nb nb--S" style="${style}" ${A('Class points box (new)', 'Sınıf Puanları kutusu (yeni)')}>${strip(u)}</section>`;
      const inner = k === 'grid' ? grid(u) : k === 'dock' ? dock(u) : PART[k](w, h);
      return `<div class="part" style="${style}">${inner}</div>`;
    }).join('');
    return `<div class="board"><div class="topbar"><b class="tb__c">3-A <span>${L('English', 'İngilizce')}</span></b><span class="muted tb__q">${L('Big dreams start with small plans.', 'Büyük hayaller küçük planlarla başlar.')}</span><b>${L('Monday 30 November 2026', '30 Kasım 2026 Pazartesi')}</b><b class="tb__time">10:40</b><span class="btn">${icon('sun')}${L('Display', 'Ekran')}</span><span class="btn btn--ok">${icon('check')}${L('Saved', 'Kaydedildi')}</span><span class="btn">${icon('lock')}${L('Teacher area', 'Öğretmen alanı')}</span></div><div class="bgrid">${parts}</div>${overlay}</div>`;
  }

  // ------------------------------------------------------------------ the give screen
  function giveHeader(u) {
    const live = S.hist.filter((h) => h.lesson && !h.off).length;
    return `<header class="gv__h"><span class="ph__t">${icon('star', 'ic--accent')}<h4>${L('Points and achievements', 'Puan ve başarı')}</h4></span><button type="button" class="btn btn--small" ${B(u, 'list')} aria-pressed="${u.showList}">${icon('list')}${L(`Given this lesson (${live})`, `Bu derste verilenler (${live})`)}</button>${u.form === 'phone' ? '' : `<button type="button" class="btn" ${B(u, 'close')}>${icon('close')}${L('Close', 'Kapat')}</button>`}</header>`;
  }
  function kidsArea(u) {
    const allOn = isAll([...u.sel]);
    const groups = `<div class="gv__groups" role="group" ${A('Or tick a group from this lesson', 'Ya da bu dersteki bir grubu işaretleyin')}><span class="muted">${L('Or a group from this lesson:', 'Ya da bu dersteki bir grup:')}</span>${GROUPS.map((g, i) => `<button type="button" class="btn btn--small" aria-pressed="${g.every((n) => u.sel.has(n))}" ${B(u, 'group', `data-n="${i}"`, `g${i}`)}><span class="num">${i + 1}</span>${L(`Group ${i + 1}`, `Grup ${i + 1}`)} <span class="muted">${g.length}</span></button>`).join('')}</div>`;
    const chosen = `<span class="chosen">${icon('check')}${L('Chosen', 'Seçildi')}</span>`;
    const tiles = S.kids.map((k) => {
      const on = u.sel.has(k.id);
      return `<li><button type="button" class="gtile ${on ? 'is-on' : ''}" aria-pressed="${on}" ${B(u, 'pick', `data-kid="${esc(k.id)}"`, `k-${k.id}`)}>${pic(k, u.form === 'phone' ? 34 : 50)}<span class="gtile__n">${esc(k.name)}</span><small>${pts(k, 14)}</small>${on ? chosen : ''}</button></li>`;
    }).join('');
    return `${groups}<ul class="gv__kids"><li class="span2"><button type="button" class="gtile gtile--all ${allOn ? 'is-on' : ''}" aria-pressed="${allOn}" ${B(u, 'all')}>${icon('users', 'ic--big')}<span class="gtile__n">${L(EVERYONE.en, EVERYONE.tr)}</span>${allOn ? chosen : ''}</button></li>${tiles}</ul>`;
  }
  function rulesPanel(u) {
    const off = u.sel.size ? '' : 'aria-disabled="true"';
    const btn = (r) => { const i = RULES.indexOf(r); return `<button type="button" class="rbtn ${r.v < 0 ? 'rbtn--neg' : ''}" ${B(u, 'rule', `data-n="${i}" ${off}`, `r${i}`)}>${icon(r.icon)}<span>${L(r.en, r.tr)}</span><b>${sgn(r.v)}</b></button>`; };
    return `<div class="rules2"><section class="rules2__g"><h5 class="gv__gh">${icon('plus')}${L('Plus points', 'Artı puan')}</h5><div class="reasons">${RULES.filter((r) => r.v > 0).map(btn).join('')}</div></section><section class="rules2__g rules2__g--neg"><h5 class="gv__gh">${icon('minus')}${L('Minus points', 'Eksi puan')}</h5><div class="reasons">${RULES.filter((r) => r.v < 0).map(btn).join('')}</div></section></div>`;
  }
  function achPanel() {
    const b = [['heartHands', 'Kind helper', 'Nazik yardımcı'], ['headphones', 'Great listener', 'Harika dinleyici'], ['speech', 'Brave speaker', 'Cesur konuşmacı'], ['rocket', 'Super effort', 'Süper çaba']];
    return `<p class="note note--b">${icon('trophy')}<span>${L('This tab is the achievement picker of give.html, unchanged: choose an achievement, then “Give to N”. Only its place is shown here.', 'Bu sekme give.html’deki başarı seçicinin aynısı: bir başarı seçilir, sonra “N öğrenciye ver”. Burada sadece yeri gösteriliyor.')}</span></p><div class="gv__badges">${b.map(([ic, en, tr]) => `<span class="bbtn">${icon(ic)}<span><b>${L(en, tr)}</b><small class="muted">${L('Special', 'Özel')}</small></span></span>`).join('')}</div>`;
  }
  function giveBar(u) {
    const status = u.sel.size ? L(`${u.sel.size} chosen: now tap a rule`, `${u.sel.size} kişi seçildi: şimdi bir kurala dokunun`) : L('Choose children, then a rule', 'Önce çocukları, sonra bir kural seçin');
    const mine = [...S.hist].reverse().find((h) => h.inst === u.id);
    const result = u.msg ? `<p class="result ${u.msg.neg ? 'result--neg' : ''}">${u.msg.html}${mine && !mine.off && mine === S.hist[S.hist.length - 1] ? `<button type="button" class="btn btn--small" ${B(u, 'undo', `data-n="${mine.n}"`)}>${icon('undo')}${L('Undo', 'Geri al')}</button>` : ''}</p>` : '';
    const tab = (k, ic, en, tr) => `<button type="button" role="tab" class="tab ${u.tab === k ? 'is-on' : ''}" aria-selected="${u.tab === k}" ${B(u, 'tab', `data-n="${k}"`, `t-${k}`)}>${icon(ic)}${L(en, tr)}</button>`;
    return `<div class="gv__bar ph-bar"><p class="dv__status" role="status">${status}</p>${result}<div class="tabs" role="tablist">${tab('points', 'star', 'Points', 'Puan')}${tab('ach', 'trophy', 'Achievements', 'Başarılar')}</div><div role="tabpanel">${u.tab === 'points' ? rulesPanel(u) : achPanel()}</div></div>`;
  }
  function lessonList(u) {
    const rows = S.hist.filter((h) => h.lesson).reverse().map((h) => {
      const state = h.off ? `<span class="chip">${L('Taken back', 'Geri alındı')}</span>` : `<button type="button" class="btn btn--small" ${B(u, 'undo', `data-n="${h.n}"`, `u${h.n}`)}>${icon('undo')}${L('Undo', 'Geri al')}</button>`;
      return `<li class="q-row"><span>${icon(RULES[h.r].v < 0 ? 'minus' : 'plus')} ${recLine(h)}</span><span class="q-acts">${state}</span></li>`;
    }).join('');
    return `<div class="gv__list"><p class="muted">${L('Undo works for 10 minutes; later, the teacher voids a line in the teacher area.', 'Geri al 10 dakika çalışır; sonrasında öğretmen satırı öğretmen alanından geçersiz sayar.')}</p><ul class="q">${rows}</ul><button type="button" class="btn" ${B(u, 'list', '', 'back')}>${L('Back', 'Geri')}</button></div>`;
  }
  function giveScreen(u) {
    return `<div class="gv gv--${u.form === 'phone' ? 'phone' : 'board'} gv--tabs" role="dialog" ${A('Points and achievements', 'Puan ve başarı')}>${giveHeader(u)}${u.showList ? lessonList(u) : `${kidsArea(u)}${giveBar(u)}`}</div>`;
  }

  // ------------------------------------------------------------------ celebrations, the chooser, the card
  function celebration(u, c, mode = 'full') {
    const k = kid(c.id);
    const st = LADDER[c.step];
    const phone = u.form === 'phone';
    const head = `${mascot(phone ? 70 : 120)}<div class="cele__who">${pic(k, phone ? 84 : 130)}</div><p class="cele__big">${L(`${esc(k.name)} reached ${st.n} points!`, `${esc(k.name)} ${st.n} puana ulaştı!`)}</p>`;
    let body;
    if (st.type === 'char') {
      const fresh3 = CHARS.filter((x) => x.open === c.step);
      body = `<p class="cele__t">${L('New characters are open!', 'Yeni karakterler açıldı!')}</p><ul class="cele__row cele__new">${fresh3.map((x) => `<li>${charSvg(x, phone ? 60 : 96, mode === 'full' ? 'stk--fresh' : '')}<span>${cname(x)}</span></li>`).join('')}</ul><p class="cele__btns"><button type="button" class="btn btn--primary btn--big" ${B(u, 'chooseNow')}>${L('Choose now', 'Şimdi seç')}</button><button type="button" class="btn btn--big" ${B(u, 'celeClose', '', 'later')}>${L('Later', 'Sonra')}</button></p><p class="muted cele__small">${L('“Later”: the choice waits on the child’s card on the board and on their own page.', '“Sonra”: seçim, çocuğun tahtadaki kartında ve kendi sayfasında bekler.')}</p>`;
    } else {
      body = `<p class="cele__t">${icon('gift')} ${L(st.en, st.tr)}</p><p class="cele__st">${icon('check')}${L('Added to the list. The teacher chooses the day.', 'Listeye eklendi. Günü öğretmen seçer.')}</p><p class="cele__btns"><button type="button" class="btn btn--primary btn--big" ${B(u, 'celeClose')}>${L('Great!', 'Harika!')}</button></p>`;
    }
    return `<div class="cele cele--${mode} ${phone ? 'cele--inphone' : ''}" role="dialog" aria-modal="true" ${A('Celebration', 'Kutlama')}><div class="cele__card">${head}${body}</div>${phone || mode !== 'full' ? '' : M.burst()}</div>`;
  }
  function chooser(u) {
    const k = kid(u.choose.id);
    const phone = u.form === 'phone';
    const picked = u.choose.pick || k.char;
    const mine = openChars(k).map((c) => {
      const on = picked === c.id;
      const tag = k.char === c.id ? `<small class="muted">${L('Now', 'Şu anki')}</small>` : k.pending && LADDER[c.open] && c.open === Math.max(...k.sets) ? `<small class="chtag">${L('New', 'Yeni')}</small>` : '';
      return `<li><button type="button" class="chbtn ${on ? 'is-on' : ''}" role="radio" aria-checked="${on}" ${B(u, 'chPick', `data-n="${c.id}"`, `ch-${c.id}`)}>${charSvg(c, phone ? 64 : 120)}<b>${cname(c)}</b>${tag}${on ? `<span class="chosen">${icon('check')}${L('Chosen', 'Seçildi')}</span>` : ''}</button></li>`;
    }).join('');
    const locked = CHARS.filter((c) => !openChars(k).includes(c)).map((c) => `<li class="chlock">${charSvg(c, phone ? 40 : 64)}<span>${icon('lock')}${L(`at ${LADDER[c.open].n} points`, `${LADDER[c.open].n} puanda`)}</span></li>`).join('');
    return `<div class="cele ${phone ? 'cele--inphone' : ''}" role="dialog" aria-modal="true" ${A('Choose a character', 'Karakter seç')}><div class="cele__card cele__card--wide chs"><p class="cele__big chs__h">${L(`${esc(k.name)}, choose your character`, `${esc(k.name)}, karakterini seç`)}</p><ul class="chgrid" role="radiogroup" ${A('Your characters', 'Karakterlerin')}>${mine}</ul>${locked ? `<p class="muted chs__later">${L('Opens later:', 'Sonra açılacaklar:')}</p><ul class="chgrid chgrid--lock">${locked}</ul>` : ''}<p class="cele__btns"><button type="button" class="btn btn--primary btn--big" ${B(u, 'chOk')}>${L('This one!', 'Bu olsun!')}</button><button type="button" class="btn btn--big" ${B(u, 'chCancel')}>${L('Not now', 'Şimdi değil')}</button></p></div></div>`;
  }
  function ladderList(k, cls = '') {
    const next = nextStep(k);
    return `<ol class="ladder ${cls}">${LADDER.map((st, i) => {
      const got = k.reached.has(i);
      const state = got ? stateChip('check', 'Reached', 'Ulaşıldı', 'chip--ok') : st === next ? stateChip('flag', `Next: ${Math.max(0, st.n - k.pts)} to go`, `Sıradaki: ${Math.max(0, st.n - k.pts)} puan kaldı`, 'chip--path') : stateChip('lock', 'Later', 'Daha sonra');
      return `<li class="${got ? 'is-got' : ''}"><b class="ladder__n">${st.n}</b><span class="ladder__w">${icon(st.type === 'char' ? 'image' : 'gift')}<span>${rewardName(st)}</span></span>${state}</li>`;
    }).join('')}</ol>`;
  }
  /** The classroom student card (D-154) with this module's part: character, total, the ladder. Nothing negative. */
  function cardDialog(u) {
    const k = kid(u.card);
    const c = k.char ? chr(k.char) : null;
    return `<div class="scrim"></div><div class="cardlg" role="dialog" aria-modal="true" ${A(k.name, k.name)}><header class="dv__h"><h4>${esc(k.name)}</h4><button type="button" class="btn" ${B(u, 'cardClose')}>${icon('close')}${L('Close', 'Kapat')}</button></header><div class="cardlg__b"><div class="cardlg__pic">${pic(k, 150)}<b>${c ? cname(c) : L('No character yet', 'Henüz karakter yok')}</b><button type="button" class="btn ${k.pending ? 'btn--primary' : ''}" ${B(u, 'cardChoose')}>${icon('image')}${c ? L('Change character', 'Karakteri değiştir') : L('Choose a character', 'Karakter seç')}</button></div><div><p class="sp-total">${starGlyph(30)}<b>${k.pts}</b> ${L('points', 'puan')}</p><h5>${L('Rewards', 'Ödüller')}</h5>${ladderList(k)}<p class="muted small">${L('The card shows the total and the rewards. It never lists minus points; the rest of today’s card (recent achievements, counters) stays as it is.', 'Kart toplamı ve ödülleri gösterir. Eksi puanları hiç listelemez; kartın bugünkü geri kalanı (son başarılar, sayaçlar) aynen kalır.')}</p></div></div></div>`;
  }

  // ------------------------------------------------------------------ the student's own page (phone)
  function studentPage(u) {
    const k = kid(ME);
    const c = k.char ? chr(k.char) : null;
    const open = openChars(k);
    const mine = open.map((x) => { const on = k.char === x.id; return `<li><button type="button" class="chbtn chbtn--sp ${on ? 'is-on' : ''}" role="radio" aria-checked="${on}" ${B(u, 'spPick', `data-n="${x.id}"`, `sp-${x.id}`)}>${charSvg(x, 56)}<b>${cname(x)}</b>${on ? `<span class="chosen">${icon('check')}${L('Mine', 'Seçili')}</span>` : ''}</button></li>`; }).join('');
    const locked = CHARS.filter((x) => !open.includes(x)).map((x) => `<li class="chlock chlock--sp">${charSvg(x, 44)}<span>${icon('lock')}${L(`at ${LADDER[x.open].n}`, `${LADDER[x.open].n} puanda`)}</span></li>`).join('');
    const privs = S.priv.filter((p) => p.kid === ME && p.state !== 'taken').map((p) => {
      const when = p.state === 'owed' ? L('Your teacher will choose the day.', 'Günü öğretmenin seçecek.') : p.state === 'planned' ? L(`On ${DAYS[p.day].en}`, `${DAYS[p.day].tr} günü`) : L('Done', 'Yapıldı');
      return `<li>${icon(p.state === 'done' ? 'check' : 'gift')}<span><b>${L(LADDER[p.step].en, LADDER[p.step].tr)}</b><br><span class="muted">${when}</span></span></li>`;
    }).join('');
    const lines = S.hist.filter((h) => !h.kind && !h.off && h.ids.includes(ME) && (u.showMinus || RULES[h.r].v > 0)).reverse().slice(0, 6)
      .map((h) => { const r = RULES[h.r]; return `<li class="${r.v < 0 ? 'is-minus' : ''}">${icon(r.v < 0 ? 'minus' : r.icon)}<span><b>${sgn(r.v)}</b> ${L(r.en, r.tr)}</span><small class="muted">${L(h.t.en, h.t.tr)}</small></li>`; }).join('');
    const banner = k.pending ? `<p class="sp-note">${icon('gift')}<span>${L('New characters are open! Choose one below.', 'Yeni karakterler açıldı! Aşağıdan birini seç.')}</span></p>` : '';
    return `<div class="sp"><p class="sp-back">← ${L('Home', 'Ana sayfa')}</p><h4 class="sp-h">${icon('star', 'ic--accent')}${L('My points', 'Puanlarım')}</h4>${banner}<div class="sp-card sp-me">${pic(k, 92)}<div><p class="sp-total">${starGlyph(30)}<b>${k.pts}</b> ${L('points', 'puan')}</p><p>${c ? L(`My character: <b>${c.en}</b>`, `Karakterim: <b>${c.tr}</b>`) : L('No character chosen yet', 'Henüz karakter seçmedin')}</p></div></div><h5>${L('My characters', 'Karakterlerim')}</h5><ul class="sp-chars" role="radiogroup" ${A('My characters', 'Karakterlerim')}>${mine}${locked}</ul><h5>${L('My rewards', 'Ödüllerim')}</h5>${ladderList(k, 'ladder--sp')}<h5>${L('My privileges', 'Ayrıcalıklarım')}</h5>${privs ? `<ul class="sp-list sp-privs">${privs}</ul>` : `<p class="muted">${L('None yet. The first one is at 100 points.', 'Henüz yok. İlki 100 puanda.')}</p>`}<h5>${L('My last points', 'Son puanlarım')}</h5><ul class="sp-list">${lines}</ul></div>`;
  }

  // ------------------------------------------------------------------ teacher area
  const TABS = [['over', 'Overview', 'Genel bakış'], ['rules', 'Rules', 'Kurallar'], ['ladder', 'Rewards', 'Ödül basamakları'], ['priv', 'Privileges', 'Ayrıcalıklar'], ['lib', 'My characters', 'Karakterlerim']];
  const area = (on, narrow, body) => {
    const owed = S.priv.filter((p) => p.state === 'owed').length;
    return `<div class="area ${narrow ? 'area--n' : ''}"><h4 class="area__h">${icon('star', 'ic--accent')}${L('Class points · 3-A English', 'Sınıf Puanları · 3-A İngilizce')}<span class="savebadge savebadge--off">${icon('lock')}${L('Teacher area (PIN)', 'Öğretmen alanı (PIN)')}</span></h4><div class="tabs tbar" role="tablist">${TABS.map(([k, en, tr]) => `<span role="tab" aria-selected="${k === on}" class="tab ${k === on ? 'is-on' : ''}">${L(en, tr)}${k === 'priv' && owed ? ` <span class="tilebadge">${owed}</span>` : ''}</span>`).join('')}</div>${body}</div>`;
  };
  const ibtn = (name, en, tr) => `<span class="btn btn--icon" role="img" ${A(en, tr)}>${icon(name)}</span>`;

  function rulesEditor(narrow) {
    const row = (r, i) => `<li class="re-row ${narrow ? 're-row--n' : ''}"><span class="grip" ${A('Drag to sort', 'Sıralamak için sürükleyin')} role="img">${icon('grip')}</span><span class="re-mv">${ibtn('up', 'Move up', 'Yukarı taşı')}${ibtn('down', 'Move down', 'Aşağı taşı')}</span><span class="re-ic" role="img" ${A('Icon: choose', 'Simge: seçin')}>${icon(r.icon)}</span><span class="re-names"><label><span class="re-l">${L('Turkish', 'Türkçe')}</span><span class="input">${r.tr}</span></label><label><span class="re-l">${L('English', 'İngilizce')}</span><span class="input">${i === 2 ? '' : r.en}</span>${i === 2 ? `<span class="chip chip--todo">${L('Needs translation', 'Çeviri gerekli')}</span>` : ''}</label></span><span class="stepper" role="group" ${A('Points', 'Puan')}>${ibtn('minus', 'One less', 'Bir eksik')}<b class="val ${r.v < 0 ? 'val--neg' : ''}">${sgn(r.v)}</b>${ibtn('plus', 'One more', 'Bir fazla')}</span><span class="btn btn--small">${icon('archive')}${L('Remove', 'Kaldır')}</span></li>`;
    const plus = RULES.filter((r) => r.v > 0).slice(0, narrow ? 2 : 8);
    const minus = RULES.filter((r) => r.v < 0).slice(0, narrow ? 2 : 4);
    return area('rules', narrow, `<p class="note">${icon('users')}<span>${L('The class sees these names and values on the board, the minus ones too.', 'Sınıf bu isimleri ve değerleri tahtada görür, eksi olanları da.')}</span></p><div class="area__acts"><span class="btn btn--primary">${icon('plus')}${L('Add a rule', 'Kural ekle')}</span><span class="btn">${icon('copy')}${L('Copy from another of my classes', 'Başka bir sınıfımdan kopyala')}</span></div><h5>${icon('plus')} ${L(`Plus rules (${narrow ? '2 of 8 shown' : '8'})`, `Artı kurallar (${narrow ? '8 kuraldan 2’si' : '8'})`)}</h5><ul class="re-list">${plus.map(row).join('')}</ul><h5>${icon('minus')} ${L(`Minus rules (${narrow ? '2 of 4 shown' : '4'})`, `Eksi kurallar (${narrow ? '4 kuraldan 2’si' : '4'})`)}</h5><ul class="re-list">${minus.map((r) => row(r, -1)).join('')}</ul><p class="muted small">${L('A value is from −5 to +5, never 0. Changing the sign moves the rule to the other group. A removed rule keeps its name in the history; its points stay.', 'Değer −5 ile +5 arasındadır, 0 olamaz. İşareti değiştirmek kuralı diğer gruba taşır. Kaldırılan kuralın adı geçmişte kalır; verilen puanlar da kalır.')}</p>`);
  }
  function ladderEditor(narrow) {
    const thumbs = (open) => `<span class="thumbs">${CHARS.filter((c) => c.open === open).map((c) => charSvg(c, 40)).join('')}<span class="btn btn--small">${L('Change', 'Değiştir')}</span></span>`;
    const type = (t) => `<label><span class="re-l">${L('Reward', 'Ödül türü')}</span><span class="input input--sel">${icon(t === 'char' ? 'image' : 'gift')}${t === 'char' ? L('Characters open', 'Karakter açılır') : L('Privilege', 'Ayrıcalık')} ▾</span></label>`;
    const rows = LADDER.map((st, i) => `<li class="ld-row"><label><span class="re-l">${L('Points', 'Puan')}</span><span class="input input--num">${st.n}</span></label>${type(st.type)}${st.type === 'char' ? `<span class="ld-stk grow"><span class="re-l">${L('Characters that open', 'Açılan karakterler')}</span>${thumbs(i)}</span>` : `<label class="grow"><span class="re-l">${L('Turkish', 'Türkçe')}</span><span class="input">${st.tr}</span></label><label class="grow"><span class="re-l">${L('English', 'İngilizce')}</span><span class="input">${st.en}</span></label>`}<span class="btn btn--small">${icon('trash')}${L('Remove', 'Kaldır')}</span></li>`).join('');
    return area('ladder', narrow, `<ul class="ld"><li class="ld-row ld-row--start"><span class="ld-stk"><span class="re-l">${L('From the start (0 points)', 'Başlangıçta (0 puan)')}</span><b>${L('Every child chooses one of these', 'Her çocuk bunlardan birini seçer')}</b></span><span class="ld-stk grow"><span class="re-l">${L('Starting characters', 'Başlangıç karakterleri')}</span>${thumbs(-1)}</span></li>${rows}</ul><p class="row"><span class="btn btn--primary">${icon('plus')}${L('Add a step', 'Basamak ekle')}</span></p><p class="note">${icon('check')}<span>${L('Minus points never take a reached reward or character away. Only you can, on the Overview tab.', 'Eksi puan, kazanılmış bir ödülü ya da karakteri geri almaz. Bunu sadece siz yapabilirsiniz: Genel bakış sekmesinden.')}</span></p><p class="row qrow"><span class="chip chip--todo">${L('Question', 'Soru')}</span><label class="inline">${L('After the last step, a new reward every', 'Son basamaktan sonra her')} <span class="input input--num">—</span> ${L('points', 'puanda yeni bir ödül')}</label></p>`);
  }
  function library(u, narrow) {
    const useChips = (c) => c.use.map((cl) => `<span class="chip chip--cls">${cl} · ${c.open === -1 ? L('start', 'başlangıç') : L(`at ${LADDER[c.open].n}`, `${LADDER[c.open].n} puanda`)}</span>`).join('');
    const item = (c) => `<li class="lib__it">${charSvg(c, 84)}<b>${cname(c)}</b><span class="lib__use">${useChips(c)}</span><small class="muted">${L(`${c.n} children use it`, `${c.n} çocuk kullanıyor`)}</small><span class="lib__acts"><span class="btn btn--small">${L('Classes', 'Sınıflar')}</span><span class="btn btn--small" role="img" ${A('Archive', 'Arşivle')}>${icon('archive')}</span></span></li>`;
    const staged = CHARS.filter((c) => c.stage);
    const stage = `<li class="lib__it lib__stage"><span class="lib__sh">${icon('layers')}<b>${L('In stages: “Little tree”', 'Aşamalı: “Küçük ağaç”')}</b></span><ol class="stages">${staged.map((c, i) => `<li>${i ? icon('arrow') : ''}<span class="stage">${charSvg(c, 72)}<b>${L(`Stage ${c.stage}`, `${c.stage}. aşama`)}</b><small class="muted">${cname(c)} · ${c.open === -1 ? L('start', 'başlangıç') : L(`at ${LADDER[c.open].n}`, `${LADDER[c.open].n} puanda`)}</small></span></li>`).join('')}</ol><span class="lib__use">${staged[0].use.map((cl) => `<span class="chip chip--cls">${cl}</span>`).join('')}</span><span class="lib__acts"><span class="btn btn--small">${L('Edit stages', 'Aşamaları düzenle')}</span><span class="btn btn--small">${L('Classes', 'Sınıflar')}</span></span></li>`;
    const ok = (yes, en, tr) => `<li>${icon(yes ? 'check' : 'close')}<span><b>${yes ? L('Fine:', 'Olur:') : L('Not allowed:', 'Olmaz:')}</b> ${L(en, tr)}</span></li>`;
    const upload = `<section class="upbox" ${A('Upload pictures', 'Resim yükle')}><h5>${icon('upload')} ${L('Upload pictures', 'Resim yükle')}</h5><ul class="okno">${ok(true, 'drawings, cartoon and game characters, animals, things', 'çizimler, çizgi film ve oyun karakterleri, hayvanlar, eşyalar')}${ok(false, 'photos of real children or of private people; names, the school, an address', 'gerçek çocukların ya da özel kişilerin fotoğrafları; isimler, okul, adres')}</ul><label class="tick"><input type="checkbox" ${u.tick ? 'checked' : ''} ${B(u, 'libTick')}><span>${L('These pictures show no real child and no private person.', 'Bu resimlerde gerçek bir çocuk ya da özel bir kişi yok.')}</span></label><p class="row"><button type="button" class="btn btn--primary" ${B(u, 'libUp', u.tick ? '' : 'aria-disabled="true"')}>${icon('image')}${L('Choose pictures', 'Resimleri seç')}</button><span class="muted small">${L('JPG, PNG or WebP. Shown as a square.', 'JPG, PNG ya da WebP. Kare olarak gösterilir.')}</span></p>${u.tick ? '' : `<p class="muted small">${L('Tick the box first.', 'Önce kutuyu işaretleyin.')}</p>`}</section>`;
    const filter = `<div class="row" role="group" ${A('Show the characters of a class', 'Bir sınıfın karakterlerini göster')}><span class="re-l">${L('Show:', 'Göster:')}</span><span class="btn btn--small" aria-pressed="true">${L('All my classes', 'Bütün sınıflarım')}</span>${CLASSES.map((c) => `<span class="btn btn--small" aria-pressed="false">${c} ${L('English', 'İngilizce')}</span>`).join('')}</div>`;
    return `<div class="area ${narrow ? 'area--n' : ''}"><h4 class="area__h">${icon('image', 'ic--accent')}${L('My characters · Sevgi Toprak', 'Karakterlerim · Sevgi Toprak')}<span class="savebadge savebadge--off">${icon('lock')}${L('Teacher area (PIN)', 'Öğretmen alanı (PIN)')}</span></h4><p class="note">${icon('users')}<span>${L('One library for you; every class of yours can use these pictures. Each class chooses which ones in “Rewards”.', 'Kütüphane size ait; bütün sınıflarınız bu resimleri kullanabilir. Hangilerini kullanacağını her sınıf “Ödül basamakları”nda seçer.')}</span></p>${upload}<div class="area__acts"><span class="btn">${icon('layers')}${L('Make a character in stages', 'Aşamalı karakter oluştur')}</span></div>${filter}<ul class="lib">${stage}${CHARS.filter((c) => !c.stage).slice(0, narrow ? 4 : 7).map(item).join('')}</ul><h5>${icon('archive')} ${L('Archived (1)', 'Arşivlenenler (1)')}</h5><ul class="lib"><li class="lib__it lib__it--arch">${charSvg(ARCHIVED, 84)}<b>${cname(ARCHIVED)}</b><small class="muted">${L('Cannot be chosen any more. 2 children who have it keep it.', 'Artık seçilemez. Kullanan 2 çocukta kalır.')}</small><span class="lib__acts"><span class="btn btn--small">${L('Bring back', 'Geri getir')}</span><span class="btn btn--small">${icon('trash')}${L('Delete', 'Sil')}</span></span></li></ul></div>`;
  }
  function privList(u, narrow) {
    const row = (p) => {
      const k = kid(p.kid);
      let acts, sub;
      if (p.state === 'owed') {
        sub = L(`reached on ${p.reached.en}`, `${p.reached.tr} günü ulaştı`);
        acts = u.planning === p.id
          ? `<span class="days" role="group" ${A('Choose a day', 'Bir gün seçin')}>${DAYS.map((d, i) => `<button type="button" class="btn btn--small" ${B(u, 'day', `data-n="${i}"`, `d${i}`)}>${L(d.en, d.tr)}</button>`).join('')}<button type="button" class="btn btn--small btn--ghost" ${B(u, 'planCancel')}>${L('Cancel', 'Vazgeç')}</button></span>`
          : `<button type="button" class="btn btn--small btn--primary" ${B(u, 'plan', `data-n="${p.id}"`, `pl${p.id}`)}>${icon('calendar')}${L('Plan a day', 'Gün planla')}</button><button type="button" class="btn btn--small" ${B(u, 'done', `data-n="${p.id}"`, `dn${p.id}`)}>${icon('check')}${L('Done', 'Yapıldı')}</button>`;
      } else if (p.state === 'planned') {
        sub = `${icon('calendar')} <b>${L(DAYS[p.day].en, DAYS[p.day].tr)}</b>`;
        acts = `<button type="button" class="btn btn--small btn--primary" ${B(u, 'done', `data-n="${p.id}"`, `dn${p.id}`)}>${icon('check')}${L('Done', 'Yapıldı')}</button><button type="button" class="btn btn--small" ${B(u, 'unplan', `data-n="${p.id}"`, `up${p.id}`)}>${L('Change the day', 'Günü değiştir')}</button>`;
      } else {
        sub = `${icon('check')} ${L(`done on ${p.when.en}`, `${p.when.tr} günü yapıldı`)}`;
        acts = `<button type="button" class="btn btn--small btn--ghost" ${B(u, 'undone', `data-n="${p.id}"`, `ud${p.id}`)}>${L('Not done after all', 'Yapılmadı, geri al')}</button>`;
      }
      return `<li class="q-row">${pic(k, 40)}<span><b>${esc(k.name)}</b> · ${L(LADDER[p.step].en, LADDER[p.step].tr)}<br><span class="muted small">${sub}</span></span><span class="q-acts">${acts}</span></li>`;
    };
    const sec = (state, ic, en, tr, emptyEn, emptyTr) => {
      const ps = S.priv.filter((p) => p.state === state);
      return `<section class="q"><h5>${icon(ic)} ${L(en, tr)} (${ps.length})</h5><ul>${ps.map(row).join('') || `<li class="muted">${L(emptyEn, emptyTr)}</li>`}</ul></section>`;
    };
    return area('priv', narrow, `<p class="note">${icon('gift')}<span>${L('A child who reaches a privilege step comes here. You decide the day and tick it off.', 'Ayrıcalık basamağına ulaşan çocuk bu listeye gelir. Günü siz belirler, yapılınca işaretlersiniz.')}</span></p>${sec('owed', 'clock', 'Waiting', 'Bekleyenler', 'Nobody is waiting.', 'Bekleyen yok.')}${sec('planned', 'calendar', 'Planned', 'Planlananlar', 'Nothing planned.', 'Planlanan yok.')}${sec('done', 'check', 'Done', 'Yapılanlar', 'Nothing done yet.', 'Henüz yapılan yok.')}`);
  }
  const takeable = (k) => [...[...k.sets].sort().map((s) => ({ what: 'set', key: `s${s}`, step: s })), ...S.priv.filter((p) => p.kid === k.id && (p.state === 'owed' || p.state === 'planned')).map((p) => ({ what: 'priv', key: `p${p.id}`, pid: p.id, step: p.step }))];
  const takeName = (t) => (t.what === 'set' ? L(`The characters of ${LADDER[t.step].n} points`, `${LADDER[t.step].n} puanın karakterleri`) : L(`Privilege: ${LADDER[t.step].en}`, `Ayrıcalık: ${LADDER[t.step].tr}`));
  function overviewDialog(u) {
    const d = u.dlg;
    const keep = `<p class="note">${icon('check')}<span>${L('Characters and rewards already reached stay.', 'Kazanılmış karakterler ve ödüller kalır.')}</span></p>`;
    const restart = `<label class="tick"><input type="checkbox" ${d.restart ? 'checked' : ''} ${B(u, 'dlgRestart')}><span>${L('Start the reward steps again too (privileges can be earned again)', 'Ödül basamakları da baştan başlasın (ayrıcalıklar yeniden kazanılabilir)')}</span></label>`;
    const btns = (en, tr, danger = true) => `<p class="row"><button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" ${B(u, 'dlgOk')}>${L(en, tr)}</button><button type="button" class="btn" ${B(u, 'dlgCancel')}>${L('Cancel', 'Vazgeç')}</button></p>`;
    let body;
    if (d.type === 'reset') {
      const k = kid(d.id);
      body = `<h5>${icon('reset')} ${esc(k.name)} · ${L('reset points', 'puanı sıfırla')}</h5><p>${L(`The total goes from <b>${k.pts}</b> to <b>0</b>.`, `Toplam <b>${k.pts}</b> puandan <b>0</b>’a iner.`)}</p>${keep}${restart}${btns('Reset points', 'Puanı sıfırla')}`;
    } else if (d.type === 'resetAll') {
      body = `<h5>${icon('reset')} ${L('Reset the whole class', 'Bütün sınıfı sıfırla')}</h5><p>${L('The total of all <b>19</b> children goes to <b>0</b>.', '<b>19</b> çocuğun hepsinin toplamı <b>0</b> olur.')}</p>${keep}${restart}${btns('Reset 19 children', '19 çocuğu sıfırla')}`;
    } else {
      const k = kid(d.id);
      const opts = takeable(k).map((t) => `<label class="tick"><input type="radio" name="take-${u.id}" ${d.pick === t.key ? 'checked' : ''} ${B(u, 'takePick', `data-n="${t.key}"`, `tk-${t.key}`)}><span>${takeName(t)}</span></label>`).join('');
      body = `<h5>${icon('hand')} ${esc(k.name)} · ${L('take a reward away', 'bir ödülü geri al')}</h5><div role="radiogroup" ${A('What to take away', 'Ne geri alınacak')}>${opts}</div><label><span class="re-l">${L('Reason (only you see it)', 'Sebep (sadece siz görürsünüz)')}</span><input class="input" type="text" data-reason="${u.id}" value="${esc(d.reason || '')}" autocomplete="off"></label>${d.err ? `<p class="err">${icon('close')}${L('Choose what to take away and write a reason.', 'Neyin geri alınacağını seçin ve bir sebep yazın.')}</p>` : ''}<p class="muted small">${L('The points do not change. You can give it back later.', 'Puan değişmez. Sonra geri verebilirsiniz.')}</p>${btns('Take away', 'Ödülü geri al')}`;
    }
    return `<div class="panel" role="dialog" aria-modal="true" ${A('Confirm', 'Onay')}>${body}</div>`;
  }
  function overview(u, narrow) {
    const rows = S.kids.map((k) => {
      const c = k.char ? chr(k.char) : null;
      const chips = [...k.reached].sort().map((i) => {
        const st = LADDER[i];
        if (st.type === 'char') return k.sets.has(i) ? stateChip('image', `${st.n}: characters`, `${st.n}: karakterler`, 'chip--ok') : '';
        const p = S.priv.find((x) => x.kid === k.id && x.step === i && x.state !== 'taken');
        if (!p) return '';
        return p.state === 'done' ? stateChip('check', `${st.n}: privilege done`, `${st.n}: ayrıcalık yapıldı`, 'chip--ok') : p.state === 'planned' ? stateChip('calendar', `${st.n}: privilege planned`, `${st.n}: ayrıcalık planlandı`, 'chip--path') : stateChip('clock', `${st.n}: privilege waiting`, `${st.n}: ayrıcalık bekliyor`, 'chip--todo');
      }).join('');
      const taken = k.taken.map((t, i) => `<span class="taken">${icon('hand')}<span>${L('Taken away:', 'Ödül geri alındı:')} ${takeName(t)} · <i>${esc(t.reason)}</i></span><button type="button" class="btn btn--small" ${B(u, 'giveBack', `data-kid="${esc(k.id)}" data-n="${i}"`, `gb-${k.id}-${i}`)}>${L('Give back', 'Geri ver')}</button></span>`).join('');
      const can = takeable(k).length > 0;
      return `<li class="ov-row">${pic(k, 44)}<span class="ov-n"><b>${esc(k.name)}</b><small class="muted">${c ? cname(c) : L('no character yet', 'karakter seçmedi')}</small></span><span class="ov-p">${pts(k, 18)}</span><span class="ov-r">${chips || `<span class="muted small">${L('no reward yet', 'henüz ödül yok')}</span>`}${taken}</span><span class="q-acts"><button type="button" class="btn btn--small" ${B(u, 'reset', `data-kid="${esc(k.id)}"`, `rs-${k.id}`)}>${icon('reset')}${L('Reset', 'Sıfırla')}</button><button type="button" class="btn btn--small" ${B(u, 'take', `data-kid="${esc(k.id)}" ${can ? '' : 'aria-disabled="true"'}`, `ta-${k.id}`)}>${icon('hand')}${L('Take away', 'Ödül geri al')}</button></span></li>`;
    }).join('');
    const hist = [...S.hist].reverse().slice(0, narrow ? 6 : 9).map((h) => {
      const what = h.kind === 'reset'
        ? `${icon('reset')} ${names(h.ids)}: ${L('points reset', 'puan sıfırlandı')}${h.ids.length === 1 ? ` (${h.before[0][1]} → 0)` : ''}`
        : `${icon(RULES[h.r].v < 0 ? 'minus' : 'plus')} ${recLine(h)}`;
      const state = h.off ? `<span class="chip">${icon('close')}${L('Voided', 'Geçersiz sayıldı')}</span>` : `<button type="button" class="btn btn--small" ${B(u, 'void', `data-n="${h.n}"`, `v${h.n}`)}>${h.kind ? L('Undo reset', 'Sıfırlamayı geri al') : L('Void', 'Geçersiz say')}</button>`;
      return `<li class="q-row ${h.off ? 'is-void' : ''}"><small class="muted ov-t">${L(h.t.en, h.t.tr)}</small><span class="ov-w">${what}</span><span class="q-acts">${state}</span></li>`;
    }).join('');
    return area('over', narrow, `${u.dlg ? overviewDialog(u) : ''}<div class="area__acts"><span class="muted">${icon('users')} ${L('Name order. This list cannot be sorted by points.', 'İsim sırasıyla. Bu liste puana göre sıralanamaz.')}</span><button type="button" class="btn ov-all" ${B(u, 'resetAll')}>${icon('reset')}${L('Reset the whole class', 'Bütün sınıfı sıfırla')}</button></div><ul class="ov">${rows}</ul><h5>${icon('clock')} ${L('History of points', 'Puan geçmişi')}</h5><ul class="q ov-hist">${hist}</ul><p class="muted small">${L('Voiding a line takes its points back and keeps the line, crossed out. A reward reached with those points stays unless you take it away.', 'Bir satırı geçersiz saymak puanını geri alır; satır üstü çizili kalır. O puanla kazanılan ödül, siz geri almadıkça kalır.')}</p>`);
  }

  // ------------------------------------------------------------------ actions
  function give(u, ri) {
    const ids = [...u.sel];
    if (!ids.length) return;
    const rule = RULES[ri];
    const rec = { n: ++S.seq, ids, r: ri, t: T.now, lesson: true, inst: u.id, per: [] };
    const cele = [];
    ids.forEach((id) => {
      const k = kid(id);
      const per = { id, before: k.pts, steps: [], sets: [], privs: [], prevChar: k.char, prevPending: k.pending };
      k.pts = Math.max(0, k.pts + rule.v); // a total is never shown below 0 (proposed)
      LADDER.forEach((st, i) => {
        if (k.pts < st.n || k.reached.has(i)) return;
        k.reached.add(i);
        per.steps.push(i);
        if (st.type === 'priv') {
          const p = { id: ++S.seq, kid: id, step: i, state: 'owed', reached: { en: '30 November', tr: '30 Kasım' } };
          S.priv.push(p);
          per.privs.push(p.id);
          cele.push({ id, step: i });
        } else if (!k.sets.has(i)) {
          k.sets.add(i);
          per.sets.push(i);
          k.pending = true;
          cele.push({ id, step: i });
        }
      });
      per.d = k.pts - per.before;
      rec.per.push(per);
    });
    S.hist.push(rec);
    u.msg = { neg: rule.v < 0, html: `${icon(rule.v < 0 ? 'minus' : 'check')}<span>${recLine(rec)}</span>` };
    u.sel = new Set();
    u.cele = cele;
  }
  /** Take a line back. `full` (Undo, within minutes) also takes back what that give reached; a later void does not. */
  function takeBack(h, full) {
    if (!h || h.off) return;
    if (h.kind === 'reset') {
      h.before.forEach(([id, p, reached]) => { const k = kid(id); k.pts = p; k.reached = new Set(reached); });
    } else {
      h.ids.forEach((id) => {
        const k = kid(id);
        const per = h.per ? h.per.find((x) => x.id === id) : null;
        k.pts = Math.max(0, k.pts - (per ? per.d : RULES[h.r].v));
        if (!full || !per) return;
        per.steps.forEach((i) => k.reached.delete(i));
        per.sets.forEach((i) => k.sets.delete(i));
        S.priv = S.priv.filter((p) => !per.privs.includes(p.id));
        if (per.sets.length) { k.pending = per.prevPending; if (!openChars(k).some((c) => c.id === k.char)) k.char = per.prevChar; }
      });
    }
    h.off = true;
  }
  function reset(ids, restart) {
    const before = ids.map((id) => { const k = kid(id); return [id, k.pts, [...k.reached]]; });
    ids.forEach((id) => { const k = kid(id); k.pts = 0; if (restart) k.reached = new Set(); });
    S.hist.push({ n: ++S.seq, kind: 'reset', ids, before, t: T.now });
  }
  function takeAway(u) {
    const d = u.dlg;
    const k = kid(d.id);
    const t = takeable(k).find((x) => x.key === d.pick);
    if (!t || !(d.reason || '').trim()) { d.err = true; return; }
    if (t.what === 'set') {
      k.sets.delete(t.step);
      if (!openChars(k).some((c) => c.id === k.char)) { t.char = k.char; k.char = openChars(k)[0].id; }
    } else {
      const p = S.priv.find((x) => x.id === t.pid);
      t.prev = p.state;
      p.state = 'taken';
    }
    k.taken.push({ ...t, reason: d.reason.trim() });
    u.dlg = null;
  }
  function giveBack(k, i) {
    const [t] = k.taken.splice(i, 1);
    if (t.what === 'set') { k.sets.add(t.step); if (t.char) k.char = t.char; } else S.priv.find((x) => x.id === t.pid).state = t.prev;
  }

  // ------------------------------------------------------------------ render
  function overlayOf(u) {
    if (u.choose) return chooser(u);
    if (u.cele.length) return celebration(u, u.cele[0]);
    if (u.card) return cardDialog(u);
    return '';
  }
  function render(id) {
    const u = U[id];
    const el = document.querySelector(`[data-pinst="${id}"]`);
    const narrow = u.form === 'phone';
    const fk = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : null;
    if (u.kind === 'board') el.querySelector('.scaler__in').innerHTML = board(u, overlayOf(u) || (u.open ? `<div class="dockview gv-host">${giveScreen(u)}</div>` : ''));
    else if (u.kind === 'give') el.innerHTML = overlayOf(u) || giveScreen(u);
    else if (u.kind === 'student') el.innerHTML = studentPage(u);
    else if (u.kind === 'priv') el.innerHTML = privList(u, narrow);
    else if (u.kind === 'over') el.innerHTML = overview(u, narrow);
    else if (u.kind === 'lib') el.innerHTML = library(u, narrow);
    M.applyLabels(el);
    $$(`[data-for="${id}"]`).forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.v === 'show') === u.showMinus)));
    const again = fk && el.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (again) again.focus({ preventScroll: true });
    else if (fk && fk.startsWith(`${id}-`)) { const f = el.querySelector('.cele button, .panel button, .cardlg button, button'); if (f) f.focus({ preventScroll: true }); }
  }
  const renderAll = () => Object.keys(U).forEach(render);

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-reset]')) { initState(); initUI(); renderAll(); return; }
    const t = e.target.closest('[data-g]');
    if (!t || !U[t.dataset.i] || t.getAttribute('aria-disabled') === 'true') return;
    const u = U[t.dataset.i];
    const n = t.dataset.n;
    const k = t.dataset.kid ? kid(t.dataset.kid) : null;
    switch (t.dataset.g) {
      case 'open': u.open = true; u.msg = null; break;
      case 'close': u.open = false; u.sel = new Set(); u.showList = false; break;
      case 'pick': if (u.sel.has(k.id)) u.sel.delete(k.id); else u.sel.add(k.id); break;
      case 'all': u.sel = isAll([...u.sel]) ? new Set() : new Set(S.kids.map((x) => x.id)); break;
      case 'group': { const g = GROUPS[+n]; const all = g.every((x) => u.sel.has(x)); g.forEach((x) => (all ? u.sel.delete(x) : u.sel.add(x))); break; }
      case 'tab': u.tab = n; break;
      case 'rule': give(u, +n); break;
      case 'undo': takeBack(S.hist.find((h) => h.n === +n), true); u.msg = { neg: false, html: `${icon('undo')}<span>${L('Taken back. Nothing else changed.', 'Geri alındı. Başka hiçbir şey değişmedi.')}</span>` }; break;
      case 'list': u.showList = !u.showList; break;
      case 'celeClose': u.cele.shift(); break;
      case 'chooseNow': u.choose = { id: u.cele.shift().id, pick: null }; break;
      case 'chPick': u.choose.pick = n; break;
      case 'chOk': { const c = kid(u.choose.id); c.char = u.choose.pick || c.char; c.pending = false; u.choose = null; break; }
      case 'chCancel': u.choose = null; break;
      case 'card': u.card = k.id; break;
      case 'cardClose': u.card = null; break;
      case 'cardChoose': u.choose = { id: u.card, pick: null }; u.card = null; break;
      case 'spPick': { const me = kid(ME); me.char = n; me.pending = false; break; }
      case 'spMinus': u.showMinus = t.dataset.v === 'show'; break;
      case 'plan': u.planning = +n; break;
      case 'planCancel': u.planning = null; break;
      case 'day': { const p = S.priv.find((x) => x.id === u.planning); p.state = 'planned'; p.day = +n; u.planning = null; break; }
      case 'unplan': { const p = S.priv.find((x) => x.id === +n); p.state = 'owed'; u.planning = p.id; break; }
      case 'done': { const p = S.priv.find((x) => x.id === +n); p.state = 'done'; p.when = { en: '30 November', tr: '30 Kasım' }; break; }
      case 'undone': S.priv.find((x) => x.id === +n).state = 'owed'; break;
      case 'reset': u.dlg = { type: 'reset', id: k.id, restart: false }; break;
      case 'resetAll': u.dlg = { type: 'resetAll', restart: false }; break;
      case 'take': u.dlg = { type: 'take', id: k.id, pick: null, reason: '' }; break;
      case 'takePick': u.dlg.pick = n; break;
      case 'dlgRestart': u.dlg.restart = t.checked; break;
      case 'dlgCancel': u.dlg = null; break;
      case 'dlgOk':
        if (u.dlg.type === 'take') takeAway(u);
        else { reset(u.dlg.type === 'reset' ? [u.dlg.id] : S.kids.map((x) => x.id), u.dlg.restart); u.dlg = null; }
        break;
      case 'giveBack': giveBack(k, +n); break;
      case 'void': takeBack(S.hist.find((h) => h.n === +n), false); break;
      case 'libTick': u.tick = t.checked; break;
      case 'libUp': break;
      default: return;
    }
    renderAll();
  });
  document.addEventListener('input', (e) => {
    const id = e.target.dataset ? e.target.dataset.reason : null;
    if (id && U[id] && U[id].dlg) U[id].dlg.reason = e.target.value;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const el = e.target.closest && e.target.closest('[data-pinst]');
    if (!el) return;
    const u = U[el.dataset.pinst];
    if (u.choose) u.choose = null; else if (u.cele.length) u.cele.shift(); else if (u.card) u.card = null; else if (u.dlg) u.dlg = null; else if (u.showList) u.showList = false; else if (u.kind === 'board') u.open = false;
    renderAll();
  });

  // ------------------------------------------------------------------ still frames (pictures, described by their captions)
  const frame = (w, h, inner) => `<div class="scaler" inert data-w="${w}" data-h="${h}"><div class="scaler__in" style="width:${w}px;height:${h}px">${inner}</div></div>`;
  function withState(patch, fn) {
    const saved = S;
    S = { ...S, kids: S.kids.map((k) => ({ ...k, reached: new Set(k.reached), sets: new Set(k.sets), taken: [...k.taken] })), priv: S.priv.map((p) => ({ ...p })), hist: S.hist.map((h) => ({ ...h })) };
    patch(S);
    const out = fn();
    S = saved;
    return out;
  }
  const reach = (name, step) => (s) => {
    const k = s.kids.find((x) => x.id === name);
    k.pts = LADDER[step].n;
    k.reached.add(step);
    if (LADDER[step].type === 'char') { k.sets.add(step); k.pending = true; }
    s.hist.push({ n: 99, ids: [name], r: 6, t: T.now, lesson: true });
  };
  const minus = (s) => { s.kids.filter((k) => ['Çınar', 'Mert'].includes(k.id)).forEach((k) => { k.pts -= 1; }); s.hist.push({ n: 98, ids: ['Çınar', 'Mert'], r: 8, t: T.now, lesson: true }); };
  const still = fresh('still', 'board', 'desk');
  const cardRow = (list, mode) => `<ul class="sg__cards pg__cards cardrow">${list.map((n) => pcard(S.kids.find((k) => k.id === n), null, false, mode)).join('')}</ul>`;
  const four = (s) => { s.hist.push({ n: 97, ids: ['Çınar'], r: 8, t: T.now }); };
  const STILLS = {
    boardMinus: () => withState(minus, () => frame(1920, 1080, board(null))),
    cards: () => withState((s) => { reach('Defne', 0)(s); }, () => cardRow(['Asya', 'Defne'], 'replace')) + withState(four, () => cardRow(['Çınar', 'Ömer Faruk'], 'replace')),
    cardsBeside: () => withState((s) => { reach('Defne', 0)(s); }, () => cardRow(['Asya', 'Defne'], 'beside')) + withState(four, () => cardRow(['Çınar', 'Ömer Faruk'], 'beside')),
    grid720: () => withState(minus, () => frame(1248, 357, grid(null, true))),
    gridPhone: () => withState(minus, () => `<div class="phone phone--sm"><div class="ph-top"><b>3-A ${L('English', 'İngilizce')}</b><span class="savebadge">${icon('check')}${L('Saved', 'Kaydedildi')}</span></div><ul class="pg__phone">${S.kids.map((k) => pcard(k, null, true)).join('')}</ul><div class="ph-bar"><span class="btn btn--primary">${icon('star')}${L('Points and achievements', 'Puan ve başarı')}</span></div></div>`),
    celeChar: () => withState(reach('Defne', 0), () => frame(1920, 1080, board(null, celebration(still, { id: 'Defne', step: 0 }, 'full')))),
    celeReduced: () => withState(reach('Defne', 0), () => frame(1920, 1080, board(null, celebration(still, { id: 'Defne', step: 0 }, 'reduced')))),
    chooser: () => withState(reach('Defne', 0), () => { still.choose = { id: 'Defne', pick: 'cloud' }; const out = frame(1920, 1080, board(null, chooser(still))); still.choose = null; return out; }),
    celePriv: () => withState(reach('İpek', 1), () => frame(1920, 1080, board(null, celebration(still, { id: 'İpek', step: 1 }, 'full')))),
    card: () => { still.card = 'Ege'; const out = frame(1920, 1080, board(null, cardDialog(still))); still.card = null; return out; },
    rules: () => `<div class="desk">${rulesEditor(false)}</div>`,
    rulesPhone: () => `<div class="phone">${rulesEditor(true)}</div>`,
    ladder: () => `<div class="desk">${ladderEditor(false)}</div>`,
    ladderPhone: () => `<div class="phone">${ladderEditor(true)}</div>`,
  };

  // ------------------------------------------------------------------ start
  function setTitle() { document.title = document.documentElement.lang === 'tr' ? 'Sınıf Puanları · taslaklar' : 'Class Points · mockups'; }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-set-lang]')) setTitle(); });
  initState();
  initUI();
  $$('[data-pinst]').forEach((el) => {
    if (el.dataset.kind === 'board') { el.classList.add('scaler'); el.dataset.w = 1920; el.dataset.h = 1080; el.innerHTML = '<div class="scaler__in"></div>'; }
  });
  renderAll();
  $$('[data-pstill]').forEach((el) => { el.innerHTML = STILLS[el.dataset.pstill](); });
  M.applyLabels(document);
  M.scaleAll();
  setTitle();
})();
