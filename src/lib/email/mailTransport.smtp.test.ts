import { createServer } from 'net';
import { describe, expect, it } from 'vitest';
import { buildTransporter } from './mailTransport';

/** A bare-bones SMTP listener that records the message it receives. */
function smtpSink(): Promise<{ port: number; received: Promise<string>; close: () => void }> {
  return new Promise((resolve) => {
    let done!: (data: string) => void;
    const received = new Promise<string>((r) => { done = r; });
    const server = createServer((sock) => {
      let data = '';
      let inData = false;
      sock.write('220 sink ESMTP\r\n');
      sock.on('data', (buf) => {
        for (const line of buf.toString().split('\r\n')) {
          if (inData) {
            if (line === '.') { inData = false; sock.write('250 queued\r\n'); done(data); } else data += line + '\n';
          } else if (/^(EHLO|HELO)/i.test(line)) sock.write('250 sink\r\n');
          else if (/^(MAIL|RCPT)/i.test(line)) sock.write('250 ok\r\n');
          else if (/^DATA/i.test(line)) { inData = true; sock.write('354 go\r\n'); }
          else if (/^QUIT/i.test(line)) { sock.write('221 bye\r\n'); sock.end(); }
        }
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      resolve({ port, received, close: () => server.close() });
    });
  });
}

describe('SMTP transport', () => {
  it('delivers a mail through a configured SMTP server', async () => {
    const sink = await smtpSink();
    const t = await buildTransporter({
      provider: 'SMTP', source: 'database', from: 'HR <hr@x.com>',
      smtp: { host: '127.0.0.1', port: sink.port, secure: false, user: null, password: null },
    });
    await t.sendMail({ from: 'HR <hr@x.com>', to: 'cand@x.com', subject: 'Offer letter', text: 'Welcome aboard' });
    const body = await sink.received;
    expect(body).toContain('Subject: Offer letter');
    expect(body).toContain('To: cand@x.com');
    sink.close();
  });
});
