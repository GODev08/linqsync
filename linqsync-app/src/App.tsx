import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { useAuthListener } from './hooks/useAuth';

// Layout
import { AppLayout } from './components/layout/AppLayout';
import { ProtectedRoute } from './components/auth/ProtectedRoute';

// Auth pages
import { LoginPage } from './pages/auth/LoginPage';
import { SignupPage } from './pages/auth/SignupPage';

// App pages
import { DashboardPage } from './pages/DashboardPage';
import { CardPage } from './pages/CardPage';
import { NewProjectPage } from './pages/NewProjectPage';
import { ProjectCollaborationRoomPage } from './pages/ProjectCollaborationRoomPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { MessagesPage } from './pages/MessagesPage';
import { EarningsPage } from './pages/EarningsPage';
import { BillingPage } from './pages/BillingPage';
import { PortfolioPage } from './pages/PortfolioPage';
import { InvitesPage } from './pages/InvitesPage';
import { BidsPage } from './pages/BidsPage';

// Public pages
import { LandingPage } from './pages/public/LandingPage';
import { PublicCardPage } from './pages/public/PublicCardPage';
import { ReferralLandingPage } from './pages/public/ReferralLandingPage';
import { PricingPage } from './pages/public/PricingPage';
import { PublicBriefPage } from './pages/public/PublicBriefPage';

function AppRoutes() {
  useAuthListener();

  return (
    <Routes>
      {/* Public pages */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/card/:token" element={<PublicCardPage />} />
      <Route path="/p/:token" element={<PublicBriefPage />} />
      <Route path="/brief/:token" element={<PublicBriefPage />} />
      <Route path="/join" element={<ReferralLandingPage />} />
      <Route path="/pricing" element={<PricingPage />} />

      {/* Auth */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />

      {/* Protected app routes */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/portfolio" element={<PortfolioPage />} />
          <Route path="/card" element={<CardPage />} />
          <Route path="/projects" element={<Navigate to="/dashboard" replace />} />
          <Route path="/projects/new" element={<NewProjectPage />} />
          <Route path="/projects/:id" element={<ProjectCollaborationRoomPage />} />
          <Route path="/projects/:id/*" element={<ProjectSubpageRedirect />} />
          <Route path="/discover" element={<DiscoverPage />} />
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/invites" element={<InvitesPage />} />
          <Route path="/bids" element={<BidsPage />} />
          <Route path="/earnings" element={<EarningsPage />} />
          <Route path="/billing" element={<BillingPage />} />
        </Route>
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/** Notifications link to /projects/:id/responses/…; that content lives in the project room. */
function ProjectSubpageRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`/projects/${id}`} replace />;
}

function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: {
            borderRadius: '10px',
            background: '#1d2939',
            color: '#fff',
            fontSize: '14px',
          },
          success: { iconTheme: { primary: '#12b76a', secondary: '#fff' } },
          error: { iconTheme: { primary: '#f04438', secondary: '#fff' } },
        }}
      />
    </BrowserRouter>
  );
}

export default App;
