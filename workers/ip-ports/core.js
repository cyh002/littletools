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

// Headers a site receives with every request. Cookies, auth and Cloudflare's own IP headers are left out.
export const EXPOSED_HEADERS = ['user-agent', 'accept-language', 'accept-encoding', 'accept', 'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'dnt', 'sec-gpc', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'priority', 'save-data'];

const known = value => value === undefined || value === null || value === '' ? undefined : value;
const number = value => Number.isFinite(Number(value)) && value !== '' && value !== null && value !== undefined ? Number(value) : undefined;

/** What Cloudflare (and so any site behind it) can tell from the request alone, before any JavaScript runs. */
export function describeRequest(cf = {}, headers = new Headers()) {
  const bot = cf.botManagement || {};
  return {
    network: { asn: number(cf.asn), organization: known(cf.asOrganization) },
    place: {
      city: known(cf.city), region: known(cf.region), regionCode: known(cf.regionCode), postalCode: known(cf.postalCode),
      country: known(cf.country), continent: known(cf.continent), latitude: number(cf.latitude), longitude: number(cf.longitude),
      timezone: known(cf.timezone), metroCode: known(cf.metroCode), eu: cf.isEUCountry === '1' || undefined,
    },
    edge: {
      colo: known(cf.colo), rttMs: number(cf.clientTcpRtt), httpProtocol: known(cf.httpProtocol),
      tlsVersion: known(cf.tlsVersion), tlsCipher: known(cf.tlsCipher), tlsHelloLength: number(cf.tlsClientHelloLength),
      tlsExtensionsSha1: known(cf.tlsClientExtensionsSha1), tlsCiphersSha1: known(cf.tlsClientCiphersSha1),
      ja3: known(bot.ja3Hash), ja4: known(bot.ja4),
    },
    headers: Object.fromEntries(EXPOSED_HEADERS.map(name => [name, known(headers.get(name))]).filter(([, value]) => value !== undefined)),
  };
}
