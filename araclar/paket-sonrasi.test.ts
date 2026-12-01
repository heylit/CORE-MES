import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import {
  PAKET_SONRASI_DOSYASI, PAKET_SONRASI_SURESI_MS, paketSonrasiKos, paketSonrasiKossunMu, paketSonrasiPlani, sureliCalistir, type PaketSonrasiDisi,
} from './guncelleyici.ts';
import { paketSonrasi } from './paket-sonrasi.ts';

const KOK = fileURLToPath(new URL('../', import.meta.url));

describe('4110: paket sonrası adımlar yeni sürümün kodundan koşar', () => {
  test('yeni sürüm klasörü dosyayı taşıyorsa ayrı süreç planı, taşımıyorsa null (eski davranış)', () => {
    const klasor = join('ORN', 'surumler', 'abc');
    const beklenen = join(klasor, 'araclar', 'paket-sonrasi.ts');
    assert.deepEqual(paketSonrasiPlani(klasor, '2099.01.01-1', (y) => y === beklenen),
      ['--import', './araclar/ortam-yukle.ts', PAKET_SONRASI_DOSYASI, '2099.01.01-1']);
    assert.equal(paketSonrasiPlani(klasor, '2099.01.01-1', () => false), null);
  });

  test('plan bu depodaki giriş dosyasını gerçekten koşar; ayar yoksa Logo yardımcısına dokunmaz', () => {
    const plan = paketSonrasiPlani(KOK, '2099.01.01-1', () => true) ?? [];
    const env = Object.fromEntries(Object.entries(process.env).filter(([ad]) => !ad.toUpperCase().startsWith('TMIV2_')));
    const s = spawnSync(process.execPath, plan, { cwd: KOK, env: { ...env, TMIV2_ORTAM: 'test' }, encoding: 'utf8', timeout: 60_000 });
    assert.equal(s.status, 0, s.stderr);
    assert.match(s.stdout, /Logo yardımcısı: atlandi\. TMIV2_LOGO_YARDIMCI_KURULUM tanımlı değil/);
  });

  test('yardımcı adımı hata atarsa paket sonrası düşmez, satır hata der', async () => {
    const satirlar = await paketSonrasi({}, 'ORN', '2099.01.01-1', () => Promise.reject(new Error('ORN bozuldu')));
    assert.deepEqual(satirlar, ['Logo yardımcısı: hata. ORN bozuldu']);
    const iyi = await paketSonrasi({}, 'ORN', '2099.01.01-1', async () => ({ sonuc: 'guncellendi', ileti: 'Logo yardımcısı yenilendi.' }));
    assert.deepEqual(iyi, ['Logo yardımcısı: guncellendi. Logo yardımcısı yenilendi.']);
  });

  // Güncelleyicinin paket sonrası bağlantısı: hangi yol, hangi klasör, hangi ortam; hata dışarı çıkmaz.
  function sahteDis(o: { dosyaVar: boolean; cocukHata?: boolean; icerdeHata?: boolean }) {
    const cagrilar: { komut: string; argumanlar: readonly string[]; cwd: string; env: NodeJS.ProcessEnv; sureMs: number }[] = [];
    const icerde: string[] = [];
    const satirlar: string[] = [];
    const d: PaketSonrasiDisi = {
      varMi: () => o.dosyaVar,
      calistir: async (komut, argumanlar, secenek, sureMs) => {
        cagrilar.push({ komut, argumanlar, cwd: secenek.cwd, env: secenek.env, sureMs });
        if (o.cocukHata) throw new Error('çıkış kodu 1');
      },
      icerde: async (klasor) => {
        icerde.push(klasor);
        if (o.icerdeHata) throw new Error('ORN eski yol bozuldu');
        return { sonuc: 'guncel', ileti: 'Logo yardımcısı zaten bu paketin kaynağından.' };
      },
      yaz: (satir) => { satirlar.push(satir); },
    };
    return { d, cagrilar, icerde, satirlar };
  }
  const YENI = join('ORN', 'surumler', 'yeni');
  const ENV = { PATH: '/orn/bin', TMIV2_LOGO_KOPRU_ANAHTARI: 'orn-anahtar' };

  test('dosya varsa yeni sürümün kodu süreli çocuk süreçle koşar: çalışma klasörü yeni sürüm, .env varken TMIV2_ süzülür', async () => {
    const s = sahteDis({ dosyaVar: true });
    await paketSonrasiKos(YENI, '2099.01.01-1', ENV, true, s.d);
    assert.equal(s.cagrilar.length, 1);
    assert.equal(s.icerde.length, 0, 'eski yol koşmadı');
    const c = s.cagrilar[0]!;
    assert.equal(c.komut, process.execPath);
    assert.deepEqual(c.argumanlar, ['--import', './araclar/ortam-yukle.ts', PAKET_SONRASI_DOSYASI, '2099.01.01-1']);
    assert.equal(c.cwd, YENI);
    assert.equal(c.sureMs, PAKET_SONRASI_SURESI_MS);
    assert.deepEqual(c.env, { PATH: '/orn/bin' });
    const envsiz = sahteDis({ dosyaVar: true });
    await paketSonrasiKos(YENI, '2099.01.01-1', ENV, false, envsiz.d);
    assert.deepEqual(envsiz.cagrilar[0]?.env, ENV, '.env yoksa değişkenler süreç ortamından geçer');
  });

  test('dosya yoksa (eski paket) adım bu güncelleyicinin kodundan koşar', async () => {
    const s = sahteDis({ dosyaVar: false });
    await paketSonrasiKos(YENI, '2099.01.01-1', ENV, true, s.d);
    assert.equal(s.cagrilar.length, 0);
    assert.deepEqual(s.icerde, [YENI]);
    assert.deepEqual(s.satirlar, ['Logo yardımcısı: guncel. Logo yardımcısı zaten bu paketin kaynağından.']);
  });

  test('(ret) çocuk süreç ya da eski yol hata verirse güncelleyiciye taşmaz, yalnız satır yazılır', async () => {
    const c = sahteDis({ dosyaVar: true, cocukHata: true });
    await paketSonrasiKos(YENI, '2099.01.01-1', ENV, true, c.d);
    assert.deepEqual(c.satirlar, ['Paket sonrası adımlar: çıkış kodu 1']);
    const e = sahteDis({ dosyaVar: false, icerdeHata: true });
    await paketSonrasiKos(YENI, '2099.01.01-1', ENV, true, e.d);
    assert.deepEqual(e.satirlar, ['Logo yardımcısı: hata. ORN eski yol bozuldu']);
  });

  test('yalnız kurulan pakette koşar; başarısız ya da geri alınan pakette yardımcıya dokunulmaz', () => {
    assert.equal(paketSonrasiKossunMu('kuruldu'), true);
    for (const s of ['basarisiz', 'geri-alindi']) assert.equal(paketSonrasiKossunMu(s), false, s);
  });

  test('(ret) asılı kalan süreç süre dolunca durdurulur, güncelleyici beklemez', async () => {
    const klasor = mkdtempSync(join(tmpdir(), 'orn-paket-sonrasi-'));
    try {
      const iz = join(klasor, 'yasadi.txt');
      const betik = `setTimeout(() => { require('node:fs').writeFileSync(${JSON.stringify(iz)}, 'x'); }, 1500)`;
      await assert.rejects(sureliCalistir(process.execPath, ['-e', betik], { cwd: KOK, env: process.env }, 300), /dakikada bitmedi, durduruldu/);
      await new Promise((coz) => setTimeout(coz, 2500));
      assert.equal(existsSync(iz), false, 'süre dolan süreç gerçekten durduruldu');
    } finally {
      rmSync(klasor, { recursive: true, force: true });
    }
    await sureliCalistir(process.execPath, ['-e', ''], { cwd: KOK, env: process.env }, 10_000);
    await assert.rejects(sureliCalistir(process.execPath, ['-e', 'process.exit(3)'], { cwd: KOK, env: process.env }, 10_000), /çıkış kodu 3/);
  });
});
