import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { EK_HESAPLAR, HESAPLAR } from '../../hesaplar.ts';

const KOK = join(import.meta.dirname, '..', '..', '..');

// Turlar kapıyı TMIV2_ARAYUZ_PORT'tan alır; iki sürüm ayrı kapılarda yan yana koşar. Ortak oturum kurulumu da o kapıya girmeli:
// 4101'deki başka sunucuya girerse hesapları kilitler ya da turun oturumları geçersiz kalır.
for (const tur of ['tiklama']) {
  test(`${tur} turunun oturum kurulumu TMIV2_ARAYUZ_PORT kapısına girer`, async () => {
    const girenler: string[] = [];
    const sunucu = createServer((istek, cevap) => {
      let govde = '';
      istek.on('data', (p: Buffer) => { govde += p.toString(); }).on('end', () => {
        if (istek.url === '/api/oturum/giris') girenler.push((JSON.parse(govde) as { kullaniciAdi: string }).kullaniciAdi);
        cevap.setHeader('content-type', 'application/json').end(JSON.stringify({ kullanici: { id: 1 } }));
      });
    });
    await new Promise<void>((r) => { sunucu.listen(0, '127.0.0.1', r); });
    const gecici = mkdtempSync(join(tmpdir(), 'tmiv2-oturum-kapisi-'));
    try {
      mkdirSync(join(gecici, 'tmiv2-ekran'));
      writeFileSync(join(gecici, 'tmiv2-ekran', 'hesaplar.json'), JSON.stringify({ parola: 'ornek' }));
      // CI yokken yapılandırma açık sunucuyu kullanır; veritabanı gerekmez.
      const { CI: _ci, ...ortam } = process.env;
      const surec = spawn(process.execPath, [join('node_modules', '@playwright', 'test', 'cli.js'), 'test', '-c', `ekran-testleri/benzetim/${tur}`, '--project=oturum'], {
        cwd: KOK, stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...ortam, TMIV2_ORTAM: 'test', TMIV2_PG_DATABASE: 'tmiv2_robot', TMIV2_EKRAN_YALITIM: '', TMPDIR: gecici, TMP: gecici, TEMP: gecici,
          TMIV2_ARAYUZ_PORT: String((sunucu.address() as AddressInfo).port),
        },
      });
      let cikti = '';
      for (const akis of [surec.stdout, surec.stderr]) akis.setEncoding('utf8').on('data', (p: string) => { cikti += p; });
      const kod = await new Promise<number | null>((r) => { surec.once('close', r); });
      assert.equal(kod, 0, cikti.slice(-1_500));
      assert.deepEqual(girenler, [...HESAPLAR, ...EK_HESAPLAR]);
    } finally {
      sunucu.close();
      rmSync(gecici, { recursive: true, force: true });
    }
  });
}
