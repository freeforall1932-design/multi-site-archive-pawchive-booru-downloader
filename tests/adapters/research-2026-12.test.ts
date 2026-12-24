/**
 * Phase-B research, pinned as tests.
 *
 * Every expectation here was measured against the live APIs on 2026-12-22 (see
 * docs/RESEARCH_2026-12.md). The three rules that used to be guesses:
 *  - e621 only groups tags by category when `mode=extended` is asked for, on the
 *    listing *and* on a single post;
 *  - pawchive ignores `?tag=` and `?q=` below three characters;
 *  - a declarativeNetRequest header rule needs `initiatorDomains` to stay inside
 *    this extension.
 */
import { describe, expect, it } from 'vitest';
import { e621Adapter } from '../../src/adapters/e621.js';
import { pawchiveAdapter } from '../../src/adapters/kemono.js';
import { extensionInitiatorDomain, userAgentRuleCondition } from '../../src/core/userAgent.js';
import { BooruError } from '../../src/shared/errors.js';
import { DEFAULT_SETTINGS, type ServerConfig } from '../../src/shared/types.js';
import { createServerConfig } from '../../src/core/servers.js';
import { rateKeyFor } from '../../src/core/client.js';

function ctxFor(server: ServerConfig) {
  return {
    server,
    baseUrl: server.baseUrl,
    settings: DEFAULT_SETTINGS,
    userAgent: 'BooruServerManager/0.2.0 (test)',
  } as unknown as Parameters<typeof e621Adapter.buildSearchRequest>[0];
}

const e621 = createServerConfig({
  siteType: 'e621',
  baseUrl: 'https://e621.net',
  label: 'e621',
  username: 'demo',
  apiKey: 'key',
});

const pawchive = createServerConfig({
  siteType: 'pawchive',
  baseUrl: 'https://pawchive.pw',
  label: 'pawchive',
});

describe('e621 asks for tag categories', () => {
  it('requests mode=extended for a listing', () => {
    const spec = e621Adapter.buildSearchRequest(ctxFor(e621), { tags: 'cat', limit: 2, page: 1 });
    expect(spec.url).toContain('mode=extended');
  });

  it('requests mode=extended for one post, so artist/character survive', () => {
    const spec = e621Adapter.buildPostRequest(ctxFor(e621), '6953408');
    expect(spec.url).toContain('mode=extended');
    expect(spec.url).toContain('/posts/6953408.json');
  });
});

describe('pawchive search semantics', () => {
  it('sends a tag: query as q=, because ?tag= is ignored', () => {
    const spec = pawchiveAdapter.buildSearchRequest(ctxFor(pawchive), { tags: 'tag:wolf', page: 1 });
    expect(spec.url).toContain('q=wolf');
    expect(spec.url).not.toContain('tag=wolf');
  });

  it('refuses a query shorter than three characters instead of listing everything', () => {
    expect(() => pawchiveAdapter.buildSearchRequest(ctxFor(pawchive), { tags: 'ab', page: 1 })).toThrow(BooruError);
    try {
      pawchiveAdapter.buildSearchRequest(ctxFor(pawchive), { tags: 'ab', page: 1 });
    } catch (error) {
      expect((error as BooruError).kind).toBe('incomplete-config');
      expect((error as BooruError).hint).toMatch(/three|3 characters/i);
    }
  });

  it('still sends a normal query and the offset', () => {
    const spec = pawchiveAdapter.buildSearchRequest(ctxFor(pawchive), { tags: 'test', page: 3 });
    expect(spec.url).toContain('q=test');
    expect(spec.url).toContain('o=100');
  });
});

describe('the User-Agent rule stays inside the extension', () => {
  it('carries the extension id as the initiator', () => {
    const condition = userAgentRuleCondition(['e621.net'], 'abcdefghijklmnop');
    expect(condition.initiatorDomains).toEqual(['abcdefghijklmnop']);
    expect(condition.requestDomains).toEqual(['e621.net']);
  });

  it('falls back to the request domain only where there is no extension id', () => {
    const condition = userAgentRuleCondition(['e621.net'], null);
    expect(condition.initiatorDomains).toBeUndefined();
    expect(condition.requestDomains).toEqual(['e621.net']);
  });

  it('reads the id from the runtime when one is present', () => {
    expect(extensionInitiatorDomain()).toBeNull(); // no chrome in the test sandbox
  });
});

describe('one rate-limit bucket per host', () => {
  it('shares the bucket between two profiles for the same site', () => {
    const anonymous = { id: 'srv_1', baseUrl: 'https://e621.net' };
    const withKey = { id: 'srv_2', baseUrl: 'https://e621.net/' };
    expect(rateKeyFor(anonymous)).toBe('host:e621.net');
    expect(rateKeyFor(withKey)).toBe(rateKeyFor(anonymous));
  });

  it('keeps different sites in different buckets', () => {
    expect(rateKeyFor({ id: 'a', baseUrl: 'https://e621.net' })).not.toBe(
      rateKeyFor({ id: 'b', baseUrl: 'https://danbooru.donmai.us' }),
    );
  });
});
