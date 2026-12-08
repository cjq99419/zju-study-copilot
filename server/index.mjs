/**
 * server/index.mjs
 *
 * 求是学伴的本地服务入口：
 *  - 读取项目根目录下可选的 `.env`（不覆盖已有环境变量）；
 *  - 支持 `--port` / `--host` / `--data-dir` 与 PORT / HOST / ZSC_DATA_DIR；
 *  - `/api/*` 交给 createAppApi，其余请求从 `web/` 提供静态文件；
 *  - 静态文件做路径穿越防护，并显式声明常见 MIME；
 *  - SIGINT / SIGTERM 时优雅关闭 HTTP 服务与 SQLite 连接。
 */

import http from 'node:http';
import {
  createReadStream,
  existsSync,
  readFileSync,
  statSync
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createAppApi } from './api.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(PROJECT_ROOT, 'web');

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4176;

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.pdf': 'application/pdf',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
});

/* ------------------------------------------------------------------ */
/* .env / CLI                                                          */
/* ------------------------------------------------------------------ */

/**
 * 极简 `.env` 解析器：KEY=VALUE，支持 # 注释与成对引号。
 * 已存在的 process.env 变量优先级更高，绝不被文件覆盖。
 *
 * @param {string} filePath
 * @param {Record<string, string|undefined>} [env]
 * @returns {Record<string, string>} 本次从文件读到的键值
 */
export function loadEnvFile(filePath, env = process.env) {
  const loaded = {};
  if (!existsSync(filePath)) return loaded;
  let content = '';
  try {
    content = readFileSync(filePath, 'utf8');
  } catch {
    return loaded;
  }
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    loaded[key] = value;
    if (env[key] === undefined) env[key] = value;
  }
  return loaded;
}

/**
 * 解析 `--port 4176`、`--host 127.0.0.1`、`--data-dir ./data` 及 `--key=value` 形式。
 *
 * @param {string[]} argv
 * @returns {{port?: string, host?: string, dataDir?: string}}
 */
export function parseCliArgs(argv = []) {
  const options = {};
  const aliases = {
    '--port': 'port',
    '--host': 'host',
    '--data-dir': 'dataDir'
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = String(argv[index] || '');
    if (!arg.startsWith('--')) continue;
    const equalsIndex = arg.indexOf('=');
    const flag = equalsIndex >= 0 ? arg.slice(0, equalsIndex) : arg;
    const key = aliases[flag];
    if (!key) continue;
    let value = equalsIndex >= 0 ? arg.slice(equalsIndex + 1) : '';
    if (equalsIndex < 0) {
      value = argv[index + 1];
      if (value === undefined || String(value).startsWith('--')) {
        throw new Error(`${flag} 缺少参数值`);
      }
      index += 1;
    }
    options[key] = String(value).trim();
  }
  return options;
}

function parsePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`端口不合法：${value}`);
  }
  return port;
}

/**
 * 合并 CLI、环境变量与默认值。
 *
 * @param {{argv?: string[], env?: Record<string, string|undefined>, root?: string}} [options]
 */
export function resolveConfig({ argv = [], env = process.env, root = PROJECT_ROOT } = {}) {
  const cli = parseCliArgs(argv);
  const host = String(cli.host || env.HOST || DEFAULT_HOST).trim() || DEFAULT_HOST;
  const port = parsePort(cli.port || env.PORT || DEFAULT_PORT);
  const dataDirRaw = String(cli.dataDir || env.ZSC_DATA_DIR || '').trim();
  const dataDir = dataDirRaw
    ? path.resolve(process.cwd(), dataDirRaw)
    : path.join(root, 'data');
  return { host, port, dataDir };
}

/* ------------------------------------------------------------------ */
/* 静态文件                                                             */
/* ------------------------------------------------------------------ */

function sendPlain(res, status, message, extraHeaders = {}) {
  if (res.headersSent) {
    try {
      res.end();
    } catch {
      /* 已结束 */
    }
    return;
  }
  const body = `${message}\n`;
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders
  });
  res.end(body);
}

/**
 * 把 URL 路径安全地映射到 web 目录内的真实文件。
 * 返回 null 表示越界或非法路径。
 */
export function resolveStaticPath(webDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (!decoded || decoded.includes('\u0000')) return null;
  const rawSegments = decoded.split('/').filter(Boolean);
  if (rawSegments.some((segment) => segment.startsWith('.') || segment === '..')) return null;
  const normalized = path.posix.normalize(decoded);
  if (!normalized.startsWith('/')) return null;
  const target = path.resolve(webDir, `.${normalized}`);
  const root = path.resolve(webDir);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) return null;
  return target;
}

/**
 * 创建静态文件处理器（生产由 index.mjs 使用，测试可直接注入 webDir）。
 *
 * @param {{webDir?: string}} [options]
 */
export function createStaticHandler({ webDir = WEB_DIR } = {}) {
  const root = path.resolve(webDir);

  return function serveStatic(req, res, url) {
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      sendPlain(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
      return true;
    }

    const pathname = url?.pathname || '/';
    let target = resolveStaticPath(root, pathname === '/' ? '/index.html' : pathname);
    if (!target) {
      sendPlain(res, 404, 'Not Found');
      return true;
    }

    let stat = null;
    try {
      stat = statSync(target);
    } catch {
      stat = null;
    }
    if (!stat && pathname === '/favicon.ico') {
      res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' });
      res.end();
      return true;
    }
    if (stat?.isDirectory()) {
      target = path.join(target, 'index.html');
      try {
        stat = statSync(target);
      } catch {
        stat = null;
      }
    }
    if (!stat?.isFile()) {
      sendPlain(res, 404, 'Not Found');
      return true;
    }

    const extension = path.extname(target).toLowerCase();
    const contentType = MIME_TYPES[extension] || 'application/octet-stream';
    const headers = {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    };

    if (method === 'HEAD') {
      res.writeHead(200, headers);
      res.end();
      return true;
    }

    res.writeHead(200, headers);
    const stream = createReadStream(target);
    stream.on('error', () => {
      try {
        res.destroy();
      } catch {
        /* 已关闭 */
      }
    });
    stream.pipe(res);
    return true;
  };
}

/* ------------------------------------------------------------------ */
/* 服务启动                                                             */
/* ------------------------------------------------------------------ */

/**
 * 启动本地服务。返回 {server, api, config} 便于脚本化关闭。
 *
 * @param {{argv?: string[], env?: Record<string, string|undefined>, root?: string}} [options]
 */
export async function main({ argv = process.argv.slice(2), env = process.env, root = PROJECT_ROOT } = {}) {
  loadEnvFile(path.join(root, '.env'), env);
  const config = resolveConfig({ argv, env, root });

  const api = createAppApi({ dataDir: config.dataDir });
  const serveStatic = createStaticHandler({ webDir: path.join(root, 'web') });

  const server = http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendPlain(res, 400, 'Bad Request');
      return;
    }
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      api.handle(req, res).catch(() => {
        if (!res.headersSent) {
          sendPlain(res, 500, 'Internal Server Error');
        } else {
          try {
            res.end();
          } catch {
            /* 已结束 */
          }
        }
      });
      return;
    }
    serveStatic(req, res, url);
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(config.port, config.host, () => {
      server.removeListener('error', onError);
      resolve();
    });
  });

  const address = server.address();
  const actualPort =
    address && typeof address === 'object' && Number.isFinite(address.port)
      ? address.port
      : config.port;
  const displayHost = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  console.log(`ZJU Study Copilot running at http://${displayHost}:${actualPort}`);

  let shuttingDown = false;
  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    const label = signal || 'SIGTERM';
    try {
      console.log(`收到 ${label}，正在关闭求是学伴…`);
    } catch {
      /* 忽略 */
    }
    const force = setTimeout(() => process.exit(0), 5000);
    force.unref?.();
    server.close(() => {
      try {
        api.close();
      } catch {
        /* 已关闭 */
      }
      clearTimeout(force);
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return { server, api, config };
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  main().catch((error) => {
    console.error(`求是学伴启动失败：${error?.message || error}`);
    process.exit(1);
  });
}

export { PROJECT_ROOT, WEB_DIR, DEFAULT_HOST, DEFAULT_PORT };
