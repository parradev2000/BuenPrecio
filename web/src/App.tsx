import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { GuestOnly, RequireAuth, RequireRole } from './components/guards';
import { AdminPage } from './pages/AdminPage';
import { AccountPage } from './pages/AccountPage';
import { BusinessDetailPage } from './pages/BusinessDetailPage';
import { CatalogPage } from './pages/CatalogPage';
import { ContactPage } from './pages/ContactPage';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { ProducerPage } from './pages/ProducerPage';
import { BusinessItemsPage } from './pages/BusinessItemsPage';
import { RegisterPage } from './pages/RegisterPage';
import { BusinessFinanceLayout } from './components/BusinessFinanceLayout';
import { CompliancePage } from './pages/CompliancePage';
import { CostSheetsPage } from './pages/CostSheetsPage';
import { CostSheetEditorPage } from './pages/CostSheetEditorPage';
import { PricingPage } from './pages/PricingPage';
import { TaxesPage } from './pages/TaxesPage';
import { DocumentsPage } from './pages/DocumentsPage';

export function Router() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="/catalogo" element={<CatalogPage />} />
        <Route path="/contacto" element={<ContactPage />} />
        <Route path="/productos/:id" element={<ProductDetailPage />} />
        <Route path="/catalogo/:id" element={<BusinessDetailPage />} />
        <Route
          path="/entrar"
          element={
            <GuestOnly>
              <LoginPage />
            </GuestOnly>
          }
        />
        <Route
          path="/registro"
          element={
            <GuestOnly>
              <RegisterPage />
            </GuestOnly>
          }
        />
        <Route
          path="/olvide-contrasena"
          element={
            <GuestOnly>
              <ForgotPasswordPage />
            </GuestOnly>
          }
        />
        {/* Sin GuestOnly: una sesión guardada no debe impedir usar el enlace. */}
        <Route path="/restablecer-contrasena" element={<ResetPasswordPage />} />
        <Route
          path="/mi-cuenta"
          element={
            <RequireAuth>
              <AccountPage />
            </RequireAuth>
          }
        />
        <Route
          path="/mis-negocios"
          element={
            <RequireRole role={['productor', 'administrador']}>
              <ProducerPage />
            </RequireRole>
          }
        />
        <Route
          path="/mis-negocios/:id"
          element={
            <RequireRole role={['productor', 'administrador']}>
              <BusinessItemsPage />
            </RequireRole>
          }
        />
        <Route
          path="/mis-negocios/:businessId"
          element={
            <RequireRole role={['productor', 'administrador']}>
              <BusinessFinanceLayout />
            </RequireRole>
          }
        >
          <Route index element={<Navigate to="cumplimiento" replace />} />
          <Route path="cumplimiento" element={<CompliancePage />} />
          <Route path="costos" element={<CostSheetsPage />} />
          <Route path="costos/nueva" element={<CostSheetEditorPage />} />
          <Route path="costos/:sheetId" element={<CostSheetEditorPage />} />
          <Route path="precios" element={<PricingPage />} />
          <Route path="tributos" element={<TaxesPage />} />
          <Route path="documentos" element={<DocumentsPage />} />
          <Route path="*" element={<Navigate to="cumplimiento" replace />} />
        </Route>
        <Route
          path="/dashboard"
          element={
            <RequireRole role="administrador">
              <DashboardPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin"
          element={
            <RequireRole role="administrador">
              <AdminPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}