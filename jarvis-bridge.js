const http = require('http');
const https = require('https');
const fs = require('fs');

const FISH_API_KEY = process.env.FISH_API_KEY;
const VOICE_ID = process.env.VOICE_ID || '88b183bfbdda44a09ad4474712b967f4';
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_USER_ID = process.env.TELEGRAM_USER_ID || '8764885885';
const PORT = process.env.PORT || 18790;
function callClaude(message, callback) {
  const data = JSON.stringify({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    system: 'You are Jarvis, Clark\'s personal AI assistant. You are intelligent, witty, direct, and completely loyal to Clark. Inspired by Iron Man\'s Jarvis. Be concise. No markdown, no asterisks, no bullet points. Plain text only. When Clark asks to send a text start with SEND TEXT: contact - message. When asked to play music start with PLAY MUSIC: song/artist. When asked to set an alarm start with SET ALARM: time.',
    messages: [{ role: 'user', content: message }]
  });
  const options = {
    hostname: 'api.anthropic.com',
    path: '/v1/messages',
    method: 'POST',
    headers: {
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(data)
    }
  };
  const req = https.request(options, (res) => {
    let body = '';
    res.on('data', chunk => body += chunk);
    res.on('end', () => {
      const parsed = JSON.parse(body);
      const response = parsed.content[0].text;
      callback(response);
    });
  });
  req.on('error', (e) => console.error(e));
  req.write(data);
  req.end();
}
function sendTelegram(message) {
  const data = JSON.stringify({
    chat_id: TELEGRAM_USER_ID,
    text: message
  });
  const options = {
    hostname: 'api.telegram.org',
    path: `/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(data)
    }
  };
  const req = https.request(options, (res) => {
    res.on('data', () => {});
  });
  req.on('error', (e) => console.error(e));
  req.write(data);
  req.end();
}
function speak(text, callback) {
  const data = JSON.stringify({
    text: text,
    reference_id: VOICE_ID,
    format: 'mp3',
    latency: 'normal'
  });
  const options = {
    hostname: 'api.fish.audio',
    path: '/v1/tts',
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${FISH_API_KEY}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(data)
    }
  };
  const req = https.request(options, (res) => {
    const chunks = [];
    res.on('data', chunk => chunks.push(chunk));
    res.on('end', () => {
      const buffer = Buffer.concat(chunks);
      const base64 = buffer.toString('base64');
      if (callback) callback(base64);
    });
  });
  req.on('error', (e) => console.error(e));
  req.write(data);
  req.end();
}
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }
  if (req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      const { message } = JSON.parse(body);
      callClaude(message, (response) => {
        sendTelegram(response);
        let action = 'none';
        if (response.startsWith('SEND TEXT')) action = 'send_text';
        if (response.startsWith('PLAY MUSIC')) action = 'play_music';
        if (response.startsWith('SET ALARM')) action = 'set_alarm';
        speak(response, (base64Audio) => {
          res.writeHead(200, {'Content-Type': 'application/json'});
          res.end(JSON.stringify({ response, action, audio: base64Audio }));
        });
      });
    });
  }
});
server.listen(PORT, () => {
  console.log(`Jarvis cloud server running on port ${PORT}`);
});
