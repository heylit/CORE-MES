import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ayarOku } from './ayar.ts';
import { denemeKopyasiOku } from './deneme-kopyasi.ts';

const DENEME = { TMIV2_DENEME_KOPYASI: '1', TMIV2_ORTAM: 'gelistirme', TMIV2_PG_HOST: '127.0.0.1' };

test('işaret yoksa denetim yoktur: başka bilgisayardaki veritabanı ve dış bağlantı bugünkü gibi okunur', () => {
  assert.deepEqual(denemeKopyasiOku({ TMIV2_ORTAM: 'canli', TMIV2_PG_HOST: '10.0.0.5', TMIV2_SMARTES_ADRESI: 'http://smartes/a.asmx' }), {});
  assert.deepEqual(denemeKopyasiOku({ TMIV2_DENEME_KOPYASI: ' ' }), {});
});

test('işaret varken yalnız kendi bilgisayarındaki veritabanı kabul edilir', () => {
  for (const adres of ['127.0.0.1', '::1', 'localhost', ' LOCALHOST ']) assert.deepEqual(denemeKopyasiOku({ ...DENEME, TMIV2_PG_HOST: adres }), { denemeKopyasi: true });
  for (const adres of ['10.0.0.5', 'sunucu', '127.0.0.1.ornek', '', undefined]) {
    assert.throws(() => denemeKopyasiOku({ ...DENEME, TMIV2_PG_HOST: adres }), /yalnız kendi bilgisayarındaki veritabanına bağlanır/, String(adres));
  }
});

test('canlı ortam ve tanınmayan değer reddedilir', () => {
  assert.throws(() => denemeKopyasiOku({ ...DENEME, TMIV2_ORTAM: 'canli' }), /Canlı kurulum deneme kopyası olamaz/);
  assert.throws(() => denemeKopyasiOku({ ...DENEME, TMIV2_DENEME_KOPYASI: 'evet' }), /TMIV2_DENEME_KOPYASI \(boş ya da 1/);
});

test('gerçek bağlantılardan her biri tek başına açılışı durdurur ve ileti değerini yazmaz', () => {
  for (const ad of ['TMIV2_LOGO_KOPRU_ADRESI', 'TMIV2_SMARTES_ADRESI', 'TMIV2_TEZGAH_MTCONNECT_ADRESI', 'TMIV2_ETIKET_YAZICI_AGI',
    'TMIV2_POSTA_SUNUCUSU', 'TMIV2_POSTA_DIS_SUNUCUSU', 'TMIV2_DIS_KOPRU_ADRESI', 'TMIV2_PUSH_ACIK']) {
    assert.throws(() => denemeKopyasiOku({ ...DENEME, [ad]: 'gizli-deger' }), (h: Error) => h.message.includes(ad) && !h.message.includes('gizli-deger'), ad);
  }
});

test('denetim ayar okunurken çalışır: sunucu, göç ve örnek veri aynı yerden geçer', () => {
  const tam = {
    ...DENEME, TMIV2_PORT: '4100', TMIV2_PG_PORT: '5432', TMIV2_PG_USER: 'k', TMIV2_PG_PASSWORD: 'p', TMIV2_PG_DATABASE: 'tmiv2_deneme',
    TMIV2_PG_BAGLANTI_SURE_MS: '5000', TMIV2_PG_SORGU_SURE_MS: '20000', TMIV2_PG_OKUMA_SURE_MS: '3000', TMIV2_PG_HAVUZ: '30',
    TMIV2_PG_KILIT_SURE_MS: '4000', TMIV2_PG_BOS_TX_SURE_MS: '30000',
  };
  assert.equal(ayarOku(tam).denemeKopyasi, true);
  assert.throws(() => ayarOku({ ...tam, TMIV2_PG_HOST: '10.0.0.5' }), /Deneme kopyası açılmaz/);
});
