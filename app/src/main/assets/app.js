'use strict';

var API = 'https://api.github.com';
var APP_REPO = 'Build-GitHub';
var ENGINE_REPO = 'build-github-engine';
var API_VER = '2022-11-28';

var S = {
  token: '', user: null, projects: [], runs: [], engine: null, rate: null,
  tab: 'home', filter: 'all', query: '', busy: false, err: null, scanned: 0
};

var bridge = null;
try { bridge = window.Native || null; } catch (e) { bridge = null; }

var $ = function (sel) { return document.querySelector(sel); };
var esc = function (v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};

function readToken() { try { return bridge ? (bridge.getToken() || '') : (localStorage.getItem('gh_token') || ''); } catch (e) { return ''; } }
function writeToken(t) { try { if (bridge) { bridge.setToken(t); } else { localStorage.setItem('gh_token', t); } } catch (e) { } }
function dropToken() { try { if (bridge) { bridge.clearToken(); } else { localStorage.removeItem('gh_token'); } } catch (e) { } }
function appVersion() { try { return bridge ? bridge.appVersion() : '0.1.0'; } catch (e) { return '0.1.0'; } }
function openExt(url) { try { if (bridge) { bridge.openExternal(url); return; } } catch (e) { } window.open(url, '_blank'); }

function toast(msg) {
  var el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(function () { el.hidden = true; }, 3200);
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
    var msg = res.status === 401 ? 'Token inválido ou sem permissoes' : (detail || ('Erro HTTP ' + res.status));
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
  if (!iso) return '—';
  var d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 60) return 'agora';
  if (d < 3600) return Math.floor(d / 60) + ' min atras';
  if (d < 86400) return Math.floor(d / 3600) + ' h atras';
  return Math.floor(d / 86400) + ' d atras';
}

function detectResult(run) {
  if (!run) return { label: 'Sem builds', cls: 'idle' };
  if (run.status === 'in_progress') return { label: 'Em execucao', cls: 'warn' };
  if (run.status === 'queued') return { label: 'Em fila', cls: 'warn' };
  if (run.conclusion === 'success') return { label: 'Sucesso', cls: 'ok' };
  if (run.conclusion === 'failure') return { label: 'Falhou', cls: 'err' };
  if (run.conclusion === 'cancelled') return { label: 'Cancelado', cls: 'idle' };
  return { label: run.conclusion || 'Concluido', cls: 'idle' };
}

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
    S.err = null;
  } catch (e) {
    S.err = e.message;
    toast(e.message);
  }
  S.busy = false;
  render();
}

async function loadRuns(silent) {
  if (!S.user) return;
  try {
    var data = await gh('/repos/' + S.user.login + '/' + APP_REPO + '/actions/runs?per_page=20');
    S.runs = (data && data.workflow_runs) || [];
  } catch (e) {
    S.runs = [];
    if (!silent) toast(e.message);
  }
  render();
}

async function probeEngine() {
  if (!S.user) return;
  try {
    var repo = await gh('/repos/' + S.user.login + '/' + ENGINE_REPO);
    S.engine = { exists: true, url: repo.html_url, private: !!repo.private };
  } catch (e) {
    S.engine = { exists: false };
  }
  render();
}

async function loadRate() {
  try { S.rate = await gh('/rate_limit'); } catch (e) { S.rate = null; }
  render();
}

function connectView() {
  return pageTitle('Conectar GitHub', 'O token fica cifrado no Keystore do Android, nunca no codigo.') +
    "<div class='card'>" +
    "<div class='card-head'><h3>Token de acesso (fine-grained)</h3></div>" +
    "<p style='color:var(--txt2);font-size:13px;margin:0 0 12px'>Permissoes necessarias: <b>Metadata</b> (leitura), <b>Contents</b> (leitura/escrita), <b>Actions</b> (leitura/escrita) e <b>Workflows</b> (escrita).</p>" +
    "<input id='token-input' class='input' type='password' placeholder='github_pat_...' autocomplete='off' spellcheck='false' />" +
    "<div class='actions'>" +
    "<button class='btn ghost' data-act='token-help'>Como criar</button>" +
    "<button class='btn primary' data-act='connect'>Conectar</button>" +
    "</div></div>" +
    "<div class='card'><div class='kv'><span>Armazenamento</span><span>Android Keystore (AES-256)</span></div>" +
    "<div class='kv'><span>Transmissao</span><span>HTTPS + API v2022-11-28</span></div>" +
    "<div class='kv'><span>Versao da app</span><span>" + esc(appVersion()) + "</span></div></div>";
}

function currentCard(p) {
  var r = S.runs[0];
  var st = detectResult(r);
  return "<div class='card'>" +
    "<div class='card-head'><h3>Projeto atual</h3><span class='mono'>" + esc(p.branch) + "</span></div>" +
    "<div class='proj-main'><div class='thumb'>" + I.folder + "</div><div style='flex:1;min-width:0'>" +
    "<div class='proj-name'>" + esc(p.name) + " <span class='badge " + (p.wrapper ? 'ok' : 'warn') + "'>" + (p.wrapper ? 'Pronto' : 'Sem wrapper') + "</span></div>" +
    "<div class='proj-meta'>" + I.repo + "<span>" + esc(p.full) + "</span></div>" +
    "<div class='proj-state'><span class='dot " + st.cls + "'></span>Ultima compilacao: " + esc(st.label.toLowerCase()) + "</div>" +
    "<div class='chips'><span class='chip'>" + (p.private ? I.lock + 'Privado' : I.repo + 'Publico') + "</span>" +
    "<span class='chip'>" + I.folder + esc(p.framework) + "</span>" +
    "<span class='chip'>" + I.folder + "APK</span></div>" +
    "</div></div>" +
    "<div class='actions'>" +
    "<button class='btn ghost' data-act='open-repo' data-url='" + esc(p.url) + "'>" + I.open + "Abrir</button>" +
    "<button class='btn primary' data-act='build'>" + I.play + "Compilar</button>" +
    "</div></div>";
}

function emptyCard(title, text, act, label) {
  return "<div class='empty'><div class='glyph'>" + I.gh + "</div><h4>" + esc(title) + "</h4><p>" + esc(text) + "</p>" +
    (act ? "<div class='actions' style='justify-content:center'><button class='btn primary small' data-act='" + act + "'>" + esc(label) + "</button></div>" : '') +
    "</div>";
}

function projectRow(p) {
  return "<button class='row' data-act='open-repo' data-url='" + esc(p.url) + "'>" +
    "<span class='ico' style='color:var(--accent)'>" + I.folder + "</span>" +
    "<span class='grow'><span class='t'>" + esc(p.name) + "</span>" +
    "<span class='s'><span class='dot " + (p.wrapper ? 'ok' : 'warn') + "'></span>" + (p.private ? 'GitHub privado' : 'GitHub') + " · " + esc(p.framework) + "</span></span>" +
    "<span class='end'>" + I.arrow + "</span></button>";
}

function homeView() {
  var p = S.projects[0];
  var recents = S.projects.slice(0, 4).map(projectRow).join('');
  if (!recents) recents = emptyCard('Nenhum projeto Android ainda', 'Sincronize os seus repositorios para detetar projetos Gradle e Flutter.', 'refresh', 'Sincronizar');
  var st = detectResult(S.runs[0]);
  return pageTitle('Projetos Android', 'Todos os seus projetos num so lugar') +
    (p ? currentCard(p) : emptyCard('Conta ligada, sem projetos Android', 'Nao encontrámos settings.gradle, gradlew nem pubspec.yaml + android/ nos repositorios analisados.', 'refresh', 'Analisar de novo')) +
    "<div class='section'><h3>Projetos recentes</h3><button class='link' data-act='tab' data-tab='projects'>Ver todos " + I.arrow + "</button></div>" + recents +
    "<div class='section'><h3>Ambiente de compilacao</h3></div>" +
    "<div class='card' style='padding:6px 8px'>" +
    "<button class='row' data-act='open-runs'><span class='ico' style='color:#60A5FA'>" + I.gh + "</span><span class='grow'><span class='t'>GitHub Actions</span><span class='s'>workflow android-ci.yml</span></span><span class='end'><span class='badge " + (S.runs.length ? 'ok' : 'warn') + "'>" + (S.runs.length ? 'Disponivel' : 'Sem execucoes') + "</span>" + I.arrow + "</span></button>" +
    "<button class='row' data-act='engine-info'><span class='ico' style='color:var(--accent2)'>" + I.repo + "</span><span class='grow'><span class='t'>Engine de compilacao</span><span class='s'>" + esc(S.user ? S.user.login + '/' + ENGINE_REPO : 'aguarda ligacao') + "</span></span><span class='end'><span class='badge " + (S.engine && S.engine.exists ? 'ok' : 'warn') + "'>" + (S.engine && S.engine.exists ? 'Configurado' : 'Nao criado') + "</span>" + I.arrow + "</span></button>" +
    "<button class='row' data-act='tab' data-tab='builds'><span class='ico' style='color:var(--ok)'>" + I.check + "</span><span class='grow'><span class='t'>Ultima validacao</span><span class='s'>" + (S.runs[0] ? relTime(S.runs[0].created_at) : 'sem dados') + "</span></span><span class='end'><span class='badge " + st.cls + "'>" + esc(st.label) + "</span>" + I.arrow + "</span></button>" +
    "</div>" +
    "<div class='actions'>" +
    "<button class='btn ghost' data-act='import'>" + I.plus + "Importar</button>" +
    "<button class='btn ghost' data-act='gh'>" + I.gh + "GitHub</button>" +
    "<button class='btn primary' data-act='build'>" + I.play + "Compilar</button>" +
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
  return pageTitle('Projetos', S.projects.length + ' detetados em ' + S.scanned + ' repositorios analisados') +
    "<div class='search'>" + I.search + "<input id='q' type='search' placeholder='Pesquisar projeto ou repo' value='" + esc(S.query) + "' /></div>" +
    "<div class='filters'>" + pills.map(function (p) {
      return "<button class='pill " + (S.filter === p[0] ? 'on' : '') + "' data-act='filter' data-filter='" + p[0] + "'>" + p[1] + "</button>";
    }).join('') + "</div>" +
    "<div class='actions' style='margin:0 0 12px'>" +
    "<button class='btn ghost small' data-act='refresh'>Sincronizar</button>" +
    "<button class='btn primary small' data-act='import'>" + I.plus + "Importar ZIP</button>" +
    "</div>" + rows;
}

function buildsView() {
  var rows = S.runs.map(function (r) {
    var st = detectResult(r);
    var dur = r.status === 'completed' && r.run_started_at
      ? Math.max(1, Math.round((new Date(r.updated_at) - new Date(r.run_started_at)) / 1000)) + 's'
      : '—';
    return "<button class='row' data-act='open-run' data-url='" + esc(r.html_url) + "'>" +
      "<span class='ico' style='color:" + (st.cls === 'ok' ? 'var(--ok)' : st.cls === 'err' ? 'var(--danger)' : 'var(--txt2)') + "'>" + (st.cls === 'ok' ? I.check : I.play) + "</span>" +
      "<span class='grow'><span class='t'>" + esc(r.display_title || r.name) + "</span>" +
      "<span class='s'><span class='dot " + st.cls + "'></span>" + esc(st.label) + " · " + esc(r.head_branch || 'main') + " · " + esc(dur) + " · " + esc(relTime(r.created_at)) + "</span></span>" +
      "<span class='end'>" + I.arrow + "</span></button>";
  }).join('');
  if (!rows) rows = emptyCard('Sem builds ainda', 'Faca push no repositorio ou toque em Compilar para criar a primeira execucao.', 'build', 'Compilar agora');
  return pageTitle('Builds', 'Execucoes do GitHub Actions em ' + APP_REPO) +
    "<div class='actions' style='margin:0 0 14px'>" +
    "<button class='btn ghost small' data-act='refresh-runs'>Atualizar</button>" +
    "<button class='btn primary small' data-act='build'>" + I.play + "Nova build</button>" +
    "</div>" + rows;
}

function diagView() {
  var rate = S.rate && S.rate.resources && S.rate.resources.core;
  var noWrapper = S.projects.filter(function (p) { return !p.wrapper; });
  var issues = '';
  if (noWrapper.length) {
    issues = noWrapper.slice(0, 5).map(function (p) {
      return "<div class='card'><div class='card-head'><h3>" + esc(p.name) + "</h3><span class='badge warn'>Aviso</span></div>" +
        "<div class='kv'><span>Problema</span><span>gradlew ausente</span></div>" +
        "<div class='kv'><span>Causa provavel</span><span>Projeto sem Gradle Wrapper commitado</span></div>" +
        "<div class='kv'><span>Ficheiro</span><span>gradlew / gradle/wrapper</span></div>" +
        "<div class='kv'><span>Solucao</span><span>Gerar wrapper (gradle wrapper) antes de compilar</span></div>" +
        "<div class='kv'><span>Confianca</span><span>Alta</span></div></div>";
    }).join('');
  } else {
    issues = "<div class='card'><div class='kv'><span>Projetos analisados</span><span>" + S.projects.length + "</span></div>" +
      "<div class='kv'><span>Com Gradle Wrapper</span><span>" + (S.projects.length - noWrapper.length) + "</span></div>" +
      "<div class='kv'><span>Deteccoes bloqueantes</span><span>nenhuma</span></div></div>";
  }
  return pageTitle('Diagnostico', 'Verificacoes reais sobre a conta, a API e os projetos') +
    "<div class='card'>" +
    "<div class='kv'><span>Token / conta</span><span>" + (S.user ? 'OK · ' + esc(S.user.login) : 'Nao conectado') + "</span></div>" +
    "<div class='kv'><span>Limite API</span><span>" + (rate ? rate.remaining + ' / ' + rate.limit : 'indisponivel') + "</span></div>" +
    "<div class='kv'><span>Engine</span><span>" + (S.engine && S.engine.exists ? 'existe' : 'nao criado') + "</span></div>" +
    "<div class='kv'><span>Runs lidas</span><span>" + S.runs.length + "</span></div>" +
    "</div>" +
    "<div class='actions' style='margin:12px 0 18px'><button class='btn ghost small' data-act='diag'>Executar diagnostico</button></div>" +
    "<div class='section'><h3>Projetos</h3></div>" + issues;
}

function settingsView() {
  return pageTitle('Definicoes', 'Conta, armazenamento e sobre') +
    "<div class='card'>" +
    "<div class='kv'><span>Conta GitHub</span><span>" + (S.user ? esc(S.user.login) : 'nao conectada') + "</span></div>" +
    "<div class='kv'><span>Autorizacao</span><span>" + (S.token ? 'token presente' : 'ausente') + "</span></div>" +
    "<div class='kv'><span>Repositorio da app</span><span>" + esc(S.user ? S.user.login + '/' + APP_REPO : APP_REPO) + "</span></div>" +
    "<div class='kv'><span>Engine</span><span>" + esc(S.user ? S.user.login + '/' + ENGINE_REPO : ENGINE_REPO) + "</span></div>" +
    "<div class='kv'><span>Projetos em cache</span><span>" + S.projects.length + "</span></div>" +
    "<div class='kv'><span>Versao</span><span>" + esc(appVersion()) + "</span></div>" +
    "</div>" +
    "<div class='actions' style='margin-top:12px'>" +
    "<button class='btn ghost' data-act='open-repo' data-url='https://github.com/eduardo20042004/Build-GitHub'>Repositorio</button>" +
    "<button class='btn ghost' data-act='disconnect'>Desconectar</button>" +
    "</div>" +
    "<div class='card' style='margin-top:12px'><div class='card-head'><h3>Estado do desenvolvimento</h3></div>" +
    "<div class='kv'><span>Deteccao de projetos</span><span>Funcional</span></div>" +
    "<div class='kv'><span>Builds / runs</span><span>Funcional (leitura)</span></div>" +
    "<div class='kv'><span>Importar ZIP</span><span>Em falta</span></div>" +
    "<div class='kv'><span>Engine build-project</span><span>Em falta</span></div>" +
    "<div class='kv'><span>Download de artefactos</span><span>Em falta</span></div></div>";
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

function render() {
  renderChrome();
  var view = $('#view');
  if (!view) return;
  if (!S.token) { view.innerHTML = connectView(); return; }
  if (S.tab === 'home') view.innerHTML = homeView();
  else if (S.tab === 'projects') view.innerHTML = projectsView();
  else if (S.tab === 'builds') view.innerHTML = buildsView();
  else if (S.tab === 'diagnostics') view.innerHTML = diagView();
  else view.innerHTML = settingsView();
  var q = $('#q');
  if (q) {
    q.addEventListener('input', function () {
      S.query = q.value;
      var val = q.value;
      var pos = val.length;
      render();
      var again = $('#q');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { } }
    });
  }
}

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
    await Promise.all([loadProjects(), loadRuns(true), probeEngine()]);
  } catch (e) {
    S.token = '';
    S.user = null;
    render();
    toast(e.message);
  }
}

async function buildNow() {
  if (!S.user) { toast('Conecte a conta primeiro'); return; }
  try {
    await gh('/repos/' + S.user.login + '/' + APP_REPO + '/actions/workflows/android-ci.yml/dispatches', {
      method: 'POST',
      body: JSON.stringify({ ref: 'main' })
    });
    toast('Compilacao iniciada no GitHub Actions');
    setTimeout(function () { loadRuns(true); }, 5000);
  } catch (e) {
    toast('Nao foi possivel iniciar: ' + e.message);
  }
}

function showModal(html) {
  var m = $('#modal');
  var c = $('#modal-card');
  if (!m || !c) return;
  c.innerHTML = html;
  m.hidden = false;
}

function closeModal() { var m = $('#modal'); if (m) m.hidden = true; }

var ACTIONS = {
  connect: function () { connect(); },
  'token-help': function () {
    openExt('https://github.com/settings/personal-access-tokens/new');
  },
  tab: function (el) { go(el.getAttribute('data-tab')); },
  filter: function (el) { S.filter = el.getAttribute('data-filter'); render(); },
  refresh: function () { loadProjects(); },
  'refresh-runs': function () { loadRuns(); },
  diag: function () { loadRate(); toast('Diagnostico atualizado'); },
  'open-repo': function (el) { openExt(el.getAttribute('data-url')); },
  'open-run': function (el) { openExt(el.getAttribute('data-url')); },
  'open-runs': function () {
    if (S.user) openExt('https://github.com/' + S.user.login + '/' + APP_REPO + '/actions');
  },
  build: function () { buildNow(); },
  gh: function () {
    openExt(S.user ? 'https://github.com/' + S.user.login : 'https://github.com');
  },
  import: function () {
    showModal("<h3>Importar projeto ZIP</h3><p>A importacao via Storage Access Framework (extracao segura, deteccao de raiz, upload por Git Database API) ainda nao esta implementada nesta versao. Evito fingir que funciona.</p><div class='modal-actions'><button class='btn ghost' data-act='close-modal'>Fechar</button></div>");
  },
  'engine-info': function () {
    var exists = S.engine && S.engine.exists;
    showModal("<h3>Engine de compilacao</h3><p>" + (exists
      ? 'O repositorio ' + esc(S.user.login + '/' + ENGINE_REPO) + ' existe.'
      : 'O repositorio ' + esc((S.user ? S.user.login : 'utilizador') + '/' + ENGINE_REPO) + ' ainda nao foi criado. Os workflows build-project/bootstrap ainda nao estao publicados, por isso a app nao cria o engine automaticamente.') +
      "</p><div class='modal-actions'><button class='btn ghost' data-act='close-modal'>Fechar</button>" +
      (exists ? "<button class='btn primary' data-act='open-engine'>Abrir</button>" : '') + "</div>");
  },
  'open-engine': function () { openExt(S.engine.url); },
  'close-modal': function () { closeModal(); },
  disconnect: function () {
    S.token = ''; S.user = null; S.projects = []; S.runs = []; S.engine = null;
    dropToken();
    closeModal();
    render();
    toast('Conta desconectada e token apagado');
  }
};

function onClick(e) {
  var el = e.target.closest ? e.target.closest('[data-act]') : null;
  if (!el) return;
  var act = el.getAttribute('data-act');
  if (act === 'connect' && !$('#token-input')) return;
  if (ACTIONS[act]) { e.preventDefault(); ACTIONS[act](el); }
}

function go(tab) {
  S.tab = tab;
  render();
  if (tab === 'builds' && !S.runs.length) loadRuns(true);
  if (tab === 'diagnostics') loadRate();
}

async function boot() {
  S.token = readToken();
  var bell = $('#btn-bell');
  if (bell) bell.addEventListener('click', function () { go('builds'); });
  var menu = $('#btn-menu');
  if (menu) menu.addEventListener('click', function () { go('settings'); });
  var modal = $('#modal');
  if (modal) modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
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
      await Promise.all([loadProjects(), loadRuns(true), probeEngine()]);
    } catch (e) {
      S.token = ''; S.user = null;
      dropToken();
      render();
      toast('Sessao expirada, ligue outra vez');
    }
  }
}

document.addEventListener('DOMContentLoaded', boot);
