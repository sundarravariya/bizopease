import { getStoredAuth, getWorkspaceSlug } from '../config/tenant';

// Ask the Flipkart Sync PC (which holds the Seller Hub session) through the bizopease relay.
// Used when Odoo doesn't know a code yet: a return or order scanned minutes after it arrived.
export async function askAgent<T = any>(kind: 'scan' | 'spf_search' | 'run', payload: Record<string, any>): Promise<T> {
  const token = getStoredAuth()?.token || '';
  const workspace = getWorkspaceSlug() || getStoredAuth()?.workspace || '';
  const r = await fetch('/api/agent/ask', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Workspace': workspace, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ kind, payload }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Live lookup failed (${r.status})`);
  return body as T;
}
