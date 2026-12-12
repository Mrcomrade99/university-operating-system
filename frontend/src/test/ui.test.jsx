import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorState, PageSkeleton } from '../components/common/ui';

/* ---- Mock the API layer so tests never touch the network ---- */
const apiMock = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() };
vi.mock('../services/api', () => ({
  api: apiMock,
  refreshSession: vi.fn(() => Promise.reject(new Error('no session'))),
  setAccessToken: vi.fn(),
  setSessionExpiredHandler: vi.fn(),
  errorMessage: (e, f = 'Something went wrong. Please try again.') => e?.response?.data?.error?.message ?? f,
  errorReasons: () => [],
  errorCode: () => undefined,
  download: vi.fn()
}));

/* ---- Controllable auth context ---- */
let authValue;
vi.mock('../context/AuthContext', () => ({
  useAuth: () => authValue,
  homeFor: (r) => ({ student: '/student', admin: '/admin', teacher: '/teacher' })[r] ?? '/login',
  AuthProvider: ({ children }) => children
}));

const { default: ProtectedRoute } = await import('../routes/ProtectedRoute');
const { default: AppLayout } = await import('../components/layout/AppLayout');
const { default: LoginPage } = await import('../pages/auth/LoginPage');

const user = (role) => ({ name: 'Test User', role, rollNumber: 'X-1' });

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.get.mockResolvedValue({ data: { data: { unread: 0 } } });
});

function renderAt(path, role) {
  authValue = { status: role ? 'authenticated' : 'anonymous', user: role ? user(role) : null, logout: vi.fn(), registrationClock: null, login: vi.fn() };
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<p>login page</p>} />
        {['student', 'admin', 'teacher'].map((r) => (
          <Route key={r} path={`/${r}`} element={<ProtectedRoute roles={[r]}><AppLayout /></ProtectedRoute>}>
            <Route index element={<p>{r} home</p>} />
          </Route>
        ))}
      </Routes>
    </MemoryRouter>
  );
}

describe('Role-specific navigation', () => {
  it('student sees student menu only', async () => {
    renderAt('/student', 'student');
    expect(await screen.findAllByRole('link', { name: /Course Registration/i })).not.toHaveLength(0);
    expect(screen.queryByRole('link', { name: /Audit Logs/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Enter Marks/i })).toBeNull();
  });
  it('admin sees admin menu', async () => {
    renderAt('/admin', 'admin');
    expect(await screen.findAllByRole('link', { name: /Audit Logs/i })).not.toHaveLength(0);
    expect(screen.getAllByRole('link', { name: /Security Center/i }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: /Course Planner/i })).toBeNull();
  });
  it('teacher sees teacher menu', async () => {
    renderAt('/teacher', 'teacher');
    expect(await screen.findAllByRole('link', { name: /Enter Marks/i })).not.toHaveLength(0);
    expect(screen.queryByRole('link', { name: /Fee Management/i })).toBeNull();
  });
});

describe('Protected pages', () => {
  it('redirects anonymous users to login', async () => {
    renderAt('/admin', null);
    expect(await screen.findByText('login page')).toBeInTheDocument();
  });
  it('redirects a student away from the admin portal', async () => {
    renderAt('/admin', 'student');
    expect(await screen.findByText('student home')).toBeInTheDocument();
    expect(screen.queryByText('admin home')).toBeNull();
  });
});

describe('Login form validation', () => {
  it('shows field errors and does not call the API when empty', async () => {
    authValue = { status: 'anonymous', user: null, login: vi.fn() };
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/Enter your roll number or email/i)).toBeInTheDocument();
    expect(screen.getByText(/Enter your password/i)).toBeInTheDocument();
    expect(authValue.login).not.toHaveBeenCalled();
  });
  it('shows a friendly error when credentials are rejected', async () => {
    authValue = { status: 'anonymous', user: null, login: vi.fn().mockRejectedValue({ response: { data: { error: { message: 'Invalid roll number/email or password' } } } }) };
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText(/roll number or email/i), 'FA24-BCS-001');
    await userEvent.type(screen.getByLabelText(/^password/i), 'bad');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/Invalid roll number\/email or password/)).toBeInTheDocument();
  });
});

describe('Loading and error states', () => {
  it('skeleton is announced as loading', () => {
    render(<PageSkeleton />);
    expect(screen.getByLabelText('Loading')).toHaveAttribute('aria-busy', 'true');
  });
  it('error state offers a retry', async () => {
    const retry = vi.fn();
    render(<ErrorState message="Cannot reach the server" onRetry={retry} />);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(retry).toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Cannot reach the server');
  });
});

describe('Responsive layout', () => {
  it('provides a mobile menu toggle and a desktop collapse control', async () => {
    renderAt('/student', 'student');
    expect(await screen.findByRole('button', { name: /open menu/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /collapse sidebar/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /open menu/i }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
  });
});
