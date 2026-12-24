import { startApp } from './view/app/index.ts';
import { startTableDev } from './view/table/dev.ts';

const root = document.getElementById('app')!;
if (new URLSearchParams(location.search).get('dev') === 'table') startTableDev(root); else startApp(root);
