// POST /api/admin/upload — accept a base64 image data URL, validate it, and
// store it under images/uploads/. Returns the site-relative path.
// With kind:'pdf' it takes a menu PDF in pieces instead (handlePdf below).
// (Auth + CSRF required. JPG/PNG/WebP/GIF only, max 3 MB — Vercel caps the
// request body ~4.5 MB, and base64 inflates ~33%.)
const auth = require('../../lib/cms/auth');
const store = require('../../lib/cms/store');
const crypto = require('crypto');

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_BYTES = 3 * 1024 * 1024;

function looksLikeImage(buf, mime) {
  if (mime === 'image/jpeg') return buf[0] === 0xFF && buf[1] === 0xD8;
  if (mime === 'image/png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
  if (mime === 'image/gif') return buf.slice(0, 3).toString('ascii') === 'GIF';
  if (mime === 'image/webp') return buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  return false;
}

/* ---- Menu PDFs (Monthly Specialty Menu) ----
   Erika's menu PDFs run 3–4 MB, over what one request can carry once base64'd,
   so the admin sends a PDF in pieces of at most PDF_PIECE base64 characters:
   { kind:'pdf', id, index, total, chunk, filename }, in order. Pieces wait in
   the site_settings key/value table (no new function: Hobby cap) and the LAST
   piece assembles them, checks it is a PDF, commits it under menus/specialty/
   and clears the pieces. Pieces live in FIXED slots (upload:pdf:0…n, each
   value "<id>:<base64>"), and piece 0 of a new upload empties every slot
   first, so an upload abandoned halfway (tab closed, network gone) is wiped by
   the next one instead of piling 3 MB rows up in Neon; a refused upload clears
   them at once (audit 2026-12-01). One admin, one upload at a time.
   test/specialty.test.js drives this handler. */
const PDF_MAX_BYTES = 12 * 1024 * 1024;
const PDF_PIECE = 3 * 1024 * 1024;   // base64 chars per request (~2.25 MB of file)
const PDF_MAX_PIECES = Math.ceil(PDF_MAX_BYTES * 4 / 3 / PDF_PIECE) + 1;

async function handlePdf(body, res) {
  const settings = require('../../lib/orders/store');
  const id = String(body.id || '');
  const index = Number(body.index), total = Number(body.total);
  const chunk = String(body.chunk || '');
  if (!/^[a-f0-9]{16}$/.test(id) || !Number.isInteger(total) || total < 1 || total > PDF_MAX_PIECES ||
      !Number.isInteger(index) || index < 0 || index >= total) {
    return res.status(400).json({ error: 'That upload could not be read. Please try again.' });
  }
  if (!chunk || chunk.length > PDF_PIECE || !/^[A-Za-z0-9+/=]+$/.test(chunk)) {
    return res.status(400).json({ error: 'That upload could not be read. Please try again.' });
  }
  const key = (i) => 'upload:pdf:' + i;
  const clear = async () => { if (total > 1) for (let i = 0; i < PDF_MAX_PIECES; i++) await settings.setSetting(key(i), null).catch(() => {}); };
  let parts = [chunk];
  if (total > 1) {
    try {
      await settings.init();
      if (index === 0) await clear();
      await settings.setSetting(key(index), id + ':' + chunk);
    } catch (e) { return res.status(502).json({ error: 'Upload failed — please try again.' }); }
    if (index < total - 1) return res.status(200).json({ ok: true, received: index });
    parts = [];
    for (let i = 0; i < total; i++) {
      const p = await settings.getSetting(key(i)).catch(() => null);
      if (!p || p.slice(0, id.length + 1) !== id + ':') {
        await clear();
        return res.status(409).json({ error: 'Part of the file did not arrive. Please upload it again.' });
      }
      parts.push(p.slice(id.length + 1));
    }
  }
  const buf = Buffer.from(parts.join(''), 'base64');
  if (!buf.length) { await clear(); return res.status(400).json({ error: 'That file is empty.' }); }
  if (buf.length > PDF_MAX_BYTES) { await clear(); return res.status(413).json({ error: 'Please use a PDF under 12 MB.' }); }
  if (buf.slice(0, 5).toString('latin1') !== '%PDF-') { await clear(); return res.status(400).json({ error: 'That file is not a PDF. Export the menu as a PDF and upload that.' }); }

  const hint = String(body.filename || 'specialty-menu').toLowerCase().replace(/\.pdf$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'specialty-menu';
  const rel = 'menus/specialty/' + hint + '-' + crypto.randomBytes(4).toString('hex') + '.pdf';
  try { await store.writeFile(rel, buf, { message: 'CMS: upload specialty menu ' + rel }); }
  catch (e) { await clear(); return res.status(502).json({ error: 'Upload failed: ' + (e && e.message || e) }); }
  await clear();
  return res.status(200).json({ ok: true, path: rel });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  const s = auth.requireAuth(req, res, true);
  if (!s) return;

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  if (body.kind === 'pdf') return handlePdf(body, res);

  const dataUrl = String(body.data || '');
  const m = dataUrl.match(/^data:([\w/+.-]+);base64,(.+)$/);
  if (!m) return res.status(400).json({ error: 'Expected a base64 image.' });

  const mime = m[1].toLowerCase();
  const ext = EXT[mime];
  if (!ext) return res.status(400).json({ error: 'Only JPG, PNG, WebP or GIF images are allowed.' });

  let buf;
  try { buf = Buffer.from(m[2], 'base64'); } catch (e) { return res.status(400).json({ error: 'That image could not be read.' }); }
  if (!buf.length) return res.status(400).json({ error: 'That image is empty.' });
  if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'Please use an image under 3 MB.' });
  if (!looksLikeImage(buf, mime)) return res.status(400).json({ error: 'That file does not look like a valid image.' });

  const hint = String(body.filename || 'photo').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'photo';
  const filename = hint + '-' + crypto.randomBytes(4).toString('hex') + '.' + ext;

  let rel;
  try { rel = await store.writeImage(buf, filename, { message: 'CMS: upload ' + filename }); }
  catch (e) { return res.status(502).json({ error: 'Upload failed: ' + (e && e.message || e) }); }

  return res.status(200).json({ ok: true, path: rel });
};
