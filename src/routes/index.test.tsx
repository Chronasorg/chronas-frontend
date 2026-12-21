import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import AppRoutes from './index';

// The real shell and map are not part of this test: only the route table is.
vi.mock('../components', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  HomePage: () => <div data-testid="home-page" />,
}));

function CurrentLocation() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

function renderAt(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <AppRoutes />
      <CurrentLocation />
    </MemoryRouter>
  );
}

describe('AppRoutes', () => {
  it('shows the map on the home route', () => {
    renderAt('/?year=1000');

    expect(screen.getByTestId('home-page')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/?year=1000');
  });

  it.each(['/article', '/discover', '/configuration', '/no-such-route', '/%ZZ', '/%E0%A4'])(
    'redirects %s to the map and keeps the query',
    (path) => {
      renderAt(`${path}?year=1789&type=area&value=France`);

      expect(screen.getByTestId('home-page')).toBeInTheDocument();
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/?year=1789&type=area&value=France'
      );
    }
  );

  it('redirects a legacy route without a query to the plain home route', () => {
    renderAt('/article');

    expect(screen.getByTestId('home-page')).toBeInTheDocument();
    expect(screen.getByTestId('location').textContent).toBe('/');
  });
});
