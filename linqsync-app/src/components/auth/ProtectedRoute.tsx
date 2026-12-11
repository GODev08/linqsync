import { Navigate, Outlet } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { PageSpinner } from '../ui/Spinner';

export function ProtectedRoute() {
  const { user, hasSession, loading, initialized } = useAuthStore();

  if (!initialized) return <PageSpinner />;
  if (!hasSession) return <Navigate to="/login" replace />;
  if (!user) {
    if (loading) return <PageSpinner />;
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
}
