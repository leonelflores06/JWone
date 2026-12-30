import { Link } from 'react-router';
import { BotonTema } from '../tema.tsx';
import { Icono, Titulo } from '../ui.tsx';

const CONTACTO = 'jwoneoficial@gmail.com';

/** Pública: Google la pide para permitir la entrada con su cuenta. Si cambia qué datos se guardan, hay que actualizarla. */
export function Privacidad() {
  return <>
    <div className="barra vidrio"><Link to="/" className="boton redondo" aria-label="Volver"><Icono n="izquierda" /></Link><span className="marca" style={{ flex: 1 }}>JWone</span><BotonTema /></div>
    <main className="pagina"><Titulo t="Privacidad" sub="Actualizada el 30 de diciembre de 2026" />
      <section className="tarjeta"><h2>Qué es JWone</h2><p>Una app para organizar asignaciones, informes, territorios y anuncios de una congregación. Es un proyecto independiente: no es una app oficial de JW.ORG.</p></section>
      <section className="tarjeta"><h2>Qué datos guardamos</h2><ul>
        <li><strong>Tu cuenta:</strong> nombre, apellido, correo y, si lo agregás, teléfono. La clave se guarda cifrada y nadie puede leerla.</li>
        <li><strong>Si entrás con Google:</strong> solo tu nombre, tu correo y el número que identifica tu cuenta. No vemos tu clave de Google ni tus correos, contactos o archivos.</li>
        <li><strong>Tu congregación:</strong> tu rol, tus grupos, tus asignaciones, los informes que entregás y lo que cargues en la app.</li>
        <li><strong>Seguridad:</strong> la fecha, la dirección IP y el dispositivo de cada ingreso, y quién hizo cada cambio.</li></ul></section>
      <section className="tarjeta"><h2>Para qué los usamos</h2><p>Solo para que la app funcione: dejarte entrar, mostrar el programa, mandarte avisos y cuidar las cuentas. No mostramos publicidad, y no vendemos ni usamos tus datos para otra cosa.</p></section>
      <section className="tarjeta"><h2>Quién los ve</h2><ul>
        <li>Los hermanos de tu congregación ven tu nombre, tus grupos y el programa.</li>
        <li>Quienes tienen permiso para gestionarla ven también tus datos de contacto y tus informes.</li>
        <li>El administrador general de la app puede ver los datos de todas las congregaciones.</li>
        <li>Usamos Railway para alojar la app en Estados Unidos, Brevo para enviar los correos y Google si elegís entrar con tu cuenta.</li></ul></section>
      <section className="tarjeta"><h2>Cuánto tiempo</h2><p>Los registros de ingreso se borran al año, y los correos enviados y los avisos a los 180 días. El historial de cambios se conserva, para poder revisar quién hizo qué. El resto queda mientras se use la app o hasta que pidas borrarlo.</p></section>
      <section className="tarjeta"><h2>Tus derechos</h2><p>Podés corregir tu nombre y tu teléfono en Ajustes. Para saber qué datos tenemos, corregirlos o pedir que los borremos, escribí a <a href={`mailto:${CONTACTO}`}>{CONTACTO}</a>.</p></section>
      <section className="tarjeta"><h2>En tu dispositivo</h2><p>Usamos una sola cookie, la que mantiene tu sesión abierta, y recordamos ahí tus preferencias, como el tema. No usamos cookies de seguimiento.</p></section>
    </main></>;
}
