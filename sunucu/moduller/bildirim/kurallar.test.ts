import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Islem } from '#paylasilan/islemler.ts';
import { modulAdi } from '../../../istemci/src/moduller/bildirim/gorunum.ts';
import { ONAY_OLAYLARI } from '../../../istemci/src/moduller/ayarlar/bildirim-ne-zaman.ts';
import { BILDIRIM_BASLIK_EN_COK, BILDIRIM_METIN_EN_COK, BILDIRIM_TUR_ANAHTARLARI, BILDIRIM_TURLERI, turSinifi, type BildirimTuru, type BildirimTuruTanimi } from '#paylasilan/sozlesme/bildirim.ts';
import {
  kararMetni,
  alicilariSec, ekAlicilariEkle, olayYazimi, epostaSecilebilir, hemenMi, kaynakModulu, kuyrukSablonu, metniHazirla, olmayanKimlikler, otomatikGosterim, otomatikOrtadaMi, varsayilanMi, tekilAnahtar, YAYIN_ONEMI,
  yayinAlicilari, yayiniGorurMu, yayinZamaniHatasi, yolTureUyar,
} from './kurallar.ts';

describe('bildirim kuralları', () => {
  const kisiler = new Map<number, readonly Islem[]>([
    [1, ['arkon.bakim']],
    [2, ['arkon.operator']],
    [3, ['arkon.amir', 'arkon.bakim']],
    [4, []],
  ]);

  test('BIL-3: olay türünün işlemini taşıyan alır, taşımayan almaz', () => {
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, {}), [1, 3]);
    assert.deepEqual(alicilariSec('satin-alma.talep-onay-bekliyor', kisiler, {}), []);
  });

  test('BIL-3: adıyla verilen etkin kişi alır; haritada olmayan (pasif, girişsiz) kişi düşer', () => {
    assert.deepEqual(alicilariSec('satin-alma.talep-onay-bekliyor', kisiler, { kisiler: [4, 99] }), [4]);
  });

  test('BIL-3: tetikleyen kişi kendi eylemi için almaz', () => {
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { haric: 3 }), [1]);
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { kisiler: [3], haric: 3 }), [1]);
  });

  test('BIL-10: seçimli türde işlem kuralı geçmez; yalnız seçilenler ve adıyla verilen alır', () => {
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { ayarli: [2] }), [2]);
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { ayarli: [2], kisiler: [4] }), [2, 4]);
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { ayarli: [] }), []);
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { ayarli: null }), [1, 3]);
  });

  test('BIL-10: seçilen kişi haritada yoksa (pasif, girişsiz) düşer; tetikleyen seçilmiş olsa da almaz', () => {
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { ayarli: [1, 99] }), [1]);
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { ayarli: [1, 3], haric: 3 }), [1]);
  });

  test('2453: yalnizKisiler alıcıyı adıyla verilenlerle türü alanların kesişimine daraltır', () => {
    // Türün işlemi olmayan kişi (2, 4) adıyla verilse de almaz; haritada olmayan (girişsiz) düşer; haric düşer.
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { yalnizKisiler: true, kisiler: [1, 2, 4, 99] }), [1]);
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { yalnizKisiler: true, kisiler: [1, 3], haric: 3 }), [1]);
    // Yinelenen kimlik tek alıcıdır.
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { yalnizKisiler: true, kisiler: [3, 3, 1, 1] }), [1, 3]);
  });

  test('2453: seçimli türde (BIL-10) seçim dışındaki kişi, bütün işlemleri taşıyan yönetici de olsa, bayrakla almaz', () => {
    const yoneticili = new Map<number, readonly Islem[]>([...kisiler, [5, ['arkon.bakim', 'arkon.amir', 'arkon.operator', 'kisiler.rol-yonet']]]);
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', yoneticili, { ayarli: [2], yalnizKisiler: true, kisiler: [1, 2, 5] }), [2]);
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', yoneticili, { ayarli: [2], kisiler: [1, 5] }), [1, 2, 5]);
  });

  test('2453: boş liste sıfır alıcıdır, hata vermez; kişi listesi hiç verilmezse geliştirici hatası', () => {
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { yalnizKisiler: true, kisiler: [] }), []);
    assert.throws(() => alicilariSec('istasyonlar.makine-durdu', kisiler, { yalnizKisiler: true }), /kişi listesi/);
    // Bayraksız davranış aynı: birleşim.
    assert.deepEqual(alicilariSec('istasyonlar.makine-durdu', kisiler, { yalnizKisiler: false, kisiler: [4] }), [1, 3, 4]);
  });

  test('BIL-2: operatör e-posta seçemez; rol yöneten (yönetici) seçer', () => {
    assert.equal(epostaSecilebilir(['arkon.operator']), false);
    assert.equal(epostaSecilebilir(['arkon.operator', 'kisiler.rol-yonet']), true);
    assert.equal(epostaSecilebilir(['satin-alma.onayla']), true);
  });

  test('BIL-4: tekil anahtar kaynak kimliği varsa kurulur, yoksa null', () => {
    assert.equal(tekilAnahtar('ik.izin-onay-bekliyor', '12'), 'ik.izin-onay-bekliyor:12');
    assert.equal(tekilAnahtar('ik.izin-onay-bekliyor', null), null);
    assert.equal(tekilAnahtar('ik.izin-onay-bekliyor', ''), null);
  });

  test('BIL-5: boş başlık reddedilir; uzun başlık ve metin sınırda kesilir; boş metin null', () => {
    assert.throws(() => metniHazirla('  ', null));
    const m = metniHazirla('b'.repeat(BILDIRIM_BASLIK_EN_COK + 5), 'm'.repeat(BILDIRIM_METIN_EN_COK + 5));
    assert.equal(m.baslik.length, BILDIRIM_BASLIK_EN_COK);
    assert.equal(m.metin?.length, BILDIRIM_METIN_EN_COK);
    assert.equal(metniHazirla('Başlık', '   ').metin, null);
    assert.deepEqual(metniHazirla(' Başlık ', ' metin '), { baslik: 'Başlık', metin: 'metin' });
  });

  test('her olay türünün kaynak modülü anahtarın başıdır', () => {
    // Tür sayısı sabitlenmez: yeni tür eklenince bu test değişmez, kural her türde ölçülür.
    assert.equal(BILDIRIM_TUR_ANAHTARLARI.length > 0, true);
    for (const tur of BILDIRIM_TUR_ANAHTARLARI) {
      const [bas] = tur.split('.');
      assert.equal(kaynakModulu(tur), bas, tur);
      assert.match(kaynakModulu(tur), /^[a-z][a-z0-9-]*$/, tur);
    }
    assert.equal(kaynakModulu('satin-alma.talep-onay-bekliyor'), 'satin-alma');
    assert.equal(kaynakModulu('cnc-kurulum.takim-omru'), 'cnc-kurulum');
  });

  test('BIL-6: gönderilen yol türün yolu ya da altıdır; yolsuz bildirim geçer', () => {
    assert.equal(yolTureUyar('siparisler.iskonto-onay-bekliyor', '/siparisler/teklifler/12'), true);
    assert.equal(yolTureUyar('siparisler.iskonto-onay-bekliyor', '/siparisler/teklifler'), true);
    assert.equal(yolTureUyar('siparisler.iskonto-onay-bekliyor', '/siparisler/tekliflerx'), false);
    assert.equal(yolTureUyar('siparisler.iskonto-onay-bekliyor', '/siparisler'), false);
    assert.equal(yolTureUyar('ik.izin-onay-bekliyor', '/ik/izinler'), false);
    assert.equal(yolTureUyar('ik.izin-onay-bekliyor', '/ik-islemlerim/onaylar?talep=leave_1'), true);
    assert.equal(yolTureUyar('malzemeler.kart-onay-bekliyor', '/malzemeler?kart=k1'), true);
    assert.equal(yolTureUyar('ik.izin-onay-bekliyor', '/ik-islemlerimx?talep=1'), false);
    assert.equal(yolTureUyar('ik.izin-onay-bekliyor', null), true);
    assert.equal(yolTureUyar('ik.izin-onay-bekliyor', undefined), true);
  });
});

describe('BIL-8: yönlendirmeye yalnız var olan rol yazılır', () => {
  test('olmayan kimlik döner, var olan geçer', () => {
    assert.deepEqual(olmayanKimlikler([1, 2, 9], [1, 2, 3]), [9]);
    assert.deepEqual(olmayanKimlikler([], [1]), []);
  });
});

test('BIL-11: elle yayının önemi türünden; duyuru ve bilgi zil rengini değiştirmez', () => {
  assert.deepEqual(YAYIN_ONEMI, { uyari: 'uyari', acil: 'acil', duyuru: 'bilgi', bilgi: 'bilgi' });
});

test('BIL-12: yayın zamanı boş ya da geçmişse hemen; 90 günden ileri ve yayından önceki bitiş reddedilir', () => {
  const simdi = Date.parse('2026-11-05T12:00:00+03:00');
  assert.equal(yayinZamaniHatasi(simdi, null, null), null);
  assert.equal(yayinZamaniHatasi(simdi, '2026-11-04T12:00:00+03:00', '2026-11-05T13:00:00+03:00'), null);
  assert.equal(yayinZamaniHatasi(simdi, '2027-02-04T12:00:00+03:00', null)?.alan, 'yayinZamani');
  assert.equal(yayinZamaniHatasi(simdi, '2027-02-02T12:00:00+03:00', null), null);
  assert.equal(yayinZamaniHatasi(simdi, null, '2026-11-05T12:00:00+03:00')?.alan, 'bitis');
  assert.equal(yayinZamaniHatasi(simdi, '2026-11-06T12:00:00+03:00', '2026-11-06T11:00:00+03:00')?.alan, 'bitis');
  assert.equal(hemenMi(simdi, null), true);
  assert.equal(hemenMi(simdi, '2026-11-05T11:59:00+03:00'), true);
  assert.equal(hemenMi(simdi, '2026-11-05T12:01:00+03:00'), false);
});

test('BIL-13: alıcı etkin ve girişli adaydır, tekil ve sıralı; yazan kendi yayınını almaz', () => {
  assert.deepEqual(yayinAlicilari([5, 3, 3, 9, 1], new Set([1, 3, 5]), 5), [1, 3]);
  assert.deepEqual(yayinAlicilari([], new Set([1]), 1), []);
});

test('BIL-14: raporu yazan ve yayin-oku taşıyan görür; yalnız yayinla taşıyan başkasınınkini görmez', () => {
  assert.equal(yayiniGorurMu({ id: 1, islemler: ['bildirim.yayinla'] }, 1), true);
  assert.equal(yayiniGorurMu({ id: 2, islemler: ['bildirim.yayinla'] }, 1), false);
  assert.equal(yayiniGorurMu({ id: 2, islemler: ['bildirim.yayin-oku'] }, 1), true);
  assert.equal(yayiniGorurMu({ id: 2, islemler: [] }, 1), false);
});

test('BIL-16: otomatikte yalnız acil önem ortada çıkar', () => {
  assert.equal(otomatikOrtadaMi('acil'), true);
  assert.equal(otomatikOrtadaMi('uyari'), false);
  assert.equal(otomatikOrtadaMi('bilgi'), false);
});

test('BIL-17: türün gösterim ayarı varsayılanın yerine geçer; varsayılana eşit değer ayar sayılmaz', () => {
  assert.deepEqual(otomatikGosterim({ onem: 'acil' }, null), { ortada: true, onayIstenir: false });
  assert.deepEqual(otomatikGosterim({ onem: 'uyari' }, null), { ortada: false, onayIstenir: false });
  assert.deepEqual(otomatikGosterim({ onem: 'uyari' }, { ortada: true, onayIstenir: true }), { ortada: true, onayIstenir: true });
  assert.deepEqual(otomatikGosterim({ onem: 'acil' }, { ortada: false, onayIstenir: false }), { ortada: false, onayIstenir: false });
  assert.equal(varsayilanMi({ onem: 'acil' }, { ortada: true, onayIstenir: false }), true);
  assert.equal(varsayilanMi({ onem: 'bilgi' }, { ortada: false, onayIstenir: false }), true);
  assert.equal(varsayilanMi({ onem: 'bilgi' }, { ortada: false, onayIstenir: true }), false);
  assert.deepEqual(otomatikGosterim({ onem: 'bilgi', onayIstenir: true }, null), { ortada: false, onayIstenir: true });
  assert.equal(varsayilanMi({ onem: 'bilgi', onayIstenir: true }, { ortada: false, onayIstenir: true }), true);
});

test('5046: ekrandaki "kapalıyken de düşer" listesi sunucunun yazdığıyla aynıdır; onay sonucu kayda bağlı bilgidir', () => {
  const turler = Object.entries(BILDIRIM_TURLERI) as [BildirimTuru, BildirimTuruTanimi][];
  const sonuclar = turler.filter(([, t]) => t.onaySonucu === true).map(([t]) => t);
  assert.ok(sonuclar.length > 0);
  assert.deepEqual(turler.filter(([t, x]) => x.onaySonucu === true && (x.alanIslemler.length > 0 || turSinifi(t) !== 'bilgi')), []);
  assert.deepEqual([...ONAY_OLAYLARI].filter((t) => turSinifi(t as BildirimTuru) !== 'gorev').sort(), [...sonuclar].sort());
});

test('5046: bildirim gönderen her modülün ekranda adı vardır', () => {
  assert.deepEqual([...new Set(BILDIRIM_TUR_ANAHTARLARI.map((t) => kaynakModulu(t)))].filter((m) => modulAdi(m) === m), []);
});

test('5046: uzun neden kesilir, kayıt adı kalır', () => {
  const m = metniHazirla('Reddedildi', kararMetni('S-1', `satır\n${'x'.repeat(BILDIRIM_METIN_EN_COK * 2)}`)).metin ?? '';
  assert.ok(m.length <= BILDIRIM_METIN_EN_COK);
  assert.match(m, /^S-1 · Neden: satır/);
});

test('5046: karar metni kaydı ve nedeni birleştirir; boş neden yazılmaz', () => {
  assert.equal(kararMetni('S-1', ' Fiyat yüksek '), 'S-1 · Neden: Fiyat yüksek');
  assert.equal(kararMetni('S-1', '  '), 'S-1');
  assert.equal(kararMetni('S-1'), 'S-1');
  assert.equal(kararMetni(null, 'Fiyat yüksek'), 'Neden: Fiyat yüksek');
  assert.equal(kararMetni(null, null), null);
});

describe('ek alıcı (3597 a)', () => {
  const islemler = new Map<number, Islem[]>([[1, ['siparisler.oku']], [2, []], [3, ['siparisler.oku']]]);
  test('asıl alıcılar kalır; seçilen yalnız görme işlemiyle eklenir (listedeki tetikleyen de alır, 3639)', () => {
    assert.deepEqual(ekAlicilariEkle([5], [1, 2, 3, 9], islemler, 'siparisler.oku'), [1, 3, 5]);
    assert.deepEqual(ekAlicilariEkle([], [], islemler, 'siparisler.oku'), []);
    assert.deepEqual(ekAlicilariEkle([1], [1], islemler, 'siparisler.oku'), [1]);
  });
});

describe('kuyruk şablonu önceliği (3639)', () => {
  test('alıcı grubunun şablonu olayın şablonundan önce gelir; grup yoksa olayınki; özet şablonsuzdur', () => {
    assert.equal(kuyrukSablonu(false, 7, 3), 7);
    assert.equal(kuyrukSablonu(false, null, 3), 3);
    assert.equal(kuyrukSablonu(false, null, undefined), null);
    assert.equal(kuyrukSablonu(true, 7, 3), null);
  });

  test('olay yazımı: kapalı görev Gelenler\'e düşer; kapalıyken yazılmaz bayraklı tür hiç yazılmaz; açıkken ikisi de tam (3478, 3619 b)', () => {
    const gorev = { anahtarli: true, sinif: 'gorev', onayIstenir: false };
    assert.equal(olayYazimi({ ...gorev, acik: false }), 'yalniz-gelenler');
    assert.equal(olayYazimi({ ...gorev, acik: false, kapaliykenYazilmaz: false }), 'yalniz-gelenler');
    assert.equal(olayYazimi({ ...gorev, acik: false, kapaliykenYazilmaz: true }), 'yok');
    assert.equal(olayYazimi({ ...gorev, onayIstenir: true, acik: false, kapaliykenYazilmaz: true }), 'yok');
    assert.equal(olayYazimi({ ...gorev, acik: true, kapaliykenYazilmaz: true }), 'tam');
    assert.equal(olayYazimi({ anahtarli: false, acik: false, sinif: 'gorev', onayIstenir: false, kapaliykenYazilmaz: true }), 'tam');
    assert.equal(olayYazimi({ anahtarli: true, acik: false, sinif: 'bilgi', onayIstenir: false }), 'yok');
    const sonuc = { anahtarli: true, sinif: 'bilgi', onayIstenir: false, onaySonucu: true };
    assert.equal(olayYazimi({ ...sonuc, acik: false }), 'yalniz-gelenler', 'onay sonucu kapalıyken de Gelenler\'e düşer (5046)');
    assert.equal(olayYazimi({ ...sonuc, onaySonucu: false, acik: false }), 'yok');
    assert.equal(olayYazimi({ ...sonuc, acik: true }), 'tam');
    assert.equal(olayYazimi({ ...sonuc, acik: false, kapaliykenYazilmaz: true }), 'yok');
  });
});
