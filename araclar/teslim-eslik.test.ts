import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLIK_TABLOSU, eslikAdimlari } from './teslim-eslik.ts';
import type { EslikSatiri } from './teslim-eslik.ts';
import { testPlani, veritabanisizMi } from './teslim-vt.ts';

const KOK = fileURLToPath(new URL('../', import.meta.url));
const hicbiri = (): boolean => false;
const icerik = (harita: Record<string, string>) => (y: string): string | null => harita[y] ?? null;
const adlar = (dosyalar: string[], oku: (y: string) => string | null = () => null, varMi: (y: string) => boolean = () => true): string[] =>
  testPlani(dosyalar, varMi, false, [], oku).map((a) => a.ad);
const eslikleri = (ad: string[]): string[] => ad.filter((a) => a.startsWith('eşlik '));

const RESTRICT_GOC = 'sunucu/gocler/20261207000000_ornek.sql';
const RESTRICT = 'ALTER TABLE ornek ADD CONSTRAINT ornek_fk FOREIGN KEY (b_id) REFERENCES b (id) ON DELETE RESTRICT;';

for (const satir of ESLIK_TABLOSU) {
  test(`eşlik satırı ${satir.kod} (${satir.hedef}): örnek yol tek adım verir, adı kodu ve tetikleyen dosyayı taşır`, () => {
    const adimlar = eslikAdimlari([satir.ornek.yol], () => true, icerik(satir.ornek.icerik ? { [satir.ornek.yol]: satir.ornek.icerik } : {}), hicbiri, [satir]);
    assert.equal(adimlar.length, 1);
    assert.equal(adimlar[0]?.ad, `eşlik ${satir.kod}: ${satir.hedef} (${satir.ornek.yol})`);
  });
}

test('eşlik hedefleri depoda var ve komut o dosyayı koşar: olmayan hedef plandan sessizce düşerdi', () => {
  for (const s of ESLIK_TABLOSU) {
    assert.equal(existsSync(`${KOK}${s.hedef}`), true, `${s.kod}: ${s.hedef} yok`);
    const son = s.argv.at(-1) ?? '';
    assert.equal(s.hedef === son || s.hedef.endsWith(`/${son}`), true, `${s.kod}: komut ${son} hedefi koşmuyor`);
  }
  // Çalışma anında olmayan hedef adım üretmez (silinen test dosyası planı kırmızıya çevirmez; bu test yakalar).
  assert.deepEqual(eslikAdimlari(['araclar/yetki-beklentisi/stok.ts'], hicbiri, () => null, hicbiri), []);
});

test('RESTRICT içerik tetiği: yalnız RESTRICT anahtar ekleyen göç kisit-restrict testini koşar; içerik okunmazsa tetiklenmez', () => {
  const kisit = (ad: string[]) => ad.some((a) => a.startsWith('eşlik restrict-listesi: sunucu/cekirdek/kisit-restrict.test.ts'));
  assert.equal(kisit(adlar([RESTRICT_GOC], icerik({ [RESTRICT_GOC]: RESTRICT }))), true);
  assert.equal(kisit(adlar([RESTRICT_GOC], icerik({ [RESTRICT_GOC]: 'ALTER TABLE a ADD COLUMN b int;' }))), false);
  assert.equal(kisit(adlar([RESTRICT_GOC], icerik({ [RESTRICT_GOC]: 'ALTER TABLE a ADD FOREIGN KEY (b) REFERENCES c (id) ON DELETE CASCADE;' }))), false);
  assert.equal(kisit(adlar([RESTRICT_GOC], icerik({ [RESTRICT_GOC]: 'alter table a add foreign key (b) references c (id) on update restrict;' }))), true);
  assert.equal(kisit(adlar([RESTRICT_GOC])), false, 'okuyucu verilmeyen çağrı (ci-sira) içeriğe bakan satırı tetiklemez');
  // Göç dışı dosyadaki RESTRICT metni göç değildir.
  assert.equal(kisit(adlar(['belgeler/not.md'], icerik({ 'belgeler/not.md': RESTRICT }))), false);
});

test('yetki matrisi eşliği: beklenti, alt klasördeki modül parçası, belge, işlem listesi, uç dosyası ve rol x işlem yazan göç', () => {
  const ym = (dosyalar: string[], oku: (y: string) => string | null = () => null) =>
    adlar(dosyalar, oku).some((a) => a.startsWith('eşlik yetki-matrisi-esligi: araclar/yetki-matrisi.test.ts'));
  for (const f of ['araclar/yetki-beklentisi.ts', 'araclar/yetki-beklentisi/uretim-emirleri.ts', 'kurulum/yetki-matrisi.md', 'paylasilan/islemler.ts', 'sunucu/moduller/stok/uclar.ts']) {
    assert.equal(ym([f]), true, f);
  }
  for (const f of ['araclar/yetki-beklentisi/alt/x.ts', 'sunucu/moduller/stok/uclar.test.ts', 'sunucu/moduller/stok/servis.ts', 'kurulum/yetki-matrisi.txt']) {
    assert.equal(ym([f]), false, f);
  }
  const goc = 'sunucu/gocler/20261207000001_rol.sql';
  assert.equal(ym([goc], icerik({ [goc]: "INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.oku' FROM rol WHERE kod = 'depo';" })), true);
  assert.equal(ym([goc], icerik({ [goc]: 'UPDATE rol SET ad = $$Depo$$;' })), true);
  assert.equal(ym([goc], icerik({ [goc]: 'CREATE TABLE rol_disi (id int); INSERT INTO roller_ornek VALUES (1);' })), false);
});

test('denetim kapsamı eşliği: uclar.ts ya da uç tanımı (uc({) taşıyan modül dosyası uygulama.test.ts koşar; test dosyası ve tanımsız dosya koşmaz', () => {
  const dk = (dosyalar: string[], oku: (y: string) => string | null = () => null) =>
    adlar(dosyalar, oku).some((a) => a.startsWith('eşlik denetim-kapsami: sunucu/cekirdek/uygulama.test.ts'));
  assert.equal(dk(['sunucu/moduller/stok/uclar.ts']), true);
  const ek = 'sunucu/moduller/logo/belge-icerigi-uclari.ts';
  assert.equal(dk([ek], icerik({ [ek]: "export const B = [uc({ yol: '/a' })];" })), true);
  assert.equal(dk([ek], icerik({ [ek]: 'export const B = 1;' })), false);
  const t = 'sunucu/moduller/logo/logo.test.ts';
  assert.equal(dk([t], icerik({ [t]: "uc({ yol: '/a' })" })), false);
  assert.equal(dk(['sunucu/moduller/stok/servis.ts']), false);
});

test('uç taramaları: uclar.ts ya da uç tanımı taşıyan modül dosyası oturum ve tekrar taramasını birer kez koşar', () => {
  const kosan = (dosyalar: string[], oku: (y: string) => string | null = () => null) =>
    eslikleri(adlar(dosyalar, oku)).map((a) => a.split(' ')[1]).filter((k) => k === 'oturum-uclari:' || k === 'tekrar-kapsami:');
  const iki = ['oturum-uclari:', 'tekrar-kapsami:'];
  assert.deepEqual(kosan(['sunucu/moduller/stok/uclar.ts']), iki);
  const ek = 'sunucu/moduller/logo/belge-icerigi-uclari.ts';
  assert.deepEqual(kosan([ek, 'sunucu/moduller/stok/uclar.ts'], icerik({ [ek]: "export const B = [uc({ yol: '/a' })];" })), iki);
  assert.deepEqual(kosan([ek], icerik({ [ek]: 'export const B = 1;' })), []);
  assert.deepEqual(kosan(['sunucu/moduller/stok/servis.ts', 'sunucu/moduller/stok/uclar.test.ts']), []);
  assert.deepEqual(kosan(['sunucu/cekirdek/uc.ts']), [], 'çekirdek değişince testler zaten koşar');
});

test('imza yetkileri: işlem listesi, sayfa tanımı ve rol yazan göç testi koşar; öteki paylaşılan dosya, sayfa testi ve göç koşmaz', () => {
  const imza = (dosyalar: string[], oku: (y: string) => string | null = () => null) =>
    adlar(dosyalar, oku).filter((a) => a.startsWith('eşlik imza-yetkileri: sunucu/moduller/imza-yetkileri/imza-yetkileri.test.ts')).length;
  for (const f of ['paylasilan/islemler.ts', 'paylasilan/sayfalar.ts', 'paylasilan/sayfalar/stok.ts']) assert.equal(imza([f]), 1, f);
  for (const f of ['paylasilan/sayfalar/stok.test.ts', 'paylasilan/sozlesme/stok.ts', 'paylasilan/islemler.test.ts']) assert.equal(imza([f]), 0, f);
  const goc = 'sunucu/gocler/20261207000001_rol.sql';
  assert.equal(imza([goc, 'paylasilan/islemler.ts'], icerik({ [goc]: "INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.oku' FROM rol;" })), 1);
  assert.equal(imza([goc], icerik({ [goc]: "INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.oku' FROM rol;" })), 1);
  assert.equal(imza([goc], icerik({ [goc]: 'CREATE TABLE rol_disi (id int);' })), 0);
  assert.equal(imza(['paylasilan/islemler.ts', 'sunucu/moduller/imza-yetkileri/servis.ts']), 0, 'modülün kendi testi zaten koşuyor');
});

test('gösterim sesi: modülün izle.ts dosyası ve gösterim klasörü ses testini kısa yolda da koşar', () => {
  const ses = (f: string, yalnizIstemci = false) => testPlani([f], () => true, yalnizIstemci).some((a) => a.ad.startsWith('eşlik gosterim-sesi:'));
  for (const f of ['istemci/src/moduller/stok/izle.ts', 'istemci/src/ortak/gosterim/ses-adi.ts', 'istemci/src/ortak/gosterim/sesler/03ae0bd4ee08dadd.mp3']) {
    assert.equal(ses(f), true, f);
    assert.equal(ses(f, true), true, `kısa yol: ${f}`);
  }
  for (const f of ['istemci/src/moduller/stok/Liste.tsx', 'istemci/src/moduller/stok/alt/izle.ts', 'istemci/src/ortak/arayuz/Kabuk.tsx']) assert.equal(ses(f), false, f);
});

test('yol sınırı: göç klasörü dışındaki .sql ve ".." içeren yol eşlik tetiklemez', () => {
  const dis = 'araclar/vt/ornek.sql';
  assert.equal(eslikleri(adlar([dis], icerik({ [dis]: RESTRICT }))).length, 0);
  const kacan = 'sunucu/gocler/../gocler/20261207000000_x.sql';
  assert.equal(eslikleri(adlar([kacan], icerik({ [kacan]: RESTRICT }))).some((a) => a.includes('kisit-restrict')), false);
  assert.equal(eslikleri(adlar(['sunucu/moduller/../moduller/stok/uclar.ts'])).length, 0);
});

test('veritabanı isteyen eşlik satırı kısa yola (yalnız istemci) düşen yamada tetiklenmez: orada küme açılmaz', () => {
  for (const s of ESLIK_TABLOSU.filter((x) => x.vt)) {
    assert.equal(veritabanisizMi([s.ornek.yol]), false, `${s.kod}: örnek yol kısa yola düşüyor`);
    assert.equal(s.yol.test('istemci/src/moduller/stok/Liste.tsx') || s.yol.test('istemci/src/ortak/a.ts'), false, `${s.kod}: istemci yoluna uyuyor`);
  }
  // Kısa yolda yalnız veritabanısız satır (sınır) kalır.
  assert.deepEqual(eslikleri(testPlani(['istemci/src/moduller/stok/Liste.tsx'], () => true, true).map((a) => a.ad)), ['eşlik sinir: araclar/sinir-denetimi.ts (istemci/src/moduller/stok/Liste.tsx)']);
});

test('artımlı tur: eşlik verilen dosya listesine bakar; önceki yeşil turdan beri değişmeyen göç ikinci kez koşturmaz', () => {
  const oku = icerik({ [RESTRICT_GOC]: RESTRICT });
  assert.equal(eslikleri(adlar([RESTRICT_GOC, 'sunucu/moduller/stok/stok.test.ts'], oku)).some((a) => a.includes('kisit-restrict')), true);
  // İkinci turda yalnız test dosyası değişti (teslim-vt.ts artimliDosyalar): kisit-restrict önceki turda yeşildi.
  assert.deepEqual(eslikleri(adlar(['sunucu/moduller/stok/stok.test.ts'], oku)), ['eşlik sinir: araclar/sinir-denetimi.ts (sunucu/moduller/stok/stok.test.ts)']);
});

test('çift adım yok: çekirdek globu, araç testi ya da modül testi hedefi zaten koşuyorsa eşlik eklemez; aynı hedefe iki satır tek adım', () => {
  const oku = icerik({ [RESTRICT_GOC]: RESTRICT });
  const cekirdekli = adlar(['sunucu/cekirdek/db.ts', RESTRICT_GOC, 'sunucu/moduller/stok/uclar.ts'], oku);
  assert.equal(cekirdekli.includes('çekirdek testleri'), true);
  assert.equal(cekirdekli.some((a) => a.includes('kisit-restrict') || a.includes('uygulama.test')), false);
  // Değişen dosya testin kendisiyse araç testi adımı koşar, eşlik tekrar etmez.
  const arac = adlar(['araclar/yetki-matrisi.test.ts', 'araclar/yetki-beklentisi.ts']);
  assert.equal(arac.filter((a) => !a.startsWith('eşlik sinir') && a.includes('yetki-matrisi.test.ts')).length, 1);
  // recete-rota istemci testi zaten koşuyorsa planlama-derle ikinci kez eklenmez.
  assert.equal(adlar(['paylasilan/sayfalar/plan.ts', 'istemci/src/moduller/recete-rota/a.tsx']).some((a) => a.startsWith('eşlik plan-menusu')), false);
  assert.equal(adlar(['paylasilan/sayfalar/plan.ts']).some((a) => a.startsWith('eşlik plan-menusu')), true);
  // Yetki göçü + beklenti aynı yamada: tek yetki-matrisi adımı.
  const goc = 'sunucu/gocler/20261207000001_rol.sql';
  assert.equal(adlar(['araclar/yetki-beklentisi/stok.ts', goc], icerik({ [goc]: 'INSERT INTO rol_islemi VALUES (1);' })).filter((a) => a.includes('yetki-matrisi.test.ts')).length, 1);
});

test('sınır denetimi: kodlu her yamada (test dosyası da) koşar, ihlal çıkış koduyla adımı kırmızı yapar; göç ve belge koşturmaz', () => {
  const sinir = ESLIK_TABLOSU.find((s) => s.kod === 'sinir') as EslikSatiri;
  assert.deepEqual(sinir.argv, ['node', 'araclar/sinir-denetimi.ts']);
  for (const f of ['sunucu/moduller/kalite-merkezi/ppap.test.ts', 'istemci/src/moduller/stok/Liste.tsx', 'paylasilan/sozlesme/stok.ts', 'ekran-testleri/stok.spec.ts', 'araclar/harita.ts', 'arkon/web/a.ts']) {
    assert.equal(eslikleri(adlar([f])).some((a) => a.startsWith('eşlik sinir:')), true, f);
  }
  for (const f of ['sunucu/gocler/20261207000000_x.sql', 'kurulum/yetki-matrisi.md', 'belgeler/adr/0001.md', 'istemci/src/a.css']) {
    assert.equal(eslikleri(adlar([f])).some((a) => a.startsWith('eşlik sinir:')), false, f);
  }
  assert.equal(eslikleri(adlar(['sunucu/a.ts', 'sunucu/b.ts'])).filter((a) => a.startsWith('eşlik sinir:')).length, 1);
});
