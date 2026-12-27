import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { QueryProvider } from './providers/QueryProvider';
import ProtectedRoute from './components/ProtectedRoute';
import Landing from './pages/Landing';
import Terminal from './pages/Terminal';
import Auth from './pages/Auth';
import VerifyEmail from './pages/VerifyEmail';
import ResetPassword from './pages/ResetPassword';

import ResearchWorkspace from './features/research/ResearchWorkspace';
import UserSettingsPanel from './components/UserSettingsPanel';
import WorkbenchPage from './features/workbench/WorkbenchPage';
import NewExperimentPage from './features/workbench/NewExperimentPage';
import ComparePage from './features/workbench/ComparePage';
import ExperimentResult from './features/workbench/ExperimentResult';
import { workbenchEnabled } from './lib/flags';

export default function App() {
  return (
    <QueryProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/reset-password" element={<ResetPassword />} />

            <Route
              path="/app"
              element={
                <ProtectedRoute>
                  <Terminal />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="research" replace />} />
              <Route path="research" element={<ResearchWorkspace />} />
              <Route path="research/symbols" element={<ResearchWorkspace />} />
              <Route path="research/companies" element={<ResearchWorkspace />} />
              <Route path="research/companies/:symbol" element={<ResearchWorkspace />} />
              <Route path="research/:runId" element={<ResearchWorkspace />} />
              {workbenchEnabled() && (
                <>
                  <Route path="workbench" element={<WorkbenchPage />} />
                  <Route path="workbench/new" element={<NewExperimentPage />} />
                  <Route path="workbench/compare" element={<ComparePage />} />
                  <Route path="workbench/:experimentId" element={<ExperimentResult />} />
                </>
              )}
              <Route path="settings" element={<UserSettingsPanel />} />
              {/* The tabs Settings used to have. */}
              <Route path="settings/*" element={<Navigate to="/app/settings" replace />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryProvider>
  );
}
