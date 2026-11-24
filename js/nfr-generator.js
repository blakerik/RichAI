/*
 * NFR Generator
 * Turns a handful of inputs about a system into a starter set of SMART,
 * testable non-functional requirements. Runs entirely in the browser.
 */
(function (global) {
  'use strict';

  const STEPS_PER_TX = 8; // assumed page views / API interactions per business transaction

  const PROFILES = {
    low:      { label: 'Low',              availability: 99.5,  rto: '24 hours',   rpo: '24 hours',   soakHours: 4,  stress: 1.5, sev1Mins: 240, pentest: 'every 2 years and after major change' },
    medium:   { label: 'Medium',           availability: 99.9,  rto: '4 hours',    rpo: '1 hour',     soakHours: 8,  stress: 2,   sev1Mins: 60,  pentest: 'annually and before major releases' },
    high:     { label: 'High',             availability: 99.95, rto: '1 hour',     rpo: '15 minutes', soakHours: 12, stress: 2.5, sev1Mins: 30,  pentest: 'annually and before every major release' },
    critical: { label: 'Mission-critical', availability: 99.99, rto: '15 minutes', rpo: '5 minutes',  soakHours: 24, stress: 3,   sev1Mins: 15,  pentest: 'at least twice a year and before every major release' }
  };

  const SYSTEM_LABELS = {
    web: 'web application', ecommerce: 'e-commerce platform', api: 'API platform',
    mobile: 'mobile app and backend', batch: 'batch / data platform'
  };

  const fmt = (n, dp = 0) => Number(n).toLocaleString('en-GB', { maximumFractionDigits: dp, minimumFractionDigits: 0 });
  const roundSig = (n) => {
    if (n < 10) return Math.ceil(n);
    const mag = Math.pow(10, Math.floor(Math.log10(n)) - 1);
    return Math.ceil(n / mag) * mag;
  };
  const num = (v, d) => {
    const n = parseFloat(v);
    return Number.isFinite(n) && n >= 0 ? n : d;
  };

  function downtime(availability) {
    const minsPerMonth = 30.44 * 24 * 60;
    const m = (1 - availability / 100) * minsPerMonth;
    if (m >= 60) return `${fmt(m / 60, 1)} hours`;
    return `${fmt(m, 1)} minutes`;
  }

  /** Derive the workload model from the raw inputs. */
  function deriveModel(input) {
    const p = PROFILES[input.criticality] || PROFILES.medium;
    const users = Math.max(1, Math.round(num(input.concurrentUsers, 1000)));
    const think = num(input.thinkTime, 10);
    const pageP95 = Math.max(50, num(input.pageP95, 2000));
    const apiP95 = Math.max(10, num(input.apiP95, 500));
    const growth = num(input.growth, 20) / 100;
    const horizon = Math.max(1, Math.round(num(input.horizon, 3)));
    const growthFactor = Math.pow(1 + growth, horizon);

    let txHour = num(input.peakTxHour, 0);
    let derived = false;
    let reqPerSec;
    if (txHour > 0) {
      reqPerSec = (txHour * STEPS_PER_TX) / 3600;
    } else {
      // Little's Law: X = N / (R + Z), using roughly half the p95 as a typical response time.
      reqPerSec = users / (think + pageP95 / 2000);
      txHour = (reqPerSec * 3600) / STEPS_PER_TX;
      derived = true;
    }

    const futureUsers = roundSig(users * growthFactor);
    const futureTxHour = roundSig(txHour * growthFactor);
    const futureReqPerSec = reqPerSec * growthFactor;

    return {
      profile: p,
      project: (input.project || 'The system').trim().slice(0, 80) || 'The system',
      systemType: input.systemType || 'web',
      hosting: input.hosting || 'cloud',
      users, think, pageP95, apiP95,
      apiP99: apiP95 * 2,
      pageP99: pageP95 * 2,
      errorRate: num(input.errorRate, 0.1),
      totalUsers: Math.round(num(input.totalUsers, users * 50)),
      growthPct: growth * 100, horizon, growthFactor,
      txHour: roundSig(txHour), derived,
      reqPerSec, futureReqPerSec,
      futureUsers, futureTxHour,
      stressUsers: roundSig(futureUsers * p.stress),
      spikeUsers: roundSig(users * 3),
      dataGb: num(input.dataGb, 100),
      futureDataGb: roundSig(num(input.dataGb, 100) * growthFactor) || 0,
      compliance: new Set(input.compliance || []),
      categories: new Set(input.categories || [])
    };
  }

  /** Build the list of requirements. Each: {cat, text, criteria, verify, priority} */
  function buildRequirements(m) {
    const p = m.profile;
    const sys = m.project;
    const isBatch = m.systemType === 'batch';
    const isApi = m.systemType === 'api';
    const hasUi = !isBatch && !isApi;
    const c = m.compliance;
    const hi = m.profileKey === 'high' || m.profileKey === 'critical';
    const R = [];
    const add = (cat, text, criteria, verify, priority) => R.push({ cat, text, criteria, verify, priority });

    if (m.categories.has('Performance')) {
      if (hasUi) {
        add('Performance',
          `${sys} shall render each user-facing page or screen within ${fmt(m.pageP95)} ms at the 95th percentile under peak load of ${fmt(m.users)} concurrent users.`,
          `p95 ≤ ${fmt(m.pageP95)} ms and p99 ≤ ${fmt(m.pageP99)} ms per transaction, measured server-side and in the browser, across a 1-hour steady-state peak load test.`,
          'Load test (peak profile); RUM in production', 'Must');
      }
      if (!isBatch) {
        add('Performance',
          `${isApi ? 'Each API endpoint' : 'Each backend API call'} shall respond within ${fmt(m.apiP95)} ms at the 95th percentile under peak load.`,
          `p95 ≤ ${fmt(m.apiP95)} ms, p99 ≤ ${fmt(m.apiP99)} ms at ${fmt(m.reqPerSec, 1)} requests/s, excluding third-party latency (reported separately).`,
          'API load test; APM tracing', 'Must');
        add('Performance',
          `${sys} shall sustain a peak throughput of ${fmt(m.txHour)} business transactions per hour${m.derived ? ' (derived from concurrency and think time)' : ''}.`,
          `≥ ${fmt(m.txHour)} completed business transactions/hour (≈ ${fmt(m.reqPerSec, 1)} requests/s) with all response-time NFRs met.`,
          'Load test (peak profile)', 'Must');
      } else {
        add('Performance',
          `The critical batch schedule shall complete within the agreed batch window at ${fmt(m.futureDataGb)} GB data volume.`,
          'End-to-end batch completes with ≥ 20% of the window spare; no individual job regresses > 10% against baseline.',
          'Volume / batch performance test', 'Must');
        add('Performance',
          'Ingestion pipelines shall process incoming records at the peak arrival rate without growing backlog.',
          'Queue / topic lag returns to < 1 minute within 5 minutes after peak arrival bursts.',
          'Throughput test; pipeline monitoring', 'Must');
      }
      add('Performance',
        `The system shall show no performance degradation or resource leakage over a ${p.soakHours}-hour soak at 80% of peak load.`,
        'Response times drift < 10% from the first hour; memory, connection pool, thread and file-handle usage stay flat; zero restarts.',
        `Soak / endurance test (${p.soakHours}h)`, hi ? 'Must' : 'Should');
      add('Performance',
        `Error rate shall not exceed ${m.errorRate}% of transactions under peak load.`,
        `HTTP 5xx and functional errors ≤ ${m.errorRate}% across the peak test; zero data-corruption errors.`,
        'Load test; log analysis', 'Must');
      if (hasUi) {
        add('Performance',
          'Front-end pages shall meet Google Core Web Vitals "good" thresholds.',
          'LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 at the 75th percentile of real users on mobile and desktop.',
          'Lighthouse CI; RUM / CrUX', 'Should');
      }
      if (m.systemType === 'mobile') {
        add('Performance',
          'The mobile app shall cold-start to an interactive home screen within 3 seconds on a mid-range reference device.',
          'Cold start ≤ 3 s, warm start ≤ 1 s, on the agreed reference Android and iOS devices over a 4G-profile network.',
          'Device performance test; Firebase / Xcode metrics', 'Should');
      }
      add('Performance',
        'Automated performance regression checks shall run in the CI/CD pipeline for every release candidate.',
        'Pipeline fails the build if key-transaction p95 regresses > 15% against the agreed baseline.',
        'CI performance gate', 'Should');
    }

    if (m.categories.has('Scalability')) {
      add('Scalability',
        `${sys} shall support ${fmt(m.futureUsers)} concurrent users and ${fmt(m.futureTxHour)} transactions/hour, the forecast peak after ${m.horizon} year(s) at ${fmt(m.growthPct)}% annual growth, without architectural change.`,
        `All response-time NFRs met at ${fmt(m.futureUsers)} concurrent users (${fmt(m.futureReqPerSec, 1)} requests/s).`,
        'Scalability / capacity test', 'Must');
      add('Scalability',
        `The system's breaking point shall be identified and shall be at least ${p.stress}× forecast peak load.`,
        `Graceful degradation (queuing or controlled rejection, not crash or data loss) up to ${fmt(m.stressUsers)} concurrent users; breakpoint and first bottleneck documented.`,
        'Stress / breakpoint test', hi ? 'Must' : 'Should');
      if (!isBatch) {
        add('Scalability',
          `The system shall absorb a sudden spike to ${fmt(m.spikeUsers)} concurrent users (3× peak) within 60 seconds.`,
          'No error-rate breach during the spike; response times recover to SLA within 5 minutes of the spike ending.',
          'Spike test', 'Should');
      }
      if (m.hosting !== 'onprem') {
        add('Scalability',
          'Compute tiers shall scale horizontally and automatically with demand.',
          'Scale-out triggers before CPU > 70% sustained for 3 minutes; new capacity serves traffic within 5 minutes; scale-in causes no errors.',
          'Auto-scaling test', 'Should');
      }
      add('Scalability',
        'Production capacity shall maintain headroom above forecast peak.',
        'At forecast peak, CPU ≤ 70%, memory ≤ 75%, DB connections ≤ 80% of pool, storage ≤ 70%.',
        'Capacity model; production monitoring', 'Should');
    }

    if (m.categories.has('Availability')) {
      add('Availability',
        `${sys} shall be available ${p.availability}% of the time, measured monthly, excluding agreed maintenance windows.`,
        `Maximum unplanned downtime ${downtime(p.availability)} per month, measured by synthetic monitoring of key journeys from at least 2 locations.`,
        'Synthetic monitoring; SLA reporting', 'Must');
      add('Availability',
        'Planned maintenance and deployments shall not cause user-visible outage.',
        hi ? 'Zero-downtime (blue/green or rolling) deployments; no failed requests during a release.'
           : 'Maintenance windows ≤ 2 hours/month, outside core hours, with 5 working days\' notice.',
        'Deployment rehearsal under load', hi ? 'Must' : 'Should');
      add('Availability',
        'There shall be no single point of failure in the production architecture.',
        `Every tier deployed across ≥ 2 ${m.hosting === 'onprem' ? 'physical hosts / racks' : 'availability zones'}; loss of any single component causes no outage.`,
        'Architecture review; failover test', hi ? 'Must' : 'Should');
    }

    if (m.categories.has('Resilience')) {
      add('Resilience',
        `In a disaster, service shall be restored within a Recovery Time Objective (RTO) of ${p.rto}.`,
        `Full DR invocation rehearsed at least annually; measured restore time ≤ ${p.rto}.`,
        'DR test / rehearsal', 'Must');
      add('Resilience',
        `Data loss in a disaster shall not exceed a Recovery Point Objective (RPO) of ${p.rpo}.`,
        `Backup / replication frequency supports RPO ${p.rpo}; restore of a production-sized backup verified at least quarterly.`,
        'Backup restore test', 'Must');
      add('Resilience',
        'Failure of a single instance, node or zone shall fail over automatically.',
        'Automatic failover under load completes within 60 s (app) / 120 s (database); error spike ≤ 1% during failover; no data loss.',
        'Failover test under load; chaos experiment', hi ? 'Must' : 'Should');
      add('Resilience',
        'Failure or slowness of downstream dependencies shall be isolated.',
        'Timeouts, retries with back-off and circuit breakers on every external call; a slow dependency (10× latency) does not exhaust thread / connection pools.',
        'Fault injection / chaos test', 'Should');
      add('Resilience',
        'The system shall recover automatically once a failed component is restored.',
        'No manual restart needed after dependency recovery; queued work processed with no duplication or loss.',
        'Recovery test', 'Should');
      if (c.has('dora')) {
        add('Resilience',
          'Important business services shall remain within defined impact tolerances during severe but plausible scenarios.',
          'Impact tolerances (maximum tolerable disruption) documented per important business service and evidenced by annual scenario testing.',
          'Operational resilience scenario test', 'Must');
      }
    }

    if (m.categories.has('Security')) {
      add('Security',
        'All data in transit shall be encrypted.',
        'TLS 1.2+ only (TLS 1.3 preferred); HSTS enabled; SSL Labs grade A or better; no weak ciphers.',
        'TLS scan; configuration review', 'Must');
      add('Security',
        'All sensitive data at rest shall be encrypted.',
        'AES-256 (or equivalent) for databases, backups and file storage; keys held in a managed KMS/HSM with rotation at least annually.',
        'Configuration review; audit', 'Must');
      if (!isBatch) {
        add('Security',
          'The application shall be free of OWASP Top 10 vulnerabilities rated High or Critical.',
          'Zero open High/Critical findings from DAST, SAST and penetration testing at go-live; Mediums have an agreed remediation plan.',
          'SAST, DAST, penetration test', 'Must');
        add('Security',
          'User authentication shall follow current good practice.',
          `${hi || c.has('pci') ? 'MFA for all users' : 'MFA for privileged users and offered to all users'}; account lockout / throttling after 5 failed attempts; sessions expire after ${hi ? 15 : 30} minutes idle.`,
          'Security test; configuration review', 'Must');
      }
      add('Security',
        'Access shall follow least privilege, with role-based access control.',
        'Privileged access is just-in-time and logged; access reviews quarterly; leavers revoked within 24 hours.',
        'Access review; audit', 'Must');
      add('Security',
        `Independent penetration testing shall be carried out ${p.pentest}.`,
        'CREST (or equivalent) accredited testers; all Critical findings fixed before go-live, Highs within 30 days.',
        'Penetration test', hi ? 'Must' : 'Should');
      add('Security',
        'Third-party dependencies shall be scanned for known vulnerabilities.',
        'SCA scanning in CI; builds fail on Critical CVEs; Highs patched within 14 days; SBOM produced per release.',
        'SCA / dependency scan', 'Should');
      if (!isBatch) {
        add('Security',
          'Public endpoints shall be protected against abuse and volumetric attack.',
          'Rate limiting per client / IP; WAF in front of public endpoints; DDoS protection enabled.',
          'Security test; configuration review', hi ? 'Must' : 'Should');
      }
      if (c.has('pci')) {
        add('Security',
          'Cardholder data shall be handled in line with PCI DSS v4.0.',
          'PAN never stored unencrypted or logged; CDE segmented and segmentation tested every 6 months; quarterly ASV scans pass.',
          'PCI assessment; ASV scan; segmentation test', 'Must');
      }
      if (c.has('iso27001')) {
        add('Security',
          'Security controls shall align with the organisation\'s ISO/IEC 27001 ISMS.',
          'Applicable Annex A controls mapped in the Statement of Applicability, with evidence available for audit.',
          'ISMS audit', 'Should');
      }
      if (c.has('nhs')) {
        add('Security',
          'The system shall meet NHS Data Security and Protection Toolkit standards.',
          'DSPT "Standards Met" status maintained; clinical safety (DCB0129/0160) assessments completed where applicable.',
          'DSPT submission; audit', 'Must');
      }
    }

    if (m.categories.has('Accessibility')) {
      if (hasUi) {
        add('Accessibility',
          `All user interfaces shall conform to WCAG 2.2 Level AA.${c.has('wcag') ? '' : ' (recommended baseline)'}`,
          'Zero Level A/AA failures from an automated scan (axe) plus manual audit with keyboard-only, NVDA/JAWS and VoiceOver; accessibility statement published.',
          'Accessibility audit; assistive-tech testing', c.has('wcag') ? 'Must' : 'Should');
        add('Accessibility',
          'Users shall be able to complete key journeys without assistance.',
          '≥ 90% task completion in usability testing with ≥ 5 representative users per persona; SUS score ≥ 70.',
          'Usability testing', 'Should');
        add('Accessibility',
          'The interface shall remain usable at 200% zoom and 320 CSS px width.',
          'No loss of content or function and no two-directional scrolling at 320 px width / 400% zoom.',
          'Responsive / reflow test', 'Should');
      }
      add('Accessibility',
        'Error and status messages shall be clear and actionable.',
        'Every user-facing error explains what happened and what to do next; no stack traces or internal codes exposed.',
        'Exploratory test; content review', 'Could');
    }

    if (m.categories.has('Observability')) {
      add('Observability',
        'All components shall emit structured logs, metrics and distributed traces.',
        'Structured (JSON) logs with correlation IDs propagated end to end; OpenTelemetry-compatible traces for ≥ 95% of requests.',
        'Observability review; trace sampling check', 'Must');
      add('Observability',
        'Key journeys shall be monitored against their SLOs, with alerting on breach.',
        `Dashboards for golden signals (latency, traffic, errors, saturation); alerts reach on-call within 5 minutes; Sev 1 response within ${p.sev1Mins} minutes.`,
        'Alert test; operational acceptance', 'Must');
      add('Observability',
        'Synthetic monitoring shall exercise critical journeys continuously.',
        'Synthetic checks of each critical journey at least every 5 minutes from ≥ 2 locations.',
        'Monitoring review', 'Should');
      add('Observability',
        'Application logs shall not contain sensitive or personal data.',
        'Automated log scan finds zero passwords, tokens, card numbers or unmasked personal data.',
        'Log review / scanning', 'Must');
    }

    if (m.categories.has('Maintainability')) {
      add('Maintainability',
        'Code shall meet agreed quality gates.',
        '≥ 80% unit-test coverage on new code; zero Blocker/Critical static-analysis issues; maintainability rating A (e.g. SonarQube).',
        'Static analysis in CI', 'Should');
      add('Maintainability',
        'Releases shall be automated and repeatable.',
        'Infrastructure as code; one-click deploy to any environment; rollback within 15 minutes.',
        'Pipeline review; rollback rehearsal', 'Should');
      add('Maintainability',
        'Configuration shall be externalised from code.',
        'Environment-specific settings and secrets held outside the codebase (secrets in a vault); config changes need no rebuild.',
        'Code / config review', 'Should');
      add('Maintainability',
        'The system shall be documented sufficiently for support handover.',
        'Up-to-date architecture diagrams, runbooks for every alert, and API specifications (OpenAPI) published.',
        'Operational acceptance review', 'Could');
    }

    if (m.categories.has('Compatibility')) {
      if (hasUi && m.systemType !== 'mobile') {
        add('Compatibility',
          'The web UI shall function correctly on supported browsers.',
          'Latest 2 versions of Chrome, Edge, Firefox and Safari (desktop and iOS/Android); no Sev 1/2 defects on any.',
          'Cross-browser testing', 'Must');
      }
      if (m.systemType === 'mobile') {
        add('Compatibility',
          'The mobile app shall support the agreed OS versions and devices.',
          'iOS current-1 and Android current-3 versions; tested on a device matrix covering ≥ 90% of the user base.',
          'Device-farm testing', 'Must');
      }
      if (isApi || !hasUi) {
        add('Compatibility',
          'Interfaces shall be versioned and backward compatible.',
          'Breaking changes only in a new major version; previous version supported ≥ 6 months after deprecation notice; contract tests in CI.',
          'Contract testing (e.g. Pact)', 'Must');
      } else {
        add('Compatibility',
          'Integrations with external systems shall be resilient to interface change.',
          'All integrations covered by contract tests; API versions pinned and change-managed.',
          'Contract / integration testing', 'Should');
      }
    }

    if (m.categories.has('Data')) {
      add('Data',
        `The system shall perform within NFRs at the forecast data volume of ${fmt(m.futureDataGb)} GB.`,
        `Performance tests executed against a database sized to ≥ ${fmt(m.futureDataGb)} GB (${m.horizon}-year forecast) with production-like data distribution.`,
        'Volume test', 'Must');
      add('Data',
        'Data shall be retained and purged in line with the retention schedule.',
        'Automated purge / archive jobs run on schedule; purge of 1 year\'s data completes without impacting online performance.',
        'Retention / archive test', 'Should');
      if (c.has('gdpr')) {
        add('Data',
          'Personal data shall be processed in line with UK GDPR and the Data Protection Act 2018.',
          'DPIA completed; subject access and erasure requests fulfilled within 1 month; personal data in non-production environments anonymised or synthetic.',
          'Privacy review; DSAR test', 'Must');
      }
      add('Data',
        'Data integrity shall be preserved under concurrent load and failure.',
        'No lost, duplicated or corrupted records after peak load, failover and recovery tests (verified by reconciliation).',
        'Reconciliation after load / failover tests', 'Must');
    }

    // Assign IDs per category
    const prefixes = {
      Performance: 'PERF', Scalability: 'SCAL', Availability: 'AVL', Resilience: 'RES',
      Security: 'SEC', Accessibility: 'ACC', Observability: 'OBS', Maintainability: 'MNT',
      Compatibility: 'CMP', Data: 'DATA'
    };
    const counters = {};
    R.forEach(r => {
      counters[r.cat] = (counters[r.cat] || 0) + 1;
      r.id = `NFR-${prefixes[r.cat]}-${String(counters[r.cat]).padStart(3, '0')}`;
    });
    return R;
  }

  function generate(input) {
    const model = deriveModel(input);
    model.profileKey = PROFILES[input.criticality] ? input.criticality : 'medium';
    return { model, requirements: buildRequirements(model), systemLabel: SYSTEM_LABELS[model.systemType] };
  }

  // ---------- Exporters ----------
  const csvCell = (s) => {
    let v = String(s);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // guard against spreadsheet formula injection
    return `"${v.replace(/"/g, '""')}"`;
  };

  function toCSV(reqs) {
    const head = ['ID', 'Category', 'Requirement', 'Acceptance criteria', 'Verification', 'Priority'];
    const rows = reqs.map(r => [r.id, r.cat, r.text, r.criteria, r.verify, r.priority].map(csvCell).join(','));
    return '﻿' + [head.map(csvCell).join(','), ...rows].join('\r\n');
  }

  function toMarkdown(reqs, model) {
    const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
    const lines = [
      `# Non-functional requirements: ${model.project}`,
      '',
      `Criticality: **${model.profile.label}** · Peak: **${fmt(model.users)}** concurrent users, **${fmt(model.txHour)}** tx/h · ` +
      `Forecast (${model.horizon}y): **${fmt(model.futureUsers)}** users · Availability: **${model.profile.availability}%** · ` +
      `RTO **${model.profile.rto}** / RPO **${model.profile.rpo}**`,
      ''
    ];
    let current = null;
    reqs.forEach(r => {
      if (r.cat !== current) {
        current = r.cat;
        lines.push('', `## ${current}`, '', '| ID | Requirement | Acceptance criteria | Verification | Priority |', '|---|---|---|---|---|');
      }
      lines.push(`| ${r.id} | ${esc(r.text)} | ${esc(r.criteria)} | ${esc(r.verify)} | ${r.priority} |`);
    });
    return lines.join('\n') + '\n';
  }

  global.NFRGenerator = { generate, toCSV, toMarkdown, downtime, PROFILES, fmt };
})(typeof window !== 'undefined' ? window : globalThis);
