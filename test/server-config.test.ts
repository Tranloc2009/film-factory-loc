import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contentSecurityPolicy,
  isAllowedHost,
  isAllowedOrigin,
  parseServerOptions,
} from '../src/server-config.ts';

test('parseServerOptions defaults to loopback 127.0.0.1:4177', () => {
  const opts = parseServerOptions([], {});
  assert.equal(opts.port, 4177);
  assert.equal(opts.host, '127.0.0.1');
  assert.equal(opts.loopbackOnly, true);
  assert.equal(opts.site, 'http://127.0.0.1:4177');
});

test('parseServerOptions parses --port and --host flags and overrides env', () => {
  const opts = parseServerOptions(
    ['--port', '3000', '--host', '0.0.0.0'],
    { PORT: '8080', TWIST_PORT: '4177' },
  );
  assert.equal(opts.port, 3000);
  assert.equal(opts.host, '0.0.0.0');
  assert.equal(opts.loopbackOnly, false);
  assert.equal(opts.site, 'http://127.0.0.1:3000');

  const eqOpts = parseServerOptions(['--port=3001', '--host=localhost'], {});
  assert.equal(eqOpts.port, 3001);
  assert.equal(eqOpts.host, 'localhost');
  assert.equal(eqOpts.loopbackOnly, true);

  assert.throws(() => parseServerOptions(['--port', '80'], {}), /Cổng Studio/);
});

test('host, origin, and CSP checks enforce loopback locally and allow preview hosts on 0.0.0.0', () => {
  const local = parseServerOptions([], {});
  assert.equal(isAllowedHost('127.0.0.1:4177', local), true);
  assert.equal(isAllowedHost('example.com', local), false);
  assert.equal(isAllowedOrigin('http://127.0.0.1:4177', '127.0.0.1:4177', local), true);
  assert.equal(isAllowedOrigin('https://evil.example', '127.0.0.1:4177', local), false);
  assert.match(contentSecurityPolicy(local, false), /frame-ancestors 'none'/);

  const hosted = parseServerOptions(['--port', '3000', '--host', '0.0.0.0'], {});
  assert.equal(isAllowedHost('ais-dev-example.run.app', hosted), true);
  assert.equal(isAllowedHost('localhost:3000', hosted), true);
  assert.equal(
    isAllowedOrigin('https://ais-dev-example.run.app', 'ais-dev-example.run.app', hosted),
    true,
  );
  assert.equal(
    isAllowedOrigin('https://ais-dev-example.run.app', 'localhost:3000', hosted, 'ais-dev-example.run.app'),
    true,
  );
  assert.equal(
    isAllowedOrigin('https://other.example', 'localhost:3000', hosted, 'ais-dev-example.run.app'),
    false,
  );
  assert.doesNotMatch(contentSecurityPolicy(hosted, false), /frame-ancestors 'none'/);
  assert.match(contentSecurityPolicy(hosted, true), /script-src 'self' 'unsafe-inline'/);

  const cloudPort = parseServerOptions([], { PORT: '3000' });
  assert.equal(cloudPort.port, 3000);
  assert.equal(cloudPort.host, '0.0.0.0');
  assert.equal(cloudPort.loopbackOnly, false);

  const localTwistPort = parseServerOptions([], { TWIST_PORT: '4177' });
  assert.equal(localTwistPort.host, '127.0.0.1');
  assert.equal(localTwistPort.loopbackOnly, true);
});

