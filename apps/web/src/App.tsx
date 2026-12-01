import { QueryClient } from "@tanstack/react-query";
import { Route, Routes } from "react-router";
import { useAuth } from "./auth";
import { Layout } from "./components/Layout";
import { Loading } from "./components/ui";
import { ApiError } from "./lib/api";
import { AssetsPage } from "./pages/Assets";
import { LoginScreen, SetupScreen } from "./pages/AuthScreens";
import { FindingsPage } from "./pages/Findings";
import { OverviewPage } from "./pages/Overview";
import { ReportsPage } from "./pages/Reports";
import { ScanDetailPage } from "./pages/ScanDetail";
import { ScansPage } from "./pages/Scans";
import { ScopesPage } from "./pages/Scopes";
import { SettingsPage } from "./pages/Settings";

export const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: (n, err) => !(err instanceof ApiError && err.status < 500) && n < 2,
        refetchOnWindowFocus: false,
      },
    },
  });

/** Auth gate + routes; the router itself is provided by the caller (BrowserRouter / MemoryRouter). */
export function App() {
  const { status, loading } = useAuth();
  if (loading || !status) return <Loading label="Starting" />;
  if (status.setupRequired) return <SetupScreen />;
  if (!status.authenticated) return <LoginScreen />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<OverviewPage />} />
        <Route path="assets" element={<AssetsPage />} />
        <Route path="findings" element={<FindingsPage />} />
        <Route path="scans" element={<ScansPage />} />
        <Route path="scans/:id" element={<ScanDetailPage />} />
        <Route path="scopes" element={<ScopesPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<div className="px-6 py-10 text-[13px] text-fg-3">Page not found.</div>} />
      </Route>
    </Routes>
  );
}
