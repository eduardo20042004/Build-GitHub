'use strict';

var API = 'https://api.github.com';
var API_VER = '2022-11-28';
var WF_PATH = '.github/workflows/build-apk.yml';

// Workflow instalado no repositorio do projeto escolhido. Corre com o
// GITHUB_TOKEN desse repositorio, por isso nao precisa de segredos na app
// e funciona tambem em repositorios privados.
var WORKFLOW = [
"name: build-apk",
"on:",
"  workflow_dispatch:",
"permissions:",
"  contents: write",
"jobs:",
"  build:",
"    name: assembleDebug",
"    runs-on: ubuntu-latest",
"    timeout-minutes: 45",
"    steps:",
"      - name: Checkout",
"        uses: actions/checkout@v4",
"      - name: JDK 17",
"        uses: actions/setup-java@v4",
"        with:",
"          distribution: temurin",
"          java-version: \"17\"",
"      - name: Android SDK",
"        uses: android-actions/setup-android@v3",
"      - name: Gradle",
"        uses: gradle/actions/setup-gradle@v3",
"        with:",
"          gradle-version: \"8.7\"",
"      - name: assembleDebug",
"        run: |",
"          if [ -x ./gradlew ]; then chmod +x gradlew; ./gradlew assembleDebug --no-daemon --stacktrace; else gradle assembleDebug --no-daemon --stacktrace; fi",
"      - name: Collect APKs",
"        run: |",
"          mkdir -p out",
"          find . -name '*.apk' -not -path './out/*' -print0 | while IFS= read -r -d '' f; do cp \"$f\" \"out/$(printf '%s' \"$f\" | tr '/' '_')\"; done",
"          ls -la out",
"          ls out | grep -q .apk",
"      - name: Publish APK release",
"        uses: softprops/action-gh-release@v2",
"        with:",
"          tag_name: apk-${{ github.run_number }}",
"          name: APK build ${{ github.run_number }}",
"          prerelease: true",
"          files: out/*.apk",
"          body: |",
"            APK compilado pelo Build-GitHub, assinatura debug (instalavel).",
"            Commit: ${{ github.sha }}",
""
].join('\n');

var S = {
  token: '', user: null, projects: [], tab: 'home', filter: 'all', query: '',
  busy: false, err: null, scanned: 0, sel: '', builds: {}, sheet: null, diag: null, rate: null
};

var bridge = null;
try { bridge = window.Native || null; } catch (e) { bridge = null; }

var $ = function (sel) { return document.querySelector(sel); };
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
var mb = function (n) { return n ? (n / 1048576).toFixed(1) + ' MB' : '-'; };
var esc = function (v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};

function readToken() { try { return bridge ? (bridge.getToken() || '') : (localStorage.getItem('gh_token') || ''); } catch (e) { return ''; } }
function writeToken(t) { try { if (bridge) { bridge.setToken(t); } else { localStorage.setItem('gh_token', t); } } catch (e) { } }
function dropToken() { try { if (bridge) { bridge.clearToken(); } else { localStorage.removeItem('gh_token'); } } catch (e) { } }
function appVersion() { try { return bridge ? bridge.appVersion() : '0.2.0'; } catch (e) { return '0.2.0'; } }
function openExt(url) { try { if (bridge) { bridge.openExternal(url); return; } } catch (e) { } window.open(url, '_blank'); }

function toast(msg) {
  var el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(function () { el.hidden = true; }, 3600);
}

async function gh(path, opts) {
  var o = opts || {};
  var headers = { 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': API_VER };
  if (S.token) headers['Authorization'] = 'Bearer ' + S.token;
  var extra = o.headers || {};
  Object.keys(extra).forEach(function (k) { headers[k] = extra[k]; });
  var res = await fetch(API + path, { method: o.method || 'GET', headers: headers, body: o.body });
  if (!res.ok) {
    var detail = '';
    try { var j = await res.json(); detail = j.message || ''; } catch (e) { }
    var msg = res.status === 401 ? 'Token invalido ou sem permissoes' : (detail || ('Erro HTTP ' + res.status));
    var err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  var ct = res.headers.get('content-type') || '';
  return ct.indexOf('json') >= 0 ? res.json() : res.text();
}

var I = {
  folder: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.7' stroke-linejoin='round'><path d='M3.5 7.5h6l2 2h9v9.5h-17z'/></svg>",
  repo: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.7'><circle cx='12' cy='12' r='8.5'/><path d='M8.5 9c1.4 3 2.4 3 3.5 0M8.5 15c1.4-3 2.4-3 3.5 0'/></svg>",
  open: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round'><path d='M14 4h6v6M20 4l-8.5 8.5M18 14v5.5H4.5V6H10'/></svg>",
  play: "<svg viewBox='0 0 24 24' fill='currentColor'><path d='M8 5.5v13l11-6.5z'/></svg>",
  down: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'><path d='M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15'/></svg>",
  arrow: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.1' stroke-linecap='round'><path d='M9 5l7 7-7 7'/></svg>",
  gh: "<svg viewBox='0 0 24 24' fill='currentColor'><path d='M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.52 2.34 1.08 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.95 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.85-2.34 4.7-4.57 4.94.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2z'/></svg>",
  search: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round'><circle cx='11' cy='11' r='6.5'/><path d='M16 16l4 4'/></svg>",
  plus: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round'><path d='M12 5v14M5 12h14'/></svg>",
  lock: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.7'><rect x='5' y='10.5' width='14' height='10' rx='2.5'/><path d='M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5'/></svg>",
  check: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round'><path d='M5 12.5l4.5 4.5L19 7'/></svg>"
};

function pageTitle(title, sub) {
  return "<div class='page-title'><span class='bar'></span><h2>" + esc(title) + "</h2></div><p class='page-sub'>" + esc(sub) + "</p>";
}

function relTime(iso) {
  if (!iso) return '-';
  var d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 60) return 'agora';
  if (d < 3600) return Math.floor(d / 60) + ' min atras';
  if (d < 86400) return Math.floor(d / 3600) + ' h atras';
  return Math.floor(d / 86400) + ' d atras';
}

function B(full) {
  if (!S.builds[full]) S.builds[full] = { phase: 'idle', msg: '', run: null, apk: null, runs: null, since: 0 };
  return S.builds[full];
}

function busyPhase(st) { return st.phase === 'preparing' || st.phase === 'queued' || st.phase === 'running'; }

function phaseOf(st) {
  if (st.phase === 'success') return { label: 'APK pronto', cls: 'ok' };
  if (st.phase === 'failed') return { label: 'Build falhou', cls: 'err' };
  if (st.phase === 'error') return { label: 'Erro', cls: 'err' };
  if (busyPhase(st)) return { label: st.phase === 'running' ? 'A compilar' : 'Em fila', cls: 'warn' };
  if (st.run) return { label: 'Ultima: ' + (st.run.conclusion || st.run.status), cls: st.run.conclusion === 'success' ? 'ok' : 'err' };
  return { label: 'Sem builds nesta sessao', cls: 'idle' };
}

/* ---------- descoberta de projetos ---------- */

async function detect(repo) {
  var root;
  try { root = await gh('/repos/' + repo.full_name + '/contents/'); } catch (e) { return null; }
  if (!Array.isArray(root)) return null;
  var names = root.map(function (f) { return f.name; });
  var has = function (n) { return names.indexOf(n) >= 0; };
  var gradle = has('settings.gradle') || has('settings.gradle.kts') || (has('gradlew') && (has('build.gradle') || has('build.gradle.kts')));
  var flutter = has('pubspec.yaml') && has('android');
  if (!gradle && !flutter) return null;
  var modules = [];
  if (has('app')) modules.push('app');
  if (has('android')) modules.push('android');
  if (has('lib')) modules.push('lib');
  var kts = has('settings.gradle.kts') || has('build.gradle.kts');
  return {
    full: repo.full_name, name: repo.name, owner: repo.owner.login,
    framework: flutter ? 'Flutter (Android)' : (kts ? 'Android Gradle KTS' : 'Android Gradle'),
    kind: flutter ? 'flutter' : 'gradle',
    language: repo.language || 'n/d', branch: repo.default_branch,
    private: !!repo.private, url: repo.html_url, updated: repo.updated_at,
    wrapper: has('gradlew'), modules: modules.length ? modules : ['raiz']
  };
}

async function loadProjects() {
  S.busy = true;
  render();
  try {
    var repos = await gh('/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member');
    var queue = repos.slice(0, 60);
    S.scanned = queue.length;
    var found = [];
    var idx = 0;
    var worker = async function () {
      while (idx < queue.length) {
        var repo = queue[idx]; idx += 1;
        try { var p = await detect(repo); if (p) found.push(p); } catch (e) { }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    found.sort(function (a, b) { return new Date(b.updated) - new Date(a.updated); });
    S.projects = found;
    if (!S.sel && found.length) S.sel = found[0].full;
    S.err = null;
  } catch (e) {
    S.err = e.message;
    toast(e.message);
  }
  S.busy = false;
  render();
}

function selected() {
  if (!S.projects.length) return null;
  for (var i = 0; i < S.projects.length; i++) if (S.projects[i].full === S.sel) return S.projects[i];
  return S.projects[0];
}

function pick(full) {
  S.sel = full;
  try { localStorage.setItem('sel', full); } catch (e) { }
}

/* ---------- motor de build ---------- */

function b64s(s) { return btoa(unescape(encodeURIComponent(s))); }

async function ensureWorkflow(p) {
  try {
    await gh('/repos/' + p.full + '/contents/' + WF_PATH + '?ref=' + encodeURIComponent(p.branch));
    return true;
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  await gh('/repos/' + p.full + '/contents/' + WF_PATH, {
    method: 'PUT',
    body: JSON.stringify({
      message: 'ci: workflow de APK do Build-GitHub',
      content: b64s(WORKFLOW),
      branch: p.branch
    })
  });
  return false;
}

async function dispatchBuild(p) {
  var lastErr = null;
  for (var i = 0; i < 8; i++) {
    try {
      await gh('/repos/' + p.full + '/actions/workflows/build-apk.yml/dispatches', {
        method: 'POST',
        body: JSON.stringify({ ref: p.branch })
      });
      return true;
    } catch (e) {
      lastErr = e;
      if (e.status === 404 && i < 7) { await sleep(4000); continue; }
      throw e;
    }
  }
  throw lastErr;
}

async function startBuild(p) {
  var st = B(p.full);
  if (busyPhase(st)) { toast('Ja existe uma build em curso'); return; }
  pick(p.full);
  S.sheet = { full: p.full };
  st.phase = 'preparing';
  st.msg = 'A preparar workflow no repositorio...';
  st.run = null; st.apk = null; st.error = ''; st.since = Date.now();
  render();
  try {
    await ensureWorkflow(p);
    st.msg = 'A pedir a execucao ao GitHub Actions...';
    render();
    await dispatchBuild(p);
    st.since = Date.now();
    st.phase = 'queued';
    st.msg = 'Em fila no GitHub Actions';
    render();
    pollBuild(p);
  } catch (e) {
    st.phase = 'error';
    if (e.status === 403) st.msg = 'Sem permissao. O token precisa de Contents:write e Workflows:write neste repositorio.';
    else if (e.status === 404) st.msg = 'Repositorio ou Actions indisponiveis: ' + e.message;
    else st.msg = e.message || 'Falha ao iniciar a build';
    toast(st.msg);
    render();
  }
}

async function pollBuild(p) {
  var st = B(p.full);
  for (var i = 0; i < 100; i++) {
    await sleep(6000);
    if (!busyPhase(st)) return;
    var run = null;
    try {
      var d = await gh('/repos/' + p.full + '/actions/workflows/build-apk.yml/runs?per_page=5&event=workflow_dispatch');
      var list = (d && d.workflow_runs) || [];
      for (var k = 0; k < list.length; k++) {
        if (new Date(list[k].created_at).getTime() >= st.since - 90000) { run = list[k]; break; }
      }
    } catch (e) {
      st.msg = 'Sem acesso as execucoes: ' + e.message;
      render();
      continue;
    }
    if (!run) { st.phase = 'queued'; st.msg = 'Em fila (a aguardar runner)'; render(); continue; }
    st.run = {
      id: run.id, url: run.html_url, number: run.run_number, status: run.status,
      conclusion: run.conclusion, created: run.created_at, title: run.display_title
    };
    if (run.status === 'completed') {
      if (run.conclusion === 'success') {
        st.phase = 'success';
        st.msg = 'Build concluida';
        render();
        await findApk(p);
      } else {
        st.phase = 'failed';
        st.msg = 'Build terminou com ' + (run.conclusion || 'erro') + '. Abra o log para ver a causa.';
        render();
      }
      return;
    }
    st.phase = 'running';
    st.msg = 'A compilar no runner (' + run.status + ')';
    render();
  }
  st.phase = 'failed';
  st.msg = 'Tempo de espera esgotado. A execucao continua visivel no GitHub.';
  render();
}

async function findApk(p) {
  var st = B(p.full);
  if (!st.run) return;
  st.msg = 'A procurar o APK publicado...';
  render();
  for (var i = 0; i < 4; i++) {
    try {
      var rel = await gh('/repos/' + p.full + '/releases/tags/apk-' + st.run.number);
      var assets = (rel && rel.assets) || [];
      var apk = null;
      for (var k = 0; k < assets.length; k++) {
        if (/\.apk$/i.test(assets[k].name)) { apk = assets[k]; break; }
      }
      if (apk) {
        st.apk = {
          name: apk.name, size: apk.size, url: apk.browser_download_url,
          digest: apk.digest || '', release: rel.html_url
        };
        st.msg = 'APK disponivel: ' + apk.name + ' (' + mb(apk.size) + ')';
        render();
        return;
      }
    } catch (e) { }
    await sleep(5000);
  }
  st.msg = 'A build passou mas a release apk-' + st.run.number + ' nao apareceu. Ve o log da execucao.';
  render();
}

async function loadProjectRuns(p) {
  var st = B(p.full);
  try {
    var d = await gh('/repos/' + p.full + '/actions/workflows/build-apk.yml/runs?per_page=15');
    st.runs = (d && d.workflow_runs) || [];
  } catch (e) {
    st.runs = [];
    if (e.status !== 404) toast(e.message);
  }
  render();
}

async function runDiag() {
  var p = selected();
  var out = { at: Date.now(), rate: null, wf: null, last: null, rel: null, error: '' };
  try {
    var r = await gh('/rate_limit');
    out.rate = (r && r.resources && r.resources.core) || null;
  } catch (e) { out.error = e.message; }
  if (p) {
    try {
      await gh('/repos/' + p.full + '/contents/' + WF_PATH);
      out.wf = true;
    } catch (e) { out.wf = e.status === 404 ? false : null; }
    try {
      var runs = await gh('/repos/' + p.full + '/actions/workflows/build-apk.yml/runs?per_page=1');
      out.last = ((runs && runs.workflow_runs) || [])[0] || null;
    } catch (e) { }
    try {
      var rels = await gh('/repos/' + p.full + '/releases?per_page=5');
      var arr = Array.isArray(rels) ? rels : [];
      out.rel = arr.length ? arr[0] : null;
    } catch (e) { }
  }
  S.diag = out;
  render();
  toast('Diagnostico atualizado');
}

/* ---------- vistas ---------- */

function connectView() {
  return pageTitle('Conectar GitHub', 'O token fica cifrado no Keystore do Android, nunca no codigo.') +
    "<div class='card'>" +
    "<div class='card-head'><h3>Token de acesso (fine-grained)</h3></div>" +
    "<p style='color:var(--txt2);font-size:13px;margin:0 0 12px'>Permissoes necessarias: <b>Metadata</b> (leitura), <b>Contents</b> (leitura e escrita), <b>Actions</b> (leitura e escrita) e <b>Workflows</b> (escrita). Contents+Workflows sao usados para instalar o workflow de build no repositorio escolhido.</p>" +
    "<input id='token-input' class='input' type='password' placeholder='github_pat_...' autocomplete='off' spellcheck='false' />" +
    "<div class='actions'>" +
    "<button class='btn ghost' data-act='token-help'>Como criar</button>" +
    "<button class='btn primary' data-act='connect'>Conectar</button>" +
    "</div></div>" +
    "<div class='card'><div class='kv'><span>Armazenamento</span><span>Android Keystore (AES-256)</span></div>" +
    "<div class='kv'><span>Transmissao</span><span>HTTPS + API v2022-11-28</span></div>" +
    "<div class='kv'><span>Versao da app</span><span>" + esc(appVersion()) + "</span></div></div>";
}

function apkBlock(st) {
  if (st.apk) {
    return "<div class='actions' style='margin-top:10px'>" +
      "<button class='btn primary' data-act='download-apk' data-url='" + esc(st.apk.url) + "'>" + I.down + "Descarregar APK</button>" +
      "</div><div class='proj-meta'>" + esc(st.apk.name + ' - ' + mb(st.apk.size)) +
      (st.apk.digest ? "<span class='mono'>" + esc(st.apk.digest) + "</span>" : '') + "</div>";
  }
  if (st.run) {
    return "<div class='actions' style='margin-top:10px'>" +
      "<button class='btn ghost' data-act='open-run' data-url='" + esc(st.run.url) + "'>" + I.open + "Ver log #" + st.run.number + "</button>" +
      "</div>";
  }
  return '';
}

function currentCard(p) {
  var st = B(p.full);
  var ph = phaseOf(st);
  var busy = busyPhase(st);
  return "<div class='card'>" +
    "<div class='card-head'><h3>Projeto atual</h3><span class='mono'>" + esc(p.branch) + "</span></div>" +
    "<div class='proj-main'><div class='thumb'>" + I.folder + "</div><div style='flex:1;min-width:0'>" +
    "<div class='proj-name'>" + esc(p.name) + " <span class='badge " + (p.wrapper ? 'ok' : 'warn') + "'>" + (p.wrapper ? 'Wrapper' : 'Sem wrapper') + "</span></div>" +
    "<div class='proj-meta'>" + I.repo + "<span>" + esc(p.full) + "</span></div>" +
    "<div class='proj-state'><span class='dot " + ph.cls + "'></span>" + esc(ph.label) + "</div>" +
    (st.msg ? "<div class='proj-meta'>" + esc(st.msg) + "</div>" : '') +
    "<div class='chips'><span class='chip'>" + (p.private ? I.lock + 'Privado' : I.repo + 'Publico') + "</span>" +
    "<span class='chip'>" + I.folder + esc(p.framework) + "</span></div>" +
    "</div></div>" +
    apkBlock(st) +
    "<div class='actions'>" +
    "<button class='btn ghost' data-act='project' data-full='" + esc(p.full) + "'>Detalhes</button>" +
    "<button class='btn primary' data-act='build' data-full='" + esc(p.full) + "'" + (busy ? " style='opacity:.6'" : '') + ">" + I.play + (busy ? 'A compilar...' : 'Compilar APK') + "</button>" +
    "</div></div>";
}

function emptyCard(title, text, act, label) {
  return "<div class='empty'><div class='glyph'>" + I.gh + "</div><h4>" + esc(title) + "</h4><p>" + esc(text) + "</p>" +
    (act ? "<div class='actions' style='justify-content:center'><button class='btn primary small' data-act='" + act + "'>" + esc(label) + "</button></div>" : '') +
    "</div>";
}

function projectRow(p) {
  var st = B(p.full);
  var ph = phaseOf(st);
  var end = st.apk ? "<span class='badge ok'>APK</span>" : (busyPhase(st) ? "<span class='badge warn'>...</span>" : '');
  return "<button class='row' data-act='project' data-full='" + esc(p.full) + "'>" +
    "<span class='ico' style='color:var(--accent)'>" + I.folder + "</span>" +
    "<span class='grow'><span class='t'>" + esc(p.name) + "</span>" +
    "<span class='s'><span class='dot " + ph.cls + "'></span>" + esc(p.framework) + " - " + (p.private ? 'privado' : 'publico') + "</span></span>" +
    "<span class='end'>" + end + I.arrow + "</span></button>";
}

function homeView() {
  var p = selected();
  var recents = S.projects.slice(0, 4).map(projectRow).join('');
  if (!recents) {
    recents = S.busy
      ? "<div class='skel'></div><div class='skel'></div>"
      : emptyCard('Nenhum projeto Android ainda', 'Sincronize a conta para detetar repositorios com Gradle ou Flutter.', 'refresh', 'Sincronizar');
  }
  return pageTitle('Projetos Android', S.projects.length + ' projetos detetados em ' + S.scanned + ' repositorios') +
    (p ? currentCard(p) : emptyCard('Sem projeto selecionado', 'A conta esta ligada mas nenhum repositorio tem settings.gradle, gradlew nem pubspec.yaml + android/.', 'refresh', 'Analisar de novo')) +
    "<div class='section'><h3>Projetos recentes</h3><button class='link' data-act='tab' data-tab='projects'>Ver todos " + I.arrow + "</button></div>" + recents +
    "<div class='actions' style='margin-top:18px'>" +
    "<button class='btn ghost' data-act='refresh'>Sincronizar</button>" +
    "<button class='btn ghost' data-act='gh'>" + I.gh + "GitHub</button>" +
    (p ? "<button class='btn primary' data-act='build' data-full='" + esc(p.full) + "'>" + I.play + "Compilar</button>" : '') +
    "</div>";
}

function filteredProjects() {
  var q = S.query.trim().toLowerCase();
  return S.projects.filter(function (p) {
    if (S.filter === 'private' && !p.private) return false;
    if (S.filter === 'public' && p.private) return false;
    if (S.filter === 'gradle' && p.kind !== 'gradle') return false;
    if (S.filter === 'flutter' && p.kind !== 'flutter') return false;
    if (S.filter === 'nowrapper' && p.wrapper) return false;
    if (q && p.name.toLowerCase().indexOf(q) < 0 && p.full.toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
}

function projectsView() {
  var list = filteredProjects();
  var rows = list.map(projectRow).join('');
  if (!rows) {
    rows = S.busy
      ? "<div class='skel'></div><div class='skel'></div><div class='skel'></div>"
      : emptyCard('Sem projetos neste filtro', 'Ajuste a pesquisa ou sincronize a conta outra vez.', 'refresh', 'Sincronizar');
  }
  var pills = [['all', 'Todos'], ['gradle', 'Gradle'], ['flutter', 'Flutter'], ['private', 'Privados'], ['public', 'Publicos'], ['nowrapper', 'Sem wrapper']];
  return pageTitle('Projetos', S.projects.length + ' detetados em ' + S.scanned + ' repositorios') +
    "<div class='search'>" + I.search + "<input id='q' type='search' placeholder='Pesquisar projeto ou repo' value='" + esc(S.query) + "' /></div>" +
    "<div class='filters'>" + pills.map(function (p) {
      return "<button class='pill " + (S.filter === p[0] ? 'on' : '') + "' data-act='filter' data-filter='" + p[0] + "'>" + p[1] + "</button>";
    }).join('') + "</div>" +
    "<div class='actions' style='margin:0 0 12px'>" +
    "<button class='btn ghost small' data-act='refresh'>Sincronizar</button>" +
    "</div>" + rows;
}

function buildsView() {
  var p = selected();
  if (!p) return pageTitle('Builds', 'Nenhum projeto selecionado') + emptyCard('Escolha um projeto', 'As builds sao executadas no repositorio do projeto escolhido.', 'tab-projects', 'Ir para Projetos');
  var st = B(p.full);
  var runs = st.runs;
  var rows = '';
  if (runs && runs.length) {
    rows = runs.map(function (r) {
      var ok = r.conclusion === 'success';
      var cls = r.status !== 'completed' ? 'warn' : (ok ? 'ok' : 'err');
      var dur = r.run_started_at && r.updated_at ? Math.max(1, Math.round((new Date(r.updated_at) - new Date(r.run_started_at)) / 1000)) + 's' : '-';
      return "<button class='row' data-act='open-run' data-url='" + esc(r.html_url) + "'>" +
        "<span class='ico' style='color:" + (cls === 'ok' ? 'var(--ok)' : cls === 'err' ? 'var(--danger)' : 'var(--accent)') + "'>" + (ok ? I.check : I.play) + "</span>" +
        "<span class='grow'><span class='t'>#" + r.run_number + " " + esc(r.display_title || 'build') + "</span>" +
        "<span class='s'><span class='dot " + cls + "'></span>" + esc(r.conclusion || r.status) + " - " + esc(dur) + " - " + esc(relTime(r.created_at)) + "</span></span>" +
        "<span class='end'>" + I.arrow + "</span></button>";
    }).join('');
  } else if (runs === null) {
    rows = "<div class='skel'></div><div class='skel'></div>";
  } else {
    rows = emptyCard('Sem builds deste projeto', 'Toque em Compilar para correr o workflow build-apk.yml no repositorio ' + p.full + '.', 'build', 'Compilar agora');
  }
  return pageTitle('Builds', p.full + ' - workflow build-apk.yml') +
    "<div class='actions' style='margin:0 0 14px'>" +
    "<button class='btn ghost small' data-act='reload-runs'>Atualizar</button>" +
    "<button class='btn primary small' data-act='build' data-full='" + esc(p.full) + "'>" + I.play + "Nova build</button>" +
    "</div>" + rows;
}

function diagView() {
  var p = selected();
  var d = S.diag;
  if (!d) {
    return pageTitle('Diagnostico', 'Verificacoes reais sobre a conta, o token e o projeto escolhido') +
      emptyCard('Sem diagnostico ainda', 'Corre as verificacoes para ler o limite da API, o workflow e a ultima release.', 'diag', 'Executar diagnostico');
  }
  var rate = d.rate;
  var wf = d.wf === true ? 'instalado' : (d.wf === false ? 'nao existe (sera criado na 1a build)' : 'sem leitura');
  var rel = d.rel ? (d.rel.tag_name + ' - ' + (d.rel.assets || []).length + ' assets') : 'nenhuma';
  return pageTitle('Diagnostico', 'Verificacoes reais sobre a conta, o token e o projeto escolhido') +
    "<div class='card'>" +
    "<div class='kv'><span>Conta</span><span>" + (S.user ? esc(S.user.login) : 'nao conectada') + "</span></div>" +
    "<div class='kv'><span>Limite API</span><span>" + (rate ? rate.remaining + ' / ' + rate.limit + ' restantes' : 'indisponivel') + "</span></div>" +
    "<div class='kv'><span>Projeto</span><span>" + (p ? esc(p.full) : 'nenhum') + "</span></div>" +
    "<div class='kv'><span>Workflow build-apk</span><span>" + esc(wf) + "</span></div>" +
    "<div class='kv'><span>Ultima execucao</span><span>" + (d.last ? esc('#' + d.last.run_number + ' ' + (d.last.conclusion || d.last.status)) : 'nenhuma') + "</span></div>" +
    "<div class='kv'><span>Ultima release</span><span>" + esc(rel) + "</span></div>" +
    "<div class='kv'><span>Verificado</span><span>" + esc(relTime(new Date(d.at).toISOString())) + "</span></div>" +
    "</div>" +
    (d.error ? "<div class='card'><div class='card-head'><h3>Erro de API</h3><span class='badge err'>erro</span></div><p style='color:var(--txt2);font-size:13px;margin:0'>" + esc(d.error) + "</p></div>" : '') +
    "<div class='actions' style='margin-top:12px'><button class='btn ghost' data-act='diag'>Executar de novo</button>" +
    (d.last ? "<button class='btn primary' data-act='open-run' data-url='" + esc(d.last.html_url) + "'>Ver log</button>" : '') + "</div>";
}

function settingsView() {
  return pageTitle('Definicoes', 'Conta, armazenamento e sobre') +
    "<div class='card'>" +
    "<div class='kv'><span>Conta GitHub</span><span>" + (S.user ? esc(S.user.login) : 'nao conectada') + "</span></div>" +
    "<div class='kv'><span>Autorizacao</span><span>" + (S.token ? 'token presente' : 'ausente') + "</span></div>" +
    "<div class='kv'><span>Projetos em cache</span><span>" + S.projects.length + "</span></div>" +
    "<div class='kv'><span>Versao</span><span>" + esc(appVersion()) + "</span></div>" +
    "</div>" +
    "<div class='actions' style='margin-top:12px'>" +
    "<button class='btn ghost' data-act='open-repo' data-url='https://github.com/eduardo20042004/Build-GitHub'>Repositorio</button>" +
    "<button class='btn ghost' data-act='disconnect'>Desconectar</button>" +
    "</div>" +
    "<div class='card' style='margin-top:12px'><div class='card-head'><h3>O que esta implementado</h3></div>" +
    "<div class='kv'><span>Deteccao de projetos</span><span>Gradle, KTS e Flutter</span></div>" +
    "<div class='kv'><span>Build de APK</span><span>Workflow instalado no repo</span></div>" +
    "<div class='kv'><span>Execucao e logs</span><span>API Actions</span></div>" +
    "<div class='kv'><span>APK para instalar</span><span>Release apk-N</span></div>" +
    "<div class='kv'><span>Importar ZIP</span><span>nao implementado</span></div></div>";
}

function sheetView() {
  if (!S.sheet) return '';
  var p = null;
  for (var i = 0; i < S.projects.length; i++) if (S.projects[i].full === S.sheet.full) p = S.projects[i];
  if (!p) return '';
  var st = B(p.full);
  var ph = phaseOf(st);
  var busy = busyPhase(st);
  return "<h3>" + esc(p.name) + "</h3>" +
    "<p>" + esc(p.full) + "</p>" +
    "<div class='kv'><span>Framework</span><span>" + esc(p.framework) + "</span></div>" +
    "<div class='kv'><span>Branch</span><span>" + esc(p.branch) + "</span></div>" +
    "<div class='kv'><span>Visibilidade</span><span>" + (p.private ? 'privado' : 'publico') + "</span></div>" +
    "<div class='kv'><span>Estado</span><span>" + esc(ph.label) + "</span></div>" +
    (st.msg ? "<div class='kv'><span>Detalhe</span><span>" + esc(st.msg) + "</span></div>" : '') +
    (st.apk ? "<div class='kv'><span>APK</span><span>" + esc(st.apk.name) + " - " + mb(st.apk.size) + "</span></div>" : '') +
    "<div class='modal-actions' style='margin-top:16px'>" +
    "<button class='btn ghost' data-act='close-modal'>Fechar</button>" +
    (st.apk ? "<button class='btn primary' data-act='download-apk' data-url='" + esc(st.apk.url) + "'>" + I.down + "APK</button>" : '') +
    "</div>" +
    "<div class='modal-actions' style='margin-top:10px'>" +
    "<button class='btn ghost' data-act='open-repo' data-url='" + esc(p.url) + "'>" + I.open + "Repo</button>" +
    (st.run ? "<button class='btn ghost' data-act='open-run' data-url='" + esc(st.run.url) + "'>Log</button>" : '') +
    "<button class='btn primary' data-act='build' data-full='" + esc(p.full) + "'" + (busy ? " style='opacity:.6'" : '') + ">" + I.play + (busy ? 'A compilar' : 'Compilar') + "</button>" +
    "</div>";
}

function renderChrome() {
  var el = $('#gh-status');
  if (el) {
    if (S.user) el.innerHTML = "<span class='dot ok'></span>" + esc(S.user.login) + " conectado";
    else if (S.token) el.innerHTML = "<span class='dot warn'></span>Token por validar";
    else el.innerHTML = "<span class='dot off'></span>Nao conectado";
  }
  var tabs = document.querySelectorAll('.tabbar [data-tab]');
  Array.prototype.forEach.call(tabs, function (b) {
    b.classList.toggle('active', b.getAttribute('data-tab') === S.tab);
  });
}

function renderSheet() {
  var m = $('#modal');
  var c = $('#modal-card');
  if (!m || !c) return;
  if (!S.sheet) { m.hidden = true; return; }
  c.innerHTML = sheetView();
  m.hidden = false;
}

function render() {
  renderChrome();
  var view = $('#view');
  if (view) {
    if (!S.token) view.innerHTML = connectView();
    else if (S.tab === 'home') view.innerHTML = homeView();
    else if (S.tab === 'projects') view.innerHTML = projectsView();
    else if (S.tab === 'builds') view.innerHTML = buildsView();
    else if (S.tab === 'diagnostics') view.innerHTML = diagView();
    else view.innerHTML = settingsView();
    var q = $('#q');
    if (q) {
      q.addEventListener('input', function () {
        var val = q.value;
        S.query = val;
        render();
        var again = $('#q');
        if (again) { again.focus(); try { again.setSelectionRange(val.length, val.length); } catch (e) { } }
      });
    }
  }
  renderSheet();
}

/* ---------- acoes ---------- */

async function connect() {
  var input = $('#token-input');
  var token = input ? input.value.trim() : '';
  if (!token) { toast('Cole um token valido'); return; }
  S.token = token;
  try {
    S.user = await gh('/user');
    writeToken(token);
    toast('Ligado como ' + S.user.login);
    render();
    await loadProjects();
  } catch (e) {
    S.token = '';
    S.user = null;
    render();
    toast(e.message);
  }
}

var ACTIONS = {
  connect: function () { connect(); },
  'token-help': function () { openExt('https://github.com/settings/personal-access-tokens/new'); },
  tab: function (el) { go(el.getAttribute('data-tab')); },
  'tab-projects': function () { go('projects'); },
  filter: function (el) { S.filter = el.getAttribute('data-filter'); render(); },
  refresh: function () { loadProjects(); },
  'reload-runs': function () { var p = selected(); if (p) loadProjectRuns(p); },
  diag: function () { runDiag(); },
  'open-repo': function (el) { openExt(el.getAttribute('data-url')); },
  'open-run': function (el) { openExt(el.getAttribute('data-url')); },
  'download-apk': function (el) {
    openExt(el.getAttribute('data-url'));
    toast('Download do APK aberto no browser. Instale ao terminar.');
  },
  build: function (el) {
    var full = el.getAttribute('data-full') || S.sel;
    var p = null;
    for (var i = 0; i < S.projects.length; i++) if (S.projects[i].full === full) p = S.projects[i];
    if (!p) { toast('Projeto nao encontrado; sincronize a conta'); return; }
    startBuild(p);
  },
  project: function (el) { S.sheet = { full: el.getAttribute('data-full') }; render(); },
  'close-modal': function () { S.sheet = null; render(); },
  gh: function () { openExt(S.user ? 'https://github.com/' + S.user.login : 'https://github.com'); },
  disconnect: function () {
    S.token = ''; S.user = null; S.projects = []; S.sel = ''; S.builds = {}; S.sheet = null; S.diag = null;
    dropToken();
    render();
    toast('Conta desconectada e token apagado');
  }
};

function onClick(e) {
  var el = e.target.closest ? e.target.closest('[data-act]') : null;
  if (!el) return;
  var act = el.getAttribute('data-act');
  if (ACTIONS[act]) { e.preventDefault(); ACTIONS[act](el); }
}

function go(tab) {
  S.tab = tab;
  render();
  var p = selected();
  if (tab === 'builds' && p) loadProjectRuns(p);
  if (tab === 'diagnostics') runDiag();
}

async function boot() {
  S.token = readToken();
  try { S.sel = localStorage.getItem('sel') || ''; } catch (e) { }
  var bell = $('#btn-bell');
  if (bell) bell.addEventListener('click', function () { go('builds'); });
  var menu = $('#btn-menu');
  if (menu) menu.addEventListener('click', function () { go('settings'); });
  var modal = $('#modal');
  if (modal) modal.addEventListener('click', function (e) { if (e.target === modal) { S.sheet = null; render(); } });
  document.addEventListener('click', onClick);
  var tabs = document.querySelectorAll('.tabbar [data-tab]');
  Array.prototype.forEach.call(tabs, function (b) {
    b.addEventListener('click', function () { go(b.getAttribute('data-tab')); });
  });
  render();
  if (S.token) {
    try {
      S.user = await gh('/user');
      render();
      await loadProjects();
    } catch (e) {
      S.token = ''; S.user = null;
      dropToken();
      render();
      toast('Sessao expirada, ligue outra vez');
    }
  }
}

document.addEventListener('DOMContentLoaded', boot);
