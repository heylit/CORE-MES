import type { IlgiliKayitTuru } from '#paylasilan/sozlesme/toplantilar.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GOREVI_VAR, KAPALI_AKSIYON, baslamisMi, degisiklikOzeti, goreveCevirmeReddi, goruntulerMi, gorevTarihleri, katilimciFarki,
  ilgiliListesi, konuSutunlari, planlandiMi, yeniIlgililer, tekGunMu, zamanAraligi,
  RFQ_MADDESI_KONUSUZ, RFQ_MADDESI_TEKRAR, gundemRfqReddi, rfqDegisirMi, rfqTutanakNotu, rfqYazabilirMi, yeniRfqMaddeleri,
  blokGorurMu, devredenVardiya, goruntuyuSuz, isEtiketi, isleriAyir, mesajSatiri, oncekiKaynaklari, oncekiSatirlariniSuz, gundemSirasiGecerliMi, hatirlatmaBasligi, notDegistirirMi, notYazilirMi, oeeTonu, oncekiGun, sureMetni, yuzde, hazirlikGoruntuBlogu, hazirlikKaynaklari, hazirlikSatirlariniSuz, projeHazirlikBlogu, projesizHazirlikBlogu,
  rfqDosyaBlogu, rfqOnTeknikBlogu, rfqOzetBlogu, rfqsizBlok, GOREVI_BITTI, GOREVI_BITTI_PROJESIZ, aksiyonDurumuReddi, kopyaDosyaAdi, kopyaKaydi, kopyaYazilirMi,
} from './kurallar.ts';
import { uretimBlogu } from './girdiler.ts';
import type { GirdiBloguVerisi } from '#paylasilan/sozlesme/toplantilar.ts';

test('TOP-1: toplantı tesis saatiyle aynı gün biter', () => {
  assert.equal(tekGunMu('2026-11-21T06:30:00Z', '2026-11-21T07:15:00Z'), true);
  // 23:30-00:30 tesis saati (UTC+3): iki gün.
  assert.equal(tekGunMu('2026-11-21T20:30:00Z', '2026-11-21T21:30:00Z'), false);
});

test('TOP-2, TOP-3: yalnız planlanan değişir; yapıldı başlangıçtan sonra', () => {
  assert.deepEqual(['planlandi', 'yapildi', 'iptal'].map((d) => planlandiMi(d as 'planlandi')), [true, false, false]);
  assert.equal(baslamisMi('2026-11-21T06:30:00Z', '2026-11-21T06:29:59Z'), false);
  assert.equal(baslamisMi('2026-11-21T06:30:00Z', '2026-11-21T06:30:00Z'), true);
});

test('TOP-5: aksiyon açıkken ve görevi yokken göreve çevrilir', () => {
  assert.equal(goreveCevirmeReddi({ aksiyonDurumu: 'bitti', gorevVar: false }), KAPALI_AKSIYON);
  assert.equal(goreveCevirmeReddi({ aksiyonDurumu: 'acik', gorevVar: true }), GOREVI_VAR);
  assert.equal(goreveCevirmeReddi({ aksiyonDurumu: 'acik', gorevVar: false }), null);
});

test('TOP-6: düzenleyen, katılımcı ve toplantilar.oku görür; başkası görmez', () => {
  const kisi = { id: 7, islemler: [] as string[] };
  assert.equal(goruntulerMi(kisi, 7, false), true);
  assert.equal(goruntulerMi(kisi, 8, true), true);
  assert.equal(goruntulerMi(kisi, 8, false), false);
  assert.equal(goruntulerMi({ id: 7, islemler: ['toplantilar.oku'] }, 8, false), true);
  assert.equal(goruntulerMi({ id: 7, islemler: ['toplantilar.yaz'] }, 8, false), false);
});

test('TOP-7: eski konu sütunu ana kaydı taşır; sipariş, malzeme ve serbest konuda boş', () => {
  for (const konu of [{ tur: 'proje', id: 3 }, { tur: 'uretim-emri', id: 4 }, { tur: 'firma', id: 5 }, { tur: 'serbest' }, { tur: 'siparis', id: 6 }, { tur: 'malzeme', id: 7 }] as const) {
    const sutun = konuSutunlari(konu);
    assert.equal(Object.values(sutun).filter((v) => v !== null).length, ['serbest', 'siparis', 'malzeme'].includes(konu.tur) ? 0 : 1);
  }
});

test('TOP-26: ilgili liste ana kayıtla başlar, öteki kayıtlar sırasıyla, korunan sona; tekrar düşer; yalnız yeni bağ denetlenir', () => {
  const liste = ilgiliListesi({ tur: 'rfq', id: 1 }, [{ tur: 'malzeme', id: 9 }, { tur: 'siparis', id: 4 }, { tur: 'rfq', id: 1 }], [{ tur: 'siparis', id: 5 }, { tur: 'malzeme', id: 9 }]);
  assert.deepEqual(liste, [
    { tur: 'rfq', kayitId: 1, ana: true }, { tur: 'malzeme', kayitId: 9, ana: false }, { tur: 'siparis', kayitId: 4, ana: false }, { tur: 'siparis', kayitId: 5, ana: false },
  ]);
  assert.deepEqual(ilgiliListesi({ tur: 'serbest' }, [], []), []);
  assert.deepEqual(yeniIlgililer(liste, [{ tur: 'rfq', kayitId: 1 }, { tur: 'siparis', kayitId: 5 }]).map((l) => `${l.tur}:${String(l.kayitId)}`), ['malzeme:9', 'siparis:4']);
});

test('TOP-8, TOP-9: zaman aralığı tesis saatiyle; saat değişince önceki aralık yazılır', () => {
  assert.equal(zamanAraligi('2026-11-21T06:30:00Z', '2026-11-21T07:15:00Z'), '21.11.2026 09:30-10:15');
  const eski = { baslik: 'Haftalık', baslangic: '2026-11-21T06:30:00Z', bitis: '2026-11-21T07:15:00Z', yer: 'Salon' };
  assert.deepEqual(degisiklikOzeti(eski, { ...eski, yer: 'Ofis' }), { degisenler: ['yer'], zaman: '21.11.2026 09:30-10:15' });
  // Aynı an, farklı yazım: saat değişmedi.
  assert.deepEqual(degisiklikOzeti(eski, { ...eski, baslangic: '2026-11-21T09:30:00+03:00' }).degisenler, []);
  assert.deepEqual(degisiklikOzeti(eski, { ...eski, bitis: '2026-11-21T07:45:00Z', baslik: 'Aylık' }), {
    degisenler: ['saat', 'başlık'], zaman: '21.11.2026 09:30-10:45 (önceki: 21.11.2026 09:30-10:15)',
  });
});

test('TOP-10: davet eklenene, değişiklik kalana, iptal çıkana', () => {
  assert.deepEqual(katilimciFarki([1, 2, 3], [3, 4, 2]), { eklenen: [4], kalan: [3, 2], cikan: [1] });
});

test('TOP-11: görevin planı bugünden son tarihe; geçmiş son tarihte tek gün', () => {
  assert.deepEqual(gorevTarihleri('2026-11-19', '2026-11-28'), { planBaslangic: '2026-11-19', planBitis: '2026-11-28' });
  assert.deepEqual(gorevTarihleri('2026-11-19', '2026-11-10'), { planBaslangic: '2026-11-10', planBitis: '2026-11-10' });
});

test('TOP-12: gündem sırası null (genel) ya da 1..uzunluk', () => {
  assert.deepEqual([null, 0, 1, 3, 4].map((x) => gundemSirasiGecerliMi(x, 3)), [true, false, true, true, false]);
  assert.equal(gundemSirasiGecerliMi(1, 0), false);
});

test('TOP-13: not yalnız planlanan toplantıda, yalnız yazanı değiştirir', () => {
  assert.deepEqual((['planlandi', 'yapildi', 'iptal'] as const).map((d) => notYazilirMi(d)), [true, false, false]);
  assert.equal(notDegistirirMi('planlandi', 5, 5), true);
  assert.equal(notDegistirirMi('planlandi', 5, 6), false);
  assert.equal(notDegistirirMi('yapildi', 5, 5), false);
});

test('TOP-14: blok kaynağın okuma işlemini ister; görüntü okuyana göre süzülür', () => {
  assert.equal(blokGorurMu('oee', []), false);
  assert.equal(blokGorurMu('oee', ['oee.oku']), true);
  assert.equal(blokGorurMu('kalite', ['oee.oku']), false);
  assert.equal(blokGorurMu('onceki-aksiyonlar', []), true);
  const bloklar: GirdiBloguVerisi[] = [
    { kod: 'oee', durum: 'tamam', ozet: '%60', ton: 'kotu', satirlar: [{ etiket: 'ORN-T1', deger: '%60', ton: 'kotu' }] },
    { kod: 'onceki-aksiyonlar', durum: 'tamam', ozet: '0', ton: 'iyi', satirlar: [] },
  ];
  const suzulmus = goruntuyuSuz(bloklar, []);
  assert.deepEqual(suzulmus[0], { kod: 'oee', durum: 'yetkisiz', ozet: null, ton: 'notr', satirlar: [] });
  assert.equal(suzulmus[1], bloklar[1]);
});

test('TOP-15: değer yazımı; veri yoksa null', () => {
  assert.equal(yuzde(null), null);
  assert.equal(yuzde(0.654), '%65');
  assert.deepEqual([null, 0.64, 0.65, 0.749, 0.75].map(oeeTonu), ['notr', 'kotu', 'uyari', 'uyari', 'iyi']);
  assert.deepEqual([600, 3600, 5400].map(sureMetni), ['10 dk', '1 sa', '1 sa 30 dk']);
  assert.equal(oncekiGun('2026-03-01'), '2026-02-28');
  assert.equal(oncekiGun('2026-01-01'), '2025-12-31');
  assert.equal(hatirlatmaBasligi('Fikstürü kontrol et', '2026-12-05'), 'Fikstürü kontrol et (son tarih 05.12.2026)');
});

test('TOP-6 girdide: önceki aksiyon satırı kaynak toplantısı görünmüyorsa çıkar; kaynak kimliği cevaba gitmez', () => {
  const b = { kod: 'onceki-aksiyonlar', durum: 'tamam', ozet: '2', ton: 'uyari', satirlar: [
    { etiket: 'ORN-a', deger: '01.12', ton: 'notr', kaynakToplantiId: 1 },
    { etiket: 'ORN-b', deger: '02.12', ton: 'notr', kaynakToplantiId: 2 },
    { etiket: 'ORN-c', deger: '03.12', ton: 'notr' },
  ] } as GirdiBloguVerisi;
  assert.deepEqual(oncekiKaynaklari([b]), [1, 2]);
  assert.deepEqual(oncekiSatirlariniSuz(b, new Set([2])), { ...b, ozet: '1', ton: 'uyari', satirlar: [{ etiket: 'ORN-b', deger: '02.12', ton: 'notr' }] });
  assert.equal(oncekiSatirlariniSuz(b, new Set()).ton, 'iyi');
});

test('TOP-16: devreden vardiya toplantıya en yakın bitiştir (2 saat içinde); gece vardiyası ertesi gün biter', () => {
  const v = (ad: string, baslangic: string, bitis: string, aktif = true) => ({ ad, baslangic, bitis, aktif });
  const uc = [v('ORN-Sabah', '08:00', '16:00'), v('ORN-Akşam', '16:00', '00:00'), v('ORN-Gece', '00:00', '08:00')];
  const sec = (liste: typeof uc, an: string) => {
    const d = devredenVardiya(() => liste, Date.parse(an));
    return d === null ? null : [d.ad, new Date(d.bas).toISOString(), new Date(d.son).toISOString()];
  };
  // Tesis saati UTC+3: 16:00 değişiminde sabah devreder.
  assert.deepEqual(sec(uc, '2026-11-21T13:00:00Z'), ['ORN-Sabah', '2026-11-21T05:00:00.000Z', '2026-11-21T13:00:00.000Z']);
  // 07:45'te gece vardiyası (00:00-08:00) devreder.
  assert.deepEqual(sec(uc, '2026-11-21T04:45:00Z'), ['ORN-Gece', '2026-11-20T21:00:00.000Z', '2026-11-21T05:00:00.000Z']);
  // 23:50'de akşam (bitiş 00:00) ertesi gün biter.
  assert.deepEqual(sec(uc, '2026-11-21T20:50:00Z'), ['ORN-Akşam', '2026-11-21T13:00:00.000Z', '2026-11-21T21:00:00.000Z']);
  // Gece yarısını geçen vardiya: 22:00-06:00, toplantı ertesi sabah 06:10.
  assert.deepEqual(sec([v('ORN-Gece', '22:00', '06:00')], '2026-11-22T03:10:00Z'), ['ORN-Gece', '2026-11-21T19:00:00.000Z', '2026-11-22T03:00:00.000Z']);
  // Eşit uzaklıkta önce biten; pasif vardiya sayılmaz; 2 saatten uzak bitiş yoksa null.
  assert.equal(sec([v('ORN-Uzun', '10:00', '18:00'), v('ORN-Sabah', '08:00', '16:00')], '2026-11-21T14:00:00Z')![0], 'ORN-Sabah');
  assert.equal(sec([v('ORN-Sabah', '08:00', '16:00', false)], '2026-11-21T13:00:00Z'), null);
  assert.equal(sec(uc, '2026-11-21T09:00:00Z'), null);
  assert.equal(sec(uc, '2026-11-21T15:00:00Z')![0], 'ORN-Sabah');
  assert.equal(sec(uc, '2026-11-21T15:00:01Z'), null);
});

test('TOP-17: yarım iş çalışan adım; sıradaki iş emrin açık ilk adımı bekliyorsa; görünmeyen ve istasyonsuz adım gelmez', () => {
  const x = (id: number, emir: number, durum: 'bekliyor' | 'calisiyor', istasyonId: number | null = 1) => ({
    id, uretimEmriId: emir, emirNo: `ORN-${String(emir)}`, opNo: id * 10, ad: 'Op', durum, istasyonId,
  });
  const liste = [
    x(1, 1, 'calisiyor'), x(2, 1, 'bekliyor'), // emir 1: ilk adım çalışıyor, ikincisi sırada değil
    x(3, 2, 'bekliyor'), x(4, 2, 'bekliyor'), // emir 2: yalnız ilk adım sırada
    x(5, 3, 'bekliyor', 9), // görünmeyen istasyon
    x(6, 4, 'bekliyor', null), x(7, 4, 'bekliyor'), // istasyonsuz ilk adım (fason): sonraki adım sırada değil
  ];
  const { yarim, siradaki } = isleriAyir(liste, new Set([1]));
  assert.deepEqual(yarim.map((y) => y.id), [1]);
  assert.deepEqual(siradaki.map((y) => y.id), [3]);
  assert.equal(isEtiketi({ emirNo: 'ORN-UE-1', opNo: 20, ad: 'Freze' }), 'ORN-UE-1 · Op 20 Freze');
  assert.deepEqual(mesajSatiri('Duran tezgah yok'), { etiket: 'Duran tezgah yok', deger: null, ton: 'notr', mesaj: true });
});

test('TOP-18: devreye alma hazırlık görevleri; iptal gelmez, açık önce plan bitişine göre, geciken kötü, özet biten/toplam', () => {
  let sira = 0;
  const g = (ad: string, durum: string, planBitis: string, sorumlu: string | null = 'ORN Kişi') => ({ id: ++sira, ad, durum, planBitis, sorumlu });
  const b = projeHazirlikBlogu([
    g('Biten', 'bitti', '2026-11-01'), g('Sonra', 'yapilacak', '2026-12-10'), g('İptal', 'iptal', '2026-11-01'),
    g('Geciken', 'suruyor', '2026-11-20', null), g('Bugün', 'kontrolde', '2026-11-29'),
  ], '2026-11-29');
  assert.equal(b.ozet, '1/4 tamam');
  assert.equal(b.ton, 'kotu');
  assert.deepEqual(b.satirlar, [
    { etiket: 'Geciken · Sorumlu yok', deger: '20.11', ton: 'kotu' },
    { etiket: 'Bugün · ORN Kişi', deger: '29.11', ton: 'notr' },
    { etiket: 'Sonra · ORN Kişi', deger: '10.12', ton: 'notr' },
    { etiket: 'Biten · ORN Kişi', deger: 'Bitti', ton: 'iyi' },
  ]);
  assert.equal(projeHazirlikBlogu([g('A', 'yapilacak', '2026-12-01')], '2026-11-29').ton, 'uyari');
  assert.equal(projeHazirlikBlogu([g('A', 'bitti', '2026-11-01')], '2026-11-29').ton, 'iyi');
  const bos = projeHazirlikBlogu([g('İptal', 'iptal', '2026-11-01')], '2026-11-29');
  assert.deepEqual([bos.ozet, bos.satirlar.map((x) => x.etiket)], [null, ['Hazırlık görevi yok']]);
  assert.deepEqual(projesizHazirlikBlogu().satirlar.map((x) => [x.etiket, x.mesaj]), [['Konu proje değil; proje seçilince dolar', true]]);
  const cok = projeHazirlikBlogu(Array.from({ length: 15 }, (_, i) => g(`G${String(i).padStart(2, '0')}`, 'yapilacak', '2026-12-01')), '2026-11-29');
  assert.equal(cok.satirlar.length, 13);
  assert.deepEqual(cok.satirlar[12], { etiket: '+3 görev daha', deger: null, ton: 'notr', mesaj: true });
  assert.equal(cok.ozet, '0/15 tamam');
});

test('TOP-18 (3905 a): kapanış görüntüsü satırları kimlikle saklar; okurken okuyanın göremediği görev çıkar, özet ve sınır kalandan kurulur', () => {
  const g = (id: number, durum: string, planBitis: string) => ({ id, ad: `G${String(id)}`, durum, planBitis, sorumlu: 'ORN Kişi' });
  const goruntu = hazirlikGoruntuBlogu([g(1, 'bitti', '2026-11-01'), g(2, 'suruyor', '2026-11-20'), g(3, 'yapilacak', '2026-12-10')], '2026-11-29');
  assert.deepEqual(hazirlikKaynaklari([goruntu]), [2, 3, 1]);
  const herkes = hazirlikSatirlariniSuz(goruntu, new Set([1, 2, 3]));
  assert.equal(herkes.ozet, '1/3 tamam');
  assert.equal(herkes.ton, 'kotu');
  assert.ok(herkes.satirlar.every((x) => !('gorevId' in x)), 'kimlik cevaba çıkmaz');
  const kendi = hazirlikSatirlariniSuz(goruntu, new Set([3]));
  assert.deepEqual([kendi.ozet, kendi.ton, kendi.satirlar], ['0/1 tamam', 'uyari', [{ etiket: 'G3 · ORN Kişi', deger: '10.12', ton: 'notr' }]]);
  assert.deepEqual(hazirlikSatirlariniSuz(goruntu, new Set()).satirlar.map((x) => x.etiket), ['Hazırlık görevi yok']);
  const projesiz = projesizHazirlikBlogu();
  assert.deepEqual(hazirlikSatirlariniSuz(projesiz, new Set()), projesiz);
  const yetkisiz = { kod: 'proje-hazirlik' as const, durum: 'yetkisiz' as const, ozet: null, ton: 'notr' as const, satirlar: [] };
  assert.deepEqual(hazirlikSatirlariniSuz(yetkisiz, new Set()), yetkisiz);
  const cok = hazirlikGoruntuBlogu(Array.from({ length: 14 }, (_, i) => g(i + 1, 'yapilacak', '2026-12-01')), '2026-11-29');
  assert.equal(cok.satirlar.length, 14);
  assert.equal(hazirlikSatirlariniSuz(cok, new Set(Array.from({ length: 13 }, (_, i) => i + 1))).satirlar.at(-1)?.etiket, '+1 görev daha');
});

test('TOP-19 (3904-1 a): RFQ blokları; özet, dosya ve ön teknik satırları; okuma blokta işlemlerden biriyle; konu RFQ değilse uydurulmaz', () => {
  const r = {
    no: 'ORN-RFQ-1', musteriRfqNo: 'ORN-M-7', konu: 'ORN Flanş', durum: 'karar-bekliyor', firmaAd: 'ORN Müşteri',
    kalemler: Array.from({ length: 14 }, (_, i) => ({ tanim: `ORN Parça ${String(i)}`, miktar: i === 1 ? '12500.500' : '10.000', birim: i === 0 ? null : 'adet' })),
    belgeler: [{ ad: 'ORN-cizim.pdf', tur: 'cizim' }, { ad: 'ORN-model.stp', tur: 'step' }, { ad: 'ORN-not', tur: 'bilinmeyen' }],
    onTeknik: { uygun: 5, risk: 2, engel: 0, oneri: 'sartli' as const },
    karar: { karar: 'go' as const, zaman: '2026-11-28T09:00:00Z' },
  };
  const o = rfqOzetBlogu(r);
  assert.deepEqual([o.ozet, o.satirlar[0], o.satirlar[1], o.satirlar[2]?.deger, o.satirlar[3]?.deger],
    ['ORN-RFQ-1', { etiket: 'Konu', deger: 'ORN Flanş', ton: 'notr' }, { etiket: 'Durum', deger: 'Karar bekliyor', ton: 'notr' }, 'ORN Müşteri', 'ORN-M-7']);
  assert.deepEqual([o.satirlar[4]?.deger, o.satirlar[5]?.deger, o.satirlar[6]?.deger, o.satirlar.length, o.satirlar.at(-1)?.etiket], ['10', '12.500,5 adet', '10 adet', 4 + 12 + 1, '+2 kalem daha']);
  assert.deepEqual(rfqDosyaBlogu(r.belgeler).satirlar.map((x) => x.deger), ['Çizim (PDF)', '3B model (STEP)', 'bilinmeyen']);
  assert.equal(rfqDosyaBlogu(null).durum, 'yetkisiz');
  assert.deepEqual(rfqDosyaBlogu([]).satirlar.map((x) => x.etiket), ['Dosya yok']);
  const t = rfqOnTeknikBlogu(r.onTeknik, r.karar);
  assert.deepEqual([t.ozet, t.ton, t.satirlar.at(-1)], ['Şartlı', 'uyari', { etiket: 'Go/No-Go', deger: 'Go · 28.11.2026', ton: 'iyi' }]);
  assert.equal(rfqOnTeknikBlogu({ ...r.onTeknik, engel: 1 }, null).ton, 'kotu');
  assert.equal(rfqOnTeknikBlogu({ ...r.onTeknik, risk: 0 }, null).ton, 'iyi');
  assert.deepEqual(rfqOnTeknikBlogu(null, null).satirlar.map((x) => [x.etiket, x.deger]), [['Ön teknik değerlendirme yapılmadı', null], ['Go/No-Go', 'Karar bekliyor']]);
  assert.equal(rfqOnTeknikBlogu(null, { karar: 'no-go', zaman: '2026-11-28T09:00:00Z' }).satirlar.at(-1)?.ton, 'kotu');
  assert.deepEqual(rfqsizBlok('rfq-ozet').satirlar.map((x) => x.etiket), ['Konu RFQ değil; RFQ seçilince dolar']);
  assert.deepEqual([blokGorurMu('rfq-ozet', ['siparisler.oku']), blokGorurMu('rfq-ozet', ['siparisler.rfq-degerlendir']), blokGorurMu('rfq-ozet', ['projeler.oku'])], [true, true, false]);
  assert.deepEqual(konuSutunlari({ tur: 'rfq', id: 7 }), { projeId: null, uretimEmriId: null, firmaId: null, rfqId: 7 });
});

test('TOP-21 (4057 a): RFQ bağı yalnız RFQ konusunda ve tek; önceki bağ yeniden denetlenmez; yazma dört koşulla; tutanak satırı adla', () => {
  const m = (rfqMadde: string | null) => ({ rfqMadde });
  assert.equal(gundemRfqReddi('serbest', [m(null), m(null)]), null);
  assert.deepEqual(gundemRfqReddi('proje', [m(null), m('rfq:odeme')]), { ileti: RFQ_MADDESI_KONUSUZ, alan: 'gundem.1' });
  assert.deepEqual(gundemRfqReddi('rfq', [m('rfq:odeme'), m(null), m('rfq:odeme')]), { ileti: RFQ_MADDESI_TEKRAR, alan: 'gundem.2' });
  assert.equal(gundemRfqReddi('rfq', [m('rfq:odeme'), m('baslik:tezgah')]), null);
  assert.deepEqual(yeniRfqMaddeleri([m('rfq:odeme'), m(null), m('baslik:tezgah')], new Set(['rfq:odeme'])), ['baslik:tezgah']);
  const tam = { yaz: true, rfqIslemi: true, durum: 'planlandi' as const, yazilir: true };
  assert.equal(rfqYazabilirMi(tam), true);
  assert.deepEqual([{ yaz: false }, { rfqIslemi: false }, { durum: 'yapildi' as const }, { yazilir: false }].map((x) => rfqYazabilirMi({ ...tam, ...x })), [false, false, false, false]);
  const secenekler = [{ deger: 'risk', ad: 'Risk' }];
  assert.equal(rfqTutanakNotu({ etiket: 'Tezgah ve kapasite', deger: 'risk', not: 'ORN-DMU vardiya 2', secenekler }), "RFQ'ya yazıldı · Tezgah ve kapasite: Risk · ORN-DMU vardiya 2");
  assert.equal(rfqTutanakNotu({ etiket: 'Ödeme', deger: null, not: null, secenekler: [] }), "RFQ'ya yazıldı · Ödeme: boş");
  assert.equal(rfqTutanakNotu({ etiket: 'Sertifika', deger: '3.1', not: null, secenekler: [{ deger: 'Muayene belgesi (3.1)', ad: 'Muayene belgesi (3.1)' }] }),
    "RFQ'ya yazıldı · Sertifika: Muayene belgesi (3.1)");
  assert.deepEqual([rfqDegisirMi({ deger: 'risk', not: null }, { deger: 'risk', not: null }), rfqDegisirMi({ deger: 'risk', not: null }, { deger: 'risk', not: 'x' })], [false, true]);
  assert.equal(rfqTutanakNotu({ etiket: 'Ödeme', deger: 'x', not: 'y'.repeat(2000), secenekler: [] }).length, 1000);
});

test('TOP-28 (4973): görevi bitmiş aksiyon toplantıdan açılmaz ve iptal edilmez; görevi olmayan ya da süren serbesttir', () => {
  for (const yeni of ['acik', 'iptal'] as const) assert.equal(aksiyonDurumuReddi(yeni, { durum: 'bitti', toplantidanAcilir: false }), GOREVI_BITTI);
  assert.equal(aksiyonDurumuReddi('bitti', { durum: 'bitti', toplantidanAcilir: false }), null);
  for (const durum of [null, 'yapilacak', 'suruyor', 'kontrolde']) {
    for (const yeni of ['acik', 'bitti', 'iptal'] as const) assert.equal(aksiyonDurumuReddi(yeni, durum === null ? null : { durum, toplantidanAcilir: false }), null);
  }
});

test('TOP-29 (4974): projesiz görevi bitmiş aksiyon yeniden açılır; açılmadan iptal edilmez', () => {
  const gorev = { durum: 'bitti', toplantidanAcilir: true };
  assert.deepEqual((['acik', 'bitti', 'iptal'] as const).map((y) => aksiyonDurumuReddi(y, gorev)), [null, null, GOREVI_BITTI_PROJESIZ]);
});

test('üretim girdisi bütün sayılanı yazar: vardiyası girilmemiş makinenin adedi orana girmese de toplantıda görünür (4924 D3)', () => {
  const istasyon = { saglam: 0, hurda: 0, red: 0, sayilan: { saglam: 12, hurda: 5 } } as Parameters<typeof uretimBlogu>[0][number];
  const b = uretimBlogu([istasyon, { ...istasyon, saglam: 80, sayilan: { saglam: 80, hurda: 3 } }]);
  assert.deepEqual([b.ozet, ...b.satirlar.map((x) => x.deger)], ['92 sağlam', '92', '8', '%8']);
});

test('TOP-34 (4129-5): kopya yalnız yapılmış toplantıda; dosya adı çizim, madde, tarih ve başlıktır, aynı adlı iki çizim ayrı dosyadır, Windows\'ta geçersiz harf kalmaz; kayıt RFQ, proje, firma sırasıyla', () => {
  assert.deepEqual((['planlandi', 'yapildi', 'iptal'] as const).map(kopyaYazilirMi), [false, true, false]);
  const ciz = (id: number, ad: string, revKodu: string | null = null, gundemSira: number | null = null, dosyaTuru = 'pdf') => ({ id, ad, revKodu, gundemSira, dosyaTuru });
  const adi = (baslik: string, c: ReturnType<typeof ciz>, oteki: ReturnType<typeof ciz>[] = []) => kopyaDosyaAdi({ gun: '2026-12-01', baslik }, c, [c, ...oteki]);
  assert.equal(adi('ORN-Teknik: gözden/geçirme?', ciz(1, 'ORN-PRC  1042', 'C', 2)), 'ORN-PRC 1042 Rev C - Madde 2 - 2026-12-01 ORN-Teknik- gözden-geçirme- (işaretli).pdf');
  assert.equal(adi('ORN', ciz(1, 'ORN-model')), 'ORN-model - Genel - 2026-12-01 ORN (işaretli).pdf');
  // Uzun ad ve başlık kesilir; revizyon, madde, tarih ve son ek kalır.
  const uzun = adi('x'.repeat(400), ciz(1, 'y'.repeat(300), 'C', 3));
  assert.equal(uzun.length, 120);
  assert.match(uzun, /^y{45} Rev C - Madde 3 - 2026-12-01 x{30} \(işaretli\)\.pdf$/);
  assert.match(adi('ORN', ciz(1, 'y'.repeat(300), 'C', 3)), /^y{72} Rev C - Madde 3 - 2026-12-01 ORN \(işaretli\)\.pdf$/);
  // En uzun revizyon (40), madde, 3B ve çizim numarası birlikte: hiçbiri kesilmez, ad yine sınırdadır.
  const enUzun = ciz(1234567, 'y'.repeat(300), 'R'.repeat(40), 100, 'step');
  const dolu = adi('x'.repeat(200), enUzun, [{ ...enUzun, id: 1234568 }]);
  assert.equal(dolu.length <= 120, true);
  assert.match(dolu, /^y+ 3B \(1234567\) Rev R{40} - Madde 100 - 2026-12-01 x+ \(işaretli\)\.pdf$/);
  // Kesilince aynılaşan iki uzun ad da numarayla ayrılır; harf bölünmez.
  const kuyruklu = (id: number, kuyruk: string) => ciz(id, `${'y'.repeat(90)}${kuyruk}`);
  assert.notEqual(adi('x'.repeat(90), kuyruklu(1, 'A'), [kuyruklu(2, 'B')]), adi('x'.repeat(90), kuyruklu(2, 'B'), [kuyruklu(1, 'A')]));
  assert.doesNotMatch(adi('🔧'.repeat(100), ciz(1, 'ORN')), /\p{Surrogate}/u);
  // Aynı adlı PDF ve model "3B" ile, aynı türde aynı adlı iki belge çizim numarasıyla ayrılır; madde ya da revizyon farklıysa numara gerekmez.
  const pdf = ciz(7, 'ORN-PRC-1042', 'C'), ikinci = ciz(8, 'orn-prc-1042', 'C'), model = ciz(11, 'ORN-PRC-1042', 'C', null, 'step');
  assert.deepEqual([adi('ORN', pdf, [model]), adi('ORN', model, [pdf])],
    ['ORN-PRC-1042 Rev C - Genel - 2026-12-01 ORN (işaretli).pdf', 'ORN-PRC-1042 3B Rev C - Genel - 2026-12-01 ORN (işaretli).pdf']);
  assert.deepEqual([adi('ORN', pdf, [ikinci]), adi('ORN', ikinci, [pdf])],
    ['ORN-PRC-1042 (7) Rev C - Genel - 2026-12-01 ORN (işaretli).pdf', 'orn-prc-1042 (8) Rev C - Genel - 2026-12-01 ORN (işaretli).pdf']);
  // ı/i farkı da aynı ad sayılır.
  assert.match(adi('ORN', ciz(12, 'ORN-KAPI'), [ciz(13, 'ORN-kapi')]), /^ORN-KAPI \(12\) /);
  assert.equal(adi('ORN', pdf, [ciz(9, 'ORN-PRC-1042', 'D'), ciz(10, 'ORN-PRC-1042', 'C', 1)]), 'ORN-PRC-1042 Rev C - Genel - 2026-12-01 ORN (işaretli).pdf');
  // Klasör ana kayıttandır (4142 ilgili listesinin başı); öteki kayıtlar yer seçmez.
  const i = (tur: IlgiliKayitTuru, kayitId: number, ana = false) => ({ tur, kayitId, ana });
  assert.deepEqual(kopyaKaydi([i('proje', 3), i('rfq', 5, true), i('firma', 4)]), { tur: 'rfq', id: 5 });
  assert.deepEqual(kopyaKaydi([i('siparis', 8, true), i('rfq', 5)]), { tur: 'siparis', id: 8 });
  assert.deepEqual(kopyaKaydi([i('proje', 3, true)]), { tur: 'proje', id: 3 });
  assert.deepEqual(kopyaKaydi([i('firma', 4, true)]), { tur: 'firma', id: 4 });
  assert.equal(kopyaKaydi([i('uretim-emri', 2, true), i('rfq', 5)]), null);
  assert.equal(kopyaKaydi([i('malzeme', 7, true)]), null);
  assert.equal(kopyaKaydi([i('rfq', 5)]), null);
  assert.equal(kopyaKaydi([]), null);
});
