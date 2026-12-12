import {
  BarChart3, Bell, BookOpen, Bot, CalendarClock, CalendarDays, ClipboardCheck, ClipboardList, CreditCard, FileBarChart, FileCheck2,
  FilePen, GraduationCap, LayoutDashboard, ListChecks, LockKeyhole, Settings, ShieldAlert, ShieldCheck, Sparkles, User, Users, Wallet, Award, PenSquare
} from 'lucide-react';

export const NAV = {
  student: [
    { to: '/student', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/student/profile', label: 'My Profile', icon: User },
    { to: '/student/fees', label: 'Fee & Challans', icon: CreditCard },
    { to: '/student/registration', label: 'Course Registration', icon: ClipboardList },
    { to: '/student/courses', label: 'My Courses', icon: BookOpen },
    { to: '/student/planner', label: 'Course Planner', icon: Sparkles },
    { to: '/student/date-sheet', label: 'Date Sheet', icon: CalendarDays },
    { to: '/student/exams', label: 'Online Exams', icon: FilePen },
    { to: '/student/results', label: 'My Results', icon: GraduationCap },
    { to: '/student/analytics', label: 'Academic Analytics', icon: BarChart3 },
    { to: '/student/notifications', label: 'Notifications', icon: Bell },
    { to: '/student/assistant', label: 'Academic Assistant', icon: Bot },
    { to: '/student/scholarships', label: 'Scholarships', icon: Award }
  ],
  admin: [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/admin/students', label: 'Students', icon: Users },
    { to: '/admin/teachers', label: 'Teachers', icon: User },
    { to: '/admin/courses', label: 'Courses', icon: BookOpen },
    { to: '/admin/registrations', label: 'Registrations', icon: ClipboardList },
    { to: '/admin/fees', label: 'Fee Management', icon: Wallet },
    { to: '/admin/verify', label: 'Challan Verification', icon: ShieldCheck },
    { to: '/admin/windows', label: 'Registration Windows', icon: CalendarClock },
    { to: '/admin/exams', label: 'Exam Management', icon: FilePen },
    { to: '/admin/date-sheet', label: 'Date Sheet', icon: CalendarDays },
    { to: '/admin/results', label: 'Results', icon: GraduationCap },
    { to: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
    { to: '/admin/scholarships', label: 'Scholarships', icon: Award },
    { to: '/admin/notifications', label: 'Notifications', icon: Bell },
    { to: '/admin/audit', label: 'Audit Logs', icon: FileCheck2 },
    { to: '/admin/security', label: 'Security Center', icon: ShieldAlert },
    { to: '/admin/settings', label: 'Settings', icon: Settings }
  ],
  teacher: [
    { to: '/teacher', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/teacher/courses', label: 'My Courses', icon: BookOpen },
    { to: '/teacher/students', label: 'Students', icon: Users },
    { to: '/teacher/create-exam', label: 'Create Examination', icon: PenSquare },
    { to: '/teacher/exams', label: 'Manage Exams', icon: ListChecks },
    { to: '/teacher/marks', label: 'Enter Marks', icon: ClipboardCheck },
    { to: '/teacher/performance', label: 'Performance Reports', icon: FileBarChart },
    { to: '/teacher/notifications', label: 'Notifications', icon: Bell }
  ]
};

export const ROLE_LABEL = { student: 'Student', admin: 'Administrator', teacher: 'Teacher' };
export { LockKeyhole };
