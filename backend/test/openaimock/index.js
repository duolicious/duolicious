const express = require('express');

const app = express();
app.use(express.json());

app.post('/v1/chat/completions', (req, res) => {
  const bio = req.body.messages.at(-1).content;

  res.status(200).json({
    id: 'chatcmpl-mock',
    object: 'chat.completion',
    created: 0,
    model: req.body.model,
    choices: [{
      index: 0,
      finish_reason: 'stop',
      message: {
        role: 'assistant',
        content: JSON.stringify({
          confesses_minor: /\b17\b/.test(bio),
          seeks_money: /paypigs/.test(bio),
          offers_money: /sugar baby/.test(bio),
        }),
      },
    }],
  });
});

const PORT = process.env.PORT || 3006;
app.listen(PORT, () => {
  console.log(`OpenAI mock running on port ${PORT}`);
});
