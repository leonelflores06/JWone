import { useState } from 'react';
import { Link } from 'react-router';
import { diaCorto, pedir, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Campo, Estado, Opciones, Resultado, Titulo } from '../ui.tsx';

export function Importar() {
  const { ruta, puede } = useSesion();
  const [tipo, setTipo] = useState<'asignaciones' | 'personas'>('asignaciones');
  const [id, setId] = useState<number | null>(null);
  const a = useAccion();
  return <><Titulo t="Cargar desde Excel" />
    {id ? <Previa id={id} volver={() => setId(null)} /> : <section className="tarjeta">
      {puede('miembros.gestionar') && <Opciones nombre="Qué cargar" valor={tipo} cambiar={setTipo} opciones={[['asignaciones', 'Asignaciones'], ['personas', 'Hermanos por grupo']]} />}
      {tipo === 'asignaciones' ? <><p>Podés subir la planilla que ya usan: una columna <strong>Fecha</strong> y una por puesto (Presidente, Sonido, Microfonistas…). Si hay varios hermanos en una celda, van uno por renglón.</p><p><a href={`/api${ruta}/plantilla-asignaciones`}>Bajar una plantilla con las próximas fechas</a></p></> : <p>Una columna por grupo (<strong>Grupo 1</strong>, <strong>Grupo 2</strong>…) con los nombres debajo, o dos columnas: <strong>Nombre</strong> y <strong>Grupo</strong>.</p>}
      <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); a.hacer(async () => setId((await pedir('POST', `${ruta}/importaciones/${tipo}`, f)).id)); }}>
        <Campo t="Archivo de Excel (.xlsx)" ayuda="Primero vas a ver cómo se interpretó. No se guarda nada hasta que confirmes."><input type="file" name="archivo" required accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" /></Campo>
        <Resultado a={a} /><Boton type="submit" tipo="fuerte" disabled={a.ocupado}>{a.ocupado ? 'Leyendo…' : 'Ver cómo queda'}</Boton></form></section>}</>;
}

function Previa({ id, volver }: { id: number; volver: () => void }) {
  const { ruta } = useSesion();
  const d = useDatos(`${ruta}/importaciones/${id}`), personas = useDatos<any[]>(`${ruta}/personas`);
  const [hecho, setHecho] = useState(false);
  const a = useAccion();
  const filas: any[] = d.datos?.filas ?? [];
  const de = (e: string) => filas.filter((f) => f.estado === e);
  const errores = de('error'), buenas = filas.length - errores.length;
  const dudas = Object.values(Object.groupBy(filas.filter((f) => f.estado === 'revisar' || f.estado === 'persona_nueva'), (f) => f.texto_persona)).map((l) => l![0]!);
  const corregir = (texto_persona: string, persona_id: number | null) => a.hacer(() => pedir('PUT', `${ruta}/importaciones/${id}/personas`, { texto_persona, persona_id }).then(d.recargar));
  if (hecho) return <section className="tarjeta"><h2>Listo</h2><p>Se cargaron {buenas} filas.</p><div className="fila"><Link className="boton fuerte" to={d.datos?.tipo === 'personas' ? '/grupos' : '/asignaciones'}>Ver el resultado</Link><Boton onClick={volver}>Cargar otro archivo</Boton></div></section>;
  return <Estado d={d}>
    <section className="tarjeta"><h2>{d.datos?.archivo_nombre}</h2><div className="fila"><span className="etiqueta bien">{de('lista').length} bien</span>{de('revisar').length > 0 && <span className="etiqueta ojo">{de('revisar').length} para revisar</span>}{de('persona_nueva').length > 0 && <span className="etiqueta">{de('persona_nueva').length} con hermanos nuevos</span>}{errores.length > 0 && <span className="etiqueta mal">{errores.length} no se cargan</span>}</div>
      <Resultado a={a} /><div className="fila"><Boton tipo="fuerte" disabled={a.ocupado || !buenas} onClick={async () => { if (await a.hacer(() => pedir('POST', `${ruta}/importaciones/${id}/aplicar`), { texto: 'Excel cargado' })) setHecho(true); }}>Confirmar y cargar {buenas}</Boton><Boton onClick={volver}>Cancelar</Boton></div></section>
    {dudas.length > 0 && <section className="tarjeta"><h2>Revisá estos nombres</h2><p className="suave">Elegí a quién corresponde cada uno, o dejalo como hermano nuevo.</p><ul className="lista">{dudas.map((f) => <li key={f.texto_persona} style={{ flexWrap: 'wrap' }}><div className="crece" style={{ minWidth: '11rem' }}><strong>{f.texto_persona}</strong><div className="chico suave">{f.mensaje}</div></div>
      <select style={{ width: '16rem' }} aria-label={`Quién es ${f.texto_persona}`} disabled={a.ocupado} value={f.persona_id ?? ''} onChange={(e) => corregir(f.texto_persona, Number(e.target.value) || null)}><option value="">Agregar como nuevo</option>{personas.datos?.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></li>)}</ul></section>}
    {errores.length > 0 && <section className="tarjeta"><h2>No se van a cargar</h2><ul className="lista">{errores.map((f) => <li key={f.id}><div className="crece"><strong>Fila {f.fila}: {[f.texto_fecha, f.texto_puesto, f.texto_persona].filter(Boolean).join(', ')}</strong><div className="suave">{f.mensaje}</div></div></li>)}</ul></section>}
    <section className="tarjeta"><h2>Cómo queda</h2><div className="tabla"><table><thead><tr>{d.datos?.tipo === 'asignaciones' && <th>Fecha</th>}<th>{d.datos?.tipo === 'personas' ? 'Grupo' : 'Puesto'}</th><th>Hermano</th></tr></thead><tbody>{filas.filter((f) => f.estado !== 'error').map((f) => <tr key={f.id}>{d.datos.tipo === 'asignaciones' && <td>{f.fecha && diaCorto(f.fecha)}</td>}<td>{f.puesto ?? 'Sin grupo'}{f.detalle && <div className="chico suave">{f.detalle}</div>}</td><td>{f.persona ?? f.texto_persona}</td></tr>)}</tbody></table></div></section></Estado>;
}
