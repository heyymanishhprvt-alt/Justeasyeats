// Runs the existing Easy Eats Express backend (server.ts) on Netlify Server.
// Static frontend files in dist/ are served by Netlify's CDN; this server
// handles the /api/* routes plus the single-page-app fallback for other paths.
import fs from 'fs';
import path from 'path';
import { createApp } from '../../server.ts';

process.env.NODE_ENV ??= 'production';

const { app } = createApp({ enableTimer: true });

const indexHtmlPath = path.resolve(import.meta.dirname, '../../dist/index.html');
let indexHtml: string | null = null;

// Any non-API path that isn't a static file is a client-side route: serve the SPA shell.
app.get('*', (_req, res) => {
  if (indexHtml === null && fs.existsSync(indexHtmlPath)) {
    indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  }
  res.setHeader('Cache-Control', 'no-cache');
  if (indexHtml === null) {
    res.status(404).send('Not found');
    return;
  }
  res.type('html').send(indexHtml);
});

app.listen(Number(process.env.PORT || 3000), () => {
  console.log('Easy Eats server started');
});

export const config = {
  includedFiles: ['../../dist/index.html'],
};
