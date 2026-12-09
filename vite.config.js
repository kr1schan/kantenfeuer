// the relay (wrangler dev) runs on :8787 during local development
export default { base: './', server: { proxy: { '/ws': { target: 'ws://localhost:8787', ws: true }, '/api': 'http://localhost:8787' } } };
