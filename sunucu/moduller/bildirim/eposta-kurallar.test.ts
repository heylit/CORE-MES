import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { EPOSTA_KONULARI, EPOSTA_OZET_TURLERI, EPOSTA_SABLON_AD_EN_UZUN, EPOSTA_VARSAYILAN_DUZEN, EPOSTA_YER_TUTUCULARI, adrestekiOnayEylemi, onayEylemiYolu, turKonusu, turOnayi } from '#paylasilan/sozlesme/bildirim-eposta.ts';
import { EPOSTA_AKISLARI, EPOSTA_OLAY_SABLONLARI, olaySablonuBul } from '#paylasilan/sozlesme/eposta-olay-sablonlari.ts';
import { BILDIRIM_TURLERI } from '#paylasilan/sozlesme/bildirim.ts';
import { EPOSTA_KALEM_EN_COK, ayrintiHazirla, ayrintiOku, ayrintiSuz, ozetAyrintisi, type EpostaAyrintiGirdisi } from './eposta-ayrinti.ts';
import {
  BOS_AYRINTI_DEGERLERI, kaynakGondermeyeUygun, olayAkisi, olaySablonu, kopyaAdi, sablonSec, EPOSTA_LOGO_EN_BUYUK, VARSAYILAN_SABLONLAR, bildirimAcikMi, epostaLogosu, kademeDegeri, sablonIcerigi, sablonYerTutucuHatasi, seritRengi, disKipMi, epostaKipi, bilinmeyenYerTutucular, epostaKur, kayitBaglantisi, kisiEpostaAlir, sablonDoldur, sessizMi,
  konuEtiketi, sonrakiDenemeDk, turKademesi, varsayilanTetikleyici, yukseltmeCumlesi, type EpostaDegerleri, epostaYolu,
} from './kurallar.ts';

const DEGER: EpostaDegerleri = {
  alici_adi: 'Deneme Kişi', olay: 'Satın alma talebi onay bekliyor', kayit_no: 'ORN-TLP-0042', tarih: '17.11.2026 09:30', gecikme_gunu: null,
  istasyon: null, kayit_baglantisi: 'http://10.0.0.5:4100/satin-alma/onaylar', onem: 'Uyarı', kademe: null, kayit_basligi: null, zaman_araligi: null, yer: null, duzenleyen: null, ...BOS_AYRINTI_DEGERLERI,
};

describe('e-posta kuralları (3397)', () => {
  test('BIL-40: her konunun varsayılan şablonu yalnız izinli yer tutucu kullanır', () => {
    for (const konu of EPOSTA_KONULARI) {
      const s = VARSAYILAN_SABLONLAR[konu];
      assert.deepEqual(bilinmeyenYerTutucular(`${s.konuKalibi}\n${s.govde}`), [], konu);
      assert.ok(s.konuKalibi.length <= 150 && s.govde.length <= 2000, konu);
    }
  });

  test('BIL-40: tür konusu kaynak modülden gelir; bilinmeyen modül genel', () => {
    assert.equal(turKonusu('satin-alma.talep-onay-bekliyor'), 'satin-alma');
    assert.equal(turKonusu('siparisler.termin-yaklasiyor'), 'satis');
    assert.equal(turKonusu('istasyonlar.makine-durdu'), 'uretim');
    assert.equal(turKonusu('yok.boyle'), 'genel');
  });

  test('BIL-41: bilinmeyen yer tutucu adıyla döner, izinliler geçer', () => {
    assert.deepEqual(bilinmeyenYerTutucular(EPOSTA_YER_TUTUCULARI.map((y) => `{${y}}`).join(' ')), []);
    assert.deepEqual(bilinmeyenYerTutucular('Merhaba {musteri_adi}, {fiyat} {olay} {musteri_adi}'), ['musteri_adi', 'fiyat']);
    assert.equal(sablonDoldur('{olay} · {gecikme_gunu} · {bilinmeyen}', DEGER), 'Satın alma talebi onay bekliyor ·  · {bilinmeyen}');
  });

  test('BIL-42: bağlantı yalnız http(s) kök adresinden kurulur', () => {
    assert.equal(kayitBaglantisi('http://10.0.0.5:4100/', '/stok'), 'http://10.0.0.5:4100/stok');
    assert.equal(kayitBaglantisi('https://mes.ornek.local', null), 'https://mes.ornek.local/');
    assert.equal(kayitBaglantisi('', '/stok'), null);
    assert.equal(kayitBaglantisi('javascript:alert(1)', '/stok'), null);
    assert.equal(kayitBaglantisi('http://10.0.0.5/yol', '/stok'), null);
  });

  test('BIL-43: tablo yalnız seçili ve dolu alanlardan; HTML kaçışlanır, simge cid ile gömülüdür', () => {
    const g = epostaKur({
      sablon: { konuKalibi: '[CORE MES] {olay} · {kayit_no}', govde: 'Merhaba {alici_adi},\n\n<b>{olay}</b>', tabloAlanlari: ['kayit_no', 'gecikme_gunu', 'tarih'] },
      degerler: { ...DEGER, alici_adi: '<script>x</script>' }, baslik: 'Satın alma talebi onay bekliyor', onem: 'uyari', simgeVar: true,
    });
    assert.equal(g.konu, '[CORE MES] Satın alma talebi onay bekliyor · ORN-TLP-0042');
    assert.match(g.metin, /Kayıt no: ORN-TLP-0042/);
    assert.match(g.metin, /Tarih: 17\.11\.2026 09:30/);
    assert.doesNotMatch(g.metin, /Gecikme günü/);
    assert.match(g.metin, /Kayda git: http:\/\/10\.0\.0\.5:4100\/satin-alma\/onaylar/);
    assert.ok(!g.html.includes('<script>'));
    assert.ok(g.html.includes('&lt;script&gt;'));
    assert.ok(g.html.includes('&lt;b&gt;'));
    assert.ok(g.html.includes('src="cid:simge"'));
    assert.doesNotMatch(g.html, /src="https?:/);
  });

  test('BIL-43: boş kayıt no konuda artık ayraç bırakmaz; bağlantı yoksa düğme yok', () => {
    const g = epostaKur({
      sablon: VARSAYILAN_SABLONLAR.genel, degerler: { ...DEGER, kayit_no: null, kayit_baglantisi: null }, baslik: 'Olay', onem: 'bilgi', simgeVar: false,
    });
    assert.doesNotMatch(g.konu, /·\s*$/);
    assert.doesNotMatch(g.html, /Kayda git/);
    assert.doesNotMatch(g.html, /cid:simge/);
  });

  test('BIL-44: sessiz saat gece yarısını aşabilir; eşit ya da boş sınır sessiz saat değildir', () => {
    assert.equal(sessizMi(23, 22, 7), true);
    assert.equal(sessizMi(3, 22, 7), true);
    assert.equal(sessizMi(7, 22, 7), false);
    assert.equal(sessizMi(12, 22, 7), false);
    assert.equal(sessizMi(13, 12, 14), true);
    assert.equal(sessizMi(3, 5, 5), false);
    assert.equal(sessizMi(3, null, 7), false);
  });

  test('BIL-45: ayarsız tür türün e-posta varsayılanıyla, hemen, tekrarsız ve kademesiz', () => {
    assert.deepEqual(varsayilanTetikleyici('satin-alma.talep-onay-bekliyor'), {
      eposta: true, zaman: 'hemen', tekrarGun: null, tekrarEnCok: null, yukseltGun: null, yukseltRolIdleri: [], yukseltKisiIdleri: [], sablonId: null,
    });
    // 4445: onay sonucu da e-postayla gider; hatırlatma varsayılanda göndermez.
    assert.equal(varsayilanTetikleyici('satin-alma.talep-onaylandi').eposta, true);
    assert.equal(varsayilanTetikleyici('satin-alma.hatirlatma-taslak-bekliyor').eposta, false);
    // 4686: sık yinelenen haber ayar yazılana kadar günlük özettedir; iş bekleten olay bu listeye girmez.
    assert.equal(varsayilanTetikleyici('uretim-emirleri.emir-acildi').zaman, 'ozet');
    assert.equal(varsayilanTetikleyici('siparisler.onay-bekliyor').zaman, 'hemen');
    assert.deepEqual([...EPOSTA_OZET_TURLERI].sort(), ['siparisler.teklif-siparise-dondu', 'siparisler.teklif-verildi', 'stok.mal-kabul-yapildi', 'uretim-emirleri.emir-acildi', 'uretim-emirleri.emir-tamamlandi']);
    for (const t of EPOSTA_OZET_TURLERI) assert.equal(olaySablonuBul(t, null)?.sinif, 'bilgi', t);
  });

  test('BIL-46: operatör e-posta almaz; tür kapalıysa kimse almaz; kişi tercihi yoktur (3435-1)', () => {
    assert.equal(kisiEpostaAlir(true, ['satin-alma.onayla']), true);
    assert.equal(kisiEpostaAlir(false, ['satin-alma.onayla']), false);
    assert.equal(kisiEpostaAlir(true, ['arkon.operator']), false);
  });

  test('BIL-47: görev yapılınca, bilgi okununca, her sınıf arşivlenince kapanır', () => {
    const b = { okundu: null, arsivlendi: null, yapildi: null };
    assert.equal(bildirimAcikMi({ ...b, sinif: 'gorev' }), true);
    assert.equal(bildirimAcikMi({ ...b, sinif: 'gorev', okundu: 'x' }), true);
    assert.equal(bildirimAcikMi({ ...b, sinif: 'gorev', yapildi: 'x' }), false);
    assert.equal(bildirimAcikMi({ ...b, sinif: 'bilgi', okundu: 'x' }), false);
    assert.equal(bildirimAcikMi({ ...b, sinif: 'hatirlatma', arsivlendi: 'x' }), false);
  });

  test('BIL-48: geçici hatada 5 ve 15 dakika sonra; üçüncü denemeden sonra durur', () => {
    assert.equal(sonrakiDenemeDk(1), 5);
    assert.equal(sonrakiDenemeDk(2), 15);
    assert.equal(sonrakiDenemeDk(3), null);
  });

  test('BIL-50: bilinmeyen kip kurum içi sayılır; dış servise yalnız açık seçimle çıkılır', () => {
    assert.equal(epostaKipi('yerel-aktarici'), 'yerel-aktarici');
    assert.equal(epostaKipi('dis'), 'kurum-ici');
    assert.equal(disKipMi('dis-servis'), true);
    assert.equal(disKipMi('yerel-aktarici'), false);
    assert.equal(disKipMi(''), false);
  });

  // 4686
  const AYRINTI: EpostaAyrintiGirdisi = {
    varyant: 'teklif', firma: 'ORN-Tedarik A', bagliKayit: '3 teklif', sonTarih: '2026-12-30', oncelik: 'Acil', islemYapan: 'Deneme Kişi', sonuc: null,
    kalemler: { basliklar: ['Malzeme', 'Miktar'], satirlar: [{ kod: 'ORN-M-1', ad: 'ORN Mil', hucreler: ['12 adet'] }, { kod: null, ad: 'ORN Kartsız', hucreler: ['0,25 kg'] }] },
  };
  const eposta = (tur: string, ek: Partial<Parameters<typeof epostaKur>[0]> = {}) => {
    const olay = olaySablonuBul(tur.split('#')[0]!, tur.split('#')[1] ?? null)!;
    return epostaKur({
      sablon: olaySablonu(olay, VARSAYILAN_SABLONLAR['satin-alma']), baslik: olay.ad, onem: 'uyari', simgeVar: false, akis: olayAkisi(olay),
      degerler: { ...DEGER, olay: olay.ad, firma: 'ORN-Tedarik A', bagli_kayit: '3 teklif', son_tarih: '30.12.2026', oncelik: 'Acil', islem_yapan: 'Deneme Kişi' }, ...ek,
    });
  };

  test('BIL-61: her olay şablonu var olan türündür, tekildir, yalnız izinli yer tutucu ve var olan akış adımı kullanır, tutar istemez', () => {
    const anahtarlar = EPOSTA_OLAY_SABLONLARI.map((x) => `${x.tur}#${x.varyant ?? ''}`);
    assert.equal(new Set(anahtarlar).size, anahtarlar.length);
    for (const x of EPOSTA_OLAY_SABLONLARI) {
      assert.ok(x.tur in BILDIRIM_TURLERI, x.tur);
      assert.deepEqual(bilinmeyenYerTutucular(`${x.ad}\n${x.govde}`), [], x.ad);
      assert.ok(x.ad.length <= 80 && x.govde.length <= 2000, x.ad);
      if (x.akis) assert.ok(x.akis[1] < EPOSTA_AKISLARI[x.akis[0]].length, x.ad);
    }
    assert.ok(!(EPOSTA_YER_TUTUCULARI as readonly string[]).some((y) => /tutar|fiyat/.test(y)));
  });

  test('BIL-61: konu olay adıyla başlar, akış şeridi bulunulan adımı söyler, satır adları olayındır; logo ve üst bant konunun şablonundan', () => {
    const e = eposta('satin-alma.talep-onay-bekliyor#teklif');
    assert.equal(e.konu, '[CORE MES] Tedarikçi teklifi alındı, onay bekliyor · ORN-TLP-0042');
    assert.match(e.html, /4\/7 Karar<\/b> · sonra Sipariş/);
    assert.match(e.metin, /Tedarikçi: ORN-Tedarik A/);
    assert.match(e.metin, /İhtiyaç tarihi: 30\.12\.2026/);
    const olay = olaySablonuBul('satin-alma.talep-onay-bekliyor', 'talep')!;
    const s = olaySablonu(olay, { ...VARSAYILAN_SABLONLAR['satin-alma'], duzen: { ...EPOSTA_VARSAYILAN_DUZEN, ustBant: 'ORN Bant', tabloAdlari: { son_tarih: 'ORN Termin' } } });
    assert.equal(s.duzen.ustBant, 'ORN Bant');
    assert.deepEqual(s.duzen.tabloAdlari, { bagli_kayit: 'Üretim emri', son_tarih: 'ORN Termin' });
  });

  test('BIL-61: varyantsız ya da tanınmayan varyantlı olay konu şablonuna düşer', () => {
    assert.equal(olaySablonuBul('satin-alma.talep-onay-bekliyor', null), undefined);
    assert.equal(olaySablonuBul('satin-alma.talep-onay-bekliyor', 'yok'), undefined);
    assert.equal(olayAkisi(undefined), null);
  });

  test('BIL-62: şablon sırası yönetici şablonu, olay şablonu, konu şablonu', () => {
    const konu = VARSAYILAN_SABLONLAR['satin-alma'];
    const ozel = { ...konu, govde: 'ORN özel' };
    const olay = olaySablonuBul('satin-alma.talep-onay-bekliyor', 'talep');
    assert.equal(sablonSec({ ozel, olay, konu }).govde, 'ORN özel');
    assert.equal(sablonSec({ ozel: undefined, olay, konu }).govde, olay?.govde);
    assert.equal(sablonSec({ ozel: undefined, olay: undefined, konu }).govde, konu.govde);
  });

  test('BIL-61: kalem tablosu HTML ve düz metinde; sınırı aşan kalem sayıyla yazılır', () => {
    const satirlar = Array.from({ length: 13 }, (_, i) => ({ kod: `ORN-M-${String(i + 1)}`, ad: 'ORN Mil', hucreler: ['1 adet'] }));
    const a = ayrintiHazirla({ kalemler: { basliklar: ['Malzeme', 'Miktar'], satirlar } });
    assert.equal(a?.kalemler?.satirlar.length, EPOSTA_KALEM_EN_COK);
    assert.equal(a?.kalemler?.toplam, 13);
    const e = eposta('satin-alma.talep-onay-bekliyor#talep', { kalemler: a?.kalemler });
    for (const x of [e.html, e.metin]) {
      assert.match(x, /ORN-M-10\b/);
      assert.doesNotMatch(x, /ORN-M-11\b/);
      assert.match(x, /ve 3 kalem daha/);
    }
    for (const [n, gorunur] of [[EPOSTA_KALEM_EN_COK, false], [EPOSTA_KALEM_EN_COK + 1, true]] as const) {
      const sinirda = eposta('satin-alma.talep-onay-bekliyor#talep', { kalemler: ayrintiHazirla({ kalemler: { basliklar: ['Malzeme', 'Miktar'], satirlar: satirlar.slice(0, n) } })?.kalemler });
      for (const x of [sinirda.html, sinirda.metin]) assert.equal(/ve 1 kalem daha/.test(x), gorunur, String(n));
      for (const x of [sinirda.html, sinirda.metin]) assert.equal(/kalem daha/.test(x), gorunur, String(n));
    }
  });

  test('BIL-61: değer HTML olarak yorumlanmaz ve satır sonu konu satırına başlık ekleyemez', () => {
    const kotu = 'ORN <img src=x>\r\nBcc: baska@ornek.local';
    const a = ayrintiHazirla({ firma: kotu, kalemler: { basliklar: ['Malzeme', 'Miktar'], satirlar: [{ kod: null, ad: kotu, hucreler: ['1 <b>'] }] } });
    assert.equal(a?.firma, 'ORN <img src=x> Bcc: baska@ornek.local');
    const e = eposta('satin-alma.talep-onay-bekliyor#teklif', { kalemler: a?.kalemler, degerler: { ...DEGER, firma: a!.firma!, kayit_no: 'ORN-1\r\nBcc: baska@ornek.local' } });
    assert.doesNotMatch(e.konu, /[\r\n]/);
    assert.doesNotMatch(e.html, /<img src=x>/);
    assert.match(e.html, /ORN &lt;img src=x&gt;/);
    assert.match(e.html, /1 &lt;b&gt;/);
  });

  test('BIL-64: ayrıntı şeması kapalıdır: bilinmeyen alan (tutar), bozuk tarih ve uymayan hücre sayısı bütün ayrıntıyı düşürür; boş ayrıntı yazılmaz', () => {
    assert.deepEqual(ayrintiHazirla(AYRINTI)?.kalemler?.satirlar[1], { ad: 'ORN Kartsız', hucreler: ['0,25 kg'] });
    assert.equal(ayrintiHazirla({ ...AYRINTI, tutar: '100' } as EpostaAyrintiGirdisi), null);
    assert.equal(ayrintiHazirla({ ...AYRINTI, sonTarih: '30.12.2026' }), null);
    assert.equal(ayrintiHazirla({ kalemler: { basliklar: ['Malzeme', 'Miktar'], satirlar: [{ ad: 'ORN', hucreler: [] }] } }), null);
    assert.equal(ayrintiHazirla({ firma: null, kalemler: { basliklar: ['Malzeme'], satirlar: [] } }), null);
    assert.equal(ayrintiHazirla(undefined), null);
    assert.equal(ayrintiOku({ firma: 'ORN', gerekce: 'x' }), null);
  });

  test('BIL-65: firma yalnız onu görebilen alıcıda; satışta sipariş, ötekinde satın alma ya da kalite okuması', () => {
    const a = ayrintiHazirla(AYRINTI);
    const firma = (tur: string, islemler: string[]) => ayrintiSuz(tur, a, { islemler, ayrintiliKip: true }).ayrinti?.firma;
    assert.equal(firma('satin-alma.talep-onay-bekliyor', ['satin-alma.oku']), 'ORN-Tedarik A');
    assert.equal(firma('satin-alma.talep-onay-bekliyor', ['satin-alma.onayla']), 'ORN-Tedarik A');
    assert.equal(firma('satin-alma.talep-onay-bekliyor', ['satin-alma.talep-ac']), undefined);
    assert.equal(firma('stok.gkk-bekliyor', ['kalite-merkezi.oku']), 'ORN-Tedarik A');
    assert.equal(firma('stok.mal-kabul-yapildi', ['stok.oku', 'siparisler.oku']), undefined);
    assert.equal(firma('siparisler.onay-bekliyor', ['siparisler.oku']), 'ORN-Tedarik A');
    assert.equal(firma('siparisler.onay-bekliyor', ['satin-alma.oku']), undefined);
    assert.equal(ayrintiSuz('stok.mal-kabul-yapildi', a, { islemler: [], ayrintiliKip: true }).ayrinti?.kalemler?.toplam, 2);
  });

  test('BIL-67: düğme kaydın yoluna, yoksa olayın ekranına gider; ekranı açamayan alıcıda yol yazılmaz (ana sayfa)', () => {
    assert.equal(epostaYolu('stok.mal-kabul-yapildi', '/stok/mal-kabul/7', ['sayfa.stok']), '/stok/mal-kabul/7');
    assert.equal(epostaYolu('stok.gkk-bekliyor', null, ['sayfa.kalite-merkezi']), '/kalite-merkezi/giris-kontrolu');
    assert.equal(epostaYolu('stok.mal-kabul-yapildi', '/stok/mal-kabul/7', ['sayfa.satin-alma']), null);
    assert.equal(epostaYolu('satin-alma.talep-onay-bekliyor', '/satin-alma/talepler?talep=1', ['sayfa.taleplerim']), '/satin-alma/talepler?talep=1');
  });

  test('BIL-65: ayrıntısız kipte yetkili alıcıda da firma ve kalem adı yoktur; kalem sayısı, tarih ve öncelik kalır', () => {
    const r = ayrintiSuz('satin-alma.talep-onay-bekliyor', ayrintiHazirla(AYRINTI), { islemler: ['satin-alma.oku'], ayrintiliKip: false });
    assert.equal(r.ayrinti?.firma, undefined);
    assert.equal(r.ayrinti?.kalemler, undefined);
    assert.equal(r.kalemSayisi, 2);
    assert.equal(r.ayrinti?.sonTarih, '2026-12-30');
    assert.equal(r.ayrinti?.oncelik, 'Acil');
  });

  test('BIL-65: günlük özette satır eki firma, ilk kalem ve kalan sayıdır; aynı süzgeçten geçer', () => {
    const satirlar = [{ kod: 'ORN-K1', ad: 'ORN Çubuk', hucreler: ['120 kg', '30.12.2026'] }, { kod: 'ORN-K2', ad: 'ORN Plaka', hucreler: ['4 adet', ''] }];
    const ayrinti = ayrintiHazirla({ firma: 'ORN Firma', kalemler: { basliklar: ['Malzeme', 'Miktar', 'Termin'], satirlar } });
    const ek = (islemler: string[], ayrintiliKip = true, a = ayrinti) => ozetAyrintisi(ayrintiSuz('satin-alma.talep-onay-bekliyor', a, { islemler, ayrintiliKip }));
    assert.equal(ek(['satin-alma.oku']), 'ORN Firma · ORN Çubuk 120 kg ve 1 kalem daha');
    assert.equal(ek([]), 'ORN Çubuk 120 kg ve 1 kalem daha');
    assert.equal(ek(['satin-alma.oku'], false), '2 kalem');
    assert.equal(ek(['satin-alma.oku'], true, ayrintiHazirla({ kalemler: { basliklar: ['Malzeme', 'Miktar', 'Termin'], satirlar: satirlar.slice(0, 1) } })), 'ORN Çubuk 120 kg');
    assert.equal(ek(['satin-alma.oku'], true, null), null);
  });

  test('BIL-63: yapılmış görevin ilk e-postası da düşer; okunmuş haberin ilk e-postası gider, tekrarı düşer', () => {
    const acik = { sinif: 'gorev' as const, okundu: null, arsivlendi: null, yapildi: null };
    const haber = { ...acik, sinif: 'bilgi' as const, okundu: '2026-12-22' };
    assert.equal(kaynakGondermeyeUygun({ tekrarNo: 0, kaynak: { ...acik, yapildi: '2026-12-22' } }), false);
    assert.equal(kaynakGondermeyeUygun({ tekrarNo: 0, kaynak: acik }), true);
    assert.equal(kaynakGondermeyeUygun({ tekrarNo: 0, kaynak: haber }), true);
    assert.equal(kaynakGondermeyeUygun({ tekrarNo: 1, kaynak: haber }), false);
    assert.equal(kaynakGondermeyeUygun({ tekrarNo: 1, kaynak: null }), true);
  });

  test('BIL-51 (3431 a): konu etiketi yalnız acil, onay ve kademede; kademe türden okunur', () => {
    assert.equal(konuEtiketi({ onem: 'uyari' }), null);
    assert.equal(konuEtiketi({ onem: 'bilgi', onay: null, kademe: null }), null);
    assert.equal(konuEtiketi({ onem: 'acil', onay: { reddet: true } }), '[ACİL · Onay]');
    assert.equal(konuEtiketi({ onem: 'uyari', kademe: { no: 3, toplam: 5, ad: 'Gecikti' } }), '[Kademe 3/5]');
    assert.deepEqual(turKademesi('malzemeler.kademe-kart-onay-gecikti'), { no: 3, toplam: 5, ad: 'Gecikti' });
    assert.equal(turKademesi('satin-alma.talep-onay-bekliyor'), null);
    const g = epostaKur({
      sablon: VARSAYILAN_SABLONLAR['satin-alma'], degerler: DEGER, baslik: 'Satın alma talebi onay bekliyor', onem: 'acil', simgeVar: false,
      onay: { reddet: true }, kademe: { no: 3, toplam: 5, ad: 'Gecikti' },
    });
    assert.equal(g.konu, '[ACİL · Onay · Kademe 3/5] [CORE MES] Satın alma talebi onay bekliyor · ORN-TLP-0042');
    assert.match(g.metin, /Kademe 3 \/ 5: Gecikti/);
    assert.match(g.html, /Kademe 3 \/ 5: Gecikti/);
    assert.match(g.html, />Acil</);
  });

  test('BIL-52 (3431 a): yükseltme cümlesi rol adıyla; kişi adı yazılmaz; yükseltme yoksa cümle yok', () => {
    assert.equal(yukseltmeCumlesi(0, null, ['ORN Müdür'], false), null);
    assert.equal(yukseltmeCumlesi(0, 2, ['ORN Müdür'], false), '2 gün içinde kapanmazsa ORN Müdür rolü de alır.');
    assert.equal(yukseltmeCumlesi(0, 2, ['ORN A', 'ORN B'], true), '2 gün içinde kapanmazsa ORN A, ORN B rolleri de alır.');
    assert.equal(yukseltmeCumlesi(0, 3, [], true), '3 gün içinde kapanmazsa yöneticiler de alır.');
    assert.equal(yukseltmeCumlesi(0, 3, [], false), null);
    assert.equal(yukseltmeCumlesi(1, 3, ['ORN Müdür'], false), 'Bu kayıt 3 gündür kapanmadığı için sana da gönderildi.');
  });

  test('BIL-53 (3431 a): onay türünde düğmeler kaydı eylemle açar; ret yalnız ret olan türde; bağlantısız e-postada düğme yok', () => {
    assert.deepEqual(turOnayi('ik.izin-onay-bekliyor'), { reddet: true });
    assert.deepEqual(turOnayi('siparisler.iskonto-onay-bekliyor'), { reddet: false });
    assert.equal(turOnayi('satin-alma.talep-onaylandi'), null);
    assert.equal(onayEylemiYolu('/malzemeler?kart=k1', 'reddet'), '/malzemeler?kart=k1&eylem=reddet');
    assert.equal(onayEylemiYolu('/siparisler/4', 'onayla'), '/siparisler/4?eylem=onayla');
    assert.equal(adrestekiOnayEylemi('?talep=1&eylem=onayla'), 'onayla');
    assert.equal(adrestekiOnayEylemi('?eylem=sil'), null);
    const kur = (onay: { reddet: boolean }, baglanti: string | null) => epostaKur({
      sablon: VARSAYILAN_SABLONLAR['satin-alma'], degerler: { ...DEGER, kayit_baglantisi: baglanti }, baslik: 'Onay bekliyor', onem: 'uyari', simgeVar: false, onay,
    });
    const tam = kur({ reddet: true }, 'http://10.0.0.5:4100/satin-alma/onaylar?talep=t1');
    assert.ok(tam.html.includes('href="http://10.0.0.5:4100/satin-alma/onaylar?talep=t1&amp;eylem=onayla"'));
    assert.ok(tam.html.includes('eylem=reddet'));
    assert.match(tam.metin, /Onayla: http:\/\/10\.0\.0\.5:4100\/satin-alma\/onaylar\?talep=t1&eylem=onayla/);
    assert.match(tam.metin, /iletmek kimseye onay yetkisi vermez/);
    const retsiz = kur({ reddet: false }, 'http://10.0.0.5:4100/siparisler/4');
    assert.ok(retsiz.html.includes('eylem=onayla') && !retsiz.html.includes('eylem=reddet'));
    assert.match(tam.metin, /Reddet: http:\/\/10\.0\.0\.5:4100\/satin-alma\/onaylar\?talep=t1&eylem=reddet/);
    assert.match(tam.metin, /Kaydı aç: http:\/\/10\.0\.0\.5:4100\/satin-alma\/onaylar\?talep=t1$/m);
    for (const satir of ['Kayıt no: ORN-TLP-0042', 'Olay: Satın alma talebi onay bekliyor', 'Tarih: 17.11.2026 09:30']) {
      assert.ok(tam.metin.includes(satir), satir);
      assert.ok(tam.html.includes(satir.split(': ')[1] ?? ''), satir);
    }
    assert.match(retsiz.metin, /Onayla: /);
    assert.doesNotMatch(retsiz.metin, /Reddet:/);
    for (const tur of ['siparisler.onay-bekliyor', 'siparisler.iskonto-onay-bekliyor', 'siparisler.termin-onay-bekliyor'] as const) assert.deepEqual(turOnayi(tur), { reddet: false }, tur);
    for (const tur of ['satin-alma.talep-onay-bekliyor', 'malzemeler.kart-onay-bekliyor', 'ik.izin-onay-bekliyor'] as const) assert.deepEqual(turOnayi(tur), { reddet: true }, tur);
    const baglantisiz = kur({ reddet: true }, null);
    assert.doesNotMatch(baglantisiz.html, /eylem=|>Onayla</);
  });

  test('3431 a: alt bilgi kipten bağımsızdır, kişi tercihine yol göstermez (3435-1); üst bilgi gönderen adını taşır', () => {
    const g = epostaKur({ sablon: VARSAYILAN_SABLONLAR.genel, degerler: DEGER, baslik: 'Olay', onem: 'bilgi', simgeVar: false, gonderenAdi: 'ORN Makina' });
    assert.doesNotMatch(g.metin, /kurum içi/);
    assert.doesNotMatch(g.metin, /Tercih/);
    assert.match(g.metin, /sistem yöneticin belirler/);
    assert.match(g.metin, /CORE MES tarafından ORN Makina adına gönderildi/);
    assert.ok(g.html.includes('>ORN Makina<'));
  });

  test('BIL-55 (3435-2): kayıtlı şablonun boş sütunu konunun varsayılanıdır; bilinmeyen simge, alan ve şerit düşer', () => {
    const v = VARSAYILAN_SABLONLAR.uretim;
    assert.equal(sablonIcerigi(v, null), v);
    const eski = sablonIcerigi(v, {
      simge: 'yok-boyle', konuKalibi: 'K', baslikKalibi: null, govde: 'G', tabloAlanlari: ['olay', 'fiyat'], dugmeYazisi: null, onayDugmesi: null, altBilgi: null, serit: null, logo: null,
    });
    assert.deepEqual(eski, { ...v, konuKalibi: 'K', govde: 'G', tabloAlanlari: ['olay'] });
    const yeni = sablonIcerigi(v, {
      simge: 'alert', konuKalibi: 'K', baslikKalibi: 'B', govde: 'G', tabloAlanlari: [], dugmeYazisi: 'Aç', onayDugmesi: false, altBilgi: 'A', serit: 'kirmizi', logo: true,
    });
    assert.deepEqual(yeni, { simge: 'alert', konuKalibi: 'K', baslikKalibi: 'B', govde: 'G', tabloAlanlari: [], dugmeYazisi: 'Aç', onayDugmesi: false, altBilgi: 'A', serit: 'kirmizi', logo: true, duzen: EPOSTA_VARSAYILAN_DUZEN });
    const duzenli = sablonIcerigi(v, {
      simge: 'alert', konuKalibi: 'K', baslikKalibi: null, govde: 'G', tabloAlanlari: [], dugmeYazisi: null, onayDugmesi: null, altBilgi: null, serit: null, logo: null,
      duzen: { ustBant: 'Satış', onemRozeti: false, dugmeRengi: 'mavi', tabloAdlari: { kayit_no: 'Sipariş no', fiyat: 'x' }, altSatir: null },
    });
    assert.deepEqual(duzenli.duzen, { ustBant: 'Satış', onemRozeti: false, altSatir: null, tabloAdlari: { kayit_no: 'Sipariş no' }, dugmeRengi: 'mavi' });
  });

  test('3639: üst bant, önem rozeti, başlık altı satırı, tablo satır adı ve sırası, düğme rengi şablondan; boşsa varsayılan', () => {
    const temel = { degerler: DEGER, baslik: 'Olay adı', onem: 'uyari' as const, simgeVar: false };
    const varsayilan = epostaKur({ ...temel, sablon: VARSAYILAN_SABLONLAR.satis });
    assert.match(varsayilan.html, /<td style="color:#ffffff;font-weight:bold;font-size:14px">CORE MES<\/td>/);
    assert.match(varsayilan.html, />Uyarı</);
    assert.match(varsayilan.html, /background:#1c1a14;color:#f6c400;border:2px solid #f6c400/);
    const ozel = epostaKur({
      ...temel,
      sablon: {
        ...VARSAYILAN_SABLONLAR.satis, tabloAlanlari: ['tarih', 'kayit_no'],
        duzen: { ustBant: 'CORE MES Satış', onemRozeti: false, altSatir: '{olay} · {kayit_no}', tabloAdlari: { kayit_no: 'Sipariş no' }, dugmeRengi: 'yesil' },
      },
    });
    assert.match(ozel.html, />CORE MES Satış</);
    assert.doesNotMatch(ozel.html, />Uyarı</);
    assert.match(ozel.html, /background:#1f7a4a;color:#ffffff;border:2px solid #1f7a4a/);
    assert.ok(ozel.html.indexOf('Tarih') < ozel.html.indexOf('Sipariş no'), 'satır sırası şablondaki sıradır');
    assert.match(ozel.html, /Satın alma talebi onay bekliyor · ORN-TLP-0042/);
    assert.match(ozel.metin, /Sipariş no: /);
    // Yer tutucu denetimi yeni metin alanlarını da kapsar; sistem cümlesi ve düğme bağlantısı düzenlenmez.
    const s = { konuKalibi: '{olay}', baslikKalibi: null, govde: 'G', altBilgi: null };
    assert.deepEqual(sablonYerTutucuHatasi({ ...s, duzen: { ustBant: '{musteri}', altSatir: null } }), { alan: 'duzen.ustBant', bilinmeyen: ['musteri'] });
    assert.deepEqual(sablonYerTutucuHatasi({ ...s, duzen: { ustBant: null, altSatir: '{fiyat}' } }), { alan: 'duzen.altSatir', bilinmeyen: ['fiyat'] });
    assert.match(ozel.metin, /sistem yöneticin belirler/);
    // Güvenlik: üst bant ve alt satır HTML'e kaçışlı girer.
    const kacisli = epostaKur({
      ...temel,
      sablon: { ...VARSAYILAN_SABLONLAR.satis, duzen: { ...VARSAYILAN_SABLONLAR.satis.duzen, ustBant: '<b>ORN</b> & Ortak', altSatir: '<i>x</i>' } },
    });
    assert.match(kacisli.html, /&lt;b&gt;ORN&lt;\/b&gt; &amp; Ortak/);
    assert.doesNotMatch(kacisli.html, /<b>ORN/);
    assert.doesNotMatch(kacisli.html, /<i>x/);
    assert.match(ozel.metin, /Bu e-posta CORE MES tarafından gönderildi/);
  });

  test('BIL-56 (3435-2): başlık ve alt bilgide de yalnız izinli yer tutucu', () => {
    const s = { konuKalibi: '{olay}', baslikKalibi: '{onem} · {kademe}', govde: '{alici_adi}', altBilgi: null };
    assert.equal(sablonYerTutucuHatasi(s), null);
    assert.deepEqual(sablonYerTutucuHatasi({ ...s, altBilgi: '{musteri}' }), { alan: 'altBilgi', bilinmeyen: ['musteri'] });
    assert.deepEqual(sablonYerTutucuHatasi({ ...s, baslikKalibi: '{fiyat}' }), { alan: 'baslikKalibi', bilinmeyen: ['fiyat'] });
  });

  test('3435-2: başlık, düğme yazısı, alt bilgi, onay düğmesi ve şerit şablondan; boşsa varsayılan', () => {
    const temel = { degerler: DEGER, baslik: 'Olay adı', onem: 'uyari' as const, simgeVar: false };
    const varsayilan = epostaKur({ ...temel, sablon: VARSAYILAN_SABLONLAR.genel });
    assert.match(varsayilan.html, /Olay adı/);
    assert.match(varsayilan.metin, /Kayda git: http/);
    assert.match(varsayilan.metin, /sistem yöneticin belirler/);
    const ozel = epostaKur({
      ...temel, onay: { reddet: true },
      sablon: { ...VARSAYILAN_SABLONLAR.genel, baslikKalibi: '{onem}: {olay}', dugmeYazisi: 'Talebi aç', altBilgi: 'Satın alma birimi', onayDugmesi: false, serit: 'yesil' },
    });
    assert.match(ozel.html, /Uyarı: Satın alma talebi onay bekliyor/);
    assert.match(ozel.metin, /Talebi aç: http/);
    assert.doesNotMatch(ozel.metin, /Onayla:/);
    assert.match(ozel.metin, /Satın alma birimi/);
    assert.doesNotMatch(ozel.metin, /sistem yöneticin belirler/);
    assert.match(ozel.html, /background:#1f7a4a"><\/td>/);
    const seritsiz = epostaKur({ ...temel, sablon: { ...VARSAYILAN_SABLONLAR.genel, serit: 'yok' } });
    assert.doesNotMatch(seritsiz.html, /height:6px;background:/);
    assert.equal(seritRengi('onem', 'acil'), '#c62f45');
    assert.equal(seritRengi('yok', 'acil'), null);
  });

  test('BIL-57 (3435-2 logo a): kurum logosu yalnız PNG veri adresinden ve sınır içindeyse gömülür; varsayılan şablonlarda kapalı', () => {
    assert.equal(epostaLogosu(null), null);
    assert.equal(epostaLogosu('data:image/jpeg;base64,AAAA'), null);
    assert.equal(epostaLogosu('https://ornek.local/logo.png'), null);
    assert.deepEqual([...epostaLogosu('data:image/png;base64,iVBORw0KGgo=') ?? []], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(epostaLogosu('data:image/png;base64,iVBORw=='), null, 'PNG imzası eksik');
    assert.equal(epostaLogosu(`data:image/png;base64,${Buffer.from('<svg></svg>').toString('base64')}`), null, 'içerik PNG değil');
    assert.equal(epostaLogosu(`data:image/png;base64,${Buffer.concat([Buffer.from('iVBORw0KGgo=', 'base64'), Buffer.alloc(EPOSTA_LOGO_EN_BUYUK)]).toString('base64')}`), null, 'sınırı aşan PNG');
    assert.ok(Object.values(VARSAYILAN_SABLONLAR).every((s) => !s.logo));
    const temel = { degerler: DEGER, baslik: 'Olay adı', onem: 'uyari' as const, simgeVar: false, gonderenAdi: 'ORN Makina' };
    const logolu = epostaKur({ ...temel, sablon: VARSAYILAN_SABLONLAR.genel, logoVar: true });
    assert.match(logolu.html, /<img src="cid:logo"[^>]*alt="ORN Makina"/);
    assert.doesNotMatch(logolu.html, /src="http/);
    assert.doesNotMatch(epostaKur({ ...temel, sablon: VARSAYILAN_SABLONLAR.genel }).html, /cid:logo/);
  });

  test('3435-2: {kademe} yalnız kademeli uyarı türünde dolar', () => {
    assert.equal(kademeDegeri('bildirim.deneme'), null);
    assert.equal(kademeDegeri('malzemeler.kademe-kart-onay-gecikti'), '3 / 5: Gecikti');
  });

  test('BIL-68 4686: kopyanın adı boştaki ilk addır; harf ve boşluk farkı ad değildir; uzun ad sınıra sığar', () => {
    assert.equal(kopyaAdi('İptal', []), 'İptal (kopya)');
    assert.equal(kopyaAdi('İptal', [' iptal (KOPYA) ', 'İptal (kopya 2)']), 'İptal (kopya 3)');
    const uzun = 'A'.repeat(EPOSTA_SABLON_AD_EN_UZUN);
    assert.equal(kopyaAdi(uzun, []).length, EPOSTA_SABLON_AD_EN_UZUN);
    assert.match(kopyaAdi(uzun, [kopyaAdi(uzun, [])]), /A \(kopya 2\)$/);
    assert.equal(kopyaAdi(uzun, [kopyaAdi(uzun, [])]).length, EPOSTA_SABLON_AD_EN_UZUN);
  });
});
