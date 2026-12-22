import { describe, expect, it } from 'vitest';
import { formatVersion } from './version';

describe('formatVersion', () => {
  it('removes a leading v', () => expect(formatVersion('v1.0.12')).toBe('Version 1.0.12'));
  it('handles an empty version', () => expect(formatVersion(' ')).toBe('Version unknown'));
});
