import { Navigate, useLocation } from 'react-router-dom';
import { Spinner } from '../components/common/ui';
import { homeFor, useAuth } from '../context/AuthContext';

/** UX guard only — every API endpoint enforces the role on the server as well. */
export default function ProtectedRoute({ roles, children }) {
  const { status, user } = useAuth();
  const location = useLocation();
  if (status === 'loading')
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-8 w-8" />
      </div>
    );
  if (status !== 'authenticated') return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return children;
}
