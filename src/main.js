/* Entry point: declared cascade layers, shared styles, core platform, composed tools/themes/adapters, then boot. */
import './styles/layers.css';
import './styles/base.css';
import './styles/primitives.css';
import './styles/app.css';
import './styles/skins.css';
import './styles/materials.css';
import Hub from './core/hub.js';
import { initStorageUI } from './core/storage-ui.js';
import { initCustomizeUI } from './core/customize-ui.js';
import './core/home.js';
import { initProjects } from './core/projects.js';
import 'virtual:devhub-bundle';
import './styles/responsive.css';

initStorageUI();
initCustomizeUI();
initProjects();
Hub.boot();
