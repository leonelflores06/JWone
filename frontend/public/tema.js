// Se carga antes de dibujar la página, para que no parpadee en claro al abrir en oscuro.
(function () {
  var elegido = null;
  try { elegido = localStorage.getItem('tema'); } catch (e) { /* navegación privada */ }
  var oscuro = elegido ? elegido === 'oscuro' : matchMedia('(prefers-color-scheme: dark)').matches;
  var tema = oscuro ? 'oscuro' : 'claro';
  document.documentElement.dataset.tema = tema;
  document.querySelector('link[rel="icon"]').href = '/logo-' + tema + '.svg';
})();
