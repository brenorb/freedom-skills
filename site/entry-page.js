/* Detail views for hooks and connectors from the generated catalog. */
(function () {
  'use strict';
  var FS = window.FS, catalog = window.FREEDOM_SKILLS, root = document.getElementById('entry-root');
  if (!FS || !catalog || !root) return;

  var params = new URLSearchParams(location.search);
  var isHook = params.has('hook'), kind = isHook ? 'hook' : 'connector', section = kind + 's';
  var entries = catalog[section] || [];
  var index = entries.findIndex(function (entry) { return entry.slug === params.get(kind); });
  if (index < 0) {
    var alias = isHook && entries.find(function (hook) {
      return (hook.aliases || []).includes(params.get('hook'));
    });
    if (alias) {
      params.set('hook', alias.slug);
      location.replace('entry.html?' + params.toString() + location.hash);
    }
    return;
  }

  var entry = entries[index], esc = FS.esc, number = FS.num(index + 1);
  var sectionName = isHook ? 'Hooks' : 'Connectors';
  var description = document.querySelector('meta[name=description]');
  document.title = entry.name + ' — Freedom Skills';
  if (description) description.setAttribute('content', entry.tagline);

  var guideLinks = isHook ? '<li><a href="' + esc(entry.docs_url) + '">Setup guide</a></li>' :
    '<li><a href="' + esc(entry.prompt_url) + '">Read the prompt on GitHub</a></li>' +
    (entry.upstream ? '<li><a href="' + esc(entry.upstream) + '">Upstream setup guide</a></li>' : '');
  var prompt = isHook ? '' :
    '<section aria-labelledby="setup-h"><h2 id="setup-h">Setup prompt</h2>' +
    '<p>Paste this prompt into the agent you want to connect.</p><p><button class="mini solid" type="button" data-copy="' +
    esc(entry.prompt) + '" data-what="setup prompt">Copy prompt</button></p><div class="cmd">' +
    '<pre><code>' + esc(entry.prompt) + '</code></pre></div></section>';
  var caveats = (entry.caveats || []).map(function (item) { return '<li>' + esc(item) + '</li>'; }).join('');
  var modeRows = (entry.modes || []).map(function (mode) {
    return '<tr><th scope="row"><code>' + esc(mode.name) + '</code>' +
      (mode.recommended ? '<span>Recommended</span>' : '') +
      '</th><td>' + esc(mode.model) + '</td><td>' + esc(mode.tool) + '</td></tr>';
  }).join('');
  var example = entry.example, report = entry.report, coverage = entry.coverage || [];
  var exampleSteps = example && example.steps.map(function (step) {
    return '<li><h3>' + esc(step.title) + '</h3>' + (step.text ? '<p>' + esc(step.text) + '</p>' : '') +
      '<div class="cmd"><pre><code>' + esc(step.code) + '</code></pre></div></li>';
  }).join('');
  var formatRows = coverage.map(function (format) {
    // Escape the entire description before turning HTTPS references into links.
    var text = esc(format.text).replace(/\[([^\[\]\n]+)\]\((https:\/\/[^\s()]+)\)/g, '<a href="$2">$1</a>');
    return '<div><dt>' + esc(format.title) + '</dt><dd>' + text + '</dd></div>';
  }).join('');
  var sectionLinks = (modeRows ? '<a href="#modes-h">Compare modes</a>' : '') +
    (exampleSteps ? '<a href="#example-h">Worked example</a>' : '') +
    (report ? '<a href="#report-h">Sanitize a log</a>' : '') +
    (formatRows ? '<a href="#formats-h">Supported formats</a>' : '');

  root.innerHTML = '<p class="crumbs"><a href="index.html">Home</a> / <a href="index.html#' + section + '">' + sectionName +
    '</a> / ' + number + ' of ' + entries.length + '</p>' +
    '<header class="sk-head"><span class="sk-no" aria-hidden="true">' + number + '</span><div><h1>' + esc(entry.name) +
    '</h1><p class="dek">' + esc(entry.tagline) + '</p>' +
    (sectionLinks ? '<nav class="entry-sections" aria-label="On this page">' + sectionLinks + '</nav>' : '') + '</div></header>' +
    '<div class="sk-grid"><div class="sk-main">' +
    (entry.description ? '<section class="sk-what" aria-labelledby="what-h"><h2 id="what-h">How it works</h2><p>' +
      esc(entry.description) + '</p></section>' : '') + prompt +
    (modeRows ? '<section aria-labelledby="modes-h"><h2 id="modes-h">Compare modes</h2>' +
      '<p>Choose a mode for each session, for example <code>--mode watch-only</code>. Masked values appear as placeholders.</p>' +
      '<table class="entry-modes" aria-labelledby="modes-h"><thead><tr><th scope="col">Mode</th>' +
      '<th scope="col">Model sees</th><th scope="col">Configured tool receives</th></tr></thead>' +
      '<tbody>' + modeRows + '</tbody></table></section>' : '') +
    (exampleSteps ? '<section aria-labelledby="example-h"><h2 id="example-h">Worked example</h2><p>' +
      esc(example.intro) + '</p><ol class="entry-example">' + exampleSteps + '</ol></section>' : '') +
    (report ? '<section aria-labelledby="report-h"><h2 id="report-h">Sanitize a log</h2><p>' +
      esc(report.intro) + '</p><div class="cmd"><pre><code>' + esc(report.command) + '</code></pre></div>' +
      '<p><button class="mini solid" type="button" data-copy="' + esc(report.command) +
      '" data-what="report command">Copy command</button></p><p>' + esc(report.note) + '</p></section>' : '') +
    (formatRows ? '<section aria-labelledby="formats-h"><h2 id="formats-h">Supported formats</h2>' +
      '<dl class="entry-formats">' + formatRows + '</dl>' + (entry.coverage_url ? '<p><a href="' +
      esc(entry.coverage_url) + '">Read the full format reference</a></p>' : '') + '</section>' : '') +
    (caveats ? '<section aria-labelledby="caveats-h"><h2 id="caveats-h">Before you use it</h2><ul class="caveats">' +
      caveats + '</ul></section>' : '') + '</div>' +
    '<aside class="sk-side" aria-label="Compatibility and setup">' +
    (entry.works_with.length ? '<section aria-labelledby="compat-h"><h2 id="compat-h">Works with</h2><p>' +
      esc(entry.works_with.join(', ')) + '</p>' + (entry.needs ? '<p>' + esc(entry.needs) + '</p>' : '') + '</section>' : '') +
    '<section aria-labelledby="links-h"><h2 id="links-h">Setup links</h2><ul class="links">' + guideLinks +
    '</ul></section></aside></div>';
})();
