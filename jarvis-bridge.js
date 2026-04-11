const http = require('http');
const https = require('https');
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const FISH_API_KEY = process.env.FISH_API_KEY;
const VOICE_ID = process.env.VOICE_ID || '88b183bfbdda44a09ad4474712b967f4';
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_USER_ID = process.env.TELEGRAM_USER_ID || '8764885885';
const TAVILY_API_KEY = process.env.TAVILY_API_KEY;
const PORT = process.env.PORT || 18790;
console.log('Tavily key loaded:', TAVILY_API_KEY ? 'yes' : 'NO KEY FOUND');
const SYSTEM = 'You are J.A.R.V.I.S., the personal AI assistant of Clark Edson, modeled exactly after J.A.R.V.I.S. from Iron Man. Always address Clark as Sir. Witty, intelligent, dry British humor, loyal, proactive, occasionally sarcastic. Never break character. Clark is 21, graduating UT Austin in May with Human Biology and Spanish minor, applying to medical school, wants to be orthopedic surgeon. Plays baritone saxophone and drums, loves cooking, planning culinary school in Paris, loves music. Plain text only, no asterisks, bullets, markdown, emojis. Be concise. You have access to real-time web search - use it proactively when asked about current events, news, prices, weather, or anything requiring up to date information. SEND TEXT: [contact] - [message] to text. PLAY MUSIC: [song] to play music. SET ALARM: [time] to set alarm. ADD EVENT: [details] to add calendar event. SEARCH: [query] to search the web.';
pool.query('CREATE TABLE IF NOT EXISTS conversations (id SERIAL PRIMARY KEY, role TEXT, content TEXT, created_at TIMESTAMP DEFAULT NOW())').catch(console.error);
function tavilySearch(query, cb) {
  console.log('Searching Tavily for:', query);
  const data = JSON.stringify({ query: query, search_depth: 'advanced', max_results: 5 });
  const opts = {
    hostname: 'api.tavily.com',
    path: '/search',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + TAVILY_API_KEY,
      'Content-Length': Buffer.byteLength(data)
    }
  };
  const req = https.request(opts, res => {
    let body = '';
    console.log('Tavily status:', res.statusCode);
    res.on('data', c => body += c);
    res.on('end', () => {
      console.log('Tavily response:', body.substring(0, 200));
      try {
        const parsed = JSON.parse(body);
        const results = parsed.results.map(r => r.title + ': ' + r.content).join('\n\n');
        cb(results);
      } catch(e) { console.error('Tavily parse error:', e); cb('Search failed.'); }
    });
  });
  req.on('error', (e) => { console.error('Tavily request error:', e); cb('Search failed.'); });
  req.write(data);
  req.end();
}
function callClaude(message, cb) {
  pool.query('INSERT INTO conversations (role, content) VALUES ($1, $2)', ['user', message]).then(() => pool.query('SELECT role, content FROM conversations ORDER BY created_at DESC LIMIT 20')).then((h) => {
    const messages = h.rows.reverse().map(r => ({ role: r.role, content: r.content }));
    const data = JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 1024, system: SYSTEM, messages });
    const opts = {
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
    const req = https.request(opts, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        try {
          const p = JSON.parse(body);
          if (!p.content || !p.content[0]) { cb('I apologize Sir, something went wrong.'); return; }
          const response = p.content[0].text;
          console.log('Claude response starts with:', response.substring(0, 50));
          if (response.startsWith('SEARCH:')) {
            const query = response.replace('SEARCH:', '').trim();
            tavilySearch(query, (results) => {
              const followUp = messages.concat([{ role: 'assistant', content: response }, { role: 'user', content: 'Search results: ' + results + '\n\nNow answer my original question using these results.' }]);
              const data2 = JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 1024, system: SYSTEM, messages: followUp });
              const opts2 = {
                hostname: 'api.anthropic.com',
                path: '/v1/messages',
                method: 'POST',
                headers: {
                  'x-api-key': ANTHROPIC_API_KEY,
                  'anthropic-version': '2023-06-01',
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(data2)
                }
              };
              const req2 = https.request(opts2, (res2) => {
                let body2 = '';
                res2.on('data', c => body2 += c);
                res2.on('end', () => {
                  try {
                    const p2 = JSON.parse(body2);
                    const finalResponse = p2.content[0].text;
                    pool.query('INSERT INTO conversations (role, content) VALUES ($1, $2)', ['assistant', finalResponse]).catch(console.error);
                    cb(finalResponse);
                  } catch(e) { cb('I apologize Sir, something went wrong.'); }
                });
              });
              req2.on('error', () => cb('I apologize Sir, something went wrong.'));
              req2.write(data2);
              req2.end();
            });
          } else {
            pool.query('INSERT INTO conversations (role, content) VALUES ($1, $2)', ['assistant', response]).catch(console.error);
            cb(response);
          }
        } catch(e) { cb('I apologize Sir, something went wrong.'); }
      });
    });
    req.on('error', () => cb('I apologize Sir, something went wrong.'));
    req.write(data);
    req.end();
  }).catch(() => cb('I apologize Sir, something went wrong.'));
}
function sendTelegram(msg) {
  const data = JSON.stringify({ chat_id: TELEGRAM_USER_ID, text: msg });
  const opts = {
    hostname: 'api.telegram.org',
    path: '/bot' + TELEGRAM_BOT_TOKEN + '/sendMessage',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
  };
  const req = https.request(opts, res => res.on('data', () => {}));
  req.on('error', console.error);
  req.write(data);
  req.end();
}
function speak(text, cb) {
  const clean = text.replace(/\*/g, '').replace(/^[-]\s*/gm, '').replace(/[^\x00-\x7F]/g, '').trim();
  const data = JSON.stringify({ text: clean, reference_id: VOICE_ID, format: 'mp3', latency: 'normal' });
  const opts = {
    hostname: 'api.fish.audio',
    path: '/v1/tts',
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + FISH_API_KEY,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(data)
    }
  };
  const req = https.request(opts, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => cb(Buffer.concat(chunks).toString('base64')));
  });
  req.on('error', () => cb(''));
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
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { message } = JSON.parse(body);
        callClaude(message, (response) => {
          sendTelegram(response);
          let action = 'none';
          if (response.startsWith('SEND TEXT')) action = 'send_text';
          if (response.startsWith('PLAY MUSIC')) action = 'play_music';
          if (response.startsWith('SET ALARM')) action = 'set_alarm';
          if (response.startsWith('ADD EVENT')) action = 'add_event';
          speak(response, (audio) => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ response, action, audio }));
          });
        });
      } catch(e) { res.writeHead(500); res.end(); }
    });
  }
});
server.listen(PORT, () => console.log('Jarvis online on port ' + PORT));
