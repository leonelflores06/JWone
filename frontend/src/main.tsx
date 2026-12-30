import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import '@fontsource-variable/onest';
import './estilo.css';
import './tema.tsx';
import { ProveedorSesion } from './sesion.tsx';

createRoot(document.getElementById('raiz')!).render(<BrowserRouter><ProveedorSesion><App /></ProveedorSesion></BrowserRouter>);
