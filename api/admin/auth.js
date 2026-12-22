// /api/admin/auth — consolidated auth endpoint (login, logout, session,
// password) selected by ?action=…. One serverless function instead of four
// (Vercel Hobby caps deployments at 12 functions).
const login = require('../../lib/cms/handlers/login');
const logout = require('../../lib/cms/handlers/logout');
const session = require('../../lib/cms/handlers/session');
const password = require('../../lib/cms/handlers/password');

module.exports = async (req, res) => {
  const qs = (req.url || '').split('?')[1] || '';
  let action = (/(?:^|&)action=([a-z]+)/.exec(qs) || [])[1] || '';
  // /preview/shop is rewritten here (vercel.json). Depending on the platform
  // the handler sees the rewritten URL, the original one, or only req.query,
  // so the preview is recognised by any of the three.
  if (!action && req.query && typeof req.query.action === 'string') action = req.query.action;
  if (!action && /^\/preview\/(shop|pasta-at-home|lunch)\/?$/.test((req.url || '').split('?')[0])) action = 'preview';
  if (action === 'preview') return require('../../lib/cms/handlers/preview')(req, res);
  if (action === 'login') return login(req, res);
  if (action === 'logout') return logout(req, res);
  if (action === 'session') return session(req, res);
  if (action === 'password') return password(req, res);
  return res.status(404).json({ error: 'Unknown auth action.' });
};
