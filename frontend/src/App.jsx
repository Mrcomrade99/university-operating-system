import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Spinner } from './components/common/ui';
import AppLayout from './components/layout/AppLayout';
import { homeFor, useAuth } from './context/AuthContext';
import ProtectedRoute from './routes/ProtectedRoute';

const L = (f, name = 'default') => lazy(() => f().then((m) => ({ default: m[name] })));

const LoginPage = L(() => import('./pages/auth/LoginPage'));
const VerifyChallanPage = L(() => import('./pages/public/VerifyChallanPage'));
const NotificationsPage = L(() => import('./pages/public/NotificationsPage'));
// Student
const StudentDashboard = L(() => import('./pages/student/DashboardPage'));
const ProfilePage = L(() => import('./pages/student/ProfilePage'));
const FeesPage = L(() => import('./pages/student/FeesPage'));
const RegistrationPage = L(() => import('./pages/student/RegistrationPage'));
const MyCoursesPage = L(() => import('./pages/student/MyCoursesPage'));
const PlannerPage = L(() => import('./pages/student/PlannerPage'));
const DateSheetPage = L(() => import('./pages/student/DateSheetPage'));
const OnlineExamsPage = L(() => import('./pages/student/OnlineExamsPage'));
const ExamTakePage = L(() => import('./pages/student/ExamTakePage'));
const ResultsPage = L(() => import('./pages/student/ResultsPage'));
const AnalyticsPage = L(() => import('./pages/student/AnalyticsPage'));
const AssistantPage = L(() => import('./pages/student/AssistantPage'));
const ScholarshipsPage = L(() => import('./pages/student/ScholarshipsPage'));
// Admin
const AdminOverview = L(() => import('./pages/admin/OverviewPage'));
const StudentsPage = L(() => import('./pages/admin/StudentsPage'));
const TeachersPage = L(() => import('./pages/admin/StudentsPage'), 'TeachersPage');
const CoursesPage = L(() => import('./pages/admin/CoursesPage'));
const RegistrationsPage = L(() => import('./pages/admin/RegistrationsPage'));
const AdminFeesPage = L(() => import('./pages/admin/FeesPage'));
const AdminVerifyPage = L(() => import('./pages/admin/FeesPage'), 'AdminVerifyPage');
const WindowsPage = L(() => import('./pages/admin/WindowsPage'));
const ExamManagementPage = L(() => import('./pages/admin/ExamManagementPage'));
const AdminDateSheetPage = L(() => import('./pages/admin/DateSheetPage'));
const AdminResultsPage = L(() => import('./pages/admin/ResultsPage'));
const AdminAnalyticsPage = L(() => import('./pages/admin/AnalyticsPage'));
const ScholarshipsAdminPage = L(() => import('./pages/admin/ScholarshipsAdminPage'));
const AuditLogPage = L(() => import('./pages/admin/AuditSecurityPages'), 'AuditLogPage');
const SecurityCenterPage = L(() => import('./pages/admin/AuditSecurityPages'), 'SecurityCenterPage');
const SettingsPage = L(() => import('./pages/admin/SettingsPage'));
// Teacher
const TeacherDashboard = L(() => import('./pages/teacher/TeacherPages'), 'TeacherDashboard');
const TeacherCoursesPage = L(() => import('./pages/teacher/TeacherPages'), 'TeacherCoursesPage');
const TeacherStudentsPage = L(() => import('./pages/teacher/TeacherPages'), 'TeacherStudentsPage');
const EnterMarksPage = L(() => import('./pages/teacher/TeacherPages'), 'EnterMarksPage');
const PerformancePage = L(() => import('./pages/teacher/TeacherPages'), 'PerformancePage');

const Loading = () => (
  <div className="flex min-h-[50vh] items-center justify-center">
    <Spinner className="h-7 w-7" />
  </div>
);

function Home() {
  const { status, user } = useAuth();
  if (status === 'loading') return <Loading />;
  return <Navigate to={status === 'authenticated' ? homeFor(user.role) : '/login'} replace />;
}

const guarded = (role) => (
  <ProtectedRoute roles={[role]}>
    <AppLayout />
  </ProtectedRoute>
);

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/verify-challan" element={<VerifyChallanPage />} />

        <Route path="/student" element={guarded('student')}>
          <Route index element={<StudentDashboard />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="fees" element={<FeesPage />} />
          <Route path="registration" element={<RegistrationPage />} />
          <Route path="courses" element={<MyCoursesPage />} />
          <Route path="planner" element={<PlannerPage />} />
          <Route path="date-sheet" element={<DateSheetPage />} />
          <Route path="exams" element={<OnlineExamsPage />} />
          <Route path="exams/:id" element={<ExamTakePage />} />
          <Route path="results" element={<ResultsPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="assistant" element={<AssistantPage />} />
          <Route path="scholarships" element={<ScholarshipsPage />} />
        </Route>

        <Route path="/admin" element={guarded('admin')}>
          <Route index element={<AdminOverview />} />
          <Route path="students" element={<StudentsPage />} />
          <Route path="teachers" element={<TeachersPage />} />
          <Route path="courses" element={<CoursesPage />} />
          <Route path="registrations" element={<RegistrationsPage />} />
          <Route path="fees" element={<AdminFeesPage />} />
          <Route path="verify" element={<AdminVerifyPage />} />
          <Route path="windows" element={<WindowsPage />} />
          <Route path="exams" element={<ExamManagementPage />} />
          <Route path="date-sheet" element={<AdminDateSheetPage />} />
          <Route path="results" element={<AdminResultsPage />} />
          <Route path="analytics" element={<AdminAnalyticsPage />} />
          <Route path="scholarships" element={<ScholarshipsAdminPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="audit" element={<AuditLogPage />} />
          <Route path="security" element={<SecurityCenterPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>

        <Route path="/teacher" element={guarded('teacher')}>
          <Route index element={<TeacherDashboard />} />
          <Route path="courses" element={<TeacherCoursesPage />} />
          <Route path="students" element={<TeacherStudentsPage />} />
          <Route path="create-exam" element={<ExamManagementPage initialTab="create" />} />
          <Route path="exams" element={<ExamManagementPage initialTab="online" />} />
          <Route path="marks" element={<EnterMarksPage />} />
          <Route path="performance" element={<PerformancePage />} />
          <Route path="notifications" element={<NotificationsPage />} />
        </Route>

        <Route path="*" element={<Home />} />
      </Routes>
    </Suspense>
  );
}
