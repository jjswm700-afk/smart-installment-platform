import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function renameStaffHtmlPlugin(isStaff: boolean): Plugin {
  return {
    name: 'rename-staff-html',
    closeBundle() {
      if (!isStaff) return;
      const outDir = path.resolve(__dirname, 'dist/staff');
      const srcHtml = path.join(outDir, 'staff.html');
      const destHtml = path.join(outDir, 'index.html');
      if (fs.existsSync(srcHtml)) {
        fs.renameSync(srcHtml, destHtml);
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const isStaff = mode === 'staff';
  return {
    plugins: [react(), renameStaffHtmlPlugin(isStaff)],
    base: isStaff ? '/staff/' : '/',
    define: {
      __APP_EDITION__: JSON.stringify(isStaff ? 'staff' : 'user'),
    },
    build: {
      outDir: isStaff ? 'dist/staff' : 'dist/user',
      emptyOutDir: true,
      rollupOptions: {
        input: isStaff ? path.resolve(__dirname, 'staff.html') : path.resolve(__dirname, 'index.html'),
      },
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
