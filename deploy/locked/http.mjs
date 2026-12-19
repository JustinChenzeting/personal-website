// Shared response policy for an isolated, password-protected Worker.
// The site provides its own entry screen and keeps every file outside static assets.
const headers = {
  'Cache-Control': 'private, no-store, no-transform',
  'CDN-Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
  'Referrer-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'",
};

export function lockedSite({base, prompt, publicFile, content}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const path = url.pathname.slice(base.length);
      const respond = (body, type, status = 200, extra = {}) => new Response(
        request.method === 'HEAD' ? null : body,
        {status, headers: {...headers, 'Content-Type':type, ...extra}}
      );
      const missing = () => respond('', 'text/plain', 404);
      if (url.pathname === base.slice(0, -1)) {
        return respond('', 'text/plain', 308, {Location:base});
      }
      if (!url.pathname.startsWith(base)) return missing();
      const secure = url.protocol === 'https:';
      if (!secure && url.hostname !== '127.0.0.1') return missing();
      const name = secure ? '__Secure-room' : 'room';
      const cookie = (request.headers.get('Cookie') || '').split(';')
        .map(part => part.trim()).find(part => part.startsWith(name+'='));
      const raw = cookie?.slice(name.length + 1);
      const token = /^[a-f0-9-]{72}$/.test(raw) ? raw : null;
      const sessions = () => env.SESSIONS.getByName(base);
      const entry = (error = '', status = 200, extra) =>
        respond(prompt(error), 'text/html; charset=utf-8', status, extra);

      if (request.method === 'POST') {
        if (request.headers.get('Origin') !== url.origin) return respond('', 'text/plain', 403);
        const redirect = value => respond('', 'text/plain', 303, {
          Location:base,
          'Set-Cookie':name+'='+value+'; Path='+base+'; HttpOnly; SameSite=Strict'
            +(secure ? '; Secure' : '')+(value ? '' : '; Max-Age=0'),
        });
        if (path === 'lock') {
          if (token) await sessions().lock(token);
          return redirect('');
        }
        if (path !== 'unlock') return missing();
        const length = Number(request.headers.get('Content-Length'));
        const type = request.headers.get('Content-Type')?.split(';')[0];
        if (type !== 'application/x-www-form-urlencoded' || !(length > 0 && length <= 512)) {
          return respond('', 'text/plain', 400);
        }
        const address = request.headers.get('CF-Connecting-IP') || 'local';
        const {success} = await env.LOGIN_LIMIT.limit({key:address});
        if (!success) return entry('Too many attempts. Try again in a minute.', 429, {'Retry-After':'60'});
        const form = new URLSearchParams(await request.text());
        const result = await sessions().unlock(form.get('password') || '');
        if (result.status === 429) return entry('Too many attempts. Please try later.', 429, {'Retry-After':String(result.retry)});
        if (result.status === 503) return entry('Access is temporarily unavailable.', 503);
        if (result.status !== 200) return entry('Incorrect password. Please try again.');
        if (token) await sessions().lock(token);
        return redirect(result.token);
      }

      if (!['GET','HEAD'].includes(request.method)) return missing();
      const file = publicFile(path);
      if (file) return respond(file.body, file.type);
      const opened = token && await sessions().active(token);
      if (!opened) return path ? missing() : entry();
      const privateFile = content(path, Date.now());
      if (!privateFile) return missing();
      return respond(privateFile.body, privateFile.type);
    },
  };
}
