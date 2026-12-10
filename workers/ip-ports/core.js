export function parsePorts(value) {
  const fields = (value || '').split(',').map(field => field.trim());
  if (fields.length > 6 || fields.some(port => !/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535)) return null;
  return [...new Set(fields.map(Number))];
}

export async function checkPort(connect, hostname, port, ctx, timeout = 3500) {
  let socket, timer;
  let result;
  try {
    socket = connect({ hostname, port });
    socket.closed.catch(() => {});
    result = await Promise.race([
      socket.opened.then(() => 'Connected'),
      new Promise(resolve => { timer = setTimeout(() => resolve('Timed out'), timeout); })
    ]);
  } catch (error) {
    result = /refused/i.test(error.message) ? 'Refused' : 'Check unavailable';
  } finally {
    clearTimeout(timer);
    if (socket) ctx.waitUntil(socket.close().catch(() => {}));
  }
  return { port, result };
}
