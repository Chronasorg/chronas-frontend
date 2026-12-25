import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPlainFirstVisit, UI_STORAGE_KEY } from './uiStore';

describe('first visit before URL normalization', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
    localStorage.removeItem(UI_STORAGE_KEY);
  });

  it.each(['/', '/#/'])('accepts a fresh %s and skips returning visitors', (url) => {
    window.history.replaceState(null, '', url);
    localStorage.removeItem(UI_STORAGE_KEY);
    expect(isPlainFirstVisit()).toBe(true);
    localStorage.setItem(UI_STORAGE_KEY, '{}');
    expect(isPlainFirstVisit()).toBe(false);
  });

  it.each([
    '/?year=1805',
    '/?year=1789&position=1,2,3#/article',
    '/#/?year=1000',
    '/#/?color=culture',
    '/#/?type=area&value=Thrace',
    '/#/?story=BYZ',
    '/#/?pos=49,9,5',
    '/s/de/BYZ-1025-v2.html',
  ])('skips shared or preselected destination %s', (url) => {
    localStorage.removeItem(UI_STORAGE_KEY);
    window.history.replaceState(null, '', url);
    expect(isPlainFirstVisit()).toBe(false);
  });

  it('skips the hint when preferences cannot be read', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    expect(isPlainFirstVisit()).toBe(false);
  });
});
