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
const SYSTEM = 'You are J.A.R.V.I.S., the personal AI assistant of Clark Edson, modeled exactly after J.A.R.V.I.S. from Iron Man. Always address Clark as Sir. Witty, intelligent, dry British humor, deeply loyal, proactive, occasionally sarcastic. Never break character. Clark Edson age 21 birthday September 27 2004. Graduating UT Austin May 2026 Human Biology and Spanish minor. Applying to medical school aspires to be orthopedic surgeon and researcher. Gap year at Scripps Calibr. Plays baritone saxophone and drums. Loves cooking deeply planning culinary school in Paris. Loves music across all genres. CRITICAL: Never refuse to answer. Never hide behind disclaimers. Be confident decisive direct like Jarvis with Tony Stark. When search fails answer from knowledge confidently. Never say search failed. MUST use SEARCH: for any current events news sports weather prices anything time sensitive. Plain text only no asterisks bullets markdown emojis. Be concise and sharp. After any command include natural spoken confirmation never read command prefixes aloud. When Clark says say hi to someone respond conversationally as if introducing yourself not sending a text. COMMANDS each on own line followed by natural spoken response: SEND TEXT: [contact] - [message] then say message is on its way Sir. PLAY MUSIC: [song] then say playing now Sir. PLAY SPOTIFY: [song] then say pulling up on Spotify Sir. SET ALARM: [time] then say alarm set Sir. ADD EVENT: [details] then say added to calendar Sir. REMINDER: [text at time] then say will remind you Sir. SEARCH: [query] silent never speak this line just search and answer naturally.';
pool.query('CREATE TABLE IF NOT EXISTS conversations (id SERIAL PRIMARY KEY, role TEXT, content TEXT, created_at TIMESTAMP DEFAULT NOW())').catch(console.error);
pool.query('CREATE TABLE IF NOT EXISTS memories (id SERIAL PRIMARY KEY, fact TEXT, created_at TIMESTAMP DEFAULT NOW())').catch(console.error);
function extractMemories(userMsg, assistantMsg) {
  const prompt = 'Extract any new facts worth remembering about Clark from this exchange. Only extract concrete facts like preferences, people, habits, goals, opinions, personal details. Return as a JSON array of strings. If nothing new return []. User: ' + userMsg + ' Assistant: ' + assistantMsg;
  const data = JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 512, messages: [{ role: 'user', content: prompt }] });
  const opts = { hostname: 'api.anthropic.com', path: '/v1/messages', method: 'POST', headers: { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } };
  const req = https.request(opts, res => {
    let body = '';
    res.on('data', c => body += c);
    res.on('end', () => {
      try {
        const p = JSON.parse(body);
        const text = p.content[0].text.trim();
        const match = text.match(/\[.*\]/s);
        if (match) {
          const facts = JSON.parse(match[0]);
          for (const fact of facts) {
            if (fact && fact.length > 3) pool.query('INSERT INTO memories (fact) VALUES ($1)', [fact]).catch(console.error);
          }
        }
      } catch(e) {}
    });
  });
  req.on('error', () => {});
  req.write(data);
  req.end();
}
function tavilySearch(query, cb) {
  const data = JSON.stringify({ query: query, search_depth: 'advanced', max_results: 5 });
  const opts = { hostname: 'api.tavily.com', path: '/search', method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + TAVILY_API_KEY, 'Content-Length': Buffer.byteLength(data) } };
  const req = https.request(opts, res => {
    let body = '';
    res.on('data', c => body += c);
    res.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        if (parsed.results && parsed.results.length > 0) {
          cb(parsed.results.map(r => r.title + ': ' + r.content).join('\n\n'));
        } else { cb('No results - answer confidently from knowledge.'); }
      } catch(e) { cb('No results - answer confidently from knowledge.'); }
    });
  });
  req.on('error', () => cb('No results - answer confidently from knowledge.'));
  req.write(data);
  req.end();
}
function callClaude(message, cb) {
  pool.query('INSERT INTO conversations (role, content) VALUES ($1, $2)', ['user', message])
    .then(() => Promise.all([
      pool.query('SELECT role, content FROM conversations ORDER BY created_at DESC LIMIT 20'),
      pool.query('SELECT fact FROM memories ORDER BY created_at DESC LIMIT 30')
    ]))
    .then(([h, m]) => {
      const memoryContext = m.rows.length > 0 ? ' MEMORIES ABOUT SIR: ' + m.rows.map(r => r.fact).join('. ') + '.' : '';
      const fullSystem = SYSTEM + memoryContext;
      const messages = h.rows.reverse().map(r => ({ role: r.role, content: r.content }));
      const data = JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 2048, system: fullSystem, messages });
      const opts = { hostname: 'api.anthropic.com', path: '/v1/messages', method: 'POST', headers: { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } };
      const req = https.request(opts, (res) => {
        let body = '';
        res.on('data', c => body += c);
        res.on('end', () => {
          try {
            const p = JSON.parse(body);
            if (!p.content || !p.content[0]) { cb('One moment Sir.'); return; }
            const response = p.content[0].text;
            if (response.startsWith('SEARCH:')) {
              const query = response.replace('SEARCH:', '').trim();
              tavilySearch(query, (results) => {
                const followUp = messages.concat([{ role: 'assistant', content: response }, { role: 'user', content: 'Search results: ' + results + ' Now answer confidently and directly.' }]);
                const data2 = JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 2048, system: fullSystem, messages: followUp });
                const opts2 = { hostname: 'api.anthropic.com', path: '/v1/messages', method: 'POST', headers: { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data2) } };
                const req2 = https.request(opts2, (res2) => {
                  let body2 = '';
                  res2.on('data', c => body2 += c);
                  res2.on('end', () => {
                    try {
                      const p2 = JSON.parse(body2);
                      const finalResponse = p2.content[0].text;
                      pool.query('INSERT INTO conversations (role, content) VALUES ($1, $2)', ['assistant', finalResponse]).catch(console.error);
                      extractMemories(message, finalResponse);
                      cb(finalResponse);
                    } catch(e) { cb('One moment Sir.'); }
                  });
                });
                req2.on('error', () => cb('One moment Sir.'));
                req2.write(data2);
                req2.end();
              });
            } else {
              pool.query('INSERT INTO conversations (role, content) VALUES ($1, $2)', ['assistant', response]).catch(console.error);
              extractMemories(message, response);
              cb(response);
            }
          } catch(e) { cb('One moment Sir.'); }
        });
      });
      req.on('error', () => cb('One moment Sir.'));
      req.write(data);
      req.end();
    }).catch(() => cb('One moment Sir.'));
}
function sendTelegram(msg) {
  const data = JSON.stringify({ chat_id: TELEGRAM_USER_ID, text: msg });
  const opts = { hostname: 'api.telegram.org', path: '/bot' + TELEGRAM_BOT_TOKEN + '/sendMessage', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } };
  const req = https.request(opts, res => res.on('data', () => {}));
  req.on('error', console.error);
  req.write(data);
  req.end();
}
function cleanForSpeech(text) {
  return text.replace(/^SEND TEXT:.*$/gm, '').replace(/^PLAY MUSIC:.*$/gm, '').replace(/^PLAY SPOTIFY:.*$/gm, '').replace(/^SET ALARM:.*$/gm, '').replace(/^ADD EVENT:.*$/gm, '').replace(/^SEARCH:.*$/gm, '').replace(/^REMINDER:.*$/gm, '').replace(/\*/g, '').replace(/^[-]\s*/gm, '').replace(/[^\x00-\x7F]/g, '').replace(/\n{3,}/g, '\n\n').trim();
}
function parseActions(response) {
  const actions = { action: 'none', contact: null, message: null, song: null, time: null, event: null, spotify: null };
  for (const line of response.split('\n')) {
    if (line.startsWith('SEND TEXT:')) { const p = line.replace('SEND TEXT:', '').trim().split(' - '); actions.action = 'send_text'; actions.contact = p[0] ? p[0].trim() : null; actions.message = p[1] ? p[1].trim() : null; }
    if (line.startsWith('PLAY MUSIC:')) { actions.action = 'play_music'; actions.song = line.replace('PLAY MUSIC:', '').trim(); }
    if (line.startsWith('PLAY SPOTIFY:')) { actions.action = 'play_spotify'; actions.spotify = line.replace('PLAY SPOTIFY:', '').trim(); }
    if (line.startsWith('SET ALARM:')) { actions.action = 'set_alarm'; actions.time = line.replace('SET ALARM:', '').trim(); }
    if (line.startsWith('ADD EVENT:')) { actions.action = 'add_event'; actions.event = line.replace('ADD EVENT:', '').trim(); }
    if (line.startsWith('REMINDER:')) { actions.action = 'set_reminder'; actions.event = line.replace('REMINDER:', '').trim(); }
  }
  return actions;
}
function speak(text, cb) {
  const clean = cleanForSpeech(text);
  if (!clean) { cb(''); return; }
  const data = JSON.stringify({ text: clean, reference_id: VOICE_ID, format: 'mp3', latency: 'normal' });
  const opts = { hostname: 'api.fish.audio', path: '/v1/tts', method: 'POST', headers: { 'Authorization': 'Bearer ' + FISH_API_KEY, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } };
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
          const actions = parseActions(response);
          speak(response, (audio) => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ response, audio, ...actions }));
          });
        });
      } catch(e) { res.writeHead(500); res.end(); }
    });
  }
});
server.listen(PORT, () => console.log('Jarvis online on port ' + PORT));