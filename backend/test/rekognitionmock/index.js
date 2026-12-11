const crypto = require('crypto');
const express = require('express');
const fs = require('fs');

const PORT = process.env.PORT || 3006;
const RESPONSE_FILE = process.env.REKOGNITION_MOCK_RESPONSE_FILE;

const defaultResponses = {
  GetFaceLivenessSessionResults: { Status: 'SUCCEEDED', Confidence: 99.0 },
  DetectFaces: { FaceDetails: [{ AgeRange: { Low: 18, High: 99 } }] },
  CompareFaces: [],
};

const responses = () => ({
  ...defaultResponses,
  ...(fs.existsSync(RESPONSE_FILE)
    ? JSON.parse(fs.readFileSync(RESPONSE_FILE, 'utf8'))
    : {}),
});

let compareFacesCalls = 0;

const handlers = {
  CreateFaceLivenessSession: () => ({ SessionId: crypto.randomUUID() }),
  GetFaceLivenessSessionResults: ({ SessionId }) => ({
    SessionId,
    ...responses().GetFaceLivenessSessionResults,
  }),
  DetectFaces: () => {
    compareFacesCalls = 0;
    return responses().DetectFaces;
  },
  CompareFaces: () => {
    const similarities = responses().CompareFaces;
    const i = compareFacesCalls++;
    const similarity = i in similarities ? similarities[i] : 99.0;
    if (similarity === null) {
      return null;
    }
    return { FaceMatches: [{ Similarity: similarity }], UnmatchedFaces: [] };
  },
};

const assumeRoleXml = `<AssumeRoleResponse xmlns="https://sts.amazonaws.com/doc/2011-06-15/">
  <AssumeRoleResult>
    <Credentials>
      <AccessKeyId>mock-access-key-id</AccessKeyId>
      <SecretAccessKey>mock-secret-access-key</SecretAccessKey>
      <SessionToken>mock-session-token</SessionToken>
      <Expiration>2099-01-01T00:00:00Z</Expiration>
    </Credentials>
    <AssumedRoleUser>
      <AssumedRoleId>mock-role-id:liveness</AssumedRoleId>
      <Arn>arn:aws:sts::000000000000:assumed-role/mock/liveness</Arn>
    </AssumedRoleUser>
  </AssumeRoleResult>
  <ResponseMetadata><RequestId>mock-request-id</RequestId></ResponseMetadata>
</AssumeRoleResponse>`;

const app = express();
app.use(express.json({ type: 'application/x-amz-json-1.1', limit: '20mb' }));
app.use(express.urlencoded({ extended: false }));

app.post('/', (req, res) => {
  if (req.body.Action === 'AssumeRole') {
    res.type('text/xml').send(assumeRoleXml);
    return;
  }

  const action = (req.headers['x-amz-target'] || '').split('.')[1];
  const handler = handlers[action];

  if (!handler) {
    res.status(400).json({ __type: 'UnknownOperationException' });
    return;
  }

  const body = handler(req.body);

  if (body === null) {
    res.status(400).json({
      __type: 'InvalidParameterException',
      message: 'There are no faces in the image.',
    });
    return;
  }

  res.type('application/x-amz-json-1.1').send(JSON.stringify(body));
});

app.listen(PORT, () => {
  console.log(`Rekognition mock listening on port ${PORT}`);
});
