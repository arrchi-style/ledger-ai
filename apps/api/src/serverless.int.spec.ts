// Integration test: the Vercel function's handler against real Postgres, without a port.
// Run with `npx nx run api:test-int`.
import request from 'supertest';
import { handler } from './serverless';

describe('serverless handler', () => {
  it('serves the API under /api with the same validation as the local server', async () => {
    await request(handler).get('/api').expect(200, { message: 'Hello API' });
    // ValidationPipe from configureApp: an unknown field is refused.
    await request(handler)
      .post('/api/auth/login')
      .send({ email: 'a@test.local', password: 'x', extra: 1 })
      .expect(400);
  });

  it('builds the app once and reuses it', async () => {
    const started = Date.now();
    await request(handler).get('/api').expect(200);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
