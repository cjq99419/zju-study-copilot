/**
 * ZJUAM (统一身份认证) adapter.
 *
 * The CAS login encrypts the password with the RSA public key returned by
 * `/cas/v2/getPubKey` (raw modular exponentiation, no padding) and posts it as
 * a hex string. Everything here is pure Node 22 (BigInt only).
 *
 * CAPTCHA / SMS challenges are NEVER solved or bypassed: they are surfaced to
 * the caller as `challenge_required` so the local UI can ask the student.
 */

import {fetchWithJar} from './http-client.mjs';

const LOGIN_URL = 'https://zjuam.zju.edu.cn/cas/login';
const PUBKEY_URL = 'https://zjuam.zju.edu.cn/cas/v2/getPubKey';
const CAS_HOST = 'zjuam.zju.edu.cn';
const CAPTCHA_ENDPOINTS = [
  'https://zjuam.zju.edu.cn/cas/v2/getKaptcha',
  'https://zjuam.zju.edu.cn/cas/kaptcha',
  'https://zjuam.zju.edu.cn/cas/v2/getKaptchaPic',
];

/**
 * RSA encrypt a password exactly like the ZJUAM web page:
 * `c = m^e mod n`, with `m` the big-endian UTF-8 bytes of the password and the
 * result lower-case hex left-padded to the modulus width.
 */
export function encryptZjuamPassword(password, modulusHex, exponentHex) {
  const modulus = String(modulusHex || '').trim();
  const exponent = String(exponentHex || '').trim();
  if (!modulus || !exponent) throw new Error('统一身份认证公钥缺失');
  const n = BigInt(`0x${modulus}`);
  if (n <= 0n) throw new Error('统一身份认证公钥不正确');
  const e = BigInt(`0x${exponent}`);

  const messageHex = Buffer.from(String(password ?? ''), 'utf8').toString('hex');
  let base = messageHex ? BigInt(`0x${messageHex}`) % n : 0n;
  let result = 1n;
  let power = e;
  while (power > 0n) {
    if (power & 1n) result = (result * base) % n;
    base = (base * base) % n;
    power >>= 1n;
  }

  const paddedLength = Math.ceil(modulus.length / 2) * 2;
  return result.toString(16).padStart(paddedLength, '0');
}

function extractExecution(html) {
  const text = String(html || '');
  const patterns = [
    /name="execution"\s+value="([^"]+)"/,
    /value="([^"]+)"\s+name="execution"/,
    /id="execution"[^>]*value="([^"]+)"/,
    /name='execution'\s+value='([^']+)'/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[1];
  }
  return '';
}

function extractCaptchaSrc(html) {
  const source = String(html || '');
  const yzmMatch = source.match(
    /<img[^>]*id=["']yzmPic["'][^>]*\bsrc=["']([^"']+)["'][^>]*>|<img[^>]*\bsrc=["']([^"']+)["'][^>]*id=["']yzmPic["'][^>]*>/i,
  );
  const kaptchaImgMatch = !yzmMatch
    ? source.match(/<img[^>]*\bsrc=["']([^"']*(?:kaptcha|captcha)[^"']*)["'][^>]*>/i)
    : null;
  const raw =
    yzmMatch && (yzmMatch[1] || yzmMatch[2])
      ? String(yzmMatch[1] || yzmMatch[2]).trim()
      : kaptchaImgMatch && kaptchaImgMatch[1]
        ? String(kaptchaImgMatch[1]).trim()
        : '';
  if (!raw || raw.startsWith('javascript:')) return '';
  try {
    return new URL(raw, LOGIN_URL).toString();
  } catch {
    return '';
  }
}

function hasActiveCaptcha(html, errText = '') {
  const source = String(html || '');
  if (/验证码|captcha|authcode/i.test(String(errText || ''))) return true;
  if (extractCaptchaSrc(source)) return true;
  const kaptchaTag = source.match(/<[^>]*id=["']kaptcha["'][^>]*>/i);
  if (kaptchaTag) {
    // On ZJUAM's real login page, <div class="code" id="kaptcha"> is always
    // present and hidden by CSS `.code { display: none }`. Only treat it as
    // active when inline styling explicitly displays it.
    if (/style=["'][^"']*display\s*:\s*(?:block|flex|inline|grid)/i.test(kaptchaTag[0])) {
      return true;
    }
  }
  return false;
}

function hasSmsChallenge(html, errText = '') {
  const source = String(html || '');
  if (/动态口令|短信验证码|二次验证|短信认证/i.test(String(errText || ''))) {
    return true;
  }
  const sendsmsTag = source.match(/<[^>]*id=["']sendsms["'][^>]*>/i);
  if (
    sendsmsTag &&
    !/style=["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(sendsmsTag[0])
  ) {
    return true;
  }
  const smscodeTag = source.match(/<[^>]*id=["']smscode["'][^>]*>/i);
  if (
    smscodeTag &&
    !/style=["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(smscodeTag[0])
  ) {
    return true;
  }
  return /二次验证|短信验证码/i.test(stripTags(source));
}

function stripTags(value) {
  return String(value || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractErrorText(html) {
  const match = String(html || '').match(
    /<[^>]*id=["']errormsg["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
  );
  if (match) return stripTags(match[1]);
  const generic = String(html || '').match(
    /<[^>]*class=["'][^"']*(?:error|alert)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
  );
  return generic ? stripTags(generic[1]) : '';
}

function stripDataUrl(value) {
  const text = String(value || '');
  const comma = text.indexOf(',');
  return text.startsWith('data:') && comma >= 0 ? text.slice(comma + 1) : text;
}

/**
 * Best-effort fetch of the CAPTCHA image so the student can read it in the
 * local UI. We only *display* it; solving is always manual.
 */
async function fetchCaptchaImage(jar, {fetchImpl, srcUrl = ''}) {
  const candidates = [];
  if (srcUrl) candidates.push(srcUrl);
  for (const url of CAPTCHA_ENDPOINTS) {
    if (!candidates.includes(url)) candidates.push(url);
  }
  for (const url of candidates) {
    try {
      const {res} = await fetchWithJar(jar, url, {
        fetchImpl,
        headers: {Accept: 'image/*,*/*;q=0.8'},
      });
      if (!res || !res.ok) continue;
      const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) continue;
      let buffer;
      if (typeof res.arrayBuffer === 'function') {
        buffer = Buffer.from(await res.arrayBuffer());
      } else if (typeof res.text === 'function') {
        buffer = Buffer.from(await res.text(), 'utf8');
      } else {
        continue;
      }
      if (!buffer.length) continue;

      const asText = buffer.toString('utf8').trim();
      if (/^<!doctype\s+html|^<html[\s>]/i.test(asText)) continue;
      if (asText.startsWith('{')) {
        try {
          const payload = JSON.parse(asText);
          const inner =
            payload.image || payload.captcha || payload.img || payload.data;
          if (typeof inner === 'string' && inner.length > 32) {
            return stripDataUrl(inner).replace(/\s+/g, '');
          }
          continue;
        } catch {
          /* not JSON: treat as an image payload */
        }
      }
      return buffer.toString('base64');
    } catch {
      /* try the next candidate endpoint */
    }
  }
  return '';
}

async function readResponseText(res) {
  if (!res) return '';
  try {
    if (typeof res.text === 'function') return String(await res.text());
  } catch {
    /* ignore */
  }
  return '';
}

function challengePayload({type, execution, captchaImageBase64, message}) {
  const payload = {ok: false, status: 'challenge_required', challengeType: type};
  if (execution) payload.execution = execution;
  if (captchaImageBase64) payload.captchaImageBase64 = captchaImageBase64;
  payload.message = message;
  return payload;
}

/**
 * Log into ZJUAM.
 *
 * `authcode` + `execution` resume a previous `challenge_required` attempt
 * (the execution token is invalidated on every CAS response, so the caller must
 * pass back the newest one).
 */
export async function loginZjuam(
  jar,
  {username, password, authcode = '', execution = '', fetchImpl = fetch} = {},
) {
  const user = String(username || '').trim();
  const pass = String(password || '');
  let executionToken = String(execution || '');

  if (!(authcode && executionToken)) {
    const {res: loginRes} = await fetchWithJar(jar, LOGIN_URL, {fetchImpl});
    const loginHtml = await readResponseText(loginRes);
    executionToken = extractExecution(loginHtml);
    if (!executionToken) {
      return {
        ok: false,
        status: 'auth_failed',
        message: '统一身份认证页面已更新，暂时无法登录',
      };
    }
    // A captcha rendered on the very first page means the account/IP is already
    // rate-limited: surface it immediately instead of posting credentials.
    const initialErrText = extractErrorText(loginHtml);
    if (hasActiveCaptcha(loginHtml, initialErrText)) {
      const captchaImageBase64 = await fetchCaptchaImage(jar, {
        fetchImpl,
        srcUrl: extractCaptchaSrc(loginHtml),
      });
      return challengePayload({
        type: 'captcha',
        execution: executionToken,
        captchaImageBase64,
        message: '统一身份认证触发图形验证码，请手动输入验证码后继续。',
      });
    }
  }

  const {res: keyRes} = await fetchWithJar(jar, PUBKEY_URL, {fetchImpl});
  let keyPayload = null;
  try {
    keyPayload = typeof keyRes?.json === 'function' ? await keyRes.json() : null;
  } catch {
    keyPayload = null;
  }
  if (!keyPayload?.modulus || !keyPayload?.exponent) {
    return {
      ok: false,
      status: 'auth_failed',
      message: '统一身份认证公钥获取失败',
    };
  }

  const encrypted = encryptZjuamPassword(
    pass,
    keyPayload.modulus,
    keyPayload.exponent,
  );

  const form = new URLSearchParams();
  form.set('username', user);
  form.set('password', encrypted);
  form.set('execution', executionToken);
  form.set('_eventId', 'submit');
  if (authcode) form.set('authcode', String(authcode));

  const {res: postRes} = await fetchWithJar(jar, LOGIN_URL, {
    fetchImpl,
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'text/html,application/xhtml+xml',
      Referer: LOGIN_URL,
    },
    body: form.toString(),
  });

  if (jar.has('iPlanetDirectoryPro')) {
    return {ok: true, status: 'authenticated'};
  }

  const html = await readResponseText(postRes);
  const errText = extractErrorText(html);
  const newExecution = extractExecution(html) || executionToken;

  if (hasActiveCaptcha(html, errText)) {
    const captchaImageBase64 = await fetchCaptchaImage(jar, {
      fetchImpl,
      srcUrl: extractCaptchaSrc(html),
    });
    return challengePayload({
      type: 'captcha',
      execution: newExecution,
      captchaImageBase64,
      message: '统一身份认证触发图形验证码，请手动输入验证码后继续。',
    });
  }

  if (hasSmsChallenge(html, errText)) {
    return challengePayload({
      type: 'mfa',
      execution: newExecution,
      message: '统一身份认证需要二次验证。',
    });
  }

  return {
    ok: false,
    status: 'auth_failed',
    message: errText || '学号或密码不正确',
  };
}

/**
 * Reuse a cookie from the local vault or transparently log in with the stored
 * credentials. Updated cookies are always written back to the vault so a
 * captcha challenge can be resumed after a restart.
 */
export async function ensureZjuamSession(
  jar,
  {vault, fetchImpl = fetch} = {},
) {
  if (jar.has('iPlanetDirectoryPro', CAS_HOST)) {
    return {ok: true, status: 'authenticated', reused: true};
  }

  const credentials = vault && typeof vault.getCredentials === 'function'
    ? vault.getCredentials()
    : null;
  if (!credentials) {
    return {
      ok: false,
      status: 'no_credentials',
      reused: false,
      message: '尚未配置统一身份认证账号，请先在设置中填写。',
    };
  }

  const result = await loginZjuam(jar, {
    username: credentials.username,
    password: credentials.password,
    fetchImpl,
  });

  try {
    vault.setCookies(jar.toJSON());
  } catch {
    /* vault write failures must not break the login flow */
  }

  return {...result, reused: false};
}

export {LOGIN_URL, PUBKEY_URL};
