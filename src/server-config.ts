export interface ServerOptions {
  port: number;
  host: string;
  loopbackOnly: boolean;
  site: string;
  allowedHosts: Set<string>;
}

function readFlag(argv: readonly string[], name: string): string | undefined {
  let found: string | undefined;
  const prefix = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--' + name && i + 1 < argv.length) {
      found = argv[++i];
    } else if (arg.startsWith(prefix)) {
      found = arg.slice(prefix.length);
    }
  }
  return found;
}

export function parseServerOptions(
  argv: readonly string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): ServerOptions {
  const rawPort = readFlag(argv, 'port') ?? env.TWIST_PORT ?? env.PORT ?? '4177';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw Error('Cổng Studio không hợp lệ.');
  }
  const host = (readFlag(argv, 'host') ?? env.TWIST_HOST ?? '127.0.0.1').trim() || '127.0.0.1';
  const loopbackOnly = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  const siteHost = loopbackOnly ? '127.0.0.1' : host === '0.0.0.0' ? '127.0.0.1' : host;
  const site = 'http://' + siteHost + ':' + port;
  const allowedHosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
  return { port, host, loopbackOnly, site, allowedHosts };
}

export function isAllowedHost(hostHeader: string | undefined, opts: ServerOptions): boolean {
  if (!hostHeader) return false;
  if (opts.loopbackOnly) return opts.allowedHosts.has(hostHeader);
  return /^[a-zA-Z0-9._-]+(?::\d{1,5})?$/.test(hostHeader);
}

export function isAllowedOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  opts: ServerOptions,
): boolean {
  if (!originHeader) return true;
  const originHost = originHeader.replace(/^https?:\/\//, '');
  if (opts.loopbackOnly) return opts.allowedHosts.has(originHost);
  return Boolean(hostHeader && (originHost === hostHeader || opts.allowedHosts.has(originHost)));
}

export function contentSecurityPolicy(opts: ServerOptions, viteMode: boolean): string {
  const scriptSrc = viteMode ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'";
  const frameAncestors = opts.loopbackOnly ? "; frame-ancestors 'none'" : '';
  return `default-src 'self'; style-src 'self' 'unsafe-inline'; ${scriptSrc}; img-src 'self' data: blob:; media-src 'self' blob:${frameAncestors}; object-src 'none'; base-uri 'none'`;
}
