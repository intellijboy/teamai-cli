import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INIT_AGENTS,
  DEFAULT_INIT_REPO,
  initAgentsOrDefault,
  initRepoOrDefault,
} from '../init.js';

describe('init defaults', () => {
  it('uses the team repo when no repo is given', () => {
    expect(initRepoOrDefault(undefined, undefined)).toBe('https://gitee.com/ijboy/dry-martine-harness');
    expect(DEFAULT_INIT_REPO).toBe('https://gitee.com/ijboy/dry-martine-harness');
  });

  it('keeps an explicit repo from the positional or --repo', () => {
    expect(initRepoOrDefault('https://example.com/a/b', undefined)).toBe('https://example.com/a/b');
    expect(initRepoOrDefault(undefined, 'https://example.com/c/d')).toBe('https://example.com/c/d');
  });

  it('rejects conflicting repo values', () => {
    expect(() => initRepoOrDefault('a/b', 'c/d')).toThrow('Conflicting repo values');
  });

  it('enables claude and opencode in that order when --agent is omitted', () => {
    expect(initAgentsOrDefault(undefined)).toEqual(['claude', 'opencode']);
    expect(DEFAULT_INIT_AGENTS).toEqual(['claude', 'opencode']);
  });

  it('treats a blank --agent as omitted', () => {
    expect(initAgentsOrDefault('')).toEqual(['claude', 'opencode']);
    expect(initAgentsOrDefault([])).toEqual(['claude', 'opencode']);
  });

  it('keeps an explicit --agent list deduplicated and in order', () => {
    expect(initAgentsOrDefault('codex')).toEqual(['codex']);
    expect(initAgentsOrDefault(['codex', 'claude', 'codex'])).toEqual(['codex', 'claude']);
  });

  it('returns a copy so callers cannot mutate the default', () => {
    initAgentsOrDefault(undefined).push('codex');
    expect(DEFAULT_INIT_AGENTS).toEqual(['claude', 'opencode']);
  });
});
