import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function editionHtmlPlugin(isStaff: boolean): Plugin {
  return {
    name: 'edition-html-transform',
    transformIndexHtml(html) {
      if (!isStaff) return html;
      return html
        .replace('<title>المنصة الإلكترونية</title>', '<title>المنصة الإلكترونية - إدارة</title>')
        .replace(/href="(\/staff)?\/manifest\.webmanifest"/, 'href="/staff/staff-manifest.webmanifest"')
        .replace('/src/entries/user.tsx', '/src/entries/staff.tsx');
    },
  };
}

export default defineConfig(({ mode }) => {
  const isStaff = mode === 'staff';
  return {
    plugins: [react(), editionHtmlPlugin(isStaff)],
    base: isStaff ? '/staff/' : '/',
    define: {
      __APP_EDITION__: JSON.stringify(isStaff ? 'staff' : 'user'),
    },
    build: {
      outDir: isStaff ? 'dist/staff' : 'dist/user',
      emptyOutDir: true,
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:4000',
          changeOrigin: true,
        },
        '/uploads': {
          target: 'http://localhost:4000',
          changeOrigin: true,
        },
      },
    },
  };
});
