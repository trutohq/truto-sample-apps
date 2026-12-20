// Opens Truto's sign-in for one tool, then tells our server about the new connection. Used by the setup page and /connect.
import { api } from './ui';

// base: /api/teams/<id> from the setup page, /api/connect/<key> from the connect page.
export async function connect<V>(base: string, integration: string): Promise<V> {
  const { link_token } = await api('POST', `${base}/link-token`, { integration });
  let res: any;
  if (link_token.startsWith('mock_')) res = { result: 'success', integrated_account_id: `mock.${integration}.${link_token.slice(5)}` };
  else {
    const { default: authenticate } = await import('@/vendor/truto-link-sdk.js');
    res = await authenticate(link_token, { integration, noBack: true, skipRapidForm: true });
  }
  if (typeof res === 'string' || res?.result !== 'success' || !res.integrated_account_id) throw new Error(res?.error || 'The connection was not finished.');
  return api<V>('POST', `${base}/accounts`, { integrated_account_id: res.integrated_account_id });
}
