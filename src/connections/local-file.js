/* Local File System Access API sync adapter (default, zero network). */
import { dataFile } from '../core/storage.js';

export const localFileAdapter = {
  id: 'file',
  name: 'Local file (.json)',
  desc: 'Mirror every change straight to a devhub-data.json file on disk (Chrome / Edge).',
  kind: 'local',
  requiresNetwork: false,
  defaultHosts: [],
  status() {
    if (!dataFile.supported) return 'unsupported';
    if (dataFile.status === 'linked') return 'connected';
    if (dataFile.status === 'needs-permission') return 'needs-permission';
    if (dataFile.status === 'error') return 'error';
    return 'unconfigured';
  },
  statusLabel() {
    if (!dataFile.supported) return 'Browser unsupported';
    if (dataFile.status === 'linked') return `Linked: ${dataFile.name}`;
    if (dataFile.status === 'needs-permission') return `Reconnect: ${dataFile.name}`;
    if (dataFile.status === 'error') return `Error: ${dataFile.lastError || 'check file'}`;
    return 'Not linked';
  },
  sync(announce, interactive) {
    return dataFile.sync(announce, interactive);
  },
  async disconnect() {
    await dataFile.unlink();
  },
};
