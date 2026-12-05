import { describe, expect, it } from 'vitest';

describe('example', () => {
  it('adds two numbers', () => {
    expect(1 + 1).toBe(2);
  });

  it('joins strings', () => {
    expect(['team', 'ai'].join('')).toBe('teamai');
  });
});
