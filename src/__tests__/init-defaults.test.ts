import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_INIT_AGENTS,
  initAgentsOrDefault,
  initRepoOrDefault,
} from '../init.js';
import { askQuestion, isInteractive } from '../utils/prompt.js';

vi.mock('../utils/prompt.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/prompt.js')>();

  return {
    ...actual,
    askQuestion: vi.fn(),
    isInteractive: vi.fn(actual.isInteractive),
  };
});

describe('init repo resolution', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(askQuestion).mockReset();
    vi.mocked(isInteractive).mockReset();
  });

  it('uses TEAMAI_REPO_URL when no repo argument is given', async () => {
    vi.stubEnv('TEAMAI_REPO_URL', 'https://example.com/env/repo');

    await expect(initRepoOrDefault(undefined, undefined)).resolves.toBe('https://example.com/env/repo');
    expect(askQuestion).not.toHaveBeenCalled();
  });

  it('keeps an explicit repo ahead of TEAMAI_REPO_URL', async () => {
    vi.stubEnv('TEAMAI_REPO_URL', 'https://example.com/env/repo');

    await expect(initRepoOrDefault('https://example.com/a/b', undefined)).resolves.toBe('https://example.com/a/b');
    await expect(initRepoOrDefault(undefined, 'https://example.com/c/d')).resolves.toBe('https://example.com/c/d');
    expect(askQuestion).not.toHaveBeenCalled();
  });

  it('rejects conflicting repo values', async () => {
    await expect(initRepoOrDefault('a/b', 'c/d')).rejects.toThrow('Conflicting repo values');
  });

  it('treats a blank TEAMAI_REPO_URL as unset and fails without a terminal', async () => {
    vi.stubEnv('TEAMAI_REPO_URL', '   ');
    vi.mocked(isInteractive).mockReturnValue(false);

    await expect(initRepoOrDefault(undefined, undefined)).rejects.toThrow(/TEAMAI_REPO_URL/);
    await expect(initRepoOrDefault(undefined, undefined)).rejects.toThrow(/--repo/);
    expect(askQuestion).not.toHaveBeenCalled();
  });

  it('asks at a terminal until a non-empty repo URL is entered', async () => {
    vi.stubEnv('TEAMAI_REPO_URL', '');
    vi.mocked(isInteractive).mockReturnValue(true);
    vi.mocked(askQuestion).mockResolvedValueOnce('').mockResolvedValueOnce('https://example.com/prompted');

    await expect(initRepoOrDefault(undefined, undefined)).resolves.toBe('https://example.com/prompted');
    expect(askQuestion).toHaveBeenCalledTimes(2);
  });
});

describe('init defaults', () => {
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
