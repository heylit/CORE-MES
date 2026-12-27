import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { Db } from '#cekirdek/db.ts';
import { DIS_KAPANIS_MADDELERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bag, kablola, sunucununBaglari } from './kablolama.ts';
import { emirIptalBildir } from './moduller/uretim-emirleri/emir-olaylari.ts';
import { kapanisCozucusuKaydet } from './moduller/uretim-emirleri/kapanis.ts';
import { logodaCariAra } from './moduller/musteri-tedarikci/servis.ts';
import { alternatifCozuculeriBagli } from './moduller/uretim-emirleri/disari.ts';
import { sevkiyatGunuCozucusuKaydet } from './moduller/idari-isler/disari.ts';
import { idariAracinSevkiyatGunleri } from './moduller/sevkiyat/disari.ts';

// Dinleyicinin koştuğu, gönderdiği sorgulardan anlaşılır: sahte bağlantı her sorguyu sayar, boş sonuç döner.
function sayanDb(): { db: Db; sayi: () => number } {
  let n = 0;
  return {
    db: { sorgu: async () => { n++; return []; }, tek: async () => { n++; return null; } },
    sayi: () => n,
  };
}

const OLAY = { uretimEmriId: 1, kisiId: 1 };

// Bağ dosyası eklenip birleşime yazılmazsa o modülün bağları sessizce kurulmazdı.
test('sunucununBaglari: sunucu/kablolama/ altındaki her *Baglari() birleşimdedir', async () => {
  const klasor = join(import.meta.dirname, 'kablolama');
  const parcalar: string[] = [];
  for (const dosya of readdirSync(klasor).filter((d) => d.endsWith('.ts')).sort()) {
    const modul = await import(pathToFileURL(join(klasor, dosya)).href) as Record<string, unknown>;
    for (const [ad, deger] of Object.entries(modul)) {
      if (ad.endsWith('Baglari') && typeof deger === 'function') parcalar.push(...(deger as () => { ad: string }[])().map((b) => b.ad));
    }
  }
  assert.ok(parcalar.length > 0, 'bağ dosyası bulunamadı');
  assert.deepEqual(sunucununBaglari().map((b) => b.ad).sort(), parcalar.sort());
});

test('kablola: emir iptali stoğa ulaşır; ikinci çağrı dinleyiciyi ikiler değil', async () => {
  kablola();
  const ilk = sayanDb();
  await emirIptalBildir(ilk.db, OLAY);
  assert.ok(ilk.sayi() > 0, 'stok dinleyicisi koşmadı');

  kablola();
  const ikinci = sayanDb();
  await emirIptalBildir(ikinci.db, OLAY);
  assert.equal(ikinci.sayi(), ilk.sayi());
});

test('kablolanmadan bütün modüller yüklenince hiçbir dinleyici kendiliğinden kaydolmaz', () => {
  const url = (yol: string): string => pathToFileURL(join(import.meta.dirname, yol)).href;
  const betik = `
    const { modulBasinaUclar } = await import(${JSON.stringify(url('cekirdek/uygulama.ts'))});
    const { emirIptalBildir } = await import(${JSON.stringify(url('moduller/uretim-emirleri/emir-olaylari.ts'))});
    await modulBasinaUclar();
    let n = 0;
    const db = { sorgu: async () => { n++; return []; }, tek: async () => { n++; return null; } };
    await emirIptalBildir(db, ${JSON.stringify(OLAY)});
    console.log('SORGU=' + n);`;
  const kos = spawnSync(process.execPath, ['--import', './araclar/ortam-yukle-goc.ts', '--input-type=module', '-e', betik], {
    cwd: join(import.meta.dirname, '..'), encoding: 'utf8',
  });
  assert.equal(kos.status, 0, kos.stderr);
  assert.match(kos.stdout, /^SORGU=0$/m);
});

test('sunucunun bütün bağlarının iki ucu da çalışma anında var', () => {
  assert.deepEqual(sunucununBaglari().filter((b) => b.eksik).map((b) => b.ad), []);
});

// 4280 D6a (Risk q3): çözücü bağlanmazsa PPAP uyarısı ve koşula uymayan sipariş satırı sessizce çıkmazdı.
test('kablola: emirde alternatif seçiminin stok, PPAP ve satın alma çözücüleri bağlıdır', () => {
  kablola();
  assert.deepEqual(alternatifCozuculeriBagli(), { kullanim: true, ppap: true, siparis: true });
});

test('kablola: müşteri-tedarikçinin Logo cari araması logo modülüne ulaşır (2118); ayar kapalıyken köprüye gitmez', async () => {
  kablola();
  const { db, sayi } = sayanDb();
  const c = await logodaCariAra(db, { id: 1, ad: 'Deneme', islemler: [] }, 'DEN');
  assert.equal(c.durum, 'kapali');
  assert.match(c.ileti ?? '', /Sistem Ayarları/);
  assert.ok(sayi() > 0, 'logo ayarı okunmadı');
});

// Çözücüsü henüz yazılmamış maddeler (1214 G1 d). Çözücü gelince bağı eklenir ve buradan çıkar; çıkmazsa test kırılır.
const KAPANIS_BEKLEYEN: readonly string[] = [];

test('kablola: çözücüsü olan her dış kapanış maddesi kayıtlı, bekleyenler kayıtsız (1214 Y-1)', () => {
  kablola();
  const kayitli: string[] = [];
  for (const m of DIS_KAPANIS_MADDELERI) {
    // Kayıt önceki çözücüyü döner; aynısı geri konur, kablolanmış durum bozulmaz.
    const onceki = kapanisCozucusuKaydet(m, null);
    kapanisCozucusuKaydet(m, onceki);
    if (onceki !== null) kayitli.push(m);
  }
  assert.deepEqual(kayitli, DIS_KAPANIS_MADDELERI.filter((m) => !KAPANIS_BEKLEYEN.includes(m)));
});

test('plan, kâr riski için üretim emrinin malzeme maliyetini proje maliyetten alır (227 a)', () => {
  assert.ok(sunucununBaglari().some((b) => b.ad === 'üretim emri malzeme maliyeti -> plan'));
});

test('genel gider, projede sayılan belgeleri proje maliyetten alır (2594 b)', () => {
  assert.ok(sunucununBaglari().some((b) => b.ad === 'projede sayılan belgeler -> finans genel gider'));
});

test('genel gider personel bileşenleri İK\'dan gelir (2647 a, 2659)', () => {
  const adlar = sunucununBaglari().map((b) => b.ad);
  assert.ok(adlar.includes('İK dolaylı personel -> finans genel gider'));
  assert.ok(adlar.includes('İK emilmeyen doğrudan işçilik -> finans genel gider'));
});

test('genel gider, emirsiz stok çıkışı tutarını stoktan alır (2623 a, 2594 b)', () => {
  assert.ok(sunucununBaglari().some((b) => b.ad === 'emirsiz stok çıkışı -> finans genel gider'));
});

test('815: müşteri sınıfı plana girmez; plan müşteri kartından sınıf okumaz', () => {
  assert.ok(!sunucununBaglari().some((b) => b.ad === 'müşteri sınıfı -> plan'));
});

test('bir bağ eksikse kablola hata atar ve hiçbir bağı kurmaz', () => {
  const url = (yol: string): string => pathToFileURL(join(import.meta.dirname, yol)).href;
  const betik = `
    const { bag, kablola } = await import(${JSON.stringify(url('kablolama.ts'))});
    let kurulan = 0;
    const kur = () => { kurulan++; };
    try {
      kablola([bag('tam', kur, () => undefined), bag('eksik bağ', kur, undefined)]);
      console.log('HATA=yok');
    } catch (h) { console.log('HATA=' + h.message); }
    console.log('KURULAN=' + kurulan);`;
  const kos = spawnSync(process.execPath, ['--import', './araclar/ortam-yukle-goc.ts', '--input-type=module', '-e', betik], {
    cwd: join(import.meta.dirname, '..'), encoding: 'utf8',
  });
  assert.equal(kos.status, 0, kos.stderr);
  assert.match(kos.stdout, /^HATA=Modüller arası bağ eksik: eksik bağ$/m);
  assert.match(kos.stdout, /^KURULAN=0$/m);
  assert.throws(() => kablola([bag('eksik bağ', undefined, () => undefined)]), /bağ eksik: eksik bağ/);
});

test('kablola: araç görevi uyarısı aracın sevkiyattaki onaylı günlerini sevkiyattan okur (5276)', () => {
  kablola();
  const bagli = sevkiyatGunuCozucusuKaydet(null);
  sevkiyatGunuCozucusuKaydet(bagli);
  assert.equal(bagli, idariAracinSevkiyatGunleri);
});
