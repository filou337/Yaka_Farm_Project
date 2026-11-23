import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './authContext'
import { Layout } from './components/Layout'
import { ActivatePage } from './pages/ActivatePage'
import { DashboardPage } from './pages/DashboardPage'
import { ImportPage } from './pages/ImportPage'
import { LoginPage } from './pages/LoginPage'
import { MembersPage } from './pages/MembersPage'
import { OperationDetailPage } from './pages/OperationDetailPage'
import { OperationFormPage } from './pages/OperationFormPage'
import { OperationsPage } from './pages/OperationsPage'
import { SettingsPage } from './pages/SettingsPage'
import { StocksPage } from './pages/StocksPage'
import { WelcomePage } from './pages/WelcomePage'

export default function App() {
  const { me, loading } = useAuth()
  if (loading) return <div className="splash" aria-busy="true">Chargement…</div>

  if (!me) {
    return (
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route path="/connexion" element={<LoginPage />} />
        <Route path="/activation" element={<ActivatePage />} />
        <Route path="*" element={<Navigate to="/connexion" replace />} />
      </Routes>
    )
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/membres" element={<MembersPage />} />
        <Route path="/operations" element={<OperationsPage />} />
        <Route path="/operations/nouvelle" element={<OperationFormPage />} />
        <Route path="/operations/:id" element={<OperationDetailPage />} />
        <Route path="/operations/locale/:id" element={<OperationFormPage key="local" local />} />
        <Route path="/operations/:id/modifier" element={<OperationFormPage key="edit" />} />
        <Route path="/parametres" element={<SettingsPage />} />
        <Route path="/stocks" element={<StocksPage />} />
        <Route path="/import" element={<ImportPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
