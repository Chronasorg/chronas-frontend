import { describe, expect, it } from 'vitest';
import { MOBILE_SHEET_SHARE, mobileFlyOffset } from './mobileFlyOffset';

describe('mobileFlyOffset', () => {
  it('moves the target up by half the sheet: into the middle of the map strip above it', () => {
    expect(MOBILE_SHEET_SHARE).toBe(0.62);
    // 800 px: the sheet covers 496 px; the strip above it (304 px) has its middle at 152 px,
    // 248 px above the centre of the map (400 px)
    expect(mobileFlyOffset(800)).toEqual([0, -248]);
  });
});
