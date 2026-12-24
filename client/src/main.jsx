import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { CartProvider } from './context/CartContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import OperationsApp from './operaciones/OperationsApp.jsx';
import DespachoApp from './despacho/DespachoApp.jsx';
import AppLock from './auth/AppLock.jsx';
import { NotificationProvider } from './notifications/NotificationContext.jsx';
import './styles.css';
import './login/login-premium.css';

const esDespacho =
  window.location.pathname === '/despacho' ||
  window.location.pathname.startsWith('/despacho/');

const esOperaciones =
  window.location.pathname === '/operaciones' ||
  window.location.pathname.startsWith('/operaciones/');

if (esDespacho) {
  document.title = 'Aruca Despacho | Entregas';
  const theme = document.querySelector('meta[name="theme-color"]');
  if (theme) theme.setAttribute('content', '#1e40af');
}

if (esOperaciones) {
  document.title = 'Aruca Almacén | Operaciones';
  const manifest = document.querySelector('link[rel="manifest"]');
  if (manifest) manifest.setAttribute('href', '/manifest-operaciones.webmanifest');
  const theme = document.querySelector('meta[name="theme-color"]');
  if (theme) theme.setAttribute('content', '#0f766e');
  const appleTitle = document.querySelector(
    'meta[name="apple-mobile-web-app-title"]'
  );
  if (appleTitle) appleTitle.setAttribute('content', 'Aruca Almacén');
}

// Pantallas de acceso: barra del sistema en azul marino corporativo (#031B40),
// como pide el diseño del login. No se cambia el manifest de la PWA.
const esLogin =
  window.location.pathname === '/login' ||
  window.location.pathname === '/operaciones/login' ||
  window.location.pathname === '/despacho/login';
if (esLogin) {
  const theme = document.querySelector('meta[name="theme-color"]');
  if (theme) theme.setAttribute('content', '#031B40');
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      {esDespacho ? (
        <AppLock>
          <NotificationProvider>
            <DespachoApp />
          </NotificationProvider>
        </AppLock>
      ) : esOperaciones ? (
        <AppLock>
          <NotificationProvider>
            <OperationsApp />
          </NotificationProvider>
        </AppLock>
      ) : (
        <ToastProvider>
          <AuthProvider>
            <CartProvider>
              <AppLock>
                <NotificationProvider>
                  <App />
                </NotificationProvider>
              </AppLock>
            </CartProvider>
          </AuthProvider>
        </ToastProvider>
      )}
    </BrowserRouter>
  </React.StrictMode>
);
