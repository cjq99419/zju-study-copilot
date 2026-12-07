/**
 * Zero-dependency HTTP helpers shared by every ZJU adapter.
 *
 * Node 22 only: built-in `fetch`, no npm packages.
 *
 * - `CookieJar` keeps CAS / Zhiyun / Courses cookies in memory (and serializes
 *   them for the local encrypted vault) with RFC 6265-ish domain, path and
 *   expiry handling.
 * - `fetchWithJar` follows redirects manually so every hop can persist
 *   `Set-Cookie` headers before the next request is issued.
 * - `redactSecrets` masks tokens and credentials before anything is logged,
 *   persisted in sync logs or surfaced in an error message.
 */

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const MAX_REDIRECTS = 15;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function toEpochSeconds(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
}

function hostOf(urlStr) {
  try {
    return new URL(String(urlStr)).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function pathOf(urlStr) {
  try {
    const pathname = new URL(String(urlStr)).pathname;
    return pathname && pathname.startsWith('/') ? pathname : '/';
  } catch {
    return '/';
  }
}

function isSecureUrl(urlStr) {
  try {
    return new URL(String(urlStr)).protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeCookiePath(value) {
  const path = String(value || '').trim();
  return path.startsWith('/') ? path : '/';
}

function defaultPath(urlStr) {
  const pathname = pathOf(urlStr);
  if (pathname.endsWith('/')) return pathname;
  const idx = pathname.lastIndexOf('/');
  return idx <= 0 ? '/' : pathname.slice(0, idx);
}

function domainMatch(host, domain) {
  const h = String(host || '').toLowerCase();
  const d = String(domain || '').replace(/^\./, '').toLowerCase();
  if (!h || !d) return false;
  if (h === d) return true;
  return h.endsWith(`.${d}`);
}

function domainScopeMatch(host, cookieDomain) {
  return domainMatch(host, cookieDomain) || domainMatch(cookieDomain, host);
}

function pathMatch(requestPath, cookiePath) {
  const rp = requestPath || '/';
  const cp = normalizeCookiePath(cookiePath);
  if (rp === cp) return true;
  if (!rp.startsWith(cp)) return false;
  if (cp.endsWith('/')) return true;
  return rp.charAt(cp.length) === '/';
}

function readHeaderValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    try {
      const value = headers.get(name);
      if (value !== null && value !== undefined) return String(value);
    } catch {
      /* fall through to plain-object lookup */
    }
  }
  const target = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== target) continue;
    const raw = headers[key];
    return Array.isArray(raw) ? String(raw[0] ?? '') : String(raw ?? '');
  }
  return '';
}

function splitSetCookieHeader(value) {
  // Expires values contain commas ("Wed, 21 Oct 2026 07:28:00 GMT"); only split
  // where the next token looks like a new `cookie=value` pair.
  return String(value).split(/,(?=\s*[^;,\s=]+=)/);
}

function readSetCookieHeaders(headers) {
  if (!headers) return [];
  if (typeof headers.getSetCookie === 'function') {
    try {
      const list = headers.getSetCookie();
      if (Array.isArray(list) && list.length) return list.map(String);
    } catch {
      /* fall through */
    }
  }
  const plain = headers['set-cookie'] ?? headers['Set-Cookie'];
  if (Array.isArray(plain)) return plain.map(String);
  if (typeof plain === 'string') return splitSetCookieHeader(plain);
  if (typeof headers.get === 'function') {
    try {
      const joined = headers.get('set-cookie');
      if (joined) return splitSetCookieHeader(joined);
    } catch {
      /* ignore */
    }
  }
  return [];
}

function setHeaderCaseInsensitive(headers, name, value) {
  const target = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) {
      headers[key] = value;
      return;
    }
  }
  headers[name] = value;
}

function getHeaderCaseInsensitive(headers, name) {
  const target = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) return String(headers[key] ?? '');
  }
  return '';
}

/**
 * In-memory cookie jar.
 *
 * Cookie shape: `{name, value, domain, path, hostOnly, secure, httpOnly,
 * sameSite, expires}` where `expires` is epoch seconds (null = session cookie).
 */
export class CookieJar {
  constructor(initialCookies = []) {
    this.cookies = [];
    this._seq = 0;
    if (Array.isArray(initialCookies)) {
      for (const raw of initialCookies) this._restore(raw);
    }
  }

  _restore(raw) {
    if (!raw || typeof raw !== 'object') return;
    const name = String(raw.name ?? '').trim();
    const domain = String(raw.domain ?? '').replace(/^\./, '').toLowerCase();
    if (!name || !domain) return;
    const cookie = {
      name,
      value: String(raw.value ?? ''),
      domain,
      path: normalizeCookiePath(raw.path),
      hostOnly: raw.hostOnly === undefined ? true : Boolean(raw.hostOnly),
      secure: Boolean(raw.secure),
      httpOnly: Boolean(raw.httpOnly),
      sameSite: raw.sameSite ? String(raw.sameSite) : '',
      expires: toEpochSeconds(raw.expires ?? raw.expirationDate ?? null),
    };
    if (cookie.expires !== null && cookie.expires <= nowSeconds()) return;
    this._put(cookie);
  }

  _put(cookie) {
    this._remove(cookie.name, cookie.domain, cookie.path);
    this.cookies.push({...cookie, seq: this._seq++});
  }

  _remove(name, domain, path) {
    this.cookies = this.cookies.filter(
      (c) => !(c.name === name && c.domain === domain && c.path === path),
    );
  }

  /** Serialize non-expired cookies for `vault.setCookies()`. */
  toJSON() {
    const now = nowSeconds();
    const out = [];
    for (const c of this.cookies) {
      if (c.expires !== null && c.expires <= now) continue;
      out.push({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        hostOnly: c.hostOnly,
        secure: c.secure,
        httpOnly: c.httpOnly,
        sameSite: c.sameSite,
        expires: c.expires,
      });
    }
    return out;
  }

  /** Apply every `Set-Cookie` header returned for `urlStr`. */
  setFromResponse(urlStr, headers) {
    for (const line of readSetCookieHeaders(headers)) {
      this._setCookieLine(line, urlStr);
    }
  }

  _setCookieLine(line, urlStr) {
    if (typeof line !== 'string' || !line.trim()) return;
    const parts = line.split(';');
    const pair = parts.shift() || '';
    const eq = pair.indexOf('=');
    if (eq <= 0) return;
    const name = pair.slice(0, eq).trim();
    let value = pair.slice(eq + 1).trim();
    if (!name) return;
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }

    const host = hostOf(urlStr);
    if (!host) return;

    const attrs = new Map();
    for (const part of parts) {
      const idx = part.indexOf('=');
      const key = (idx < 0 ? part : part.slice(0, idx)).trim().toLowerCase();
      const val = idx < 0 ? '' : part.slice(idx + 1).trim();
      if (key) attrs.set(key, val);
    }

    const domainAttr = attrs.get('domain');
    const domain = domainAttr
      ? domainAttr.replace(/^\./, '').toLowerCase()
      : host;
    const hostOnly = !domainAttr;
    if (domainAttr && !domainMatch(host, domain)) return;

    const pathAttr = attrs.get('path');
    const path =
      pathAttr && pathAttr.startsWith('/') ? pathAttr : defaultPath(urlStr);

    let expires = null;
    if (attrs.has('max-age')) {
      const secs = Number(attrs.get('max-age'));
      if (Number.isFinite(secs)) expires = nowSeconds() + Math.trunc(secs);
    } else if (attrs.has('expires')) {
      expires = toEpochSeconds(attrs.get('expires'));
    }

    const remove = value === '' || (expires !== null && expires <= nowSeconds());
    if (remove) {
      this._remove(name, domain, path);
      return;
    }

    this._put({
      name,
      value,
      domain,
      path,
      hostOnly,
      secure: attrs.has('secure'),
      httpOnly: attrs.has('httponly'),
      sameSite: attrs.get('samesite') || '',
      expires,
    });
  }

  /** Value of the best-matching cookie, or `''`. */
  get(name, domainSub) {
    const now = nowSeconds();
    let best = null;
    for (const c of this.cookies) {
      if (c.name !== name) continue;
      if (c.expires !== null && c.expires <= now) continue;
      if (domainSub) {
        const host = String(domainSub).toLowerCase();
        if (c.hostOnly ? host !== c.domain : !domainScopeMatch(host, c.domain)) continue;
      }
      if (
        !best ||
        c.path.length > best.path.length ||
        (c.path.length === best.path.length && c.seq > best.seq)
      ) {
        best = c;
      }
    }
    return best ? best.value : '';
  }

  has(name, domainSub) {
    const now = nowSeconds();
    const scoped = domainSub ? String(domainSub).toLowerCase() : '';
    return this.cookies.some((c) => {
      if (c.name !== name) return false;
      if (c.expires !== null && c.expires <= now) return false;
      if (!scoped) return true;
      return c.hostOnly ? scoped === c.domain : domainScopeMatch(scoped, c.domain);
    });
  }

  clear() {
    this.cookies = [];
  }

  /** `Cookie` request header value for `urlStr`, or `''`. */
  headerFor(urlStr) {
    const host = hostOf(urlStr);
    if (!host) return '';
    const secure = isSecureUrl(urlStr);
    const requestPath = pathOf(urlStr);
    const now = nowSeconds();
    const selected = this.cookies.filter((c) => {
      if (c.expires !== null && c.expires <= now) return false;
      if (c.secure && !secure) return false;
      if (c.hostOnly ? host !== c.domain : !domainMatch(host, c.domain)) return false;
      return pathMatch(requestPath, c.path);
    });
    selected.sort((a, b) => b.path.length - a.path.length || a.seq - b.seq);
    return selected.map((c) => `${c.name}=${c.value}`).join('; ');
  }
}

/**
 * Fetch with automatic cookie persistence across redirect hops.
 *
 * @returns `{res, url, nextUrl, hops}` — `url` is the final requested URL and
 *   `nextUrl` is the (unfollowed) redirect target when `stopAt` matched.
 */
export async function fetchWithJar(
  jar,
  url,
  {
    method = 'GET',
    headers,
    body,
    followRedirects = true,
    stopAt,
    timeoutMs = 20000,
    fetchImpl = fetch,
  } = {},
) {
  let currentUrl = String(url);
  let currentMethod = String(method || 'GET').toUpperCase();
  let currentBody = body;
  let hops = 0;

  while (true) {
    const requestHeaders = {...(headers || {})};
    if (!getHeaderCaseInsensitive(requestHeaders, 'user-agent')) {
      setHeaderCaseInsensitive(requestHeaders, 'User-Agent', DEFAULT_USER_AGENT);
    }
    const cookieHeader = jar.headerFor(currentUrl);
    if (cookieHeader && !getHeaderCaseInsensitive(requestHeaders, 'cookie')) {
      setHeaderCaseInsensitive(requestHeaders, 'Cookie', cookieHeader);
    }

    const init = {method: currentMethod, headers: requestHeaders, redirect: 'manual'};
    if (
      currentMethod !== 'GET' &&
      currentMethod !== 'HEAD' &&
      currentBody !== undefined &&
      currentBody !== null
    ) {
      init.body = currentBody;
    }
    if (
      Number.isFinite(timeoutMs) &&
      timeoutMs > 0 &&
      typeof AbortSignal !== 'undefined' &&
      typeof AbortSignal.timeout === 'function'
    ) {
      init.signal = AbortSignal.timeout(timeoutMs);
    }

    let res;
    try {
      res = await fetchImpl(currentUrl, init);
    } catch (err) {
      if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        const timeoutError = new Error('请求超时，请检查网络后重试');
        timeoutError.code = 'ETIMEDOUT';
        timeoutError.cause = err;
        throw timeoutError;
      }
      throw err;
    }

    jar.setFromResponse(currentUrl, res.headers);

    const status = Number(res.status) || 0;
    const location = readHeaderValue(res.headers, 'location');
    if (!followRedirects || !location || !REDIRECT_STATUSES.has(status)) {
      return {res, url: currentUrl, nextUrl: '', hops};
    }

    let nextUrl = '';
    try {
      nextUrl = new URL(location, currentUrl).toString();
    } catch {
      return {res, url: currentUrl, nextUrl: '', hops};
    }

    if (typeof stopAt === 'function' && stopAt(nextUrl)) {
      try { res.body?.cancel?.(); } catch {}
      return {res, url: currentUrl, nextUrl, hops};
    }
    if (hops >= MAX_REDIRECTS) {
      try { res.body?.cancel?.(); } catch {}
      return {res, url: currentUrl, nextUrl, hops};
    }
    try { res.body?.cancel?.(); } catch {}

    hops += 1;
    if (status === 302 || status === 303) {
      currentMethod = 'GET';
      currentBody = undefined;
    }
    currentUrl = nextUrl;
  }
}

/**
 * Mask sensitive values before they reach a log line, sync log or UI error.
 * Accepts strings (also JSON payloads); objects are stringified.
 */
export function redactSecrets(text) {
  if (text === null || text === undefined) return '';
  let out;
  if (typeof text === 'string') {
    out = text;
  } else {
    try {
      out = JSON.stringify(text);
    } catch {
      out = String(text);
    }
  }

  out = out.replace(
    /(iPlanetDirectoryPro\s*[:=]\s*)([^\s,;"'&}]+)/gi,
    '$1***',
  );
  out = out.replace(
    /(Authorization\s*[:=]\s*)(?:Bearer\s+)?([^\s,;"'&}]+)/gi,
    '$1***',
  );
  out = out.replace(
    /(X-Access-Token\s*[:=]\s*)([^\s,;"'&}]+)/gi,
    '$1***',
  );
  out = out.replace(
    /((?:password|passwd|pwd)\s*["']?\s*[:=]\s*["']?)([^\s,;"'&}]+)/gi,
    '$1***',
  );
  out = out.replace(/(_token\s*["']?\s*[:=]\s*["']?)([^\s,;"'&}]+)/gi, '$1***');
  out = out.replace(/(Cookie\s*[:=]\s*)([^\r\n]+)/gi, '$1***');
  return out;
}
