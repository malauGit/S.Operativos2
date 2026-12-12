const http = require('http');
const fs = require('fs');
const os = require('os');

const PORT = 3000;
const NAME = process.env.INSTANCE_NAME || os.hostname();
const LOG = '/data/visitas.log';

http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('OK');
  }
  // Persistencia: cada visita se guarda en el volumen
  try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${req.url}\n`); } catch (e) {}
  let visitas = 0;
  try { visitas = fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).length; } catch (e) {}

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<h1>Hola mundo</h1>
<p>Atendido por: <b>${NAME}</b> (PID ${process.pid}, host ${os.hostname()})</p>
<p>Visitas registradas en este contenedor: ${visitas}</p>`);
}).listen(PORT, () => console.log(`[${NAME}] escuchando en ${PORT}`));
