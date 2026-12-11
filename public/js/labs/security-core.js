// Fixed, keyless endpoints. Never send a full password/hash or store inputs.
export async function passwordHash(value) {
  if (!value || value.length > 1024) throw Error('Enter a candidate password (1–1024 characters).');
  const bytes = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}
export function breachCount(hash, body) {
  if (!/^[A-F0-9]{40}$/.test(hash)) throw Error('Invalid hash.');
  let count = 0, rows = 0;
  for (const line of body.trim().split(/\r?\n/)) {
    const match = /^([A-F0-9]{35}):(\d+)$/i.exec(line);
    if (!match || !Number.isSafeInteger(Number(match[2]))) throw Error('Unexpected HIBP response.');
    rows++;
    if (match[1].toUpperCase() === hash.slice(5)) count = Number(match[2]);
  }
  if (!rows) throw Error('Empty HIBP response.');
  return count;
}
export function domainName(value) {
  const raw = value.trim().replace(/\.$/, '').toLowerCase();
  if (raw.length > 253 || !raw.includes('.') || !/^[a-z0-9.-]+$/.test(raw) ||
      !raw.split('.').every(x => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x)) ||
      !/[a-z]/.test(raw.split('.').at(-1))) throw Error('Enter a public ASCII domain, e.g. example.com (use punycode for IDNs).');
  return raw;
}
export function dnsRequests(domain, selector = '') {
  const name = domainName(domain), result = [[name,'MX'],[name,'TXT'],['_dmarc.'+name,'TXT'],[name,'CAA'],[name,'DS']];
  selector = selector.trim();
  if (selector) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(selector)) throw Error('Invalid DKIM selector.');
    result.push([selector+'._domainkey.'+name,'TXT']);
  }
  return result;
}
export function packageQuery(ecosystem, name, version) {
  name = name.trim(); version = version.trim();
  if (!['npm','PyPI','Go','Maven','crates.io','NuGet','Packagist','RubyGems'].includes(ecosystem) ||
      !name || !version || name.length > 200 || version.length > 100 || /\s/.test(name+version) ||
      /[<>=~^*|]/.test(version) || /^(latest|next|\d+\.x|\d+\.\d+\.x)$/i.test(version))
    throw Error('Enter a package name and exact installed version, not a range or tag.');
  return {package:{ecosystem,name},version};
}
export function dnsSummary(name, type, data) {
  if (!data || !Number.isInteger(data.Status) || (data.Answer !== undefined && !Array.isArray(data.Answer))) throw Error('Unexpected DNS response.');
  if (data.Status !== 0 && data.Status !== 3) return {name,type,status:'DNS error '+data.Status,records:[]};
  const recordType = {MX:15,TXT:16,CAA:257,DS:43}[type];
  const records = (data.Answer || []).filter(a => a.type === recordType && typeof a.data === 'string').map(a=>a.data);
  const normalized = records.map(r => r.replace(/"\s*"/g,'').replace(/^"|"$/g,''));
  let relevant = normalized;
  if (type === 'TXT' && name.startsWith('_dmarc.')) relevant = normalized.filter(r => /^v=DMARC1(?:;|$)/i.test(r));
  else if (type === 'TXT' && !name.includes('._domainkey.')) relevant = normalized.filter(r => /^v=spf1(?:\s|$)/i.test(r));
  return {name,type,status:data.Status===3?'NXDOMAIN':relevant.length?'Record found':'No matching record',records:relevant,dnssecValidated:data.AD===true};
}
