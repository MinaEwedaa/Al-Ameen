import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from '../../layouts/DashboardLayout/DashboardLayout';
import { LoginPage } from '../../features/auth/pages/LoginPage';
import { DashboardPage } from '../../features/dashboard/pages/DashboardPage';
import { RoomsPage } from '../../features/rooms/pages/RoomsPage';
import { HousekeepingPage } from '../../features/housekeeping/pages/HousekeepingPage';
import { MaintenancePage } from '../../features/maintenance/pages/MaintenancePage';
import { PaymentsPage } from '../../features/payments/pages/PaymentsPage';
import { ShiftHandoverPage } from '../../features/shift-handover/pages/ShiftHandoverPage';
import { ShiftReportPage } from '../../features/shift-report/pages/ShiftReportPage';
import { GuestSurveysPage } from '../../features/guest-surveys';
import { ChatbotPage } from '../../features/chatbot';
import { ProfilePage } from '../../features/profile/pages/ProfilePage';
import { SettingsPage } from '../../features/settings/pages/SettingsPage';
import { ROUTES } from '../../core/constants/routes';
import { ROLES } from '../../core/constants/roles';
import { ProtectedRoute } from './ProtectedRoute';
import { RoleRoute } from './RoleRoute';
import { ManagerLayout } from '../../layouts/ManagerLayout';
import { SubManagerLayout } from '../../layouts/SubManagerLayout';
import { ManagerDashboardPage } from '../../features/manager-dashboard';
import { ManagerRoomsPage } from '../../features/manager-rooms';
import { ManagerEmployeesPage } from '../../features/manager-employees';
import { ManagerShiftsPage } from '../../features/manager-shifts';
import { ManagerPasswordRequestsPage } from '../../features/manager-password-requests';
import { ManagerRoomTypesPage } from '../../features/manager-room-types';
import { ManagerProfilePage } from '../../features/manager-profile';
import { ManagerSettingsPage } from '../../features/manager-settings';
import { ManagerHousekeepingPage } from '../../features/manager-housekeeping';
import { ManagerMaintenancePage } from '../../features/manager-maintenance';
import { ManagerFinancePage } from '../../features/manager-finance';
import { ManagerReportsPage } from '../../features/manager-reports';
import { ManagerRefundsPage } from '../../features/manager-refunds';
import { ManagerAiAssistantPage } from '../../features/manager-ai-assistant';
import { ManagerAiRecommendationsPage } from '../../features/manager-ai-recommendations';
import { SubManagerDashboardPage } from '../../features/submanager-dashboard';
import { SubManagerFinancePage } from '../../features/submanager-finance';
import { SubManagerReportsPage } from '../../features/submanager-reports';
import { SubManagerProfilePage } from '../../features/submanager-profile';
import { SubManagerSettingsPage } from '../../features/submanager-settings';

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path={ROUTES.login} element={<LoginPage />} />
        <Route path="/" element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
          <Route index element={<Navigate to={ROUTES.dashboard} replace />} />
          <Route path={ROUTES.dashboard} element={<DashboardPage />} />
          <Route path={ROUTES.rooms} element={<RoomsPage />} />
          <Route path={ROUTES.housekeeping} element={<HousekeepingPage />} />
          <Route path={ROUTES.maintenance} element={<MaintenancePage />} />
          <Route path={ROUTES.payments} element={<PaymentsPage />} />
          <Route path={ROUTES.shiftHandover} element={<ShiftHandoverPage />} />
          <Route path={ROUTES.shiftReport} element={<ShiftReportPage />} />
          <Route path={ROUTES.guestSurveys} element={<GuestSurveysPage />} />
          <Route path={ROUTES.chatbot} element={<ChatbotPage />} />
          <Route path={ROUTES.profile} element={<ProfilePage />} />
          <Route path={ROUTES.settings} element={<SettingsPage />} />
        </Route>
        <Route element={<RoleRoute><ManagerLayout /></RoleRoute>}>
          <Route path="/manager" element={<Navigate to={ROUTES.managerDashboard} replace />} />
          <Route path={ROUTES.managerDashboard} element={<ManagerDashboardPage />} />
          <Route path={ROUTES.managerRooms} element={<ManagerRoomsPage />} />
          <Route path={ROUTES.managerEmployees} element={<ManagerEmployeesPage />} />
          <Route path={ROUTES.managerHousekeeping} element={<ManagerHousekeepingPage />} />
          <Route path={ROUTES.managerMaintenance} element={<ManagerMaintenancePage />} />
          <Route path={ROUTES.managerFinance} element={<ManagerFinancePage />} />
          <Route path={ROUTES.managerReports} element={<ManagerReportsPage />} />
          <Route path={ROUTES.managerRefunds} element={<ManagerRefundsPage />} />
          <Route path={ROUTES.managerPasswordRequests} element={<ManagerPasswordRequestsPage />} />
          <Route path={ROUTES.managerShifts} element={<ManagerShiftsPage />} />
          <Route path={ROUTES.managerAiAssistant} element={<ManagerAiAssistantPage />} />
          <Route path={ROUTES.managerAiRecommendations} element={<ManagerAiRecommendationsPage />} />
          <Route path={ROUTES.managerRoomTypes} element={<ManagerRoomTypesPage />} />
          <Route path={ROUTES.managerProfile} element={<ManagerProfilePage />} />
          <Route path={ROUTES.managerSettings} element={<ManagerSettingsPage />} />
        </Route>
        <Route element={<RoleRoute allowedRoles={[ROLES.subManager]}><SubManagerLayout /></RoleRoute>}>
          <Route path={ROUTES.subManager} element={<Navigate to={ROUTES.subManagerDashboard} replace />} />
          <Route path={ROUTES.subManagerDashboard} element={<SubManagerDashboardPage />} />
          <Route path={ROUTES.subManagerFinance} element={<SubManagerFinancePage />} />
          <Route path={ROUTES.subManagerReports} element={<SubManagerReportsPage />} />
          <Route path={ROUTES.subManagerProfile} element={<SubManagerProfilePage />} />
          <Route path={ROUTES.subManagerSettings} element={<SubManagerSettingsPage />} />
        </Route>
          {import.meta.env.DEV && (
            <Route path="/__dev/shift-handover" element={<DashboardLayout />}>
              <Route index element={<ShiftHandoverPage />} />
            </Route>
          )}
        <Route path="*" element={<Navigate to={ROUTES.dashboard} replace />} />
      </Routes>
    </BrowserRouter>
  );
}
