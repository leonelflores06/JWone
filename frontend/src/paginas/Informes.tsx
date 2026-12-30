import { useEffect, useState } from 'react';
import { mesLargo, pedir, sumarMeses, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Campo, Contador, Dialogo, Estado, Opciones, Resultado, Tilde, Titulo } from '../ui.tsx';

export const TIPOS = { publicador: 'Publicador', precursor_auxiliar: 'Precursor auxiliar', precursor_regular: 'Precursor regular' };

export function Informes() {
  const { puede, cong } = useSesion();
  // El administrador general puede no ser hermano de esta congregación: ahí no tiene informe propio.
  const propio = !!cong!.personaId;
  const [vista, setVista] = useState<'mio' | 'todos'>(propio ? 'mio' : 'todos');
  return <><Titulo t="Informes de predicación" />
    {propio && puede('informes.gestionar') && <Opciones nombre="Qué informes ver" valor={vista} cambiar={setVista} opciones={[['mio', 'El mío'], ['todos', 'Los de todos']]} />}
    {vista === 'mio' ? <Mio /> : <Todos />}</>;
}

function Formulario({ mes, inicial, destino, listo }: { mes: string; inicial: any; destino: string; listo: () => void }) {
  const [d, setD] = useState({ tipo: inicial.tipo, participo: inicial.participo === undefined || inicial.participo === null ? true : !!inicial.participo, horas: inicial.horas ?? 0, cursos_biblicos: inicial.cursos_biblicos ?? 0, comentarios: inicial.comentarios ?? '' });
  const a = useAccion();
  const precursor = d.tipo !== 'publicador';
  return <form onSubmit={async (e) => { e.preventDefault(); if (await a.hacer(() => pedir('PUT', destino, { ...d, mes, horas: precursor ? d.horas : null }), inicial.id || inicial.actualizado_en ? 'Cambios guardados' : { texto: 'Informe entregado', detalle: '¡Gracias!' })) listo(); }}>
    <Campo t="Este mes informo como"><select value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })}>{Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
    <Tilde v={d.participo} cambiar={(participo) => setD({ ...d, participo })}><strong>Participé en la predicación este mes</strong></Tilde>
    {d.participo && <div className="columnas" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))' }}>{precursor && <Contador t="Horas" max={744} v={d.horas} cambiar={(horas) => setD({ ...d, horas })} />}<Contador t="Cursos bíblicos" max={99} v={d.cursos_biblicos} cambiar={(cursos_biblicos) => setD({ ...d, cursos_biblicos })} /></div>}
    <Campo t="Comentarios (opcional)"><textarea maxLength={500} value={d.comentarios} onChange={(e) => setD({ ...d, comentarios: e.target.value })} /></Campo>
    <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>{inicial.id || inicial.actualizado_en ? 'Guardar cambios' : 'Entregar informe'}</Boton></form>;
}

function Mio() {
  const { cong, ruta } = useSesion();
  const actual = cong!.hoy.slice(0, 7);
  const [mes, setMes] = useState(sumarMeses(actual, -1));
  const d = useDatos(`${ruta}/informes/mios`);
  const [datos, setDatos] = useState<any>(null);
  useEffect(() => { if (d.datos) setDatos(d.datos); }, [d.datos]);
  const i = datos?.informes.find((x: any) => x.mes === mes);
  if (!datos) return <section className="tarjeta"><Estado d={d} /></section>;
  return <div className="dos">
    <section className="tarjeta">
      <Campo t="Mes"><select value={mes} onChange={(e) => setMes(e.target.value)}>{Array.from({ length: 7 }, (_, n) => sumarMeses(actual, -n)).map((m) => <option key={m} value={m}>{mesLargo(m)}{datos.informes.some((x: any) => x.mes === m) ? ' (entregado)' : ''}</option>)}</select></Campo>
      {i?.transcripto ? <p className="aviso bien">Ya se pasó. Si hay que corregir algo, avisale a un anciano.</p> : <Formulario key={mes} mes={mes} inicial={i ?? { tipo: datos.tipo }} destino={`${ruta}/informes/mios`} listo={d.recargar} />}
    </section>
    <section className="tarjeta extra"><h2>Mis informes</h2>{datos.informes.length ? <ul className="lista">{datos.informes.slice(0, 12).map((x: any) => <li key={x.mes}><span className="crece">{mesLargo(x.mes)}</span><span className="suave">{!x.participo ? 'Sin participación' : [x.horas !== null && `${x.horas} h`, `${x.cursos_biblicos} cursos`].filter(Boolean).join(', ')}</span></li>)}</ul> : <p className="suave">Cuando entregues el primero, aparece acá.</p>}</section>
  </div>;
}

function Todos() {
  const { cong, ruta } = useSesion();
  const [mes, setMes] = useState(sumarMeses(cong!.hoy.slice(0, 7), -1));
  const d = useDatos<any[]>(`${ruta}/informes?mes=${mes}`);
  const [editar, setEditar] = useState<any>(null);
  const a = useAccion();
  const lista = d.datos ?? [];
  const entregados = lista.filter((x) => x.id), faltan = lista.filter((x) => !x.id);
  const marcar = (filas: any[], pasado: boolean) => a.hacer(() => pedir('POST', `${ruta}/informes/transcriptos`, { ids: filas.map((x) => x.id), pasado }).then(d.recargar), pasado ? 'Marcado como pasado' : 'Marcado como pendiente');
  return <>
    <section className="tarjeta"><div className="fila entre"><Campo t="Mes"><input type="month" value={mes} max={cong!.hoy.slice(0, 7)} onChange={(e) => e.target.value && setMes(e.target.value)} /></Campo><a className="boton" href={`/api${ruta}/informes/excel?mes=${mes}`}>Bajar Excel</a></div>
      {d.datos && <p><strong>{entregados.length} de {lista.length}</strong> entregaron. {entregados.filter((x) => !x.transcripto_en).length} por pasar.</p>}<Resultado a={a} /></section>
    <Estado d={d}>{(Object.keys(TIPOS) as (keyof typeof TIPOS)[]).map((t) => {
      const g = entregados.filter((x) => x.tipo === t); const suma = (k: string) => g.reduce((n, x) => n + (x[k] ?? 0), 0);
      const porPasar = g.filter((x) => !x.transcripto_en);
      return g.length > 0 && <section key={t} className="tarjeta"><div className="fila entre"><h2>{TIPOS[t]} ({g.length})</h2>{porPasar.length > 0 && <Boton disabled={a.ocupado} onClick={() => marcar(porPasar, true)}>Marcar todos como pasados</Boton>}</div>
        <div className="tabla"><table><thead><tr><th>Nombre</th><th>Participó</th>{t !== 'publicador' && <th>Horas</th>}<th>Cursos</th><th>Comentarios</th><th>Pasado</th><th><span className="solo-lector">Corregir</span></th></tr></thead><tbody>
          {g.map((x) => <tr key={x.id}><td><strong>{x.nombre}</strong>{x.grupo && <div className="chico suave">{x.grupo}</div>}</td><td>{x.participo ? 'Sí' : 'No'}</td>{t !== 'publicador' && <td className="numero">{x.horas}</td>}<td className="numero">{x.cursos_biblicos}</td><td>{x.comentarios}</td>
            <td><input type="checkbox" style={{ width: '1.5rem', height: '1.5rem' }} aria-label={`Pasado: ${x.nombre}`} checked={!!x.transcripto_en} disabled={a.ocupado} onChange={(e) => marcar([x], e.target.checked)} /></td><td><Boton tipo="redondo" icono="lapiz" aria-label={`Corregir a ${x.nombre}`} onClick={() => setEditar(x)} /></td></tr>)}
          <tr><th>Total</th><th>{suma('participo')}</th>{t !== 'publicador' && <th className="numero">{suma('horas')}</th>}<th className="numero">{suma('cursos_biblicos')}</th><th colSpan={3} /></tr></tbody></table></div></section>; })}
      {faltan.length > 0 && <section className="tarjeta"><h2>Faltan {faltan.length}</h2><ul className="lista">{faltan.map((x) => <li key={x.persona_id}><span className="crece">{x.nombre}{x.grupo && <span className="suave"> ({x.grupo})</span>}</span><Boton onClick={() => setEditar(x)}>Cargar su informe</Boton></li>)}</ul></section>}
    </Estado>
    {editar && <Dialogo t={editar.nombre} cerrar={() => setEditar(null)}><p className="suave">{mesLargo(mes)}</p><Formulario mes={mes} inicial={editar} destino={`${ruta}/informes/personas/${editar.persona_id}`} listo={() => { setEditar(null); d.recargar(); }} /></Dialogo>}
  </>;
}
