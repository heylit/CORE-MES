import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  acabilirMi, gorevHedefi, hepsiniAcarMi, kategoriBul, kategoriSecimiReddi, kategoriTuruReddi, kategoriYazimiReddi, onKodu, yeniEskiAdlar, type KategoriKurali,
} from './kurallar.ts';

const kural = (onKod: string, ad: string, ek: Partial<KategoriKurali> = {}): KategoriKurali => ({
  onKod, ad, eskiAdlar: [], aciklama: '', tur: 'ikisi', kapali: false, planlamaOnayi: true, sorumluKisiId: null, yedekKisiId: null, rolIdleri: [], surum: 1, ...ek,
});
const URT = kural('URT', 'Üretim', { tur: 'malzeme', rolIdleri: [1, 2] });
const DOP = kural('DOP', 'Hizmet', { tur: 'hizmet', rolIdleri: [1], eskiAdlar: ['ORN Fason'] });
const KAPALI = kural('ORN', 'ORN Kapalı', { kapali: true, rolIdleri: [1] });
const kurallar = [URT, DOP, KAPALI];
const kisi = (rolIdleri: number[], hepsiniAcar = false) => ({ hepsiniAcar, rolIdleri: new Set(rolIdleri) });

test('kategori adıyla ve eski adıyla bulunur; bilinmeyen ve boş ad ST ön kodunda kalır', () => {
  assert.equal(kategoriBul(kurallar, 'Hizmet')?.onKod, 'DOP');
  assert.equal(kategoriBul(kurallar, 'ORN Fason')?.onKod, 'DOP');
  assert.deepEqual([onKodu(kurallar, 'Üretim'), onKodu(kurallar, 'ORN Fason'), onKodu(kurallar, 'Malzeme'), onKodu(kurallar, null)], ['URT', 'DOP', 'ST', 'ST']);
});

test('kişi rollerinin birleşimini açar; hepsini açan kişi rol satırı olmayanı da açar, kapalıyı kimse açmaz', () => {
  assert.deepEqual(kurallar.filter((k) => acabilirMi(k, kisi([2]))).map((k) => k.onKod), ['URT']);
  assert.deepEqual(kurallar.filter((k) => acabilirMi(k, kisi([1, 2]))).map((k) => k.onKod), ['URT', 'DOP']);
  assert.deepEqual(kurallar.filter((k) => acabilirMi(k, kisi([], true))).map((k) => k.onKod), ['URT', 'DOP']);
  assert.deepEqual(kurallar.filter((k) => acabilirMi(k, kisi([9]))), []);
});

test('hepsini açan: satın alma ya da onay kendi rolündeyse; vekaletle gelen onay saymaz', () => {
  assert.equal(hepsiniAcarMi({ islemler: ['satin-alma.yaz'] }), true);
  assert.equal(hepsiniAcarMi({ islemler: ['satin-alma.onayla'] }), true);
  assert.equal(hepsiniAcarMi({ islemler: ['satin-alma.talep-ac', 'satin-alma.onayla'], vekaletIslemleri: ['satin-alma.onayla'] }), false);
  assert.equal(hepsiniAcarMi({ islemler: ['satin-alma.talep-ac'] }), false);
});

test('seçim reddi: boş, hiç kategorisi olmayan, eski ad, kapalı, açamayan; sistemin çıkardığı ihtiyaçta rol aranmaz', () => {
  assert.deepEqual(kategoriSecimiReddi(kurallar, null, kisi([1])), { tur: 'dogrulama', ileti: 'Kategori seçin.' });
  assert.match(kategoriSecimiReddi(kurallar, null, kisi([9]))!.ileti, /Rolünüze açık talep kategorisi yok/);
  assert.equal(kategoriSecimiReddi(kurallar, 'ORN Fason', kisi([1]))?.tur, 'dogrulama');
  assert.equal(kategoriSecimiReddi(kurallar, 'ORN Kapalı', kisi([1], true))?.tur, 'dogrulama');
  assert.deepEqual(kategoriSecimiReddi(kurallar, 'Hizmet', kisi([2])), { tur: 'yetki', ileti: 'Bu kategoride talep açamazsınız: Hizmet.' });
  assert.equal(kategoriSecimiReddi(kurallar, 'Hizmet', kisi([2]), true), null);
  assert.equal(kategoriSecimiReddi(kurallar, 'ORN Kapalı', kisi([1]), true)?.tur, 'dogrulama');
  assert.equal(kategoriSecimiReddi(kurallar, 'Üretim', kisi([2])), null);
});

test('tür: malzeme kategorisi yalnız malzeme, hizmet kategorisi hizmet ve fason, ikisi serbest', () => {
  assert.equal(kategoriTuruReddi(URT, 'malzeme'), null);
  assert.match(kategoriTuruReddi(URT, 'fason')!, /Üretim kategorisi yalnız malzeme/);
  assert.match(kategoriTuruReddi(DOP, 'malzeme')!, /Hizmet kategorisi yalnız hizmet/);
  for (const t of ['hizmet', 'fason'] as const) assert.equal(kategoriTuruReddi(DOP, t), null);
  for (const t of ['malzeme', 'hizmet', 'fason'] as const) assert.equal(kategoriTuruReddi(kural('KLT', 'Kalite'), t), null);
});

test('görev: sorumlu, işleyemiyorsa yedek, o da işleyemiyorsa herkes', () => {
  const k = { sorumluKisiId: 5, yedekKisiId: 6 };
  assert.equal(gorevHedefi(k, () => true), 5);
  assert.equal(gorevHedefi(k, (id) => id !== 5), 6);
  assert.equal(gorevHedefi(k, () => false), null);
  assert.equal(gorevHedefi({ sorumluKisiId: null, yedekKisiId: null }, () => true), null);
  assert.equal(gorevHedefi(null, () => true), null);
});

test('ayar: ad başka kategorinin bugünkü ya da eski adı olamaz; yedek sorumlusuz ve sorumluyla aynı olamaz', () => {
  const g = { ad: 'ORN Yeni', aciklama: '', tur: 'ikisi' as const, kapali: false, planlamaOnayi: true, sorumluKisiId: null, yedekKisiId: null, rolIdleri: [], butceKalemi: null };
  assert.equal(kategoriYazimiReddi(g, kurallar), null);
  for (const ad of ['Üretim', 'ORN Fason']) assert.equal(kategoriYazimiReddi({ ...g, ad }, kurallar)?.alan, 'ad');
  assert.equal(kategoriYazimiReddi({ ...g, yedekKisiId: 3 }, [])?.alan, 'yedekKisiId');
  assert.equal(kategoriYazimiReddi({ ...g, sorumluKisiId: 3, yedekKisiId: 3 }, [])?.alan, 'yedekKisiId');
  assert.equal(kategoriYazimiReddi({ ...g, sorumluKisiId: 3, yedekKisiId: 4 }, []), null);
});

test('ad değişince eskisi saklanır; aynı ad saklanmaz, eski ada dönülünce listeden çıkar', () => {
  assert.deepEqual(yeniEskiAdlar({ ad: 'A', eskiAdlar: [] }, 'B'), ['A']);
  assert.deepEqual(yeniEskiAdlar({ ad: 'B', eskiAdlar: ['A'] }, 'B'), ['A']);
  assert.deepEqual(yeniEskiAdlar({ ad: 'B', eskiAdlar: ['A'] }, 'A'), ['B']);
});
