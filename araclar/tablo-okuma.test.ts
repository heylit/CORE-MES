import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ISTISNA_DOSYASI, depoOkumalari, dosyaOkumalari, istisnalariOku, istisnayaGore } from './tablo-okuma.ts';
import type { Istisna } from './tablo-okuma.ts';

const SAHIPLER = new Map([['ornek_kart', 'malzemeler'], ['kisi', 'kisiler'], ['stok_hareketi', 'stok']]);

test('kural m: modülün sorgular.ts dosyası başka modülün tablosunu FROM ya da JOIN ile okursa satırıyla yakalanır', () => {
  const icerik = [
    'export const a = (db) => db.sorgu(`',
    '  SELECT h.id, k.ad',
    '    FROM stok_hareketi h',
    '    JOIN public.kisi k ON k.id = h.kisi_id',
    '    LEFT JOIN "ornek_kart" c ON c.id = h.kart_id`);',
  ].join('\n');
  const bulunan = dosyaOkumalari('sunucu/moduller/stok/sorgular.ts', icerik, SAHIPLER);
  assert.deepEqual(bulunan.map((o) => [o.satir, o.tablo, o.sahip]), [[4, 'kisi', 'kisiler'], [5, 'ornek_kart', 'malzemeler']]);
});

test('kural m: kendi tablosu, sahibi belirsiz tablo, yorum, alt sorgu ve sorgular.ts dışı dosya yakalanmaz', () => {
  const icerik = [
    "// SELECT * FROM kisi",
    "/* JOIN ornek_kart */",
    "export const a = (db) => db.sorgu('SELECT * FROM stok_hareketi h JOIN sahipsiz_tablo s ON true');",
    "export const b = (db) => db.sorgu('SELECT x FROM (SELECT 1 AS x) t -- JOIN kisi');",
    "export const c = (db) => db.sorgu(`WITH s AS (SELECT 1) SELECT EXTRACT(EPOCH FROM now())`);",
  ].join('\n');
  assert.deepEqual(dosyaOkumalari('sunucu/moduller/stok/sorgular.ts', icerik, SAHIPLER), []);
  const okuyan = "export const a = (db) => db.sorgu('SELECT * FROM kisi');";
  assert.deepEqual(dosyaOkumalari('sunucu/moduller/stok/servis.ts', okuyan, SAHIPLER), [], 'SQL sorgular.ts dışında kural e işidir');
  assert.deepEqual(dosyaOkumalari('sunucu/cekirdek/sorgular.ts', okuyan, SAHIPLER), [], 'çekirdek modül değildir');
  assert.equal(dosyaOkumalari('sunucu/moduller/stok/alt/sorgular.ts', okuyan, SAHIPLER).length, 1, 'alt klasördeki sorgular.ts de modülündür');
});

// Türkçe yorumdaki kesme işareti dizge açmaz: açsaydı arkasındaki kodu yutar, gerçek okuma kaçar ya da satırı kayardı.
test('kural m: kesme işaretli satır ve blok yorumu dizge sayılmaz; arkasındaki okuma doğru satırla yakalanır; büyük harfli ad da', () => {
  const icerik = [
    "// veri sahibin disari.ts'inden alınır",
    "export const a = (db) => db.sorgu('SELECT * FROM kisi');",
    "/* bloktaki disari.ts'inden notu */",
    "export const b = (db) => db.sorgu('SELECT * FROM ornek_kart');",
    "export const c = (db) => db.sorgu('SELECT * FROM Kisi');",
  ].join('\n');
  assert.deepEqual(dosyaOkumalari('sunucu/moduller/stok/sorgular.ts', icerik, SAHIPLER).map((o) => [o.satir, o.tablo]),
    [[2, 'kisi'], [4, 'ornek_kart'], [5, 'kisi']]);
});

test('istisna: dosya ve tablo çifti eşleşirse durdurmaz; listede olup artık okunmayan çift kalkan olarak bildirilir', () => {
  const okumalar = [
    { dosya: 'sunucu/moduller/stok/sorgular.ts', satir: 3, modul: 'stok', tablo: 'kisi', sahip: 'kisiler' },
    { dosya: 'sunucu/moduller/stok/sorgular.ts', satir: 9, modul: 'stok', tablo: 'kisi', sahip: 'kisiler' },
    { dosya: 'sunucu/moduller/stok/sorgular.ts', satir: 12, modul: 'stok', tablo: 'ornek_kart', sahip: 'malzemeler' },
  ];
  const istisnalar: Istisna[] = [
    { dosya: 'sunucu/moduller/stok/sorgular.ts', tablo: 'kisi', kart: '4232' },
    { dosya: 'sunucu/moduller/rota/sorgular.ts', tablo: 'kisi', kart: '4232' },
  ];
  const sonuc = istisnayaGore(okumalar, istisnalar);
  assert.deepEqual(sonuc.yeni.map((o) => o.satir), [12]);
  assert.equal(sonuc.istisnada, 2);
  assert.deepEqual(sonuc.kalkan.map((i) => i.dosya), ['sunucu/moduller/rota/sorgular.ts']);
});

function geciciDepo(): { kok: string; yaz: (yol: string, icerik: string) => void; sil: () => void } {
  const kok = mkdtempSync(join(tmpdir(), 'tablo-okuma-'));
  const yaz = (yol: string, icerik: string): void => {
    mkdirSync(dirname(join(kok, yol)), { recursive: true });
    writeFileSync(join(kok, yol), icerik);
  };
  return { kok, yaz, sil: () => rmSync(kok, { recursive: true, force: true }) };
}

test('istisna dosyası bozuksa sessizce boş sayılmaz', () => {
  const { kok, yaz, sil } = geciciDepo();
  try {
    yaz(ISTISNA_DOSYASI, JSON.stringify({ istisnalar: [{ dosya: 'a', tablo: 'b' }] }));
    assert.throws(() => istisnalariOku(kok), /bozuk/);
    yaz(ISTISNA_DOSYASI, JSON.stringify([]));
    assert.throws(() => istisnalariOku(kok), /bozuk/);
  } finally {
    sil();
  }
});

// Modül adları gerçek katman tablosundandır: sınır aracı tabloda olmayan modülü kural g ile durdurur.
// Sahip haritadaki hesaptır: yazan tek modül, yazan yoksa kuran göçün adındaki modül; ikisi de yoksa denetlenmez.
function ornekDepo(yaz: (yol: string, icerik: string) => void): void {
  yaz('package.json', '{ "type": "module" }\n');
  yaz('sunucu/gocler/20200101000000_malzemeler_tablolar.sql', 'CREATE TABLE malzemeler_kart (id int);\nCREATE TABLE ortak_not (id int);\n');
  yaz('sunucu/gocler/20200101000100_genel_ek.sql', 'CREATE TABLE adsiz_tablo (id int);\n');
  yaz('sunucu/moduller/malzemeler/sorgular.ts', "export const a = (db) => db.sorgu('SELECT * FROM malzemeler_kart');\n");
  yaz('sunucu/moduller/stok/sorgular.ts', [
    "export const a = (db) => db.sorgu('INSERT INTO ortak_not (id) VALUES (1)');",
    "export const b = (db) => db.sorgu('SELECT * FROM ortak_not n JOIN malzemeler_kart b ON true JOIN adsiz_tablo t ON true');",
  ].join('\n'));
}

test('depo: sahip göç adından ya da tek yazandan; belirsiz sahipli tablo yakalanmaz', async () => {
  const { kok, yaz, sil } = geciciDepo();
  try {
    ornekDepo(yaz);
    const { dosyaSayisi, okumalar } = await depoOkumalari(kok);
    assert.equal(dosyaSayisi, 2);
    assert.deepEqual(okumalar.map((o) => [o.dosya, o.satir, o.tablo, o.sahip]), [['sunucu/moduller/stok/sorgular.ts', 2, 'malzemeler_kart', 'malzemeler']],
      'ortak_not malzemeler göçünde kurulsa da tek yazanı stok: sahibi stok');
  } finally {
    sil();
  }
});

test('sınır aracı: yeni okuma çıkış 1 ve satırıyla; istisnadaki geçer; kalkan istisna bildirilir ama durdurmaz', () => {
  const { kok, yaz, sil } = geciciDepo();
  try {
    ornekDepo(yaz);
    for (const ad of ['sinir-denetimi.ts', 'saat-denetimi.ts', 'tablo-okuma.ts', 'tablo-sahipligi.ts']) {
      mkdirSync(join(kok, 'araclar'), { recursive: true });
      copyFileSync(fileURLToPath(new URL(`./${ad}`, import.meta.url)), join(kok, 'araclar', ad));
    }
    const kos = () => spawnSync(process.execPath, [join(kok, 'araclar/sinir-denetimi.ts')], { cwd: kok, encoding: 'utf8' });

    const ilk = kos();
    assert.equal(ilk.status, 1);
    assert.match(ilk.stderr, /sunucu\/moduller\/stok\/sorgular\.ts:2 \[kural m\] stok modülü malzemeler modülünün tablosunu okuyor \(malzemeler_kart\)/);
    assert.match(ilk.stdout, /Tablo okuma denetimi \(kural m\): 2 sorgu dosyası, 1 ihlal, 0 istisnada\./);

    const istisna = (liste: Istisna[]) => { yaz(ISTISNA_DOSYASI, JSON.stringify({ istisnalar: liste })); };
    istisna([{ dosya: 'sunucu/moduller/stok/sorgular.ts', tablo: 'malzemeler_kart', kart: '4232' }]);
    const ikinci = kos();
    assert.equal(ikinci.status, 0, ikinci.stderr);
    assert.match(ikinci.stdout, /0 ihlal, 1 istisnada\./);

    istisna([
      { dosya: 'sunucu/moduller/stok/sorgular.ts', tablo: 'malzemeler_kart', kart: '4232' },
      { dosya: 'sunucu/moduller/stok/sorgular.ts', tablo: 'kisi', kart: '4232' },
    ]);
    const ucuncu = kos();
    assert.equal(ucuncu.status, 0, ucuncu.stderr);
    assert.match(ucuncu.stdout, /Tablo okuma istisnası kalktı \(araclar\/tablo-okuma-istisna\.json düşürülebilir\): sunucu\/moduller\/stok\/sorgular\.ts kisi/);
  } finally {
    sil();
  }
});
