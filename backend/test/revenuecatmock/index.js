const express = require('express');

const PORT = process.env.PORT || 3008;

let customers = {};
let failing = false;

const app = express();
app.use(express.json());

app.get('/v2/projects/:project/customers/:customer/subscriptions', (req, res) => {
  if (req.headers.authorization !== `Bearer ${process.env.REVENUECAT_MOCK_API_KEY}`) {
    res.status(401).json({ type: 'authentication_error' });
    return;
  }
  if (req.params.project !== process.env.REVENUECAT_MOCK_PROJECT_ID) {
    res.status(404).json({ type: 'resource_missing' });
    return;
  }
  if (failing) {
    res.status(503).json({ type: 'server_error' });
    return;
  }
  if (!Object.hasOwn(customers, req.params.customer)) {
    res.status(404).json({ type: 'resource_missing' });
    return;
  }
  const items = customers[req.params.customer].filter(
    (sub) => !req.query.environment || sub.environment === req.query.environment);
  res.status(200).json({ object: 'list', items, next_page: null });
});

app.put('/control/customers/:customer', (req, res) => {
  customers[req.params.customer] = req.body.map((sub) => ({
    object: 'subscription',
    gives_access: true,
    environment: 'production',
    ...sub,
  }));
  res.status(200).send();
});

app.put('/control/failing', (req, res) => {
  failing = req.body.failing;
  res.status(200).send();
});

app.delete('/control', (req, res) => {
  customers = {};
  failing = false;
  res.status(200).send();
});

app.listen(PORT, () => {
  console.log(`RevenueCat mock running on port ${PORT}`);
});
