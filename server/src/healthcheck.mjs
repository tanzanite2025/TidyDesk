import http from 'node:http';

const port =
  process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 8787;

const req = http.get(
  {
    hostname: '127.0.0.1',
    port,
    path: '/health',
    timeout: 3000
  },
  res => {
    let raw = '';
    res.setEncoding('utf8');
    res.on('data', chunk => {
      raw += chunk;
    });
    res.on('end', () => {
      try {
        const parsed = JSON.parse(raw);
        if (res.statusCode === 200 && parsed?.ok === true) {
          process.exit(0);
        }
        console.error(`[TIDYDESK-HEALTH] Unexpected response (${res.statusCode}): ${raw}`);
        process.exit(1);
      } catch (err) {
        console.error('[TIDYDESK-HEALTH] Invalid health JSON:', err);
        process.exit(1);
      }
    });
  }
);

req.on('timeout', () => {
  req.destroy(new Error('Healthcheck timed out after 3000ms'));
});

req.on('error', err => {
  console.error('[TIDYDESK-HEALTH] Request failed:', err.message);
  process.exit(1);
});
