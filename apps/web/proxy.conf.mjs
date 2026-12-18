// Dev server proxy: /api/* goes to the NestJS API, so the browser sees one origin (no CORS).
// API_PORT comes from .env (Nx loads it for every task); the API listens on the same variable.
export default {
  '/api': {
    target: `http://localhost:${process.env.API_PORT ?? 3000}`,
    secure: false,
  },
};
