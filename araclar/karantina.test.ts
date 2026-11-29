import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { depodaAdGecenSunucuTestleri, depoDosyasiOku, dugumAtlamaArgv, karantinaBul, karantinaCoz, karantinaDenetle, karantinaOku, type KarantinaSatiri, YASAK } from './karantina.ts';
import { sunucuTestArgv } from './test-sunucu.ts';

const DOSYALAR: Record<string, string> = {
  'sunucu/moduller/stok/stok.test.ts': "test('sayım kuyruğu sırayla işlenir', () => {});\ntest('başka test', () => {});",
  'ekran-testleri/stok.spec.ts': "test('Fabrika Haritası çizilir', async () => {});",
};
const oku = (yol: string): string | null => DOSYALAR[yol] ?? null;
const satir = (ek: Partial<KarantinaSatiri> = {}): KarantinaSatiri => ({
  dosya: 'sunucu/moduller/stok/stok.test.ts', test: 'sayım kuyruğu sırayla işlenir', kart: '3850', neden: 'paralel dosyada kilit bekliyor', eklendi: '2026-11-29', ...ek,
});

describe('karantina listesi (3849 a)', () => {
  test('depodaki liste geçerli', () => {
    assert.deepEqual(karantinaDenetle(karantinaOku(), depoDosyasiOku), []);
  });

  test('düzgün satır geçer, bulunur', () => {
    assert.deepEqual(karantinaDenetle([satir(), satir({ dosya: 'ekran-testleri/stok.spec.ts', test: 'Fabrika Haritası çizilir' })], oku), []);
    assert.equal(karantinaBul([satir()], 'sunucu/moduller/stok/stok.test.ts', 'sayım kuyruğu sırayla işlenir')?.kart, '3850');
    assert.equal(karantinaBul([satir()], 'sunucu/moduller/stok/stok.test.ts', 'başka test'), null);
  });

  test('kart numarası zorunlu ve biçimli', () => {
    assert.match(karantinaDenetle([satir({ kart: '' })], oku).join('\n'), /"kart" boş olamaz/);
    assert.match(karantinaDenetle([satir({ kart: 'yok' })], oku).join('\n'), /kart numarası "yok" geçersiz/);
    assert.deepEqual(karantinaDenetle([satir({ kart: '3850-2' })], oku), []);
    const { kart: _, ...kartsiz } = satir();
    assert.match(karantinaDenetle([kartsiz], oku).join('\n'), /"kart" boş olamaz/);
  });

  test('neden ve tarih zorunlu, bilinmeyen alan yok', () => {
    assert.match(karantinaDenetle([satir({ neden: ' ' })], oku).join('\n'), /"neden" boş olamaz/);
    assert.match(karantinaDenetle([satir({ eklendi: '29.11.2026' })], oku).join('\n'), /YYYY-AA-GG/);
    assert.match(karantinaDenetle([{ ...satir(), sure: '1 hafta' }], oku).join('\n'), /bilinmeyen alan sure/);
  });

  test('yetki, göç ve para testleri giremez', () => {
    for (const ad of ['izinsiz hesap 403 alır', 'yetkisi olmayan göremez', 'göç geri alınır', 'para birimi çevrilir', 'fiyat güncellenir', 'ödeme kaydı', 'fatura kesilir']) {
      assert.match(karantinaDenetle([satir({ test: ad })], oku).join('\n'), /yetki, göç ya da para testi/, ad);
    }
    assert.match(karantinaDenetle([satir({ dosya: 'sunucu/moduller/finans/kayit.test.ts' })], oku).join('\n'), /yetki, göç ya da para/);
    assert.match(karantinaDenetle([satir({ dosya: 'sunucu/gocler/goc.test.ts' })], oku).join('\n'), /yetki, göç ya da para/);
    // Benzer harfler yasak sayılmaz: paralel, tutarlı, parça.
    for (const ad of ['paralel dosyada sırayla', 'tutarlı sonuç verir', 'parça sayısı']) assert.ok(!YASAK.test(ad), ad);
  });

  test('test silinmez: dosya ve ad dosyada durmalı', () => {
    assert.match(karantinaDenetle([satir({ dosya: 'sunucu/yok.test.ts' })], oku).join('\n'), /sunucu\/yok\.test\.ts yok/);
    assert.match(karantinaDenetle([satir({ test: 'adı değişmiş test' })], oku).join('\n'), /içinde geçmiyor/);
    assert.match(karantinaDenetle([satir({ dosya: 'sunucu/moduller/stok/kurallar.ts' })], oku).join('\n'), /test dosyası olmalı/);
    assert.match(karantinaDenetle([satir({ dosya: 'sunucu\\moduller\\stok\\stok.test.ts' })], oku).join('\n'), /test dosyası olmalı/);
  });

  test('sunucu testinin adı başka sunucu test dosyasında da geçiyorsa reddedilir (node adla atlar)', () => {
    const ikinci = (ad: string) => ['sunucu/moduller/stok/stok.test.ts', 'sunucu/moduller/yetki/yetki.test.ts'].filter(() => ad.length > 0);
    assert.match(karantinaDenetle([satir()], oku, ikinci).join('\n'), /başka sunucu test dosyasında da geçiyor \(sunucu\/moduller\/yetki\/yetki\.test\.ts\)/);
    assert.deepEqual(karantinaDenetle([satir()], oku, () => ['sunucu/moduller/stok/stok.test.ts']), []);
    // İstemci ve ekran testleri dosyayla atlanır; ad tekliği aranmaz.
    assert.deepEqual(karantinaDenetle([satir({ dosya: 'ekran-testleri/stok.spec.ts', test: 'Fabrika Haritası çizilir' })], oku, ikinci), []);
  });

  test('depoda ad arama gerçek dosyaları bulur', () => {
    assert.deepEqual(depodaAdGecenSunucuTestleri('depoda ad arama gerçek dosyaları bulur'), ['araclar/karantina.test.ts']);
  });

  test('aynı test iki kez yazılmaz', () => {
    assert.match(karantinaDenetle([satir(), satir()], oku).join('\n'), /iki kez/);
  });

  test('biçimi bozuk liste durur', () => {
    assert.throws(() => karantinaCoz('[]'), /satirlar/);
    assert.deepEqual(karantinaCoz('{ "satirlar": [] }'), []);
  });
});

describe('sunucu testlerinde atlama', () => {
  const gecici = mkdtempSync(join(tmpdir(), 'tmiv2-karantina-'));
  after(() => { rmSync(gecici, { recursive: true, force: true }); });

  test('yalnız sunucu ve araç testleri desene girer; ad kaçırılır', () => {
    const argv = dugumAtlamaArgv([satir({ test: 'a.b (c)' }), satir({ dosya: 'istemci/src/x.test.ts' }), satir({ dosya: 'ekran-testleri/stok.spec.ts' })]);
    assert.deepEqual(argv, ['--test-skip-pattern=/^a\\.b \\(c\\)$/']);
    assert.ok(sunucuTestArgv(null, false, null, null, [satir()]).includes(dugumAtlamaArgv([satir()])[0] ?? ''));
    assert.ok(!sunucuTestArgv(null).some((a) => a.startsWith('--test-skip-pattern')));
  });

  test('desen adın tamamını tutar: adı onunla biten ya da onu içeren yetki testi atlanmaz', () => {
    const dosya = join(gecici, 'tam-ad.test.ts');
    writeFileSync(dosya, [
      "import { describe, test } from 'node:test';",
      "test('kayıt geçer', () => { throw new Error('koşmamalıydı'); });",
      "describe('grup', () => { test('kayıt geçer', () => { throw new Error('koşmamalıydı'); }); });",
      "test('yetki: operatör 403 kayıt geçer', () => {});",
      "test('kayıt geçer ve daha', () => {});",
      "test('xkayıt geçer', () => {});",
    ].join('\n'));
    const kosu = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...dugumAtlamaArgv([satir({ test: 'kayıt geçer' })]), dosya],
      { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
    assert.equal(kosu.status, 0, kosu.stdout + kosu.stderr);
    assert.match(kosu.stdout, /ok \d+ - yetki: operatör 403 kayıt geçer/);
    assert.match(kosu.stdout, /# pass 3/);
  });

  test('karantinadaki test koşmaz, describe içindeki de; komşusu koşar', () => {
    const dosya = join(gecici, 'ornek.test.ts');
    writeFileSync(dosya, [
      "import { describe, test } from 'node:test';",
      "test('kararsız (1)', () => { throw new Error('koşmamalıydı'); });",
      "describe('grup', () => { test('iç kararsız', () => { throw new Error('koşmamalıydı'); }); test('komşu', () => {}); });",
      "test('kararsız (1) değil', () => {});",
    ].join('\n'));
    const argv = dugumAtlamaArgv([satir({ test: 'kararsız (1)' }), satir({ test: 'iç kararsız' })]);
    const kosu = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...argv, dosya], { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
    assert.equal(kosu.status, 0, kosu.stdout + kosu.stderr);
    assert.match(kosu.stdout, /# pass 2/);
    assert.match(kosu.stdout, /# fail 0/);
  });
});
