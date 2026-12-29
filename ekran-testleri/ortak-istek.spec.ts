import { createServer, type AddressInfo } from 'node:net';
import { expect, test } from './ortak.ts';

// Sunucunun okumadan kapattığı sokete giden istek yeniden gönderilir (ortak.ts); yoksa araya giren test arada bir ECONNRESET ile düşer.
test('araya giren isteğin soketi kapanırsa istek yeniden gider', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) !== 1280, 'genişlikle ilgisi yok');
  let gelen = 0;
  const sunucu = createServer((c) => {
    c.on('error', () => { /* kapanan soket */ });
    c.on('data', () => {
      gelen += 1;
      if (gelen === 1) c.resetAndDestroy();
      else c.end('HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-length: 5\r\nconnection: close\r\n\r\ntamam');
    });
  });
  await new Promise<void>((bitti) => { sunucu.listen(0, '127.0.0.1', bitti); });
  try {
    await page.route('**/hedef', async (r) => { await r.fulfill({ response: await r.fetch() }); });
    await page.goto(`http://127.0.0.1:${String((sunucu.address() as AddressInfo).port)}/hedef`);
    await expect(page.locator('body')).toHaveText('tamam');
    expect(gelen).toBe(2);
  } finally {
    sunucu.close();
  }
});
