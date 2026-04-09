const http = require('http');
const { exec } = require('child_process');
const https = require('https');
const fs = require('fs');
const FISH_API_KEY = 'f6836d3acb364ee5b3250ddecf008448';
const VOICE_ID = '88b183bfbdda44a09ad4474712b967f4';
function speak(text, callback) {
  const clean = text
    .replace(/\*/g, '')
    .replace(/^[-•]\s*/gm, '')
    .replace(/#{1,6}\s/g, '')
    .replace(/[^\x00-\x7F]/g, '')
    .trim();
  const data = JSON.stringify({
    text: clean,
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
      const filePath = '/tmp/jarvis-response.mp3';
      fs.writeFileSync(filePath, buffer);
      exec(`afplay ${filePath}`);
      const base64 = buffer.toString('base64');
      if (callback) callback(base64);
    });
  });
  req.on('error', (e) => console.error(e));
  req.write(data);
  req.end();
} const server = http.createServer((req, res) => {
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
      const escaped = message.replace(/"/g, '\\"');
      const cmd = `openclaw agent --to 8764885885 --message "${escaped}" --channel telegram`;
      exec(cmd, (err, stdout) => {
        const response = stdout.trim();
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
server.listen(18790, '0.0.0.0', () => {
  console.log('Jarvis bridge running on port 18790');
});
