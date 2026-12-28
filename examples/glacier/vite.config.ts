import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The linked SDK and the app must share the same React instance.
  resolve: { dedupe: ['react', 'react-dom'] },
});
