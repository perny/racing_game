import os from 'node:os';

const VIRTUAL_NIC_PREFIXES = ['utun', 'awdl', 'llw', 'lo', 'gif', 'stf', 'anpi', 'tun', 'tap'];

function isFilteredAddress(name, address) {
  if (!address) return true;
  if (address.startsWith('127.')) return true;
  if (address.startsWith('169.254.')) return true;
  if (address.startsWith('198.18.') || address.startsWith('198.19.')) return true;
  const lower = name.toLowerCase();
  return VIRTUAL_NIC_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function scoreInterface(name, address) {
  let score = 0;
  if (name === 'en0') score += 100;
  else if (name.startsWith('en')) score += 70;
  else if (name.startsWith('eth') || name.startsWith('wlan')) score += 65;

  if (address.startsWith('192.168.')) score += 30;
  else if (address.startsWith('10.')) score += 20;
  else if (address.startsWith('172.')) score += 15;
  return score;
}

export function getLanAddresses(interfacesMap = os.networkInterfaces()) {
  const candidates = [];

  for (const [name, entries] of Object.entries(interfacesMap || {})) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      const isIPv4 = entry.family === 'IPv4' || entry.family === 4;
      if (!isIPv4 || entry.internal) continue;
      if (isFilteredAddress(name, entry.address)) continue;
      candidates.push({
        name,
        address: entry.address,
        score: scoreInterface(name, entry.address),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return candidates.map(({ name, address }) => ({ name, address }));
}
