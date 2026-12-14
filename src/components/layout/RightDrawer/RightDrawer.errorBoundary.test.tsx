/**
 * RightDrawer: content that fails to render shows a short message, and the
 * drawer (its close button, the next content) keeps working.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DrawerContent } from '@/stores/uiStore';
import { RightDrawer } from './RightDrawer';

vi.mock('@/components/content/MarkerDrawerContent/MarkerDrawerContent', () => ({
  MarkerDrawerContent: ({ marker }: { marker: { _id: string; name: string } }) => {
    if (marker._id === 'fails') throw new Error('content failed');
    return <p>{`marker ${marker.name}`}</p>;
  },
}));

function markerContent(id: string, name: string): DrawerContent {
  return {
    type: 'marker',
    marker: { _id: id, name, type: 'c', year: 1000, coo: [10, 50] },
  };
}

describe('RightDrawer error boundary', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    consoleError.mockRestore();
  });

  it('shows a message instead of content that fails to render', () => {
    const onClose = vi.fn();
    render(
      <RightDrawer isOpen={true} content={markerContent('fails', 'Broken')} onClose={onClose} />
    );

    expect(screen.getByText('This content could not be shown.')).toBeInTheDocument();
    expect(screen.getByTestId('right-drawer')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the next content again', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <RightDrawer isOpen={true} content={markerContent('fails', 'Broken')} onClose={onClose} />
    );
    expect(screen.getByText('This content could not be shown.')).toBeInTheDocument();

    rerender(
      <RightDrawer isOpen={true} content={markerContent('works', 'Athens')} onClose={onClose} />
    );
    expect(screen.getByText('marker Athens')).toBeInTheDocument();
    expect(screen.queryByText('This content could not be shown.')).not.toBeInTheDocument();
  });
});
