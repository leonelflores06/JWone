/** Preferencias que quedan en este dispositivo. En navegación privada puede no haber dónde guardar. */
export const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
export const guardar = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sin espacio o bloqueado */ } };
