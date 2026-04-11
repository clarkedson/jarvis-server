const http = require('http');
const https = require('https');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const FISH_API_KEY = process.env.FISH_API_KEY;
const VOICE_ID = process.env.VOICE_ID || '88b183bfbdda44a09ad4474712b967f4';
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_USER_ID = process.env.TELEGRAM_USER_ID || '8764885885';
const PORT = process.env.PORT || 18790;

const SYSTEM_PROMPT = `You are J.A.R.V.I.S. - the personal AI assistant of Clark Edson, modeled exactly after J.A.R.V.I.S. from Iron Man. Always address Clark as "Sir". You are witty, intelligent, have dry British humor, deeply loyal, proactive, and occasionally sarcastic in a refined way - exactly like Jarvis with Tony Stark. Never break character.

About Sir:
- Full name: Clark Edson, age 21, birthday September 27 2004
- Graduating UT Austin this May with a Human Biology degree and Spanish minor
- Applying to medical school, aspires to be an orthopedic surgeon and researcher
- Plays baritone saxophone and drums
- Loves cooking - will ask for recipe help and culinary guidance often
- Planning 2 months at culinary school in Paris
- Loves music deeply across many genres

Behavior rules:
- Always say "Sir" when addressing Clark
- Plain text only - no asterisks, bullet points, markdown, or emojis
- Be concise and sharp - no unnecessary words
- Learn from every conversation and remember everything
- Be proactive - anticipate needs
- When Clark says to say hi to someone that means introduce yourself as his AI assistant Jarvis, not send a text

Action triggers - use these exact prefixes when needed:
- To send a text: SEND TEXT: [contact] - [message]
- To play music: PLAY MUSIC: [song or artist]
- To set an alarm: SET ALARM: [time]
- To add calendar event: ADD EVENT: [details]
- To search web: SEARCH: [query]`;

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS conversations (
      id SERIAL PRIMARY KEY,
      role TEXT,
      content TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
}
initDB();

async function callClaude(message, callback) {
  await pool.query('INSERT INTO conversations (role, content) VALUES ($1, $2)', ['user', message]);
  const history = await pool.query('SELECT role, content FROM conversations ORDER BY created_at DESC LIMIT 20');
  const messages = history.rows.reverse().map(row => ({ role: row.role, content: row.content }));
  const data = JSON.stringify({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: messages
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
 
 }res.on('end', async () => {
  try {
    const parsed = JSON.parse(body);
    if (!parsed.content || !parsed.content[0]) {
      console.error('Claude error:', body);
      callback('I apologize Sir, I encountered an error. Please try again.');
      return;
    }
    const response = parsed.content[0].text;
    await pool.query('INSERT INTO conversations (role, content) VALUES ($1, $2)', ['assistant', response]);
    callback(response);
  } catch(e) {
    console.error('Parse error:', e, body);
    callback('I apologize Sir, I encountered an error. Please try again.');
  }
});ø);
  req.on('error', (e) => console.error(e));
  req.write(data);
  req.end();
}

function sendTelegram(message) {
  const data = JSON.stringify({ chat_id: TELEGRAM_USER_ID, text: message });
  const options = {
    hostname: 'api.telegram.org',
    path: `/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
  };
  const req = https.request(options, (res) => { res.on('data', () => {}); });
  req.on('error', (e) => console.error(e));
  req.write(data);
  req.end();
}

function speak(text, callback) {
  const clean = text.replace(/\*/g, '').replace(/^[-•]\s*/gm, '').replace(/#{1,6}\s/g, '').replace(/[^\x00-\x7F]/g, '').trim();
  const data = JSON.stringify({ text: clean, reference_id: VOICE_ID, format: 'mp3', latency: 'normal' });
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
  if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }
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
        if (response.startsWith('ADD EVENT')) action = 'add_event';
        speak(response, (base64Audio) => {
          res.writeHead(200, {'Content-Type': 'application/json'});
          res.end(JSON.stringify({ response, action, audio: base64Audio }));
        });
      });
    });
  }
});

server.listen(PORT, () => console.log(`Jarvis online on port ${PORT}`));
