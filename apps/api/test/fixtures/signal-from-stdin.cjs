/**
 * Solo para pruebas en Windows, donde no se puede enviar SIGTERM a otro proceso
 * (`kill` lo termina en seco). Al recibir una línea por stdin, emite la señal
 * dentro del proceso para que corran sus manejadores.
 */
process.stdin.once('data', () => {
  process.stdin.destroy();
  process.emit('SIGTERM', 'SIGTERM');
});
process.stdin.unref();
