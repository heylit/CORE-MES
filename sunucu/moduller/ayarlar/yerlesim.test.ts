import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AYAR_TANIMLARI } from '#paylasilan/ayarlar.ts';
import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import { ayarAra, dizinKur } from '../../../istemci/src/moduller/ayarlar/ayar-arama.ts';
import { kisaAd, ozetle } from '../../../istemci/src/moduller/ayarlar/ayar-yazisi.ts';
import { ONAY_ISTEYENLER } from '../../../istemci/src/moduller/ayarlar/onay-metinleri.ts';
import {
  BOLUMLER, YANINDA, YERSIZ_KONU, adrestekiSecim, gorunenBolumler, paneldeMi, yerlestir, yerleri, type Konu,
} from '../../../istemci/src/moduller/ayarlar/yerlesim.ts';

// Sistem Ayarları sayfasının haritası istemcidedir, ayar tanımları sunucuda; istemci tanımları paketine almaz, ikisi burada karşılaştırılır.
// Yeni tanım haritaya yazılmadıysa ilk test kırılır. Değerler denemenin kendisidir.
const AYARLAR = Object.entries(AYAR_TANIMLARI).map(([anahtar, t]) => ({ ...t, anahtar, deger: t.tur === 'metin' ? 'gizlideger' : null }) as unknown as Ayar);
const KONULAR = BOLUMLER.flatMap((b) => b.konular);
const adlar = (k: Konu): string[] => [...(k.ana === undefined ? [] : [k.ana]), ...(k.ayarlar ?? []), ...(k.ileri ?? [])];
const YER = yerlestir(AYARLAR, []);

describe('ayar tanımları ve Sistem Ayarları haritası', () => {
  it('her ayar tanımının tam bir yeri vardır; "Yeri verilmemiş ayarlar" boştur', () => {
    assert.ok(AYARLAR.length > 300);
    assert.deepEqual(AYARLAR.filter((t) => yerleri(t).length !== 1).map((t) => [t.anahtar, yerleri(t).map((y) => y.konu.anahtar)]), []);
    assert.equal(YER.bolumler.flatMap((b) => b.konular).some((k) => k.anahtar === YERSIZ_KONU), false);
    assert.equal([...YER.konununAyarlari.values()].flat().length, AYARLAR.length);
  });

  it('haritada tanımsız ayar, karşılığı olmayan kalıp ve yinelenen ad yoktur; onay isteyenler gerçek ayarlardır', () => {
    const bilinen = new Set(AYARLAR.map((t) => t.anahtar));
    assert.deepEqual([...KONULAR.flatMap(adlar), ...Object.entries(YANINDA).flat(), ...ONAY_ISTEYENLER].filter((a) => !bilinen.has(a)), []);
    assert.deepEqual(KONULAR.flatMap((k) => (k.paneldeki ?? []).filter((p) => !AYARLAR.some((t) => paneldeMi({ ...k, paneldeki: [p] }, t)))), []);
    assert.equal(new Set(KONULAR.map((k) => k.anahtar)).size, KONULAR.length);
    assert.equal(new Set(BOLUMLER.map((b) => b.anahtar)).size, BOLUMLER.length);
  });

  it('?ayar= her ayarı kendi konusunda bulur', () => {
    for (const { anahtar } of AYARLAR) {
      const s = adrestekiSecim(new URLSearchParams({ ayar: anahtar }), YER);
      assert.ok(BOLUMLER.find((b) => b.anahtar === s.bolum)?.konular.some((k) => k.anahtar === s.konu), anahtar);
    }
  });

  it('hiçbir ayar adsız ve açıklamasız kalmaz; "Dikkat:" cümlesi hiçbirinde gizlenmez', () => {
    for (const [anahtar, t] of Object.entries(AYAR_TANIMLARI)) {
      assert.ok(kisaAd({ anahtar, baslik: t.baslik, tur: t.tur }).length > 2, anahtar);
      const { kisa, dikkat } = ozetle(t.aciklama);
      assert.ok(kisa.length > 0, anahtar);
      if (t.aciklama.includes('Dikkat:')) assert.ok(`${kisa} ${dikkat ?? ''}`.includes('Dikkat:'), anahtar);
    }
  });
});

describe('ayar araması gerçek tanımlarla', () => {
  const TAM = dizinKur(AYARLAR, YER.yer, YER.bolumler);
  const BOS = { konular: [], ayarlar: [] };

  for (const [sozcuk, konu] of [
    ['müzik', 'giris-sesi'], ['ses', 'giris-sesi'], ['backup', 'yedekler'], ['yedekleme', 'yedekler'], ['şifre', 'eposta'], ['e-posta', 'eposta'], ['eposta', 'eposta'], ['E POSTA', 'eposta'], ['mail', 'eposta'],
    ['döviz', 'finans-ayarlari'], ['doviz', 'finans-ayarlari'], ['kur', 'finans-ayarlari'], ['animasyon', 'gorunum'], ['sayaç', 'numaralar'], ['terminal', 'uretim-kurallari'], ['dört göz', 'dort-goz'],
    ['mesai', 'mesai'], ['tablet', 'cihazlar'], ['turnike', 'kart-okuyucu'], ['barkod', 'etiket-yazici'], ['cpk', 'yeterlilik'], ['vardiya', 'nedenler'], ['yetki', 'roller'], ['izin', 'roller'], ['İZİN', 'roller'], ['ızın', 'roller'], ['ŞİFRE', 'eposta'],
  ] as const) {
    it(`"${sozcuk}" ilk sırada ${konu} konusunu verir`, () => { assert.equal(ayarAra(sozcuk, TAM).konular[0]?.konu.anahtar, konu); });
  }

  it('karşılığı olmayan sözcük boş döner; ayarın değeri aranmaz', () => {
    for (const s of ['sms', 'gizlideger', '  ']) assert.deepEqual(ayarAra(s, TAM), BOS);
  });

  it('özel im hata vermez, tek başına bir şey bulmaz', () => {
    for (const s of ['*', '(', '[a', '\\', '.*']) assert.deepEqual(ayarAra(s, TAM).konular, [], s);
  });

  it('kısa sözcük tam geçen yer varken yalnız onu getirir: "ses" sessiz saati, "kur" kuralı getirmez', () => {
    assert.equal(ayarAra('ses', TAM).ayarlar.some((a) => a.anahtar === 'bildirim.eposta-sessiz-baslangic'), false);
    assert.equal(ayarAra('kur', TAM).konular.some((k) => k.konu.anahtar === 'uretim-kurallari'), false);
  });

  it('kişinin göremediği konu ve ayar sonuçta çıkmaz', () => {
    const dar = dizinKur(AYARLAR, YER.yer, gorunenBolumler(BOLUMLER, ['ayarlar.yaz'], []));
    const guvenlik = (d: typeof TAM) => ayarAra('engel', d).ayarlar.filter((a) => a.anahtar.startsWith('guvenlik.')).length;
    assert.equal(guvenlik(dar), 0);
    assert.ok(guvenlik(TAM) > 0);
    assert.equal(ayarAra('yedek', dar).konular.some((k) => k.konu.anahtar === 'yedekler'), false);
  });
});
