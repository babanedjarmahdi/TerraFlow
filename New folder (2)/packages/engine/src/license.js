import { readCloudLink } from './cloudlink.js';

// License evaluation for THIS machine. Cached-auth: the daemon refreshes the
// entitlement (GET /runtimes/:id/license) each heartbeat and persists it in the
// cloud link file; offline, we enforce from the cache with the grace window.
// executable = the runtime may keep processing; false only for an explicitly
// disabled or fully expired entitlement.
export function evaluateLicense({ link, now = Date.now() }) {
  if (!link || !link.runtimeId || !link.deviceToken) {
    return { linked: false, plan: null, status: 'unknown', graceUntil: null, executable: true };
  }
  const license = link.license || null;
  if (!license) {
    return { linked: true, plan: null, status: 'unknown', graceUntil: null, executable: true };
  }
  if (license.plan === 'disabled') {
    return { linked: true, plan: 'disabled', status: 'disabled', graceUntil: license.graceUntil || null, executable: false };
  }
  const status = license.graceUntil && now >= license.graceUntil ? 'expired' : license.status || 'active';
  return {
    linked: true,
    plan: license.plan,
    status,
    graceUntil: license.graceUntil || null,
    executable: status === 'active' || status === 'offline-grace' || status === 'unknown',
  };
}

export function loadLicense(root) {
  return evaluateLicense({ link: readCloudLink(root) });
}