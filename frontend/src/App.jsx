import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { RequireAuth } from './components/RequireAuth'
import { AuthProvider } from './context/AuthProvider'
import { DashboardLayout } from './layouts/DashboardLayout'
import { AlertsPage } from './pages/AlertsPage'
import { AssetDetailPage } from './pages/AssetDetailPage'
import { EditAssetPage } from './pages/EditAssetPage'
import { GlossaryPage } from './pages/GlossaryPage'
import { HomePage } from './pages/HomePage'
import { LoginPage } from './pages/LoginPage'
import { NewAssetPage } from './pages/NewAssetPage'
import { RpiEditionsPage } from './pages/RpiEditionsPage'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          <Route element={<RequireAuth />}>
            <Route element={<DashboardLayout />}>
              <Route index element={<HomePage />} />
              <Route path="glossario" element={<GlossaryPage />} />
              <Route path="alertas" element={<AlertsPage />} />
              <Route path="ativos/:id" element={<AssetDetailPage />} />

              <Route element={<RequireAuth roles={['NIT']} />}>
                <Route path="ativos/novo" element={<NewAssetPage />} />
                <Route path="ativos/:id/editar" element={<EditAssetPage />} />
                <Route path="edicoes-rpi" element={<RpiEditionsPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
