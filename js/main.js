(function () {
  'use strict';

  // Where contact-form enquiries are sent (opens the visitor's email client).
  // Replace with your business email address.
  const CONTACT_EMAIL = 'hello@example.com';

  const G = window.NFRGenerator;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  $('#year').textContent = new Date().getFullYear();

  // ---------- Mobile nav ----------
  const toggle = $('.nav-toggle');
  const links = $('#nav-links');
  toggle.addEventListener('click', () => {
    const open = links.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  $$('a', links).forEach(a => a.addEventListener('click', () => {
    links.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  }));

  // ---------- Toast ----------
  let toastTimer;
  function toast(msg) {
    let el = $('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
  }

  // ---------- NFR generator UI ----------
  const form = $('#nfr-form');
  const tbody = $('#nfr-table tbody');
  const summary = $('#nfr-summary');
  const filters = $('#nfr-filters');
  let result = null;
  let activeFilter = 'All';

  function readForm() {
    const fd = new FormData(form);
    return {
      project: fd.get('project'),
      systemType: fd.get('systemType'),
      criticality: fd.get('criticality'),
      hosting: fd.get('hosting'),
      concurrentUsers: fd.get('concurrentUsers'),
      totalUsers: fd.get('totalUsers'),
      peakTxHour: fd.get('peakTxHour'),
      thinkTime: fd.get('thinkTime'),
      growth: fd.get('growth'),
      horizon: fd.get('horizon'),
      dataGb: fd.get('dataGb'),
      pageP95: fd.get('pageP95'),
      apiP95: fd.get('apiP95'),
      errorRate: fd.get('errorRate'),
      compliance: fd.getAll('compliance'),
      categories: fd.getAll('cat')
    };
  }

  function visible() {
    if (!result) return [];
    return activeFilter === 'All' ? result.requirements : result.requirements.filter(r => r.cat === activeFilter);
  }

  const short = (t) => t.replace(/ hours?/, 'h').replace(/ minutes?/, 'm');

  function renderSummary(m) {
    const fmt = G.fmt;
    const stats = [
      [`${fmt(m.users)}`, 'peak concurrent users'],
      [`${fmt(m.txHour)}`, `tx / hour${m.derived ? ' (derived)' : ''}`],
      [`${fmt(m.futureUsers)}`, `users in ${m.horizon}y (+${fmt(m.growthPct)}%/yr)`],
      [`${m.profile.availability}%`, `availability (≤ ${G.downtime(m.profile.availability).replace(' minutes', ' min').replace(' hours', ' h')} down/mo)`],
      [`${short(m.profile.rto)} / ${short(m.profile.rpo)}`, 'RTO / RPO']
    ];
    summary.innerHTML = stats.map(([b, s]) => `<div class="stat"><b>${escapeHtml(b)}</b><span>${escapeHtml(s)}</span></div>`).join('');
  }

  function renderFilters() {
    const counts = {};
    result.requirements.forEach(r => { counts[r.cat] = (counts[r.cat] || 0) + 1; });
    const cats = ['All', ...Object.keys(counts)];
    if (!cats.includes(activeFilter)) activeFilter = 'All';
    filters.innerHTML = cats.map(c => {
      const n = c === 'All' ? result.requirements.length : counts[c];
      return `<button type="button" class="chip" data-cat="${escapeHtml(c)}" aria-pressed="${c === activeFilter}">${escapeHtml(c)}<span class="n">${n}</span></button>`;
    }).join('');
  }

  function renderTable() {
    const rows = visible();
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="3">No categories selected. Tick at least one category and generate again.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(r => `
      <tr>
        <td><span class="rid">${escapeHtml(r.id)}</span><span class="cat">${escapeHtml(r.cat)}</span><span class="prio prio-${escapeHtml(r.priority)}">${escapeHtml(r.priority)}</span></td>
        <td>${escapeHtml(r.text)}</td>
        <td>${escapeHtml(r.criteria)}<span class="verify"><b>Verify:</b> ${escapeHtml(r.verify)}</span></td>
      </tr>`).join('');
  }

  function run() {
    result = G.generate(readForm());
    renderSummary(result.model);
    renderFilters();
    renderTable();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    run();
    if (window.matchMedia('(max-width: 1000px)').matches) {
      $('.gen-output').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  filters.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    activeFilter = btn.dataset.cat;
    $$('.chip', filters).forEach(c => c.setAttribute('aria-pressed', String(c === btn)));
    renderTable();
  });

  function slug(s) {
    return (s || 'nfrs').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'nfrs';
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $('.exports').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-export]');
    if (!btn || !result) return;
    const reqs = visible();
    const base = `${slug(result.model.project)}-nfrs`;
    switch (btn.dataset.export) {
      case 'csv':
        download(`${base}.csv`, G.toCSV(reqs), 'text/csv;charset=utf-8');
        break;
      case 'md':
        download(`${base}.md`, G.toMarkdown(reqs, result.model), 'text/markdown;charset=utf-8');
        break;
      case 'copy':
        try {
          await navigator.clipboard.writeText(G.toMarkdown(reqs, result.model));
          toast(`Copied ${reqs.length} requirements as Markdown`);
        } catch {
          toast('Copy failed. Use the Markdown download instead.');
        }
        break;
      case 'print':
        document.body.classList.add('print-nfr');
        window.print();
        setTimeout(() => document.body.classList.remove('print-nfr'), 500);
        break;
    }
  });

  run();

  // ---------- Contact form (no backend: opens the visitor's email client) ----------
  $('#contact-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.reportValidity()) return;
    const fd = new FormData(f);
    const subject = `Enquiry from ${fd.get('name')}${fd.get('company') ? ' (' + fd.get('company') + ')' : ''}`;
    const body = `${fd.get('message')}\n\n${fd.get('name')}\n${fd.get('email')}`;
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    $('#contact-note').textContent = 'Opening your email app… If nothing happens, email us at ' + CONTACT_EMAIL + '.';
  });
})();
