import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { useNavigationStore } from '../../../stores/navigationStore';
import { MapColorKey } from './MapColorKey';

describe('map colour key', () => {
  afterEach(() => {
    act(() => { useNavigationStore.getState().closeDrawer(); });
  });

  it.each([
    ['ruler', 'Ruler'],
    ['culture', 'Culture'],
    ['religion', 'Religion'],
    ['religionGeneral', 'Faith'],
    ['population', 'Population'],
  ] as const)('names the fill dimension for %s', (dimension, label) => {
    render(<MapColorKey dimension={dimension} />);
    expect(screen.getByRole('button')).toHaveAccessibleName(`Color ${label}`);
  });

  it('opens the existing panel and returns focus with the new colour', () => {
    const { rerender } = render(<MapColorKey dimension="ruler" />);
    fireEvent.click(screen.getByRole('button'));
    expect(useNavigationStore.getState()).toMatchObject({ drawerOpen: true, drawerContent: 'layers' });
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<MapColorKey dimension="culture" />);
    act(() => { useNavigationStore.getState().closeDrawer(); });
    expect(screen.getByRole('button', { name: 'Color Culture' })).toHaveFocus();
  });

  it('does not steal focus after the user switches drawers', () => {
    render(<MapColorKey dimension="ruler" />);
    fireEvent.click(screen.getByRole('button'));
    act(() => { useNavigationStore.getState().openDrawer('search'); });
    act(() => { useNavigationStore.getState().closeDrawer(); });
    expect(screen.getByRole('button')).not.toHaveFocus();
  });
});
