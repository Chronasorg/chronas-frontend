import { Routes, Route, Navigate, useLocation } from 'react-router';
import { ROUTES } from './routes';
import { AppShell, HomePage as HomePageComponent } from '../components';
import { useAnalytics } from '../hooks/useAnalytics';

// Home page using the new UI components
function HomePage() {
  return (
    <AppShell>
      <HomePageComponent />
    </AppShell>
  );
}

/**
 * Sends every other route to the map. That includes the legacy app's
 * `/article`, `/discover` and `/configuration`, which old links still point to.
 * The query stays: it holds the year and the selection.
 */
function RedirectHome() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: ROUTES.HOME, search }} replace />;
}

export default function AppRoutes() {
  useAnalytics();

  return (
    <Routes>
      <Route path={ROUTES.HOME} element={<HomePage />} />
      <Route path="*" element={<RedirectHome />} />
    </Routes>
  );
}
