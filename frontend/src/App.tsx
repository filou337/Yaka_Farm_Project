import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './authContext'
import { Layout } from './components/Layout'
import { ForgotPage, PasswordPage, SignupPage } from './pages/AccountPages'
import { AboutPage } from './pages/AboutPage'
import { ActivatePage } from './pages/ActivatePage'
import { CampaignsPage } from './pages/CampaignsPage'
import { DashboardPage } from './pages/DashboardPage'
import { FinancesPage, LedgerPage, MemberAccountPage } from './pages/FinancesPage'
import { ImportPage } from './pages/ImportPage'
import { AccountDeletionPage, LegalNoticePage, PrivacyPage } from './pages/LegalPages'
import { LoginPage } from './pages/LoginPage'
import { MembersPage } from './pages/MembersPage'
import { PermissionsPage } from './pages/PermissionsPage'
import { OperationDetailPage } from './pages/OperationDetailPage'
import { OperationFormPage } from './pages/OperationFormPage'
import { OperationsPage } from './pages/OperationsPage'
import { SettingsPage } from './pages/SettingsPage'
import { StocksPage } from './pages/StocksPage'
import { WelcomePage } from './pages/WelcomePage'

/** Chaque nouvelle page s'ouvre en haut (le routeur garde sinon la position de défilement de la précédente). */
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <AppRoutes />
    </>
  )
}

function AppRoutes() {
  const { me, loading } = useAuth()
  if (loading) return <div className="splash" aria-busy="true">Chargement…</div>

  // Pages publiques, connecté ou non : légales (exigées par Google Play) et présentation de l'association.
  const legal = [
    <Route key="c" path="/confidentialite" element={<PrivacyPage />} />,
    <Route key="m" path="/mentions-legales" element={<LegalNoticePage />} />,
    <Route key="s" path="/suppression-compte" element={<AccountDeletionPage />} />,
    <Route key="a" path="/a-propos" element={<AboutPage />} />,
  ]

  if (!me) {
    return (
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route path="/connexion" element={<LoginPage />} />
        <Route path="/activation" element={<ActivatePage />} />
        <Route path="/inscription" element={<SignupPage />} />
        <Route path="/mot-de-passe-oublie" element={<ForgotPage />} />
        {legal}
        <Route path="*" element={<Navigate to="/connexion" replace />} />
      </Routes>
    )
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/membres" element={<MembersPage />} />
        <Route path="/membres/:id/droits" element={<PermissionsPage />} />
        <Route path="/operations" element={<OperationsPage />} />
        <Route path="/operations/nouvelle" element={<OperationFormPage />} />
        <Route path="/operations/:id" element={<OperationDetailPage />} />
        <Route path="/operations/locale/:id" element={<OperationFormPage key="local" local />} />
        <Route path="/operations/:id/modifier" element={<OperationFormPage key="edit" />} />
        <Route path="/parametres" element={<SettingsPage />} />
        <Route path="/mot-de-passe" element={<PasswordPage />} />
        <Route path="/stocks" element={<StocksPage />} />
        <Route path="/campagnes" element={<CampaignsPage />} />
        <Route path="/finances" element={<FinancesPage />} />
        <Route path="/finances/caisses/:id" element={<LedgerPage />} />
        <Route path="/finances/membres/:id" element={<MemberAccountPage />} />
        <Route path="/import" element={<ImportPage />} />
      </Route>
      {legal}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
