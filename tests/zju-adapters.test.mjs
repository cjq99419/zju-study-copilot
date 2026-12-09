/**
 * Offline regression suite for the ZJU data-pipeline adapters.
 *
 * NO live network calls: every `fetchImpl` is a deterministic mock.
 * NO real student ids, names or courses: only generic fictional examples.
 */

import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

import {
  CookieJar,
  fetchWithJar,
  redactSecrets,
} from '../server/zju/http-client.mjs';
import {
  encryptZjuamPassword,
  ensureZjuamSession,
  loginZjuam,
} from '../server/zju/zjuam.mjs';
import {
  ZJU_PERIOD_TIMES,
  authenticateYjsy,
  fetchYjsyCalendar,
  fetchYjsyTimetable,
} from '../server/zju/yjsy.mjs';
import {fetchZdbkTimetable, parseSelectedOption} from '../server/zju/zdbk.mjs';
import {
  authenticateZhiyun,
  bucketAsrToSlides,
  extractJwt,
  fetchZhiyunCourseDetail,
  fetchZhiyunLessonAsr,
  fetchZhiyunLessonPpt,
  fetchZhiyunMonthLessons,
  lastCalendarMonths,
} from '../server/zju/zhiyun.mjs';
import {fetchCoursesData, stripHtml} from '../server/zju/courses.mjs';
import {
  cleanLocation,
  cleanTeacherNames,
  matchAndMergeCourses,
  normalizeCourseName,
  normalizeSemesterLabel,
} from '../server/zju/matcher.mjs';
import {createSyncEngine} from '../server/zju/sync-engine.mjs';
import {createSettingsStore, openDatabase} from '../server/db.mjs';
import {createVault} from '../server/vault.mjs';

// ---------------------------------------------------------------------------
// Test doubles
// ---------------------------------------------------------------------------

function headersFrom(source = {}) {
  const map = new Map();
  const setCookies = [];
  for (const [key, value] of Object.entries(source)) {
    const lower = key.toLowerCase();
    if (lower === 'set-cookie') {
      for (const item of Array.isArray(value) ? value : [value]) {
        setCookies.push(String(item));
      }
      continue;
    }
    map.set(lower, String(value));
  }
  return {
    get(name) {
      const key = String(name).toLowerCase();
      return map.has(key) ? map.get(key) : null;
    },
    has(name) {
      return map.has(String(name).toLowerCase());
    },
    getSetCookie() {
      return setCookies.slice();
    },
  };
}

function response({status = 200, body = '', json, headers = {}, url = ''} = {}) {
  const text = json === undefined ? String(body) : JSON.stringify(json);
  return {
    status,
    ok: status >= 200 && status < 300,
    url,
    headers: headersFrom(headers),
    async text() {
      return text;
    },
    async json() {
      return JSON.parse(text);
    },
    async arrayBuffer() {
      return Buffer.from(text, 'utf8');
    },
  };
}

function routedFetch(routes) {
  const calls = [];
  const impl = async (url, init = {}) => {
    const target = String(url);
    calls.push({url: target, init});
    for (const [match, handler] of routes) {
      const hit = typeof match === 'string' ? target.includes(match) : match(target, init);
      if (!hit) continue;
      if (typeof handler === 'function') return handler({url: target, init, calls});
      return handler;
    }
    throw new Error(`Unexpected request in test: ${target}`);
  };
  impl.calls = calls;
  return impl;
}

function findCall(fetchImpl, predicate) {
  return fetchImpl.calls.find((call) => predicate(call.url, call.init));
}

function tempContext() {
  const dir = mkdtempSync(path.join(tmpdir(), 'zsc-zju-test-'));
  const db = openDatabase(dir);
  const vault = createVault(dir);
  return {
    dir,
    db,
    vault,
    dispose() {
      try {
        db.close();
      } catch {
        /* already closed */
      }
      rmSync(dir, {recursive: true, force: true});
    },
  };
}

// ---------------------------------------------------------------------------
// http-client.mjs
// ---------------------------------------------------------------------------

describe('CookieJar', () => {
  it('stores domain, host-only, path and secure cookies correctly', () => {
    const jar = new CookieJar();
    jar.setFromResponse(
      'https://zjuam.zju.edu.cn/cas/login',
      headersFrom({
        'Set-Cookie': [
          'iPlanetDirectoryPro=abc123; Domain=.zju.edu.cn; Path=/; Max-Age=3600; Secure; HttpOnly',
          'session=hostonly; Path=/; Max-Age=3600',
          'cas=scoped; Path=/cas; Max-Age=3600',
        ],
      }),
    );

    assert.equal(jar.get('iPlanetDirectoryPro'), 'abc123');
    assert.equal(jar.get('session'), 'hostonly');
    assert.equal(jar.has('cas'), true);

    const yjsyHeader = jar.headerFor('https://yjsy.zju.edu.cn/dashboard/analysis');
    assert.match(yjsyHeader, /iPlanetDirectoryPro=abc123/);
    assert.doesNotMatch(yjsyHeader, /session=hostonly/);
    assert.doesNotMatch(
      jar.headerFor('https://sub.zjuam.zju.edu.cn/cas/login'),
      /session=hostonly/,
    );
    assert.match(
      jar.headerFor('https://sub.yjsy.zju.edu.cn/x'),
      /iPlanetDirectoryPro=abc123/,
    );

    assert.match(jar.headerFor('https://zjuam.zju.edu.cn/cas/login'), /cas=scoped/);
    assert.match(jar.headerFor('https://zjuam.zju.edu.cn/cas'), /cas=scoped/);
    assert.doesNotMatch(jar.headerFor('https://zjuam.zju.edu.cn/case'), /cas=scoped/);

    // Secure cookies never leak over plain http.
    assert.doesNotMatch(
      jar.headerFor('http://zjuam.zju.edu.cn/cas/login'),
      /iPlanetDirectoryPro/,
    );

    // Domain restrictions: a different site receives nothing.
    assert.equal(jar.headerFor('https://example.com/'), '');
  });

  it('deletes cookies with empty values, Max-Age=0 or a past Expires', () => {
    const jar = new CookieJar();
    jar.setFromResponse(
      'https://zjuam.zju.edu.cn/cas/login',
      headersFrom({
        'Set-Cookie': [
          'a=1; Path=/; Max-Age=100',
          'b=2; Path=/; Max-Age=100',
          'c=3; Path=/; Max-Age=100',
        ],
      }),
    );
    assert.equal(jar.has('a'), true);

    jar.setFromResponse(
      'https://zjuam.zju.edu.cn/cas/login',
      headersFrom({
        'Set-Cookie': [
          'a=; Path=/; Max-Age=0',
          'b=; Path=/',
          'c=3; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
        ],
      }),
    );

    assert.equal(jar.has('a'), false);
    assert.equal(jar.has('b'), false);
    assert.equal(jar.has('c'), false);
  });

  it('serializes only live cookies and restores them losslessly', () => {
    const jar = new CookieJar([
      {name: 'live', value: '1', domain: 'zju.edu.cn', path: '/', hostOnly: false},
      {
        name: 'dead',
        value: '2',
        domain: 'zju.edu.cn',
        path: '/',
        expires: Math.floor(Date.now() / 1000) - 60,
      },
    ]);
    const serialized = jar.toJSON();
    assert.equal(serialized.length, 1);
    assert.equal(serialized[0].name, 'live');

    const restored = new CookieJar(serialized);
    assert.equal(restored.get('live'), '1');
    assert.equal(restored.headerFor('https://yjsy.zju.edu.cn/x'), 'live=1');

    restored.clear();
    assert.equal(restored.headerFor('https://yjsy.zju.edu.cn/x'), '');
  });
});

describe('fetchWithJar', () => {
  it('follows redirects, persists cookies on every hop and adds a UA', async () => {
    const jar = new CookieJar();
    const fetchImpl = routedFetch([
      [
        '/start',
        response({
          status: 302,
          headers: {location: '/mid', 'set-cookie': ['hop1=1; Path=/']},
        }),
      ],
      [
        '/mid',
        response({
          status: 303,
          headers: {
            location: 'https://b.example/final',
            'set-cookie': ['hop2=2; Path=/'],
          },
        }),
      ],
      [
        'https://b.example/final',
        response({status: 200, body: 'done', headers: {'set-cookie': ['done=1; Path=/']}}),
      ],
    ]);

    const result = await fetchWithJar(jar, 'https://a.example/start', {fetchImpl});
    assert.equal(result.res.status, 200);
    assert.equal(result.url, 'https://b.example/final');
    assert.equal(result.hops, 2);
    assert.equal(jar.get('hop1'), '1');
    assert.equal(jar.get('hop2'), '2');
    assert.equal(jar.get('done'), '1');
    assert.match(fetchImpl.calls[0].init.headers['User-Agent'], /Chrome/);
  });

  it('switches POST to GET on 302/303', async () => {
    const jar = new CookieJar();
    const fetchImpl = routedFetch([
      ['https://a.example/post', response({status: 303, headers: {location: '/get'}})],
      [
        '/get',
        ({init}) => {
          assert.equal(init.method, 'GET');
          assert.equal(init.body, undefined);
          return response({status: 200, body: 'ok'});
        },
      ],
    ]);

    const result = await fetchWithJar(jar, 'https://a.example/post', {
      method: 'POST',
      body: 'x=1',
      fetchImpl,
    });
    assert.equal(result.res.status, 200);
  });

  it('stops before following a stopAt redirect and exposes nextUrl', async () => {
    const jar = new CookieJar();
    const fetchImpl = routedFetch([
      [
        '/cas/login',
        response({
          status: 302,
          headers: {location: 'https://service.example/cb?ticket=ST-42'},
        }),
      ],
    ]);

    const result = await fetchWithJar(jar, 'https://cas.example/cas/login', {
      fetchImpl,
      stopAt: (next) => next.includes('ticket='),
    });

    assert.equal(result.res.status, 302);
    assert.equal(result.hops, 0);
    assert.match(result.nextUrl, /ticket=ST-42/);
    assert.equal(fetchImpl.calls.length, 1);
  });

  it('caps redirect loops at 15 hops', async () => {
    const jar = new CookieJar();
    const fetchImpl = routedFetch([
      [
        (url) => url.includes('/hop/'),
        ({url}) => {
          const hop = Number(url.split('/hop/')[1]);
          return response({status: 302, headers: {location: `/hop/${hop + 1}`}});
        },
      ],
    ]);

    const result = await fetchWithJar(jar, 'https://loop.example/hop/0', {fetchImpl});
    assert.equal(result.hops, 15);
    assert.equal(result.res.status, 302);
    assert.equal(fetchImpl.calls.length, 16);
  });
});

describe('redactSecrets', () => {
  it('masks every credential-ish token', () => {
    const masked = redactSecrets(
      'iPlanetDirectoryPro=abc123; Authorization: Bearer eyJhbGciOi.payload.sig; ' +
        'X-Access-Token: tok-1; password=p@ss; _token=zzz; Cookie: a=b',
    );
    for (const secret of ['abc123', 'eyJhbGciOi.payload.sig', 'tok-1', 'p@ss', 'zzz', 'a=b']) {
      assert.equal(masked.includes(secret), false, `leaked ${secret}`);
    }
    assert.match(masked, /iPlanetDirectoryPro=\*\*\*/);
  });
});

// ---------------------------------------------------------------------------
// zjuam.mjs
// ---------------------------------------------------------------------------

describe('encryptZjuamPassword', () => {
  it('performs big-endian RSA modular exponentiation with hex padding', () => {
    const modulus = '0CA1'; // 3233
    const exponent = '11'; // 17
    const encrypted = encryptZjuamPassword('A', modulus, exponent);
    const expected = (65n ** 17n % 3233n).toString(16).padStart(4, '0');
    assert.equal(encrypted, expected);
    assert.equal(encrypted.length, Math.ceil(modulus.length / 2) * 2);
  });

  it('uses UTF-8 bytes and pads to the modulus width', () => {
    const modulus = 'C5F2B9D1A7E34C8B0D6A1F3E5C7B9D2A4F6E8C0B1D3A5F7E9C2B4D6A8F0E1C3B5';
    const encrypted = encryptZjuamPassword('密码123', modulus, '03');
    const message = BigInt(`0x${Buffer.from('密码123', 'utf8').toString('hex')}`);
    const expected = (message ** 3n % BigInt(`0x${modulus}`)).toString(16);
    assert.equal(encrypted, expected.padStart(Math.ceil(modulus.length / 2) * 2, '0'));
    assert.equal(encrypted.length, Math.ceil(modulus.length / 2) * 2);
    assert.match(encrypted, /^[0-9a-f]+$/);
  });
});

describe('loginZjuam', () => {
  it('authenticates and stores iPlanetDirectoryPro', async () => {
    const fetchImpl = routedFetch([
      [
        (url, init) => url.includes('/cas/login') && init.method !== 'POST',
        response({
          status: 200,
          body: '<form><input type="hidden" name="execution" value="exec-1"></form>',
        }),
      ],
      [
        '/cas/v2/getPubKey',
        response({json: {modulus: '0CA1', exponent: '11'}}),
      ],
      [
        (url, init) => url.includes('/cas/login') && init.method === 'POST',
        response({
          status: 200,
          body: '<html>welcome</html>',
          headers: {
            'set-cookie': ['iPlanetDirectoryPro=ticket-1; Domain=.zju.edu.cn; Path=/'],
          },
        }),
      ],
    ]);

    const jar = new CookieJar();
    const result = await loginZjuam(jar, {
      username: '22500001',
      password: 'secret',
      fetchImpl,
    });

    assert.deepEqual(
      {ok: result.ok, status: result.status},
      {ok: true, status: 'authenticated'},
    );
    assert.equal(jar.get('iPlanetDirectoryPro'), 'ticket-1');

    const post = findCall(fetchImpl, (url, init) => url.includes('/cas/login') && init.method === 'POST');
    const form = new URLSearchParams(post.init.body);
    assert.equal(form.get('username'), '22500001');
    assert.equal(form.get('execution'), 'exec-1');
    assert.equal(form.get('_eventId'), 'submit');
    assert.equal(form.get('authcode'), null);
    assert.match(form.get('password'), /^[0-9a-f]{4}$/);
    assert.equal(form.get('password'), encryptZjuamPassword('secret', '0CA1', '11'));
  });

  it('surfaces a CAPTCHA challenge instead of solving it', async () => {
    const fetchImpl = routedFetch([
      [
        (url, init) => url.includes('/cas/login') && init.method !== 'POST',
        response({
          status: 200,
          body: '<input type="hidden" name="execution" value="exec-1">',
        }),
      ],
      [
        '/cas/v2/getPubKey',
        response({json: {modulus: '0CA1', exponent: '11'}}),
      ],
      [
        (url, init) => url.includes('/cas/login') && init.method === 'POST',
        response({
          status: 200,
          body:
            '<span id="errormsg">验证码错误</span>' +
            '<img id="yzmPic" src="/cas/v2/getKaptcha">' +
            '<input type="hidden" name="execution" value="exec-2">',
        }),
      ],
      ['/cas/v2/getKaptcha', response({status: 200, body: 'fake-captcha-bytes'})],
    ]);

    const jar = new CookieJar();
    const result = await loginZjuam(jar, {
      username: '22500001',
      password: 'secret',
      fetchImpl,
    });

    assert.equal(result.ok, false);
    assert.equal(result.status, 'challenge_required');
    assert.equal(result.challengeType, 'captcha');
    assert.equal(result.execution, 'exec-2');
    assert.equal(
      result.captchaImageBase64,
      Buffer.from('fake-captcha-bytes').toString('base64'),
    );
    assert.equal(
      result.message,
      '统一身份认证触发图形验证码，请手动输入验证码后继续。',
    );
    // Exactly one credential POST: challenges are never retried automatically.
    const posts = fetchImpl.calls.filter(
      (call) => call.url.includes('/cas/login') && call.init.method === 'POST',
    );
    assert.equal(posts.length, 1);
  });

  it('resumes with a user-supplied authcode and execution', async () => {
    const fetchImpl = routedFetch([
      ['/cas/v2/getPubKey', response({json: {modulus: '0CA1', exponent: '11'}})],
      [
        (url, init) => url.includes('/cas/login') && init.method === 'POST',
        response({
          status: 200,
          body: 'ok',
          headers: {'set-cookie': ['iPlanetDirectoryPro=ticket-9; Path=/']},
        }),
      ],
    ]);

    const jar = new CookieJar();
    const result = await loginZjuam(jar, {
      username: '22500001',
      password: 'secret',
      authcode: '4821',
      execution: 'exec-keep',
      fetchImpl,
    });

    assert.equal(result.status, 'authenticated');
    assert.equal(
      fetchImpl.calls.some((call) => call.url.includes('/cas/login') && call.init.method !== 'POST'),
      false,
      'resume flow must not re-fetch the login page',
    );
    const post = fetchImpl.calls.find((call) => call.init.method === 'POST');
    const form = new URLSearchParams(post.init.body);
    assert.equal(form.get('authcode'), '4821');
    assert.equal(form.get('execution'), 'exec-keep');
  });

  it('circuit-breaks on wrong credentials without retrying', async () => {
    const fetchImpl = routedFetch([
      [
        (url, init) => url.includes('/cas/login') && init.method !== 'POST',
        response({
          status: 200,
          body: '<input type="hidden" name="execution" value="exec-1">',
        }),
      ],
      ['/cas/v2/getPubKey', response({json: {modulus: '0CA1', exponent: '11'}})],
      [
        (url, init) => url.includes('/cas/login') && init.method === 'POST',
        response({
          status: 200,
          body: '<div id="errormsg">学号或密码不正确</div>',
        }),
      ],
    ]);

    const jar = new CookieJar();
    const result = await loginZjuam(jar, {
      username: '22500001',
      password: 'wrong',
      fetchImpl,
    });

    assert.equal(result.ok, false);
    assert.equal(result.status, 'auth_failed');
    assert.equal(result.message, '学号或密码不正确');
    assert.equal(fetchImpl.calls.length, 3);
  });

  it('ignores CSS-hidden kaptcha/sendsms placeholders on real ZJUAM HTML', async () => {
    const realLoginShell =
      '<form>' +
      '<input type="button" id="sendsms" value="获取动态口令" style="display:none" />' +
      '<div class="code" id="kaptcha"><img id="yzmPic" onclick="refreshCode();" /></div>' +
      '<input type="hidden" name="execution" value="exec-real-1">' +
      '</form>';

    const okFetch = routedFetch([
      [
        (url, init) => url.includes('/cas/login') && init.method !== 'POST',
        response({status: 200, body: realLoginShell}),
      ],
      ['/cas/v2/getPubKey', response({json: {modulus: '0CA1', exponent: '11'}})],
      [
        (url, init) => url.includes('/cas/login') && init.method === 'POST',
        response({
          status: 200,
          body: '<html>ok</html>',
          headers: {'set-cookie': ['iPlanetDirectoryPro=real-ticket; Domain=.zju.edu.cn; Path=/']},
        }),
      ],
    ]);

    const okJar = new CookieJar();
    const okRes = await loginZjuam(okJar, {
      username: '22500001',
      password: 'secret',
      fetchImpl: okFetch,
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.status, 'authenticated');

    const failFetch = routedFetch([
      [
        (url, init) => url.includes('/cas/login') && init.method !== 'POST',
        response({status: 200, body: realLoginShell}),
      ],
      ['/cas/v2/getPubKey', response({json: {modulus: '0CA1', exponent: '11'}})],
      [
        (url, init) => url.includes('/cas/login') && init.method === 'POST',
        response({
          status: 200,
          body: `${realLoginShell}<span id="errormsg">用户名或密码错误</span>`,
        }),
      ],
    ]);

    const failJar = new CookieJar();
    const failRes = await loginZjuam(failJar, {
      username: '22500001',
      password: 'wrong',
      fetchImpl: failFetch,
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.status, 'auth_failed');
    assert.equal(failRes.message, '用户名或密码错误');
  });
});

describe('ensureZjuamSession', () => {
  it('reuses an existing session cookie without any request', async () => {
    const jar = new CookieJar([
      {
        name: 'iPlanetDirectoryPro',
        value: 'x',
        domain: 'zju.edu.cn',
        path: '/',
        hostOnly: false,
      },
    ]);
    const fetchImpl = async () => {
      throw new Error('should not fetch');
    };
    const result = await ensureZjuamSession(jar, {vault: null, fetchImpl});
    assert.equal(result.ok, true);
    assert.equal(result.reused, true);
    assert.equal(fetchImpl.callCount, undefined);
  });

  it('logs in with vault credentials and persists the cookies', async () => {
    const ctx = tempContext();
    try {
      ctx.vault.setCredentials({username: '22500001', password: 'secret'});
      const fetchImpl = routedFetch([
        [
          (url, init) => url.includes('/cas/login') && init.method !== 'POST',
          response({
            status: 200,
            body: '<input type="hidden" name="execution" value="exec-1">',
          }),
        ],
        ['/cas/v2/getPubKey', response({json: {modulus: '0CA1', exponent: '11'}})],
        [
          (url, init) => url.includes('/cas/login') && init.method === 'POST',
          response({
            status: 200,
            body: 'ok',
            headers: {'set-cookie': ['iPlanetDirectoryPro=ticket-7; Domain=.zju.edu.cn; Path=/']},
          }),
        ],
      ]);

      const jar = new CookieJar();
      const result = await ensureZjuamSession(jar, {vault: ctx.vault, fetchImpl});
      assert.equal(result.ok, true);
      assert.equal(result.reused, false);
      assert.equal(
        ctx.vault.getCookies().some((cookie) => cookie.name === 'iPlanetDirectoryPro'),
        true,
      );
    } finally {
      ctx.dispose();
    }
  });
});

// ---------------------------------------------------------------------------
// yjsy.mjs
// ---------------------------------------------------------------------------

function yjsyTimetableResponse({duplicateBuckets = true} = {}) {
  const item = {
    kcmc: '数据结构与算法',
    kcbjId: 'BJ001',
    kckId: 'K001',
    bjbh: '01',
    xm: '林教授',
    xqmc: '紫金港',
    jxl: '东1',
    cdmc: '101',
    xqj: '1',
    ksjc: '1',
    jsjc: '2',
    zc: '1-16周',
    dsz: '1',
    dszMc: '单周',
    pkxq: '13',
    pkxqMc: '秋季学期',
    sjdd: '周一第1-2节',
  };
  return {
    result: {
      kcbMap: {
        '1': {
          '1': {pyKcbjSjddVOList: [item]},
          ...(duplicateBuckets
            ? {'2': {pyKcbjSjddVOList: [{...item}]}}
            : {}),
        },
        '3': {
          '3': {
            pyKcbjSjddVOList: [
              {
                kcmc: '概率论与数理统计',
                kcbjId: 'BJ002',
                xm: '周教授',
                xqj: '3',
                ksjc: '5',
                jsjc: '6',
                zcList: [1, 2, 3],
                pkxq: '14',
                pkxqMc: '冬季学期',
              },
            ],
          },
        },
      },
    },
  };
}

describe('yjsy adapter', () => {
  it('exposes the official 15-period clock', () => {
    assert.equal(Object.keys(ZJU_PERIOD_TIMES).length, 15);
    assert.deepEqual(ZJU_PERIOD_TIMES[1], {start: '08:00', end: '08:45'});
    assert.deepEqual(ZJU_PERIOD_TIMES[15], {start: '22:10', end: '22:55'});
  });

  it('authenticates via CAS ticket and validateLogin', async () => {
    const fetchImpl = routedFetch([
      [
        (url) => url.includes('/cas/login') && url.includes('service='),
        response({
          status: 302,
          headers: {
            location:
              'https://yjsy.zju.edu.cn/dashboard/analysis?ticket=ST-123',
          },
        }),
      ],
      [
        '/dataapi/sys/cas/client/validateLogin',
        response({json: {result: {token: 'token-abc', userInfo: {name: '示例'}}}}),
      ],
    ]);

    const jar = new CookieJar();
    const auth = await authenticateYjsy(jar, {fetchImpl});
    assert.equal(auth.ok, true);
    assert.equal(auth.token, 'token-abc');
    assert.equal(auth.userInfo.name, '示例');

    const validate = findCall(fetchImpl, (url) => url.includes('validateLogin'));
    assert.match(validate.url, /ticket=ST-123/);
    assert.match(validate.url, /service=/);
  });

  it('parses kcbMap, de-duplicates multi-period buckets and normalizes fields', async () => {
    const fetchImpl = routedFetch([
      [
        '/queryXskbByLoginUser',
        response({json: yjsyTimetableResponse()}),
      ],
    ]);

    const courses = await fetchYjsyTimetable(new CookieJar(), {
      academicYear: 2026,
      semesters: ['13', '14'],
      token: 'token-abc',
      fetchImpl,
    });

    assert.equal(courses.length, 2);
    const algorithms = courses.find((course) => course.sourceId === 'BJ001');
    assert.ok(algorithms);
    assert.equal(algorithms.source, 'yjsy');
    assert.equal(algorithms.name, '数据结构与算法');
    assert.equal(algorithms.teacher, '林教授');
    assert.equal(algorithms.campus, '紫金港');
    assert.equal(algorithms.semester, '秋季学期');
    assert.equal(algorithms.schedule.length, 1, 'duplicate period bucket collapsed');
    assert.deepEqual(algorithms.schedule[0], {
      dayOfWeek: 1,
      startPeriod: 1,
      endPeriod: 2,
      startTime: '08:00',
      endTime: '09:35',
      weeks: Array.from({length: 16}, (_, index) => index + 1),
      oddEven: '单周',
      room: '东1 101',
      termLabel: '秋季学期',
      rawText: '周一第1-2节',
    });

    const stats = courses.find((course) => course.sourceId === 'BJ002');
    assert.deepEqual(stats.schedule[0].weeks, [1, 2, 3]);
    assert.equal(stats.schedule[0].startTime, '11:40');
    assert.equal(stats.schedule[0].endTime, '14:10');
    assert.equal(
      fetchImpl.calls.every((call) => call.init.headers['X-Access-Token'] === 'token-abc'),
      true,
    );
  });

  it('skips failed academic years without throwing', async () => {
    const fetchImpl = routedFetch([
      ['/queryXskbByLoginUser', response({status: 500, body: 'oops'})],
    ]);
    const courses = await fetchYjsyTimetable(new CookieJar(), {fetchImpl});
    assert.deepEqual(courses, []);
  });
});

// ---------------------------------------------------------------------------
// zdbk.mjs
// ---------------------------------------------------------------------------

const ZDBK_INDEX_HTML = `
  <select name="xnm" id="xnm">
    <option value="2025">2025-2026</option>
    <option value="2026" selected>2026-2027</option>
  </select>
  <select name="xqm" id="xqm">
    <option value="1">秋</option>
    <option value="2">春</option>
    <option value="3" selected>夏</option>
  </select>
`;

describe('zdbk adapter', () => {
  it('detects the default xnm/xqm from the index page', () => {
    assert.equal(parseSelectedOption(ZDBK_INDEX_HTML, 'xnm'), '2026');
    assert.equal(parseSelectedOption(ZDBK_INDEX_HTML, 'xqm'), '3');
    assert.equal(parseSelectedOption('<div></div>', 'xnm'), '');
  });

  it('parses kbList into the shared normalized course shape', async () => {
    const fetchImpl = routedFetch([
      [(url, init) => url.includes('/cas/login') && init.method !== 'POST', response({status: 200, body: 'cas'})],
      ['/xskbcx_cxXskbcxIndex.html', response({status: 200, body: ZDBK_INDEX_HTML})],
      [
        (url, init) => url.includes('/xskbcx_cxXsKb.html') && init.method === 'POST',
        response({
          json: {
            kbList: [
              {
                xkkh: 'XK-001',
                kcb: 'MATH1001',
                xqj: '2',
                djj: '3-4',
                skcd: '2',
                xxq: '紫金港',
                dsz: '2',
                kcmc: '概率论与数理统计',
                xm: '周教授',
                jsmc: '西2-205',
              },
            ],
          },
        }),
      ],
    ]);

    const result = await fetchZdbkTimetable(new CookieJar(), {
      academicYear: 2026,
      fetchImpl,
    });

    assert.equal(result.emptyResponse, false);
    assert.equal(result.xnm, '2026');
    assert.equal(result.xqm, '3');
    assert.equal(result.courses.length, 1);

    const [course] = result.courses;
    assert.equal(course.source, 'zdbk');
    assert.equal(course.sourceId, 'XK-001');
    assert.equal(course.code, 'MATH1001');
    assert.equal(course.name, '概率论与数理统计');
    assert.equal(course.teacher, '周教授');
    assert.equal(course.campus, '紫金港');
    assert.equal(course.location, '西2-205');
    assert.deepEqual(course.schedule[0], {
      dayOfWeek: 2,
      startPeriod: 3,
      endPeriod: 4,
      startTime: '10:00',
      endTime: '11:35',
      weeks: [],
      oddEven: '双周',
      room: '西2-205',
      termLabel: '夏',
      rawText: '西2-205',
    });

    const post = findCall(fetchImpl, (url, init) => url.includes('/xskbcx_cxXsKb.html'));
    assert.equal(new URLSearchParams(post.init.body).get('xnm'), '2026');
    assert.equal(new URLSearchParams(post.init.body).get('xqm'), '3');
  });

  it('honours an explicit semesterCode without warming up', async () => {
    const fetchImpl = routedFetch([
      [(url, init) => url.includes('/cas/login'), response({status: 200, body: 'cas'})],
      [
        (url, init) => url.includes('/xskbcx_cxXsKb.html') && init.method === 'POST',
        response({json: {kbList: []}}),
      ],
    ]);

    const result = await fetchZdbkTimetable(new CookieJar(), {
      semesterCode: '2026-2027-2',
      fetchImpl,
    });

    assert.equal(result.xnm, '2026');
    assert.equal(result.xqm, '2');
    assert.equal(
      fetchImpl.calls.some((call) => call.url.includes('xskbcxIndex')),
      false,
    );
  });

  it('flags an empty kbList instead of pretending the student has no courses', async () => {
    const fetchImpl = routedFetch([
      [(url, init) => url.includes('/cas/login'), response({status: 200, body: 'cas'})],
      ['/xskbcx_cxXskbcxIndex.html', response({status: 200, body: ZDBK_INDEX_HTML})],
      [
        (url, init) => url.includes('/xskbcx_cxXsKb.html') && init.method === 'POST',
        response({json: {kbList: []}}),
      ],
    ]);

    const result = await fetchZdbkTimetable(new CookieJar(), {
      academicYear: 2026,
      fetchImpl,
    });
    assert.equal(result.emptyResponse, true);
    assert.deepEqual(result.courses, []);
  });
});

// ---------------------------------------------------------------------------
// zhiyun.mjs
// ---------------------------------------------------------------------------

const FAKE_JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIyMjUwMDAwMSJ9.abc123signature';

function zhiyunRoutes({monthPayload, detailPayload, pptPages, asrPayload, asrFailFirst = false} = {}) {
  const routes = [
    [
      '/index.php',
      response({
        status: 200,
        body: 'ok',
        headers: {
          'set-cookie': [
            `_token=${FAKE_JWT.replace(/\./g, '%2E')}; Path=/; Domain=.zju.edu.cn`,
            'tenant_code=112; Path=/',
          ],
        },
      }),
    ],
    [
      '/userapi/v1/infosimple',
      response({json: {data: {account: '22500001', userId: 'user-1'}}}),
    ],
  ];
  if (monthPayload !== undefined) {
    routes.push(['/get-my-course-month', response({json: monthPayload})]);
  }
  if (detailPayload !== undefined) {
    routes.push(['/get-course-detail', response({json: detailPayload})]);
  }
  if (pptPages) {
    routes.push([
      '/search-ppt',
      ({url}) => {
        const page = Number(new URL(url).searchParams.get('page') || '1');
        return response({json: {list: pptPages[page - 1] || []}});
      },
    ]);
  }
  if (asrPayload !== undefined) {
    routes.push([
      '/search-trans-result',
      ({url}) => {
        if (asrFailFirst && url.startsWith('https://yjapi.')) {
          return response({status: 500, body: 'nope'});
        }
        return response({json: asrPayload});
      },
    ]);
  }
  return routes;
}

describe('zhiyun adapter', () => {
  it('extracts the JWT from a URL-encoded _token cookie', async () => {
    assert.equal(extractJwt(encodeURIComponent(FAKE_JWT)), FAKE_JWT);
    assert.equal(extractJwt('not-a-token'), '');

    const fetchImpl = routedFetch(zhiyunRoutes());
    const jar = new CookieJar();
    const auth = await authenticateZhiyun(jar, {fetchImpl});

    assert.equal(auth.ok, true);
    assert.equal(auth.bearer, FAKE_JWT);
    assert.equal(auth.account, '22500001');
    assert.equal(auth.userId, 'user-1');
    assert.equal(auth.tenantCode, '112');

    const profile = findCall(fetchImpl, (url) => url.includes('infosimple'));
    assert.equal(profile.init.headers.Authorization, `Bearer ${FAKE_JWT}`);
  });

  it('lists the last four calendar months including the current one', () => {
    const months = lastCalendarMonths(4, new Date('2026-01-15T00:00:00+08:00'));
    assert.deepEqual(months, ['2025-10', '2025-11', '2025-12', '2026-01']);
  });

  it('parses list[].course[] into deduplicated courses and lessons', async () => {
    const monthPayload = {
      list: [
        {
          course: [
            {
              course_id: 'zc1',
              title: '数据结构与算法',
              course_code: 'CS101',
              teachers: [{realname: '林教授'}],
              term_name: '2026秋',
              room_name: '东1-101',
              sub_id: 'zs1',
              sub_title: '第1讲 绪论',
              course_begin: '2026-03-02 08:00:00',
              course_over: '2026-03-02 09:35:00',
            },
            {
              course_id: 'zc1',
              title: '数据结构与算法',
              sub_id: 'zs2',
              sub_title: '第2讲 线性表',
              course_begin: '2026-03-09 08:00:00',
            },
            {
              course_id: 'zc2',
              title: '概率论与数理统计',
              teachers: ['周教授'],
              sub_id: 'zs3',
              sub_title: '第1讲 随机事件',
              course_begin: '2026-03-03 10:00:00',
            },
          ],
        },
      ],
    };

    const fetchImpl = routedFetch(zhiyunRoutes({monthPayload}));
    const result = await fetchZhiyunMonthLessons(new CookieJar(), {
      bearer: FAKE_JWT,
      months: ['2026-03'],
      fetchImpl,
    });

    assert.equal(result.courses.length, 2);
    assert.equal(result.lessons.length, 3);
    const algorithms = result.courses.find((course) => course.sourceId === 'zc1');
    assert.equal(algorithms.name, '数据结构与算法');
    assert.equal(algorithms.teacher, '林教授');
    assert.equal(algorithms.semester, '2026秋');

    const first = result.lessons.find((lesson) => lesson.zhiyunSubId === 'zs1');
    assert.equal(first.date, '2026-03-02');
    assert.equal(first.startTime, '08:00');
    assert.equal(first.endTime, '09:35');
    assert.equal(first.location, '东1-101');
    assert.equal(
      first.replayUrl,
      'https://classroom.zju.edu.cn/livingroom?course_id=zc1&sub_id=zs1',
    );
  });

  it('flattens data.sub_list (Year -> Month -> Week -> sub[]) in order', async () => {
    const detailPayload = {
      data: {
        sub_list: {
          '2026': {
            '2': {
              '1': [
                {
                  sub_id: 'zs2',
                  sub_title: '第2讲 线性表',
                  course_begin: '2026-03-09 08:00:00',
                },
              ],
            },
            '3': {
              '1': [
                {
                  sub_id: 'zs1',
                  sub_title: '第1讲 绪论',
                  course_begin: '2026-03-02 08:00:00',
                },
                {
                  sub_id: 'zs4',
                  sub_title: '第3讲 栈',
                  course_begin: '2026-03-16 08:00:00',
                },
              ],
            },
          },
        },
      },
    };

    const fetchImpl = routedFetch(zhiyunRoutes({detailPayload}));
    const lessons = await fetchZhiyunCourseDetail(new CookieJar(), {
      bearer: FAKE_JWT,
      courseId: 'zc1',
      account: '22500001',
      fetchImpl,
    });

    assert.deepEqual(
      lessons.map((lesson) => lesson.zhiyunSubId),
      ['zs1', 'zs2', 'zs4'],
    );
    const call = findCall(fetchImpl, (url) => url.includes('get-course-detail'));
    assert.match(call.url, /course_id=zc1/);
    assert.match(call.url, /student=22500001/);
  });

  it('deduplicates consecutive PPT frames and builds slide intervals', async () => {
    const pptPages = [
      [
        {created_sec: 10, content: JSON.stringify({pptimgurl: 'https://img/1.png', is_key: true})},
        {created_sec: 12, content: JSON.stringify({pptimgurl: 'https://img/1.png'})},
        {created_sec: 30, content: JSON.stringify({pptimgurl: 'https://img/2.png', pptthumb: 'https://img/2t.png'})},
      ],
    ];

    const fetchImpl = routedFetch(zhiyunRoutes({pptPages}));
    const slides = await fetchZhiyunLessonPpt(new CookieJar(), {
      bearer: FAKE_JWT,
      courseId: 'zc1',
      subId: 'zs1',
      fetchImpl,
    });

    assert.equal(slides.length, 2);
    assert.equal(slides[0].page, 1);
    assert.equal(slides[0].imgUrl, 'https://img/1.png');
    assert.equal(slides[0].createdSec, 10);
    assert.equal(slides[0].endSec, 30);
    assert.deepEqual(slides[0].intervals, [{startSec: 10, endSec: 30}]);
    assert.equal(slides[0].isKey, true);
    assert.equal(slides[1].imgUrl, 'https://img/2.png');
    assert.equal(slides[1].thumbUrl, 'https://img/2t.png');
    assert.equal(slides[1].endSec, Number.POSITIVE_INFINITY);
  });

  it('keeps paginating while full pages are returned', async () => {
    const firstPage = Array.from({length: 100}, (_, index) => ({
      created_sec: index * 10,
      content: JSON.stringify({pptimgurl: `https://img/p${index}.png`}),
    }));
    const secondPage = [
      {created_sec: 1000, content: JSON.stringify({pptimgurl: 'https://img/final.png'})},
    ];

    const fetchImpl = routedFetch(zhiyunRoutes({pptPages: [firstPage, secondPage]}));
    const slides = await fetchZhiyunLessonPpt(new CookieJar(), {
      bearer: FAKE_JWT,
      courseId: 'zc1',
      subId: 'zs1',
      fetchImpl,
    });

    assert.equal(slides.length, 101);
    assert.equal(slides[100].imgUrl, 'https://img/final.png');
    const pptCalls = fetchImpl.calls.filter((call) => call.url.includes('search-ppt'));
    assert.equal(pptCalls.length, 2);
    assert.equal(pptCalls[0].init.headers.Authorization, `Bearer ${FAKE_JWT}`);
  });

  it('parses all_content transcripts and normalizes segment times', async () => {
    const asrPayload = {
      list: [
        {
          all_content: JSON.stringify([
            {BeginSec: 5, EndSec: 9, Text: '课前准备'},
            {BeginSec: 20, EndSec: 24, Text: '第一页内容'},
          ]),
        },
      ],
    };

    const fetchImpl = routedFetch(zhiyunRoutes({asrPayload}));
    const asr = await fetchZhiyunLessonAsr(new CookieJar(), {
      bearer: FAKE_JWT,
      subId: 'zs1',
      fetchImpl,
    });

    assert.equal(asr.status, 'ready');
    assert.deepEqual(asr.segments, [
      {startSec: 5, endSec: 9, text: '课前准备'},
      {startSec: 20, endSec: 24, text: '第一页内容'},
    ]);
  });

  it('accepts top-level segment lists and begins/ends fallbacks', async () => {
    const asrPayload = {
      list: [
        {BeginTime: '00:00:01', EndTime: '00:00:02', Text: '一'},
        {bg: 3, ed: 4, onebest: '二'},
      ],
    };
    const fetchImpl = routedFetch(zhiyunRoutes({asrPayload}));
    const asr = await fetchZhiyunLessonAsr(new CookieJar(), {fetchImpl, subId: 'zs1'});

    assert.deepEqual(asr.segments, [
      {startSec: 1, endSec: 2, text: '一'},
      {startSec: 3, endSec: 4, text: '二'},
    ]);
  });

  it('falls back to the secondary transcript host', async () => {
    const asrPayload = {
      list: [{all_content: [{BeginSec: 1, EndSec: 3, Text: '来自备用节点'}]}],
    };
    const fetchImpl = routedFetch(zhiyunRoutes({asrPayload, asrFailFirst: true}));
    const asr = await fetchZhiyunLessonAsr(new CookieJar(), {
      bearer: FAKE_JWT,
      subId: 'zs1',
      fetchImpl,
    });

    assert.equal(asr.status, 'ready');
    assert.equal(asr.segments.length, 1);
    assert.equal(
      fetchImpl.calls.some((call) => call.url.startsWith('https://interactivemeta')),
      true,
    );
  });

  it('reports unavailable transcripts cleanly', async () => {
    const fetchImpl = routedFetch([
      [
        '/search-trans-result',
        response({json: {list: []}}),
      ],
    ]);
    const asr = await fetchZhiyunLessonAsr(new CookieJar(), {
      bearer: FAKE_JWT,
      subId: 'zs1',
      fetchImpl,
    });
    assert.deepEqual(asr, {status: 'unavailable', segments: []});
  });
});

describe('bucketAsrToSlides', () => {
  it('aligns segments by midpoint with tolerance and a 课前导入 slide', () => {
    const slides = [
      {page: 1, imgUrl: 'https://img/1.png', createdSec: 10, endSec: 30, isKey: false},
      {page: 2, imgUrl: 'https://img/2.png', createdSec: 30, endSec: Number.POSITIVE_INFINITY, isKey: true},
    ];
    const segments = [
      {startSec: 0, endSec: 4, text: '课前准备'},
      {startSec: 12, endSec: 16, text: '第一页内容'},
      {startSec: 31, endSec: 35, text: '第二页内容'},
    ];

    const enriched = bucketAsrToSlides(slides, segments);
    assert.equal(enriched.length, 3);

    assert.equal(enriched[0].page, 0);
    assert.equal(enriched[0].title, '课前导入');
    assert.equal(enriched[0].asrExcerpt, '课前准备');

    assert.equal(enriched[1].page, 1);
    assert.equal(enriched[1].asrExcerpt, '第一页内容');
    assert.equal(enriched[1].asrSegments.length, 1);

    assert.equal(enriched[2].page, 2);
    assert.equal(enriched[2].asrExcerpt, '第二页内容');

    // Input slides are never mutated.
    assert.equal(slides[0].asrExcerpt, undefined);
    assert.equal(slides[1].asrSegments, undefined);
  });

  it('tolerates +/-2s around slide boundaries', () => {
    const slides = [
      {page: 1, createdSec: 10, endSec: 20},
      {page: 2, createdSec: 20, endSec: Number.POSITIVE_INFINITY},
    ];
    const segments = [
      {startSec: 8, endSec: 9, text: '提前两秒'},
      {startSec: 19, endSec: 21, text: '边界'},
    ];
    const enriched = bucketAsrToSlides(slides, segments);
    assert.equal(enriched.length, 2);
    assert.equal(enriched[0].asrSegments.length, 1);
    assert.equal(enriched[0].asrSegments[0].text, '提前两秒');
    // A midpoint exactly on the boundary belongs to the slide that starts there.
    assert.equal(enriched[1].asrSegments.length, 1);
    assert.equal(enriched[1].asrSegments[0].text, '边界');
  });

  it('treats a null endSec (JSON round-trip of Infinity) as unbounded', () => {
    const slides = [{page: 1, createdSec: 100, endSec: null}];
    const enriched = bucketAsrToSlides(slides, [
      {startSec: 500, endSec: 510, text: '很后面的内容'},
    ]);
    assert.equal(enriched[0].asrExcerpt, '很后面的内容');
  });

  it('returns [] for an empty slide list', () => {
    assert.deepEqual(bucketAsrToSlides([], [{startSec: 1, endSec: 2, text: 'x'}]), []);
  });
});

// ---------------------------------------------------------------------------
// courses.mjs
// ---------------------------------------------------------------------------

function coursesRoutes({bulletinStatus = 404} = {}) {
  return [
    ['/user/courses', response({status: 200, body: '<html>courses</html>'})],
    [
      '/api/my-courses',
      response({
        json: {
          courses: [
            {
              id: 11,
              name: '数据结构与算法',
              course_code: 'CS101',
              teachers: [{name: '林教授'}],
              semester: '2026秋',
            },
          ],
        },
      }),
    ],
    [
      '/api/todos',
      response({
        json: {
          todo_list: [
            {
              id: 1,
              title: '第一次作业',
              course_id: 11,
              course_name: '数据结构与算法',
              deadline: '2026-03-10T15:59:00Z',
              is_completed: false,
            },
          ],
        },
      }),
    ],
    [
      '/homework-activities',
      response({
        json: {
          activities: [
            {
              id: 101,
              title: '第一次作业',
              description: '<p>请证明&nbsp;<b>定理</b></p>',
              deadline: '2026-03-10T15:59:00Z',
              uploads: [
                {id: 'u9', name: '题目.pdf', size: 1024, mime_type: 'application/pdf'},
              ],
            },
          ],
        },
      }),
    ],
    [
      '/api/courses/11/activities',
      response({
        json: {
          activities: [
            {
              id: 102,
              type: 'material',
              title: '第1章 课件',
              uploads: [{id: 'u10', name: '第1章.pptx', size: 2048}],
            },
          ],
        },
      }),
    ],
    [
      '/api/courses/11/bulletins',
      response({status: bulletinStatus, body: bulletinStatus === 404 ? 'not found' : '<html>x</html>'}),
    ],
  ];
}

describe('courses adapter', () => {
  it('strips html into clean description text', () => {
    assert.equal(stripHtml('<p>请证明&nbsp;<b>定理</b></p>'), '请证明 定理');
    assert.equal(stripHtml(''), '');
  });

  it('parses courses, assignments, materials and bulletins', async () => {
    const fetchImpl = routedFetch(coursesRoutes());
    const data = await fetchCoursesData(new CookieJar(), {fetchImpl});

    assert.equal(data.courses.length, 1);
    const [course] = data.courses;
    assert.equal(course.source, 'courses');
    assert.equal(course.sourceId, '11');
    assert.equal(course.name, '数据结构与算法');
    assert.equal(course.teacher, '林教授');
    assert.equal(course.code, 'CS101');

    assert.equal(data.assignments.length, 1);
    const [assignment] = data.assignments;
    assert.equal(assignment.sourceRef, '101');
    assert.equal(assignment.courseSourceId, '11');
    assert.equal(assignment.title, '第一次作业');
    assert.equal(assignment.description, '请证明 定理');
    assert.equal(assignment.dueDate, '2026-03-10');
    assert.equal(assignment.dueTime, '23:59');
    assert.equal(
      assignment.attachments[0].remoteUrl,
      'https://courses.zju.edu.cn/api/uploads/u9/blob',
    );

    assert.equal(data.materials.length, 2);
    assert.equal(
      data.materials.some(
        (material) =>
          material.remoteUrl === 'https://courses.zju.edu.cn/api/uploads/u10/blob',
      ),
      true,
    );

    assert.deepEqual(data.bulletins, []);
    assert.equal(data.todos.length, 1);
    assert.equal(data.todos[0].dueDate, '2026-03-10');
    assert.equal(data.todos[0].dueTime, '23:59');

    // The 404 bulletins endpoint must not fail the request.
    const bulletinCall = findCall(fetchImpl, (url) => url.includes('/bulletins'));
    assert.ok(bulletinCall);
  });

  it('returns empty collections when the API payloads are empty', async () => {
    const fetchImpl = routedFetch([
      ['/user/courses', response({status: 200, body: ''})],
      ['/api/my-courses', response({json: {courses: []}})],
      ['/api/todos', response({json: {todo_list: []}})],
    ]);
    const data = await fetchCoursesData(new CookieJar(), {fetchImpl});
    assert.deepEqual(data, {
      courses: [],
      assignments: [],
      materials: [],
      bulletins: [],
      todos: [],
    });
  });
});

// ---------------------------------------------------------------------------
// matcher.mjs
// ---------------------------------------------------------------------------

describe('matcher', () => {
  it('normalizes spacing, parenthetical labels and Roman numerals', () => {
    assert.equal(normalizeCourseName('高等数学（A）'), '高等数学');
    assert.equal(normalizeCourseName('高等数学 (A)'), '高等数学');
    assert.equal(normalizeCourseName('大学英语Ⅲ'), '大学英语III');
    assert.equal(normalizeCourseName('大学英语III'), '大学英语III');
    assert.equal(normalizeCourseName(' 数据结构 与算法 '), '数据结构与算法');
    assert.equal(normalizeCourseName('概率论与数理统计（2026秋）'), '概率论与数理统计');
  });

  it('matches level 1 by source id and merges schedules', () => {
    const ctx = tempContext();
    try {
      const first = matchAndMergeCourses(ctx.db, [
        {
          source: 'yjsy',
          sourceId: 'BJ1',
          code: 'MATH1',
          name: '高等数学',
          teacher: '林教授',
          semester: '2026秋',
          schedule: [
            {dayOfWeek: 1, startPeriod: 1, endPeriod: 2, termLabel: '秋', room: '东1-101'},
          ],
        },
      ]);
      const id = first['yjsy:BJ1'];
      assert.ok(id);

      const second = matchAndMergeCourses(ctx.db, [
        {
          source: 'yjsy',
          sourceId: 'BJ1',
          code: 'MATH1',
          name: '高等数学',
          teacher: '林教授',
          semester: '2026秋',
          schedule: [
            {dayOfWeek: 3, startPeriod: 3, endPeriod: 4, termLabel: '秋', room: '西2-205'},
          ],
        },
      ]);
      assert.equal(second['yjsy:BJ1'], id);

      const rows = ctx.db.prepare('SELECT * FROM courses').all();
      assert.equal(rows.length, 1);
      const schedule = JSON.parse(rows[0].schedule_json);
      assert.equal(schedule.length, 2);
      assert.equal(JSON.parse(rows[0].source_ids).yjsy, 'BJ1');
    } finally {
      ctx.dispose();
    }
  });

  it('matches level 1 by code + semester across systems', () => {
    const ctx = tempContext();
    try {
      const first = matchAndMergeCourses(ctx.db, [
        {
          source: 'yjsy',
          sourceId: 'A1',
          code: 'CS101',
          name: '数据结构与算法',
          semester: '2026秋',
        },
      ]);
      const second = matchAndMergeCourses(ctx.db, [
        {
          source: 'zhiyun',
          sourceId: 'Z1',
          code: 'CS101',
          name: '算法与数据结构',
          semester: '2026秋',
        },
      ]);

      assert.equal(second['zhiyun:Z1'], first['yjsy:A1']);
      const row = ctx.db.prepare('SELECT * FROM courses').get();
      assert.deepEqual(JSON.parse(row.source_ids), {yjsy: 'A1', zhiyun: 'Z1'});
    } finally {
      ctx.dispose();
    }
  });

  it('matches level 2 by normalized name + overlapping teacher', () => {
    const ctx = tempContext();
    try {
      const first = matchAndMergeCourses(ctx.db, [
        {
          source: 'yjsy',
          sourceId: 'A1',
          name: '概率论与数理统计（A）',
          teacher: '周教授',
          semester: '2026秋',
        },
      ]);
      const second = matchAndMergeCourses(ctx.db, [
        {
          source: 'courses',
          sourceId: 'C1',
          name: '概率论与数理统计(A)',
          teacher: '周教授,助教',
          semester: '2026-2027-1',
        },
      ]);

      assert.equal(second['courses:C1'], first['yjsy:A1']);
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM courses').get().n, 1);
    } finally {
      ctx.dispose();
    }
  });

  it('matches level 2 by identical normalized name in the same semester', () => {
    const ctx = tempContext();
    try {
      const first = matchAndMergeCourses(ctx.db, [
        {
          source: 'yjsy',
          sourceId: 'A1',
          name: '大学物理',
          teacher: '甲教授',
          semester: '2026秋',
        },
      ]);
      const second = matchAndMergeCourses(ctx.db, [
        {
          source: 'zdbk',
          sourceId: 'B1',
          name: '大学物理',
          teacher: '乙教授',
          semester: '2026秋',
        },
      ]);
      assert.equal(second['zdbk:B1'], first['yjsy:A1']);
    } finally {
      ctx.dispose();
    }
  });

  it('never overwrites user-locked rows but still links the source', () => {
    const ctx = tempContext();
    try {
      const first = matchAndMergeCourses(ctx.db, [
        {
          source: 'yjsy',
          sourceId: 'A1',
          name: '高等数学',
          teacher: '林教授',
          semester: '2026秋',
        },
      ]);
      const id = first['yjsy:A1'];
      ctx.db
        .prepare('UPDATE courses SET source_locked = 1, name = ? WHERE id = ?')
        .run('我的高等数学', id);

      const second = matchAndMergeCourses(ctx.db, [
        {
          source: 'yjsy',
          sourceId: 'A1',
          name: '高等数学（替换名）',
          teacher: '其他教授',
          semester: '2027春',
        },
      ]);

      assert.equal(second['yjsy:A1'], id);
      const row = ctx.db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
      assert.equal(row.name, '我的高等数学');
      assert.equal(row.teacher, '林教授');
      assert.equal(row.semester, '2026秋');
      assert.deepEqual(JSON.parse(row.source_ids), {yjsy: 'A1'});
    } finally {
      ctx.dispose();
    }
  });

  it('ignores incoming rows without a source id', () => {
    const ctx = tempContext();
    try {
      const mapping = matchAndMergeCourses(ctx.db, [
        {source: 'yjsy', sourceId: '', name: 'X'},
        {source: '', sourceId: '1', name: 'Y'},
        null,
      ]);
      assert.deepEqual(mapping, {});
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM courses').get().n, 0);
    } finally {
      ctx.dispose();
    }
  });
});

// ---------------------------------------------------------------------------
// sync-engine.mjs
// ---------------------------------------------------------------------------

const SYNC_YJSY_KCB = {
  result: {
    kcbMap: {
      '1': {
        '1': {
          pyKcbjSjddVOList: [
            {
              kcmc: '数据结构与算法',
              kcbjId: 'BJ001',
              kckId: 'K001',
              xm: '林教授',
              xqmc: '紫金港',
              jxl: '东1',
              cdmc: '101',
              xqj: '1',
              ksjc: '1',
              jsjc: '2',
              zc: '1-16周',
              pkxq: '13',
              pkxqMc: '秋季学期',
              sjdd: '周一第1-2节',
            },
          ],
        },
        '2': {
          pyKcbjSjddVOList: [
            {
              kcmc: '数据结构与算法',
              kcbjId: 'BJ001',
              xqj: '1',
              ksjc: '1',
              jsjc: '2',
              pkxq: '13',
              pkxqMc: '秋季学期',
            },
          ],
        },
      },
    },
  },
};

function syncRoutes({delayMs = 0} = {}) {
  const wait = async () => {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
  };
  return [
    [
      (url, init) => url.includes('/cas/login') && init.method !== 'POST' && url.includes('service='),
      async () => {
        await wait();
        return response({
          status: 302,
          headers: {
            location: 'https://yjsy.zju.edu.cn/dashboard/analysis?ticket=ST-SYNC',
          },
        });
      },
    ],
    [
      (url, init) => url.includes('/cas/login') && init.method !== 'POST',
      async () => {
        await wait();
        return response({
          status: 200,
          body: '<input type="hidden" name="execution" value="exec-sync">',
        });
      },
    ],
    [
      '/cas/v2/getPubKey',
      async () => {
        await wait();
        return response({json: {modulus: '0CA1', exponent: '11'}});
      },
    ],
    [
      (url, init) => url.includes('/cas/login') && init.method === 'POST',
      async () => {
        await wait();
        return response({
          status: 200,
          body: 'ok',
          headers: {
            'set-cookie': ['iPlanetDirectoryPro=ticket-sync; Domain=.zju.edu.cn; Path=/'],
          },
        });
      },
    ],
    [
      '/dataapi/sys/cas/client/validateLogin',
      response({json: {result: {token: 'tok-sync'}}}),
    ],
    ['/dataapi/py/pyKcbj/queryXskbByLoginUser', response({json: SYNC_YJSY_KCB})],
    ['/user/courses', response({status: 200, body: 'courses'})],
    [
      '/api/my-courses',
      response({
        json: {
          courses: [
            {
              id: 11,
              name: '数据结构与算法',
              course_code: 'K001',
              teachers: [{name: '林教授'}],
              semester: '2026秋',
            },
          ],
        },
      }),
    ],
    ['/api/todos', response({json: {todo_list: []}})],
    [
      '/homework-activities',
      response({
        json: {
          activities: [
            {
              id: 101,
              title: '第一次作业',
              description: '<p>完成课后习题</p>',
              deadline: '2026-03-10T15:59:00Z',
              uploads: [{id: 'u9', name: '题目.pdf', size: 1024}],
            },
          ],
        },
      }),
    ],
    ['/api/courses/11/activities', response({json: {activities: []}})],
    ['/api/courses/11/bulletins', response({status: 404, body: 'not found'})],
    [
      '/index.php',
      response({
        status: 200,
        body: 'ok',
        headers: {'set-cookie': [`_token=${FAKE_JWT.replace(/\./g, '%2E')}; Path=/`]},
      }),
    ],
    ['/userapi/v1/infosimple', response({json: {data: {account: '22500001', userId: 'u1'}}})],
    [
      '/get-my-course-month',
      response({
        json: {
          list: [
            {
              course: [
                {
                  course_id: 'zc1',
                  title: '数据结构与算法',
                  teachers: [{realname: '林教授'}],
                  term_name: '2026秋',
                  room_name: '东1-101',
                  sub_id: 'zs1',
                  sub_title: '第1讲 绪论',
                  course_begin: '2026-03-02 08:00:00',
                  course_over: '2026-03-02 09:35:00',
                },
              ],
            },
          ],
        },
      }),
    ],
    [
      '/get-course-detail',
      response({
        json: {
          data: {
            sub_list: {
              '2026': {
                '3': {
                  '1': [
                    {
                      sub_id: 'zs1',
                      sub_title: '第1讲 绪论',
                      course_begin: '2026-03-02 08:00:00',
                      course_over: '2026-03-02 09:35:00',
                      room_name: '东1-101',
                      lecturer_name: '林教授',
                    },
                  ],
                },
              },
            },
          },
        },
      }),
    ],
    [
      '/search-ppt',
      response({
        json: {
          list: [
            {
              created_sec: 10,
              content: JSON.stringify({pptimgurl: 'https://img/1.png', is_key: true}),
            },
            {
              created_sec: 30,
              content: JSON.stringify({pptimgurl: 'https://img/2.png'}),
            },
          ],
        },
      }),
    ],
    [
      '/search-trans-result',
      response({
        json: {
          list: [
            {
              all_content: JSON.stringify([
                {BeginSec: 0, EndSec: 5, Text: '课前准备'},
                {BeginSec: 12, EndSec: 18, Text: '今天的主题'},
                {BeginSec: 35, EndSec: 40, Text: '算法复杂度'},
              ]),
            },
          ],
        },
      }),
    ],
  ];
}

describe('sync engine', () => {
  it('runs the full pipeline and preserves completed assignments on re-sync', async () => {
    const ctx = tempContext();
    try {
      ctx.vault.setCredentials({username: '22500001', password: 'secret'});
      const fetchImpl = routedFetch(syncRoutes());
      const hooks = [];
      const engine = createSyncEngine({
        db: ctx.db,
        vault: ctx.vault,
        dataDir: ctx.dir,
        onAfterLessonSynced: (lessonId) => hooks.push(lessonId),
        fetchImpl,
      });

      assert.equal(engine.isRunning(), false);
      assert.deepEqual(engine.getProgress(), {
        running: false,
        stage: 'idle',
        percent: 0,
        detail: '',
        logId: '',
      });

      const result = await engine.runSync({
        sources: {jw: true, courses: true, zhiyun: true},
      });

      assert.equal(result.ok, true, JSON.stringify(result));
      assert.match(result.summary, /^同步完成：/);
      assert.equal(result.stats.assignments, 1);
      assert.equal(result.stats.lessons, 1);
      assert.equal(result.stats.aligned, 1);
      assert.equal(engine.isRunning(), false);

      const log = ctx.db.prepare('SELECT * FROM sync_logs WHERE id = ?').get(result.logId);
      assert.equal(log.status, 'success');
      assert.equal(log.finished_at.length > 0, true);
      const details = JSON.parse(log.details_json);
      assert.equal(details.stats.assignments, 1);

      const courses = ctx.db.prepare('SELECT * FROM courses').all();
      assert.equal(courses.length, 1, 'three sources must collapse into one course');
      assert.equal(JSON.parse(courses[0].source_ids).yjsy, 'BJ001');
      assert.equal(JSON.parse(courses[0].source_ids).courses, '11');
      assert.equal(JSON.parse(courses[0].source_ids).zhiyun, 'zc1');

      const assignment = ctx.db.prepare('SELECT * FROM assignments').get();
      assert.equal(assignment.title, '第一次作业');
      assert.equal(assignment.due_date, '2026-03-10');
      assert.equal(assignment.due_time, '23:59');

      const lesson = ctx.db.prepare('SELECT * FROM lessons').get();
      assert.equal(lesson.zhiyun_sub_id, 'zs1');
      assert.equal(lesson.ppt_status, 'ready');
      assert.equal(lesson.asr_status, 'ready');
      const slides = JSON.parse(lesson.slides_json);
      assert.equal(slides.length, 3);
      assert.equal(slides[0].title, '课前导入');
      assert.equal(slides[0].asrExcerpt, '课前准备');
      assert.equal(slides[1].asrExcerpt, '今天的主题');
      const asr = JSON.parse(lesson.asr_json);
      assert.equal(asr.length, 3);
      assert.equal(hooks.length, 1);
      assert.equal(hooks[0], lesson.id);

      // Mark the assignment done locally, then re-sync: it must survive.
      ctx.db.prepare('UPDATE assignments SET completed = 1').run();
      const second = await engine.runSync({
        sources: {jw: true, courses: true, zhiyun: true},
      });
      assert.equal(second.ok, true);
      const afterSecond = ctx.db.prepare('SELECT * FROM assignments').get();
      assert.equal(afterSecond.completed, 1, 'completed flag must be preserved');
      assert.equal(
        ctx.db.prepare('SELECT COUNT(*) AS n FROM assignments').get().n,
        1,
        're-sync must not duplicate assignments',
      );
    } finally {
      ctx.dispose();
    }
  });

  it('rejects overlapping syncs', async () => {
    const ctx = tempContext();
    try {
      ctx.vault.setCredentials({username: '22500001', password: 'secret'});
      const fetchImpl = routedFetch(syncRoutes({delayMs: 20}));
      const engine = createSyncEngine({db: ctx.db, vault: ctx.vault, fetchImpl});

      const first = engine.runSync({sources: {jw: false, courses: false, zhiyun: false}});
      const second = await engine.runSync({
        sources: {jw: false, courses: false, zhiyun: false},
      });
      assert.equal(second.ok, false);
      assert.equal(second.status, 'already_running');

      const completed = await first;
      assert.equal(completed.ok, true);
      assert.equal(engine.isRunning(), false);
    } finally {
      ctx.dispose();
    }
  });

  it('surfaces a CAPTCHA challenge in the sync log without posting credentials', async () => {
    const ctx = tempContext();
    try {
      ctx.vault.setCredentials({username: '22500001', password: 'secret'});
      const fetchImpl = routedFetch([
        [
          (url, init) => url.includes('/cas/login') && init.method !== 'POST',
          response({
            status: 200,
            body:
              '<div id="kaptcha"><img src="/cas/v2/getKaptcha"></div>' +
              '<input type="hidden" name="execution" value="exec-cap">',
          }),
        ],
        ['/cas/v2/getKaptcha', response({status: 200, body: 'captcha-bytes'})],
      ]);
      const engine = createSyncEngine({db: ctx.db, vault: ctx.vault, fetchImpl});

      const result = await engine.runSync({
        sources: {jw: true, courses: true, zhiyun: true},
      });

      assert.equal(result.ok, false);
      assert.equal(result.status, 'challenge_required');
      assert.equal(result.challengeType, 'captcha');
      assert.equal(result.execution, 'exec-cap');
      assert.equal(
        result.captchaImageBase64,
        Buffer.from('captcha-bytes').toString('base64'),
      );

      const log = ctx.db.prepare('SELECT * FROM sync_logs WHERE id = ?').get(result.logId);
      assert.equal(log.status, 'challenge_required');
      assert.equal(
        fetchImpl.calls.some(
          (call) => call.url.includes('/cas/login') && call.init.method === 'POST',
        ),
        false,
      );

      // Nothing is written to courses when authentication is incomplete.
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM courses').get().n, 0);
    } finally {
      ctx.dispose();
    }
  });

  it('keeps local courses when the zdbk timetable returns an empty list', async () => {
    const ctx = tempContext();
    try {
      ctx.vault.setCookies([
        {
          name: 'iPlanetDirectoryPro',
          value: 'existing',
          domain: 'zju.edu.cn',
          path: '/',
          hostOnly: false,
        },
      ]);
      createSettingsStore(ctx.db).update({identityType: 'zdbk'});
      matchAndMergeCourses(ctx.db, [
        {
          source: 'zdbk',
          sourceId: 'OLD1',
          name: '已有课程',
          teacher: '林教授',
          semester: '2026 夏',
        },
      ]);

      const fetchImpl = routedFetch([
        [(url, init) => url.includes('/cas/login'), response({status: 200, body: 'cas'})],
        ['/xskbcx_cxXskbcxIndex.html', response({status: 200, body: ZDBK_INDEX_HTML})],
        [
          (url, init) => url.includes('/xskbcx_cxXsKb.html') && init.method === 'POST',
          response({json: {kbList: []}}),
        ],
      ]);
      const engine = createSyncEngine({db: ctx.db, vault: ctx.vault, fetchImpl});
      const result = await engine.runSync({
        sources: {jw: true, courses: false, zhiyun: false},
      });

      assert.equal(result.ok, true);
      assert.equal(result.warnings.length, 1);
      assert.match(result.warnings[0], /空列表/);
      const rows = ctx.db.prepare('SELECT * FROM courses').all();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].name, '已有课程');
      assert.equal(result.stats.jwCourses, 0);

      const log = ctx.db.prepare('SELECT * FROM sync_logs WHERE id = ?').get(result.logId);
      assert.equal(log.status, 'partial');
    } finally {
      ctx.dispose();
    }
  });

  it('resumes a CAPTCHA challenge with the supplied authcode', async () => {
    const ctx = tempContext();
    try {
      ctx.vault.setCredentials({username: '22500001', password: 'secret'});
      ctx.vault.setCookies([]);
      const fetchImpl = routedFetch([
        ['/cas/v2/getPubKey', response({json: {modulus: '0CA1', exponent: '11'}})],
        [
          (url, init) => url.includes('/cas/login') && init.method === 'POST',
          response({
            status: 200,
            body: 'ok',
            headers: {'set-cookie': ['iPlanetDirectoryPro=resumed; Domain=.zju.edu.cn; Path=/']},
          }),
        ],
      ]);
      const engine = createSyncEngine({db: ctx.db, vault: ctx.vault, fetchImpl});
      const result = await engine.runSync({
        sources: {jw: false, courses: false, zhiyun: false},
        authcode: '4821',
        execution: 'exec-cap',
      });

      assert.equal(result.ok, true, JSON.stringify(result));
      const post = findCall(fetchImpl, (url, init) => url.includes('/cas/login') && init.method === 'POST');
      const form = new URLSearchParams(post.init.body);
      assert.equal(form.get('authcode'), '4821');
      assert.equal(form.get('execution'), 'exec-cap');
      assert.equal(
        fetchImpl.calls.some((call) => call.url.includes('/cas/login') && call.init.method !== 'POST'),
        false,
        'resume must not restart the credential form',
      );
    } finally {
      ctx.dispose();
    }
  });

  it('testConnection reports success and failure without syncing', async () => {
    const ctx = tempContext();
    try {
      ctx.vault.setCredentials({username: '22500001', password: 'secret'});

      const okFetch = routedFetch([
        [
          (url, init) => url.includes('/cas/login') && init.method !== 'POST',
          response({
            status: 200,
            body: '<input type="hidden" name="execution" value="exec-1">',
          }),
        ],
        ['/cas/v2/getPubKey', response({json: {modulus: '0CA1', exponent: '11'}})],
        [
          (url, init) => url.includes('/cas/login') && init.method === 'POST',
          response({
            status: 200,
            body: 'ok',
            headers: {'set-cookie': ['iPlanetDirectoryPro=t; Path=/']},
          }),
        ],
      ]);
      const okEngine = createSyncEngine({db: ctx.db, vault: ctx.vault, fetchImpl: okFetch});
      const ok = await okEngine.testConnection({
        username: '22500001',
        password: 'secret',
        identityType: 'yjsy',
      });
      assert.equal(ok.ok, true);
      assert.equal(ok.status, 'authenticated');
      assert.equal(
        ctx.db.prepare('SELECT COUNT(*) AS n FROM sync_logs').get().n,
        0,
        'testConnection must not create sync logs',
      );

      const badFetch = routedFetch([
        [
          (url, init) => url.includes('/cas/login') && init.method !== 'POST',
          response({
            status: 200,
            body: '<input type="hidden" name="execution" value="exec-1">',
          }),
        ],
        ['/cas/v2/getPubKey', response({json: {modulus: '0CA1', exponent: '11'}})],
        [
          (url, init) => url.includes('/cas/login') && init.method === 'POST',
          response({status: 200, body: '<div id="errormsg">学号或密码不正确</div>'}),
        ],
      ]);
      const badEngine = createSyncEngine({db: ctx.db, vault: ctx.vault, fetchImpl: badFetch});
      const bad = await badEngine.testConnection({
        username: '22500001',
        password: 'wrong',
        identityType: 'yjsy',
      });
      assert.equal(bad.ok, false);
      assert.equal(bad.status, 'auth_failed');
      assert.equal(bad.message, '学号或密码不正确');
    } finally {
      ctx.dispose();
    }
  });
});

describe('data normalization, PPT cross-page dedupe & parallel section disambiguation', () => {
  it('normalizes semesters, teacher staff IDs and overlapping room labels', () => {
    assert.equal(normalizeSemesterLabel({id: 1, name: '2026-2027秋冬', real_name: '2026-2027 秋冬'}), '2026-2027 秋冬');
    assert.equal(normalizeSemesterLabel({name: '2026-20271'}), '2026-2027 秋冬');
    assert.equal(normalizeSemesterLabel('2026-20271'), '2026-2027 秋冬');
    assert.equal(normalizeSemesterLabel('2026-20272'), '2026-2027 春夏');
    assert.equal(normalizeSemesterLabel('秋冬', 2026), '2026-2027 秋冬');
    assert.equal(normalizeSemesterLabel('秋季学期'), '秋季学期');

    assert.equal(cleanTeacherNames('林教授（2001234）, 周教授/980045'), '林教授、周教授');
    assert.equal(cleanTeacherNames('王老师(10293)'), '王老师');
    assert.equal(cleanTeacherNames('林教授、cs001234'), '林教授');
    assert.equal(cleanTeacherNames('林教授、cs'), '林教授');
    assert.equal(cleanTeacherNames('林教授、Li'), '林教授、Li');

    assert.equal(cleanLocation('玉泉', '教7', '教7-201'), '玉泉 教7-201');
    assert.equal(cleanLocation('玉泉', '玉泉教7-201', '教7-201'), '玉泉教7-201');
  });

  it('deduplicates repeated Zhiyun search-ppt pages when upstream ignores page/per_page', async () => {
    const pageData = Array.from({length: 100}, (_, idx) => ({
      created_sec: (idx + 1) * 10,
      content: JSON.stringify({pptimgurl: `https://img.example/${idx + 1}.jpg`}),
    }));
    let pptRequests = 0;
    const fetchImpl = routedFetch([
      [
        (url) => url.includes('/search-ppt'),
        () => {
          pptRequests += 1;
          return response({
            json: {
              list: pageData,
            },
          });
        },
      ],
    ]);

    const slides = await fetchZhiyunLessonPpt(new CookieJar(), {
      bearer: 'a.b.c',
      courseId: 'zc-dup',
      subId: 'zs-dup',
      fetchImpl,
    });
    assert.equal(slides.length, 100);
    assert.equal(pptRequests, 2, 'stops early once page 2 yields zero new slides');
  });

  it('disambiguates parallel Zhiyun course sections against schedule and room instead of duplicating lessons', async () => {
    const ctx = tempContext();
    try {
      ctx.vault.setCredentials({username: '22500001', password: 'secret'});
      const fetchImpl = routedFetch([
        [
          '/dataapi/py/pyKcbj/queryXskbByLoginUser',
          response({
            json: {
              result: {
                kcbMap: {
                  '3': {
                    '6': [
                      {
                        kcmc: '软件架构设计',
                        kcbjId: 'SE201',
                        kckId: 'SE201',
                        xm: '陈教授/100234',
                        xqmc: '玉泉',
                        jxl: '教7',
                        cdmc: '教7-201',
                        xqj: '3',
                        ksjc: '6',
                        jsjc: '7',
                        pkxq: '11',
                        pkxqMc: '秋冬',
                        zc: '1-12周',
                      },
                    ],
                  },
                },
              },
            },
          }),
        ],
        [
          '/get-my-course-month',
          response({
            json: {
              list: [
                {
                  course: [
                    {
                      course_id: 'zc-wrong',
                      title: '软件架构设计',
                      teachers: [{realname: '另一位老师'}],
                      term_name: '2026-20271',
                      room_name: '紫金港-西1-101',
                      sub_id: 'zs-wrong-1',
                      sub_title: '2026-10-14 第1-2节',
                      course_begin: '2026-10-14 08:00:00',
                      course_over: '2026-10-14 09:35:00',
                    },
                    {
                      course_id: 'zc-right',
                      title: '软件架构设计',
                      teachers: [{realname: '陈教授'}],
                      term_name: '2026-20271',
                      room_name: '教7-201',
                      sub_id: 'zs-right-1',
                      sub_title: '2026-10-14 第6-7节',
                      course_begin: '2026-10-14 14:00:00',
                      course_over: '2026-10-14 15:35:00',
                    },
                  ],
                },
              ],
            },
          }),
        ],
        [
          (url) => url.includes('/get-course-detail') && url.includes('course_id=zc-right'),
          response({
            json: {
              data: {
                sub_list: {
                  '2026': {
                    '10': {
                      '14': [
                        {
                          sub_id: 'zs-right-1',
                          sub_title: '2026-10-14 第6-7节',
                          course_begin: '2026-10-14 14:00:00',
                          course_over: '2026-10-14 15:35:00',
                          room_name: '教7-201',
                          lecturer_name: '陈教授',
                        },
                      ],
                    },
                  },
                },
              },
            },
          }),
        ],
        [
          (url) => url.includes('/get-course-detail') && url.includes('course_id=zc-wrong'),
          response({
            json: {
              data: {
                sub_list: {
                  '2026': {
                    '10': {
                      '14': [
                        {
                          sub_id: 'zs-wrong-1',
                          sub_title: '2026-10-14 第1-2节',
                          course_begin: '2026-10-14 08:00:00',
                          course_over: '2026-10-14 09:35:00',
                          room_name: '西1-101',
                          lecturer_name: '另一位老师',
                        },
                      ],
                    },
                  },
                },
              },
            },
          }),
        ],
        ['/search-ppt', response({json: {list: []}})],
        ['/search-trans-result', response({json: {list: []}})],
        ...syncRoutes(),
      ]);

      const engine = createSyncEngine({db: ctx.db, vault: ctx.vault, fetchImpl});
      const res = await engine.runSync({sources: {jw: true, courses: false, zhiyun: true}});
      assert.equal(res.ok, true, JSON.stringify(res));

      const course = ctx.db.prepare('SELECT * FROM courses').get();
      // Academic timetable (yjsy) remains authoritative; Zhiyun never overwrites teacher/location/schedule
      assert.equal(course.teacher, '陈教授');
      assert.equal(course.campus, '玉泉');
      assert.equal(course.location, '玉泉 教7-201');
      assert.equal(course.semester, '2026-2027 秋冬');

      // No cross-source disambiguation: both Zhiyun lessons returned for the account are preserved
      const lessons = ctx.db.prepare('SELECT * FROM lessons').all();
      assert.equal(lessons.length, 2);
      assert.ok(lessons.some((l) => l.zhiyun_sub_id === 'zs-right-1'));
    } finally {
      ctx.dispose();
    }
  });

  it('keeps yjsy schedule and metadata authoritative without cross-source bell-time mutation, and defaults courses.zju off', async () => {
    const ctx = tempContext();
    try {
      ctx.vault.setCredentials({username: '22500001', password: 'secret'});
      const fetchImpl = routedFetch([
        [
          '/dataapi/py/pyKcbj/queryXskbByLoginUser',
          response({
            json: {
              result: {
                kcbMap: {
                  '6': {
                    '11': [
                      {
                        kcmc: '应用数值分析',
                        kcbjId: 'NA301',
                        kckId: 'NA301',
                        xm: '赵教授',
                        xqmc: '工程师学院',
                        jxl: '工教二',
                        cdmc: '工教二207(扇)',
                        xqj: '6',
                        ksjc: '11',
                        jsjc: '14',
                        pkxq: '16',
                        pkxqMc: '秋冬',
                        zc: '5,7,9',
                      },
                    ],
                  },
                },
              },
            },
          }),
        ],
        [
          '/get-my-course-month',
          response({
            json: {
              list: [
                {
                  course: [
                    // Matching section appears FIRST
                    {
                      course_id: 'zc-match',
                      title: '应用数值分析',
                      teachers: [{realname: '赵教授'}],
                      term_name: '2026-20271',
                      room_name: '工程师学院工教二-207',
                      sub_id: 'zs-match-1',
                      sub_title: '2026-10-17 第11-14节',
                      course_begin: '2026-10-17 18:00:00',
                      course_over: '2026-10-17 21:15:00',
                    },
                    // Wrong parallel section at the SAME hour appears SECOND
                    {
                      course_id: 'zc-other',
                      title: '应用数值分析',
                      teachers: [{realname: '钱教授'}],
                      term_name: '2026-20271',
                      room_name: '工程师学院工教一-103',
                      sub_id: 'zs-other-1',
                      sub_title: '2026-10-17 第11-14节',
                      course_begin: '2026-10-17 18:00:00',
                      course_over: '2026-10-17 21:15:00',
                    },
                  ],
                },
              ],
            },
          }),
        ],
        [
          (url) => url.includes('/get-course-detail') && url.includes('course_id=zc-match'),
          response({
            json: {
              data: {
                sub_list: {
                  '2026': {
                    '10': {
                      '17': [
                        {
                          sub_id: 'zs-match-1',
                          sub_title: '2026-10-17 第11-14节',
                          course_begin: '2026-10-17 18:00:00',
                          course_over: '2026-10-17 21:15:00',
                          room_name: '工程师学院工教二-207',
                          lecturer_name: '赵教授',
                        },
                      ],
                    },
                  },
                },
              },
            },
          }),
        ],
        [
          (url) => url.includes('/get-course-detail') && url.includes('course_id=zc-other'),
          response({
            json: {
              data: {
                sub_list: {
                  '2026': {
                    '10': {
                      '17': [
                        {
                          sub_id: 'zs-other-1',
                          sub_title: '2026-10-17 第11-14节',
                          course_begin: '2026-10-17 18:00:00',
                          course_over: '2026-10-17 21:15:00',
                          room_name: '工程师学院工教一-103',
                          lecturer_name: '钱教授',
                        },
                      ],
                    },
                  },
                },
              },
            },
          }),
        ],
        ['/search-ppt', response({json: {list: []}})],
        ['/search-trans-result', response({json: {list: []}})],
        ...syncRoutes(),
      ]);

      const engine = createSyncEngine({db: ctx.db, vault: ctx.vault, fetchImpl});
      // Default sync runs jw + zhiyun only (courses defaults to false)
      const res = await engine.runSync();
      assert.equal(res.ok, true, JSON.stringify(res));
      assert.equal(res.stats.courses, 0);

      const course = ctx.db.prepare('SELECT * FROM courses').get();
      assert.equal(course.teacher, '赵教授');
      assert.equal(course.location, '工程师学院 工教二207(扇)');
      const schedule = JSON.parse(course.schedule_json);
      assert.equal(schedule[0].startTime, '18:00');
      assert.equal(schedule[0].endTime, '21:15');

      const lessons = ctx.db.prepare('SELECT * FROM lessons').all();
      assert.equal(lessons.length, 2);
    } finally {
      ctx.dispose();
    }
  });

  it('auto-selects 18:00-21:15 evening bell schedule for 工程师学院 vs 18:50-22:05 for main campuses in yjsy', async () => {
    const fetchImpl = routedFetch([
      [
        '/dataapi/py/pyKcbj/queryXskbByLoginUser',
        response({
          json: {
            result: {
              kcbMap: {
                '6': {
                  '11': [
                    {
                      kcmc: '工程数值方法',
                      kcbjId: 'ENG-11',
                      xm: '赵教授',
                      xqmc: '工程师学院',
                      jxl: '工教二',
                      cdmc: '工教二302',
                      xqj: '6',
                      ksjc: '11',
                      jsjc: '14',
                      pkxq: '16',
                      pkxqMc: '秋冬',
                      zc: '5,7',
                    },
                    {
                      kcmc: '高等算法导论',
                      kcbjId: 'ZJG-11',
                      xm: '林教授',
                      xqmc: '紫金港',
                      jxl: '东1',
                      cdmc: '东1-101',
                      xqj: '6',
                      ksjc: '11',
                      jsjc: '14',
                      pkxq: '16',
                      pkxqMc: '秋冬',
                      zc: '5,7',
                    },
                  ],
                },
              },
            },
          },
        }),
      ],
    ]);

    const courses = await fetchYjsyTimetable(new CookieJar(), {
      academicYear: 2026,
      semesters: ['13'],
      token: 'tok-1',
      fetchImpl,
    });
    const eng = courses.find((c) => c.sourceId === 'ENG-11');
    const zjg = courses.find((c) => c.sourceId === 'ZJG-11');
    assert.ok(eng && zjg);
    assert.equal(eng.schedule[0].startTime, '18:00');
    assert.equal(eng.schedule[0].endTime, '21:15');
    assert.equal(zjg.schedule[0].startTime, '18:50');
    assert.equal(zjg.schedule[0].endTime, '22:05');
  });

  it('fetches official ZJU teaching calendar (getJxrlByXnxq) and persists it in settings', async () => {
    const fetchImpl = routedFetch([
      [
        (url) => url.includes('/system/sysJxrlXqsj/getJxrlByXnxq') && url.includes('xn=2026&xq=12'),
        response({
          json: {
            success: true,
            code: 200,
            result: {
              xn: '2026',
              xq: '12',
              kssj: '2026-09-14',
              jssj: '2027-01-15',
              xdkssj: '2026-11-09',
              zcs: 18,
              pkzcs: 16,
              kszs: 2,
              xdxjKszc: 9,
              sysJxrlSjdList: [
                {jc: 1, kssj: 800, jssj: 845},
                {jc: 2, kssj: 850, jssj: 935},
                {jc: 11, kssj: 1850, jssj: 1935},
              ],
            },
          },
        }),
      ],
      [
        (url) => url.includes('/system/sysJxrlXqsj/getJxrlByXnxq'),
        response({json: {success: true, code: 200, result: {kssj: null}}}),
      ],
    ]);

    const cal = await fetchYjsyCalendar(new CookieJar(), {
      academicYear: 2026,
      token: 'tok-cal',
      fetchImpl,
    });
    assert.equal(cal.terms.length, 1);
    assert.equal(cal.terms[0].startDate, '2026-09-14');
    assert.equal(cal.terms[0].endDate, '2027-01-15');
    assert.equal(cal.terms[0].secondHalfStartDate, '2026-11-09');
    assert.equal(cal.terms[0].totalWeeks, 18);
    assert.deepEqual(cal.terms[0].periods[0], {n: 1, start: '08:00', end: '08:45'});
    assert.equal(cal.currentTerm.startDate, '2026-09-14');
  });

  it('fetches verbatim official course remark from yjsy pyKcbj/queryById into rules.notes without mutating raw schedule', async () => {
    const fetchImpl = routedFetch([
      [
        (url) => url.includes('/py/pyKcbj/queryById') && url.includes('id=KCBJ_REMARK_1'),
        response({
          json: {
            success: true,
            code: 200,
            result: { id: 'KCBJ_REMARK_1', bz: '第7、8次课在1月9日、1月16日' },
          },
        }),
      ],
      [
        (url) => url.includes('/py/pyKcbj/queryXskbByLoginUser'),
        response({
          json: {
            success: true,
            code: 200,
            result: {
              kcbMap: {
                '6': {
                  '2': [
                    {
                      kcbjId: 'KCBJ_REMARK_1',
                      kcmc: '数值优化',
                      xm: '林教授',
                      xqmc: '紫金港',
                      jxl: '西1',
                      cdmc: '西1-101',
                      xqj: '6',
                      ksjc: '2',
                      jsjc: '5',
                      pkxq: '16',
                      pkxqMc: '秋冬',
                      zc: '5,7,9,11,13,15',
                    },
                  ],
                },
              },
            },
          },
        }),
      ],
    ]);

    const courses = await fetchYjsyTimetable(new CookieJar(), {
      academicYear: 2026,
      semesters: ['13'],
      token: 'tok-remark',
      fetchImpl,
    });
    assert.equal(courses.length, 1);
    assert.equal(courses[0].rules.notes, '第7、8次课在1月9日、1月16日');
    // Raw kcbMap schedule must stay untouched (no silent regex mutation)
    assert.deepEqual(courses[0].schedule[0].weeks, [5, 7, 9, 11, 13, 15]);
  });
});
