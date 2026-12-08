import { Navigate, Route, Routes } from 'react-router-dom'
import { useApp } from './store'
import Landing from './Landing'
import Login from './Login'
import { CitizenShell, CitizenHome, CitizenReport, CitizenMine, CitizenMap, CitizenHelp } from './Citizen'
import { AdminShell, AdminDash, AlertsPage, MapPage, TeamPage, AnalyticsPage, SettingsPage, WhatsAppPage } from './Admin'
import { TechShell, TechDash, TechTasks, TechMap } from './Tech'
import ResetPassword from './ResetPassword'

function Private({ role, children }) {
  const { user } = useApp()
  if (!user) return <Navigate to="/login" replace />
  return user.role === role ? children : <Navigate to={user.role === 'admin' ? '/admin' : '/tech'} replace />
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/app" element={<CitizenShell />}>
        <Route index element={<CitizenHome />} />
        <Route path="report" element={<CitizenReport />} />
        <Route path="mine" element={<CitizenMine />} />
        <Route path="map" element={<CitizenMap />} />
        <Route path="help" element={<CitizenHelp />} />
      </Route>
      <Route path="/admin" element={<Private role="admin"><AdminShell /></Private>}>
        <Route index element={<AdminDash />} />
        <Route path="alerts" element={<AlertsPage />} />
        <Route path="map" element={<MapPage />} />
        <Route path="team" element={<TeamPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="whatsapp" element={<WhatsAppPage />} />
      </Route>
      <Route path="/tech" element={<Private role="technician"><TechShell /></Private>}>
        <Route index element={<TechDash />} />
        <Route path="tasks" element={<TechTasks />} />
        <Route path="map" element={<TechMap />} />
      </Route>
      <Route path="/reset" element={<ResetPassword />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
