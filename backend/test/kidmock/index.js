const crypto = require('crypto');
const express = require('express');
const fs = require('fs');

const PORT = process.env.PORT || 3007;
const RESPONSE_FILE = process.env.KID_MOCK_RESPONSE_FILE;

const result = () =>
  fs.existsSync(RESPONSE_FILE)
    ? JSON.parse(fs.readFileSync(RESPONSE_FILE, 'utf8'))
    : { status: 'PASS', verifiedAge: 30 };

const app = express();
app.use(express.json());

app.post('/api/v1/client/claim', (req, res) => {
  res.json({
    type: 'challenge',
    status: 'PENDING',
    challengeId: crypto.randomUUID(),
  });
});

app.get('/api/v1/challenge/get-status', (req, res) => {
  const { status } = result();
  res.json({
    type: 'CHALLENGE_AGE_GATE_AGE_ASSURANCE',
    status,
    ...(status === 'PASS' && { sessionId: req.query.challengeId }),
  });
});

app.get('/api/v1/session/get', (req, res) => {
  const { verifiedAge } = result();
  res.json({
    sessionId: req.query.sessionId,
    ...(verifiedAge && {
      ageVerification: { verifiedAge, verifiedAt: new Date().toISOString() },
    }),
  });
});

app.listen(PORT, () => {
  console.log(`k-ID mock listening on port ${PORT}`);
});
