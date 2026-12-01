/** Students behind one address must not use up each other's limits, and one caller must not get past them. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { aiLimiter, sessionLimiter, testRunLimiter } from '../src/middleware/rateLimiters.js';

async function withApp(limiters, run) {
  const app = express();
  app.use((req, res, next) => {
    req.user = req.headers['x-test-user'] ? { id: req.headers['x-test-user'] } : null;
    next();
  });
  app.post('/start', limiters, (req, res) => res.sendStatus(200));
  app.post('/:sessionId', limiters, (req, res) => res.sendStatus(200));
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const post = async (path, user) =>
    (await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: 'POST', headers: user ? { 'x-test-user': user } : {} })).status;
  const allowed = async (times, path, user) => {
    let count = 0;
    for (let i = 0; i < times; i += 1) if ((await post(path, user)) === 200) count += 1;
    return count;
  };
  try {
    await run(allowed);
  } finally {
    server.close();
  }
}

test('each guest ticket has its own limit, under one for the address', () =>
  withApp(testRunLimiter, async (allowed) => {
    assert.equal(await allowed(40, '/ses_a'), 10, 'a guest is stopped at their own limit');
    assert.equal(await allowed(10, '/ses_b'), 10, 'another guest on the same address is not affected');
    let more = 0;
    for (let i = 0; i < 10; i += 1) more += await allowed(10, `/ses_more${i}`);
    assert.equal(more, 40, 'many tickets from one address stop at the shared limit of 60');
    assert.equal(await allowed(1, '/ses_c', 'user_1'), 1, 'a signed-in student is not stopped by it');
  }));

test('a signed-in student has one limit across their tickets', () =>
  withApp(aiLimiter, async (allowed) => {
    assert.equal(await allowed(15, '/ses_a', 'user_1'), 15);
    assert.equal(await allowed(15, '/ses_b', 'user_1'), 5);
    assert.equal(await allowed(5, '/ses_a', 'user_2'), 5);
  }));

test('starting tickets is limited by address for guests and by account otherwise', () =>
  withApp(sessionLimiter, async (allowed) => {
    assert.equal(await allowed(70, '/start'), 60);
    assert.equal(await allowed(25, '/start', 'user_1'), 20);
  }));
