import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { Festejo } from './festejo.tsx';
import { Fondo } from './fondo.tsx';
import '@fontsource-variable/onest';
import './estilo.css';
import './tema.tsx';
import { ProveedorSesion } from './sesion.tsx';

createRoot(document.getElementById('raiz')!).render(<><Fondo /><Festejo /><BrowserRouter><ProveedorSesion><App /></ProveedorSesion></BrowserRouter></>);
