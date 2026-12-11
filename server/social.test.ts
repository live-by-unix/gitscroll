import { describe, it, expect } from 'vitest';
import { sanitizeUsername } from './social.js';

describe('sanitizeUsername', () => {
  it('accepts valid usernames', () => {
    expect(sanitizeUsername('dev-user_1')).toBe('dev-user_1');
    expect(sanitizeUsername('  Alice  ')).toBe('alice');
  });
  it('rejects invalid usernames', () => {
    expect(sanitizeUsername('a')).toBeNull();
    expect(sanitizeUsername('has space')).toBeNull();
    expect(sanitizeUsername('bad!chars')).toBeNull();
    expect(sanitizeUsername('')).toBeNull();
    expect(sanitizeUsername('x'.repeat(40))).toBeNull();
  });
});
