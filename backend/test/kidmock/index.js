const crypto = require('crypto');
const express = require('express');
const fs = require('fs');

const PORT = process.env.PORT || 3007;
const RESPONSE_FILE = process.env.KID_MOCK_RESPONSE_FILE;
const PUBLIC_URL = process.env.KID_MOCK_PUBLIC_URL || `http://localhost:${PORT}`;

const status = () =>
  fs.existsSync(RESPONSE_FILE)
    ? JSON.parse(fs.readFileSync(RESPONSE_FILE, 'utf8'))
    : { status: 'PASS', method: 'id-document' };

const app = express();
app.use(express.json());

const startVerification = (method) => (req, res) => {
  const id = crypto.randomUUID();
  const query = new URLSearchParams({
    id,
    method,
    jurisdiction: req.body.jurisdiction,
  });
  res.json({
    id,
    url: `${PUBLIC_URL}/verify?${query}`,
    shortUrl: `${PUBLIC_URL}/s/${id}`,
  });
};

app.post(
  '/api/v1/age-verification/perform-id-verification',
  startVerification('id'),
);

app.post(
  '/api/v1/age-verification/perform-credit-card-verification',
  startVerification('credit-card'),
);

app.get('/api/v1/age-verification/get-status', (req, res) => {
  res.json({ id: req.query.id, ...status() });
});

app.get('/verify', (req, res) => {
  res.type('html').send(`<!doctype html>
<button onclick="(window.parent || window).postMessage({eventType: 'Verification.Result', data: {id: '${req.query.id}'}}, '*')">Done</button>`);
});

app.listen(PORT, () => {
  console.log(`k-ID mock listening on port ${PORT}`);
});
