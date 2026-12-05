/* Entry point: styles, core, every tool in src/tools/<id>/index.js, then boot. */
import './styles/base.css';
import './styles/tools.css';
import './styles/app.css';
import Hub from './core/hub.js';
import { initStorageUI } from './core/storage-ui.js';

// Each folder in src/tools with an index.js is a tool. It registers itself on import.
import.meta.glob('./tools/*/index.js', { eager: true });

import './styles/responsive.css';

initStorageUI();
Hub.boot();
