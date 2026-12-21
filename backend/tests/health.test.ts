import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../server';

describe('GET /api/health', () => {
  it('returns ok status and db field', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.service).toBe('flowpilot-api');
    expect(['connected', 'disconnected']).toContain(res.body.db);
  });
});
