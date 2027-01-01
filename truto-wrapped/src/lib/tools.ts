// Every tool a Wrapped can read: Truto's integration name, what people call it, and which of the four slots it fills.
// scopes: the only permissions its sign-in asks for, in place of the integration's much longer list (Truto Studios rule: fewest permissions).
// None means the sign-in has no list to shorten (ClickUp, monday.com) or takes an API key (Shortcut).
// GitHub's `repo` can also write, but GitHub has no read-only permission for private repos. Slack's `channels:join` is the one write
// we ask for: the bot can only read a channel it is in, so it joins the public channels the person picked (collect.ts).
export const TOOLS: { id: string; name: string; slot: string; scopes?: string[] }[] = [
  { id: 'github', name: 'GitHub', slot: 'code', scopes: ['repo'] }, { id: 'gitlab', name: 'GitLab', slot: 'code', scopes: ['read_api'] },
  { id: 'bitbucket', name: 'Bitbucket', slot: 'code', scopes: ['account', 'pullrequest'] },
  { id: 'slack', name: 'Slack', slot: 'chat', scopes: ['users:read', 'channels:read', 'channels:history', 'channels:join', 'emoji:read'] },
  { id: 'jira', name: 'Jira', slot: 'tickets', scopes: ['read:jira-work', 'read:jira-user', 'offline_access'] }, { id: 'linear', name: 'Linear', slot: 'tickets', scopes: ['read'] },
  { id: 'asana', name: 'Asana', slot: 'tickets', scopes: ['tasks:read', 'projects:read', 'workspaces:read', 'users:read'] },
  { id: 'clickup', name: 'ClickUp', slot: 'tickets' }, { id: 'mondaycom', name: 'monday.com', slot: 'tickets' }, { id: 'shortcut', name: 'Shortcut', slot: 'tickets' },
  { id: 'wrike', name: 'Wrike', slot: 'tickets', scopes: ['wsReadOnly'] },
  { id: 'googlecalendar', name: 'Google Calendar', slot: 'calendar', scopes: ['https://www.googleapis.com/auth/calendar.events.readonly', 'openid', 'https://www.googleapis.com/auth/userinfo.email'] }, // the sign-in also reads the user's basic profile
  { id: 'outlookcalendar', name: 'Outlook', slot: 'calendar', scopes: ['offline_access', 'https://graph.microsoft.com/Calendars.Read', 'https://graph.microsoft.com/User.Read'] },
];
export const toolFor = (id: unknown) => TOOLS.find(t => t.id === id);
// Slack's limit for apps outside its Marketplace, in other companies' workspaces (README).
export const SLOW = "Slack lets Truto's app read only 15 messages a minute in your workspace, too few to count a year";
