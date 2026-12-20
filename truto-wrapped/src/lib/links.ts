// The public story link, the same from the page and from Claude, so shares are counted together.
export const playUrl = (t: { share: string; kind: string; year: number }) => `/w?s=${t.share}&utm_source=truto_wrapped&utm_medium=${t.kind === 'me' ? 'personal' : 'team'}&utm_campaign=truto_wrapped&utm_content=share_link`;

// Where a curious developer goes next: from no account to a first API call, for people and coding agents.
export const buildUrl = (from: 'story' | 'mcp') => `https://truto.one/docs/agent-quickstart/?utm_source=truto_wrapped&utm_medium=${from}&utm_campaign=truto_wrapped`;

// Where someone who wants their own photo drawn goes: the code, to run with their own Claude.
export const REPO = 'https://github.com/trutohq/truto-sample-apps/tree/main/truto-wrapped';

// Every Truto wordmark or name that links to the site. The campaign is always the piece's name, so all pieces can be compared.
export const TRUTO = 'https://truto.one/?utm_source=truto_wrapped&utm_medium=piece&utm_campaign=truto_wrapped';
