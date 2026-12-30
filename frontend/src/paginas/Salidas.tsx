import { useState } from 'react';
import { diaLargo, horaCorta, lunesDe, mayuscula, pedir, sumarDias, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Campo, Deslizar, Dialogo, Elegir, Estado, Resultado, SelectorSemana, Titulo } from '../ui.tsx';

const MODOS = { casa_en_casa: 'Casa en casa', carritos: 'Carritos', zoom: 'Zoom o teléfono', cartas: 'Cartas y revisitas', otra: 'Otra' };

export function Salidas() {
  const { cong, ruta, puede } = useSesion();
  const [lunes, setLunes] = useState(lunesDe(cong!.hoy));
  const d = useDatos<any[]>(`${ruta}/salidas?semana=${lunes}`);
  const semana = useDatos(`${ruta}/semanas/${lunes}`);
  const [editar, setEditar] = useState<any>(null);
  const a = useAccion();
  const edita = puede('salidas.gestionar');
  return <><Titulo t="Salidas de predicación">{edita && <Boton tipo="blanco" icono="mas" onClick={() => setEditar({ fecha: lunes < cong!.hoy && lunesDe(cong!.hoy) === lunes ? cong!.hoy : lunes, hora: '09:00', modalidad: 'casa_en_casa' })}>Agregar salida</Boton>}</Titulo>
    <SelectorSemana lunes={lunes} cambiar={setLunes} /><Resultado a={a} />
    <Deslizar clave={lunes}><Estado d={d}>
      {d.datos?.length === 0 && <section className="tarjeta"><p>Todavía no hay salidas cargadas para esta semana.</p>{edita && <Boton disabled={a.ocupado} onClick={() => a.hacer(() => pedir('POST', `${ruta}/salidas/copiar`, { semana: lunes }).then(d.recargar), 'Copiadas. Falta poner los territorios.')}>Copiar las de la semana anterior</Boton>}</section>}
      {!!d.datos?.length && <section className="tarjeta">{Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)).map((dia) => {
        const l = d.datos!.filter((s) => s.fecha === dia); const r = semana.datos?.reuniones.find((x: any) => x.fecha === dia && x.estado === 'programada');
        return <div key={dia}><div className="fila entre" style={{ padding: '.3rem 0' }}><h2>{mayuscula(diaLargo(dia))}</h2>{r && <span className="etiqueta">Reunión {horaCorta(r.hora)}</span>}</div>
          {l.length ? <ul className="lista">{l.map((s) => <li key={s.id}><strong className="numero" style={{ minWidth: '3.2rem' }}>{horaCorta(s.hora)}</strong><div className="crece"><strong>{s.punto_encuentro}</strong> {s.modalidad !== 'casa_en_casa' && <span className="etiqueta">{MODOS[s.modalidad as keyof typeof MODOS]}</span>}
            <div className="suave">{[s.conductor && `Conduce ${s.conductor}`, s.grupo, s.territorio && `Territorio ${s.territorio}${s.manzanas ? ` (manzanas ${s.manzanas})` : ''}`].filter(Boolean).join('. ')}</div>{s.nota && <div>{s.nota}</div>}</div>{edita && <Boton tipo="redondo" icono="lapiz" aria-label={`Editar la salida de las ${horaCorta(s.hora)}`} onClick={() => setEditar(s)} />}</li>)}</ul> : <p className="suave">Sin salida</p>}</div>; })}</section>}
    </Estado></Deslizar>
    {editar && <Editar s={editar} cerrar={(c) => { setEditar(null); if (c) d.recargar(); }} />}</>;
}

function Editar({ s, cerrar }: { s: any; cerrar: (c: boolean) => void }) {
  const { ruta } = useSesion();
  const personas = useDatos<any[]>(`${ruta}/personas`), cfg = useDatos(`${ruta}/configuracion`), terr = useDatos<any[]>(`${ruta}/territorios`);
  const [d, setD] = useState({ fecha: s.fecha, hora: horaCorta(s.hora), modalidad: s.modalidad, punto_encuentro: s.punto_encuentro ?? '', conductor_id: s.conductor_id ?? null, grupo_id: s.grupo_id ?? null, territorio_id: s.territorio_id ?? null, manzanas: s.manzanas ?? '', nota: s.nota ?? '' });
  const a = useAccion();
  const c = (k: keyof typeof d) => ({ value: d[k], onChange: (e: any) => setD({ ...d, [k]: e.target.value }) });
  return <Dialogo t={s.id ? 'Editar salida' : 'Agregar salida'} cerrar={() => cerrar(false)}><form onSubmit={async (e) => { e.preventDefault(); if (await a.hacer(() => pedir('PUT', `${ruta}/salidas${s.id ? `/${s.id}` : ''}`, d), 'Salida guardada')) cerrar(true); }}>
    <div className="columnas"><Campo t="Día"><input type="date" required {...c('fecha')} /></Campo><Campo t="Hora"><input type="time" required {...c('hora')} /></Campo></div>
    <Campo t="Punto de encuentro"><input required maxLength={200} {...c('punto_encuentro')} /></Campo>
    <Campo t="Modalidad"><select {...c('modalidad')}>{Object.entries(MODOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
    <Campo t="Conduce"><Elegir v={d.conductor_id} lista={personas.datos ?? []} cambiar={(conductor_id) => setD({ ...d, conductor_id })} /></Campo>
    <Campo t="Grupo"><Elegir v={d.grupo_id} vacio="Todos" lista={cfg.datos?.grupos_predicacion.filter((g: any) => g.activo) ?? []} cambiar={(grupo_id) => setD({ ...d, grupo_id })} /></Campo>
    <div className="columnas"><Campo t="Territorio"><Elegir v={d.territorio_id} lista={(terr.datos ?? []).map((t) => ({ id: t.id, nombre: String(t.numero) }))} cambiar={(territorio_id) => setD({ ...d, territorio_id })} /></Campo><Campo t="Manzanas"><input maxLength={60} {...c('manzanas')} /></Campo></div>
    <Campo t="Nota"><input maxLength={255} {...c('nota')} /></Campo><Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Guardar</Boton>
    {s.id && <Boton tipo="peligro" onClick={async () => { if (confirm('¿Quitar esta salida?') && await a.hacer(() => pedir('DELETE', `${ruta}/salidas/${s.id}`), 'Quitada')) cerrar(true); }}>Quitar</Boton>}</form></Dialogo>;
}
