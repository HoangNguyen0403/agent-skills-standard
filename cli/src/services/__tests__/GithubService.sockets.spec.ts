import http from 'node:http';
import https from 'node:https';
import type { AddressInfo, Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { GithubService } from '../GithubService';

/**
 * These tests use a real local HTTP server and real sockets: the abandoned
 * attempt must release its socket, which fake timers cannot observe.
 */
interface LocalGithub {
  server: http.Server;
  openSockets: Set<Socket>;
  readonly requests: number;
}

const originalHttpsRequest = https.request;
let fixture: LocalGithub | undefined;

function startLocalGithub(
  respond: (count: number, res: http.ServerResponse) => void,
): Promise<LocalGithub> {
  const openSockets = new Set<Socket>();
  let requests = 0;
  const server = http.createServer((_req, res) => {
    requests += 1;
    respond(requests, res);
  });
  server.on('connection', (socket) => {
    openSockets.add(socket);
    socket.on('close', () => openSockets.delete(socket));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      // cross-fetch asks Node's https module; route it to this real server.
      https.request = ((options: https.RequestOptions) =>
        http.request({
          hostname: '127.0.0.1',
          port,
          // No pooled keep-alive socket: every socket must close on its own.
          agent: false,
          method: options.method,
          path: options.path,
          headers: {
            ...(options.headers as http.OutgoingHttpHeaders),
            host: `127.0.0.1:${port}`,
          },
        })) as unknown as typeof https.request;
      resolve({
        server,
        openSockets,
        get requests() {
          return requests;
        },
      });
    });
  });
}

async function expectNothingOpen(local: LocalGithub): Promise<void> {
  const deadline = Date.now() + 2000;
  while (local.openSockets.size > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect([...local.openSockets]).toEqual([]);
}

afterEach(async () => {
  https.request = originalHttpsRequest;
  const local = fixture;
  fixture = undefined;
  if (!local) return;
  local.server.closeAllConnections();
  await new Promise<void>((resolve) => local.server.close(() => resolve()));
  await expectNothingOpen(local);
});

describe('GithubService sockets', () => {
  it('aborts a request that never answers and retries it', async () => {
    const local = await startLocalGithub((count, res) => {
      if (count === 1) return;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('[{"ref":"refs/tags/v1"}]');
    });
    fixture = local;
    const service = new GithubService(undefined, 100);

    const started = Date.now();
    const tags = await service.getTagNames('owner', 'repo');

    expect(tags).toEqual(['v1']);
    expect(local.requests).toBe(2);
    expect(Date.now() - started).toBeLessThan(5000);
    await expectNothingOpen(local);
  });

  it('aborts a response body that stalls and retries it', async () => {
    const local = await startLocalGithub((count, res) => {
      if (count === 1) {
        res.writeHead(200, {
          'content-type': 'application/json',
          'content-length': '1000',
        });
        res.write('[{"ref":"');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('[{"ref":"refs/tags/v1"}]');
    });
    fixture = local;
    const service = new GithubService(undefined, 100);

    const started = Date.now();
    const tags = await service.getTagNames('owner', 'repo');

    expect(tags).toEqual(['v1']);
    expect(local.requests).toBe(2);
    expect(Date.now() - started).toBeLessThan(5000);
    await expectNothingOpen(local);
  });
});
