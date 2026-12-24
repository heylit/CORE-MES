import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  gecerliliksizMetin, teklifEpostasiCc,
  FIRMA_MUSTERI_DEGIL, FIRMA_PASIF, FIRMA_YOK, MALZEME_AKTIF_DEGIL, MALZEME_SATILMAZ, MALZEME_YOK, YALNIZ_TASLAK,
  MIKTAR_TAM_SAYI, PARTI_TOPLAMI_TUTMUYOR, partiReddi, SIPARIS_TARIHI_ARALIK_DISI, TERMIN_COK_UZAK, TUTAR_COK_BUYUK, miktarReddi, tarihAraligiReddi, tutarTasmaReddi,
  BAGLI_ACIK_EMIR, KALEM_BASKA_SIPARISIN, KILITLI_KALEM_DEGISMEZ, KILITLI_KALEM_SILINMEZ, KILITLI_KALEM_SIRASI, PARTI_YALNIZ_URETILENDE, REVIZYON_KAPANMIS, kilitliKalemAdedi, kalemKarsilamasi, karsilamaPartiReddi, kilitliKalemReddi, TAKVIM_BAGLI_SATIR, bagliTakvimReddi, silinenBagliTakvimReddi, bagliEmirReddi, duzenlemeReddi, firmaReddi, fiyatlariKoru, gecisHedefi, gecisReddi, malzemeReddi, kartReddedildi, onayKartReddi,
  FIYAT_EKSIK, KARTSIZ_SATIR, KART_BAGLANAMAZ, YALNIZ_YENI_TEKLIF, fiyatReddi, kartBaglamaReddi, kartsizSatirReddi, talepDuzenlemeReddi,
  KABUL_ONAYSIZ_ESKI_SURUM, KABUL_ONAYSIZ_ISKONTO, KABUL_SONRASI_PLAN, KABUL_ZATEN, UYGULA_KABULSUZ, UYGULA_SIPARIS_YOK, UYGULA_ZATEN, kabulSonrasiMi, kabulSonrasiPlanReddi, siparisUygulaReddi, surumDurumu, yenidenKabulReddi,
  dortGozReddi, kabulGeriAlmaHedefi, kabulGeriAlmaReddi, KABUL_GERI_SIPARIS_ACIK, surumHedefi, teklifGecisReddi, teklifHedefi, terminAraligi, terminDagilimi,
  GENEL_GIDER_YOK, denemeCevabi, denemeSuzgeci, gunFarki, adetSatirlari, carpilmisAdet, kalemMaliyeti, kilitler, motorSonucu, motorTaslaklari, planSeridi, onayHedefi, yenidenYerlesirMi,
  SIPARIS_ARSIVDE, SIPARIS_ARSIVDE_DEGIL, SIPARIS_ARSIVLENEMEZ, siparisArsivReddi,
  REVIZYON_KALEM_SABIT, REVIZYON_SABIT_ALAN, REVIZYON_YALNIZ_ONAYLI, degisiklikFiyatsiz, revizyonDegisiklikleri, revizyonGirdiReddi, revizyonReddi,
  FORM_METNI_KAPALI, firmaAdresi, formMetni, formMetniReddi, formToplamlari, kurumIcerigi, sablonIcerigi, sablonKopyasi,
  KAPANIS_GEREKCESI, kapanisReddi, BAGLI_ACIK_TALEP, bagliSevkReddi, bagliTalepReddi, SEVK_EDILMIS_IPTAL, SEVK_ISINDE_IPTAL, teklifFiyatsiz,
} from './kurallar.ts';
import { KABUL_KALEMLERI_FARKLI, kabulKalemReddi, kalemKumesiDegisir } from './kurallar.ts';
import type { DenemeKalemi, DenemeSonucu, KarsilastirilanKalem } from './kurallar.ts';
import { teslimBirimleri } from './kurallar.ts';
import {
  RFQ_GECIS_KAYNAKLARI, RFQ_IPTAL_EDILEMEZ, RFQ_DUZENLENMEZ, RFQ_MUSTERI_DEGISMEZ, rfqDegerlendirmeEksikleri, rfqDuzenlemeReddi, rfqEngelVarMi, rfqGecisReddi, rfqTeklifAciklamasi, TEKLIF_ACIKLAMA_EN_COK,
  rfqIptalReddi, rfqKalemTekrari, rfqAgirlikliPuan, rfqFormCevapReddi, rfqFormSablonReddi, rfqKararReddi, rfqMusteriReddi, rfqBelgeDurumu, rfqBelgeEtiketReddi, rfqAramaSiniri,
} from './kurallar.ts';
import type { RfqDegerlendirmeDurumu } from './kurallar.ts';
import { RFQ_DURUMLARI } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { RFQ_FORM_BOLUMLERI } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { FormSablonIcerigi, FormSorusu, RfqFormTuru } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';

describe('siparisler kuralları (saf)', () => {
  test('termin dağılımı (kart 1773): eksi gecikmiş, sınırlar kapalı; her aralık sırayla ve boşu sıfırla gelir', () => {
    assert.deepEqual([-1, 0, 3, 4, 7, 8, 14, 15].map(terminAraligi), ['gecikmis', '0-3', '0-3', '4-7', '4-7', '8-14', '8-14', '15+']);
    assert.deepEqual(terminDagilimi([{ kalan: -5, sayi: 2 }, { kalan: -1, sayi: 1 }, { kalan: 20, sayi: 4 }]), [
      { aralik: 'gecikmis', sayi: 3 }, { aralik: '0-3', sayi: 0 }, { aralik: '4-7', sayi: 0 }, { aralik: '8-14', sayi: 0 }, { aralik: '15+', sayi: 4 },
    ]);
  });

  test('SIP-01 müşteri ve iki yönlü firma geçer; tedarikçi, olmayan ve yeni seçilen pasif firma reddedilir', () => {
    assert.equal(firmaReddi({ tur: 'musteri', aktif: true }, 1, null), null);
    assert.equal(firmaReddi({ tur: 'ikisi', aktif: true }, 1, null), null);
    assert.equal(firmaReddi({ tur: 'tedarikci', aktif: true }, 1, null), FIRMA_MUSTERI_DEGIL);
    assert.equal(firmaReddi(null, 1, null), FIRMA_YOK);
    assert.equal(firmaReddi({ tur: 'musteri', aktif: false }, 1, null), FIRMA_PASIF);
    assert.equal(firmaReddi({ tur: 'musteri', aktif: false }, 1, 1), null);
  });

  test('SIP-02 aktif mamul, yarı mamul ve ticari mal geçer; hizmet, sarf, onaysız ve olmayan kart reddedilir', () => {
    for (const tur of ['mamul', 'yarimamul', 'ticari_mal']) assert.equal(malzemeReddi({ kod: 'ORN-K', tur, onayDurumu: 'aktif' }), null);
    assert.equal(malzemeReddi({ kod: 'ORN-K', tur: 'hizmet', onayDurumu: 'aktif' }), MALZEME_SATILMAZ);
    assert.equal(malzemeReddi({ kod: 'ORN-K', tur: 'sarf', onayDurumu: 'aktif' }), MALZEME_SATILMAZ);
    assert.equal(malzemeReddi({ kod: 'ORN-K', tur: 'mamul', onayDurumu: 'taslak' }), MALZEME_AKTIF_DEGIL);
    assert.equal(malzemeReddi(null), MALZEME_YOK);
  });

  test('4515 (2 a, R5) Logo\'dan alınmış onay bekleyen kart girer; reddedilen kart girmez ve sipariş onayını durdurur', () => {
    assert.equal(malzemeReddi({ kod: 'ORN-K', tur: 'mamul', onayDurumu: 'taslak' }, 'bekliyor'), null);
    assert.equal(malzemeReddi({ kod: 'ORN-K', tur: 'mamul', onayDurumu: 'onayda' }, 'bekliyor'), null);
    assert.equal(malzemeReddi({ kod: 'ORN-K', tur: 'mamul', onayDurumu: 'taslak' }, 'reddedildi'), kartReddedildi('ORN-K'));
    assert.equal(malzemeReddi({ kod: 'ORN-K', tur: 'hizmet', onayDurumu: 'taslak' }, 'bekliyor'), MALZEME_SATILMAZ);
    assert.equal(malzemeReddi({ kod: 'ORN-K', tur: 'mamul', onayDurumu: 'iptal' }, null), MALZEME_AKTIF_DEGIL);
    assert.equal(onayKartReddi([{ kod: 'ORN-A', logoTaslak: null }, { kod: 'ORN-B', logoTaslak: 'bekliyor' }]), null);
    assert.equal(onayKartReddi([{ kod: 'ORN-A', logoTaslak: 'bekliyor' }, { kod: 'ORN-B', logoTaslak: 'reddedildi' }]), kartReddedildi('ORN-B'));
    assert.match(kartReddedildi('ORN-B'), /başka kartla değiştirin/);
  });

  test('SIP-11 fiyatı görmeyenin düzenlemesi fiyatı satır içeriğinden korur: silme ve sıra kayması fiyat kaybettirmez, belirsiz aday fiyatsız kalır', () => {
    const s = (malzemeNo: number, miktar: string, birimFiyat: string | null, termin: string | null = null) => ({ malzemeNo, miktar, birimFiyat, termin, aciklama: null });
    const onceki = [s(1, '10.000', '250.0000'), s(2, '4.000', '75.0000')];
    const fiyat = (y: ReturnType<typeof s>[]) => fiyatlariKoru(onceki, y).map((x) => x.birimFiyat);
    assert.deepEqual(fiyat([s(2, '4', null)]), ['75.0000']);
    assert.deepEqual(fiyat([s(2, '8', null), s(3, '2', null)]), ['75.0000', null]);
    assert.deepEqual(fiyat([s(2, '4', null), s(1, '10', null)]), ['75.0000', '250.0000']);
    assert.deepEqual(fiyat([s(1, '12', null, '2026-12-20')]), ['250.0000']);
    const ikiz = [s(1, '1.000', '10.0000'), s(1, '2.000', '20.0000')];
    assert.deepEqual(fiyatlariKoru(ikiz, [s(1, '2', null)]).map((x) => x.birimFiyat), ['20.0000']);
    assert.deepEqual(fiyatlariKoru(ikiz, [s(1, '5', null)]).map((x) => x.birimFiyat), [null]);
    assert.deepEqual(fiyatlariKoru(ikiz, [s(1, '1', null), s(1, '7', null)]).map((x) => x.birimFiyat), ['10.0000', '20.0000']);
  });

  test('4687 D2: kalem kümesi ekleme, çıkarma, sıra, kart, tanım, miktar, birim, yerlilik ve satış birimi değişince açılır; eşit sayı açmaz', () => {
    const k = (d: Partial<KarsilastirilanKalem> = {}): KarsilastirilanKalem => ({
      malzemeNo: 1, tanim: 'ORN A', miktar: '40.000', birim: null, yerlilikOrani: '50.00', birimGirdisi: { siparisBirimiId: 7, miktar: '4.000', katsayi: '10.000000' }, ...d,
    });
    const iki = k({ malzemeNo: 2, tanim: 'ORN B', birimGirdisi: null });
    const eski = [k(), iki];
    assert.equal(kalemKumesiDegisir(eski, [k({ miktar: '40', yerlilikOrani: '50', birimGirdisi: { siparisBirimiId: 7, miktar: '4', katsayi: '10' } }), iki]), false);
    const acar: [string, KarsilastirilanKalem[]][] = [
      ['ekleme', [...eski, iki]], ['çıkarma', [k()]], ['sıra', [iki, k()]], ['kart', [k({ malzemeNo: 3 }), iki]], ['kartsız', [k({ malzemeNo: null }), iki]],
      ['tanım', [k({ tanim: 'ORN C' }), iki]], ['miktar', [k({ miktar: '40.001' }), iki]], ['birim', [k({ birim: 'kg' }), iki]],
      ['yerlilik', [k({ yerlilikOrani: '50.01' }), iki]], ['yerlilik boş', [k({ yerlilikOrani: null }), iki]],
      ['satış birimi', [k({ birimGirdisi: { siparisBirimiId: 8, miktar: '4.000', katsayi: '10.000000' } }), iki]],
      ['satış miktarı', [k({ birimGirdisi: { siparisBirimiId: 7, miktar: '5.000', katsayi: '10.000000' } }), iki]],
      ['katsayı', [k({ birimGirdisi: { siparisBirimiId: 7, miktar: '4.000', katsayi: '10.000001' } }), iki]],
      ['satış birimi kalkar', [k({ birimGirdisi: null }), iki]],
    ];
    for (const [ad, yeni] of acar) assert.equal(kalemKumesiDegisir(eski, yeni), true, ad);
  });

  test('4687 D2: siparişteki teklifte yalnız farklı kümeli sürümün kabulü reddedilir', () => {
    assert.equal(kabulKalemReddi('siparis', 1, 2), KABUL_KALEMLERI_FARKLI);
    assert.equal(kabulKalemReddi('siparis', 1, 1), null);
    for (const d of ['verildi', 'kabul'] as const) assert.equal(kabulKalemReddi(d, 1, 2), null);
  });

  test('SIP-4 a: adet birimli kartta miktar tam sayı; öteki birim ve birimsiz kart ondalık alır', () => {
    assert.equal(miktarReddi('adet', '3.5'), MIKTAR_TAM_SAYI);
    assert.equal(miktarReddi(' Adet ', '0.001'), MIKTAR_TAM_SAYI);
    assert.equal(miktarReddi('adet', '12'), null);
    assert.equal(miktarReddi('adet', '12.000'), null);
    assert.equal(miktarReddi('kg', '3.5'), null);
    assert.equal(miktarReddi(null, '3.5'), null);
  });

  test('SIP-18 (3244 b): parti adetleri toplamı kalem miktarıdır; boş liste geçer; adet kartında kesirli parti reddedilir', () => {
    assert.equal(partiReddi('adet', '100', []), null);
    assert.equal(partiReddi('adet', '100', [{ adet: '10' }, { adet: '90' }]), null);
    assert.equal(partiReddi('adet', '100.000', [{ adet: '10' }, { adet: '90.0' }]), null);
    assert.equal(partiReddi('adet', '100', [{ adet: '10' }, { adet: '80' }]), PARTI_TOPLAMI_TUTMUYOR);
    assert.equal(partiReddi('adet', '100', [{ adet: '10' }, { adet: '91' }]), PARTI_TOPLAMI_TUTMUYOR);
    assert.equal(partiReddi('adet', '10', [{ adet: '2.5' }, { adet: '7.5' }]), MIKTAR_TAM_SAYI);
    assert.equal(partiReddi('kg', '0.3', [{ adet: '0.1' }, { adet: '0.2' }]), null);
    assert.equal(partiReddi('kg', '0.3', [{ adet: '0.1' }, { adet: '0.21' }]), PARTI_TOPLAMI_TUTMUYOR);
  });

  test('SIP-4 a: sipariş tarihi bugünden iki yıl geri, bir yıl ileri; termin sipariş tarihinden en çok beş yıl sonra', () => {
    const g = (siparisTarihi: string, termin: string, satir: string | null = null) => ({ siparisTarihi, termin, satirlar: [{ termin: satir }] });
    const bugun = '2026-11-02';
    assert.equal(tarihAraligiReddi(bugun, g('2026-11-02', '2026-12-01')), null);
    assert.equal(tarihAraligiReddi(bugun, g('2024-11-02', '2024-12-01')), null);
    assert.equal(tarihAraligiReddi(bugun, g('2027-11-02', '2027-12-01')), null);
    assert.deepEqual(tarihAraligiReddi(bugun, g('2024-11-01', '2024-12-01')), { mesaj: SIPARIS_TARIHI_ARALIK_DISI, alan: 'siparisTarihi' });
    assert.deepEqual(tarihAraligiReddi(bugun, g('2027-11-03', '2027-12-01')), { mesaj: SIPARIS_TARIHI_ARALIK_DISI, alan: 'siparisTarihi' });
    assert.equal(tarihAraligiReddi(bugun, g('2026-11-02', '2031-11-02')), null);
    assert.deepEqual(tarihAraligiReddi(bugun, g('2026-11-02', '2031-11-03')), { mesaj: TERMIN_COK_UZAK, alan: 'termin' });
    assert.deepEqual(tarihAraligiReddi(bugun, g('2026-11-02', '2026-12-01', '2040-01-01')), { mesaj: TERMIN_COK_UZAK, alan: 'satirlar.0.termin' });
  });

  test('SIP-4 a: KDV dahil toplamı numeric(20,2) aşan sipariş alanıyla reddedilir; fiyatsız satır toplamaz', () => {
    assert.equal(tutarTasmaReddi('20', [{ miktar: '10', birimFiyat: '125.5' }, { miktar: '5', birimFiyat: null }]), null);
    assert.deepEqual(tutarTasmaReddi('20', [{ miktar: '1', birimFiyat: '1' }, { miktar: '99999999999.999', birimFiyat: '9999999999999.9999' }]),
      { mesaj: TUTAR_COK_BUYUK, alan: 'satirlar.1.birimFiyat' });
  });

  test('SIP-03 yalnız taslak düzenlenir', () => {
    assert.equal(duzenlemeReddi('taslak'), null);
    for (const d of ['onayli', 'kapandi', 'iptal'] as const) assert.equal(duzenlemeReddi(d), YALNIZ_TASLAK);
  });

  test('SIP-04 (2103 a) iptal: bağlı taslak, planlı ya da başlamış emir reddeder; bitmiş ve iptal emir, emirsiz sipariş ve öteki komutlar geçer', () => {
    assert.equal(bagliEmirReddi('iptal', []), null);
    assert.equal(bagliEmirReddi('iptal', [{ emirNo: 'E-1', durum: 'bitti' }, { emirNo: 'E-2', durum: 'iptal' }]), null);
    for (const durum of ['taslak', 'planli', 'basladi'] as const) {
      assert.equal(bagliEmirReddi('iptal', [{ emirNo: 'E-1', durum: 'bitti' }, { emirNo: 'E-3', durum }]), `${BAGLI_ACIK_EMIR}: E-3.`, durum);
    }
    for (const komut of ['onayla', 'kapat'] as const) assert.equal(bagliEmirReddi(komut, [{ emirNo: 'E-3', durum: 'basladi' }]), null, komut);
    const cok = Array.from({ length: 7 }, (_, i) => ({ emirNo: `E-${i + 1}`, durum: 'planli' as const }));
    assert.equal(bagliEmirReddi('iptal', cok), `${BAGLI_ACIK_EMIR}: E-1, E-2, E-3, E-4, E-5 ve 2 emir daha.`);
  });
  test('SIP-04 geçişler: taslak onaylanır, onaylı kapanır, taslak ve onaylı iptal edilir; son durumlardan geçiş yok', () => {
    assert.equal(gecisReddi('taslak', 'onayla'), null);
    assert.equal(gecisReddi('onayli', 'kapat'), null);
    assert.equal(gecisReddi('taslak', 'iptal'), null);
    assert.equal(gecisReddi('onayli', 'iptal'), null);
    assert.equal(gecisReddi('onayli', 'onayla'), 'Onaylı sipariş onaylanamaz.');
    assert.equal(gecisReddi('taslak', 'kapat'), 'Taslak sipariş kapatılamaz.');
    assert.equal(gecisReddi('kapandi', 'iptal'), 'Kapanmış sipariş iptal edilemez.');
    assert.equal(gecisReddi('iptal', 'onayla'), 'İptal edilmiş sipariş onaylanamaz.');
    assert.deepEqual([gecisHedefi('onayla'), gecisHedefi('kapat'), gecisHedefi('iptal')], ['onayli', 'kapandi', 'iptal']);
  });
  test('SIP-19 onay geri alma: yalnız onaylı taslağa döner; taslak, kapanmış ve iptal reddedilir', () => {
    assert.equal(gecisReddi('onayli', 'geri-al'), null);
    assert.equal(gecisHedefi('geri-al'), 'taslak');
    assert.equal(gecisReddi('taslak', 'geri-al'), 'Taslak sipariş onayı geri alınamaz.');
    assert.equal(gecisReddi('kapandi', 'geri-al'), 'Kapanmış sipariş onayı geri alınamaz.');
    assert.equal(gecisReddi('iptal', 'geri-al'), 'İptal edilmiş sipariş onayı geri alınamaz.');
  });
  test('SIP-19 kilitli kalem: yalnız termin değişir; silinmez, sırası değişmez; başka siparişin kalemi reddedilir; bağsız kalem serbest', () => {
    const k = { id: 7, sira: 1, malzemeNo: 3, miktar: '100.000', birimFiyat: '12.5000', aciklama: null, partiler: [{ emirTuru: 'fai', adet: '10.000' }, { emirTuru: 'seri', adet: '90.000' }], karsilama: 'uret' };
    const y = { id: 7, malzemeNo: 3, miktar: '100', birimFiyat: '12.5', aciklama: null, partiler: [{ emirTuru: 'fai', adet: '10' }, { emirTuru: 'seri', adet: '90' }] };
    const kilit = new Set([7]);
    assert.equal(kilitliKalemReddi([k], kilit, [y]), null);
    assert.equal(kilitliKalemReddi([k], kilit, [y, { malzemeNo: 4, miktar: '1', birimFiyat: null, aciklama: null }]), null, 'yeni kalem eklenir');
    assert.equal(kilitliKalemReddi([k], new Set(), [{ ...y, miktar: '5', partiler: [] }]), null, 'bağsız kalem serbest');
    for (const miktar of ['90', '110']) {
      assert.deepEqual(kilitliKalemReddi([k], kilit, [{ ...y, miktar, partiler: [] }]), { mesaj: kilitliKalemAdedi(1), alan: 'satirlar.0.miktar' }, '4895: ileti yolu söyler');
    }
    for (const degisen of [{ malzemeNo: 4 }, { birimFiyat: '13' }, { aciklama: 'not' }, { partiler: [{ emirTuru: 'seri', adet: '100' }] }, { karsilama: 'stok' }]) {
      assert.deepEqual(kilitliKalemReddi([k], kilit, [{ ...y, ...degisen }]), { mesaj: `${KILITLI_KALEM_DEGISMEZ} (kalem 1).`, alan: 'satirlar.0' }, JSON.stringify(degisen));
    }
    assert.deepEqual(kilitliKalemReddi([k], kilit, [{ ...y, id: undefined }]), { mesaj: `${KILITLI_KALEM_SILINMEZ} (kalem 1).`, alan: 'satirlar' });
    assert.deepEqual(kilitliKalemReddi([k], kilit, [{ ...y, id: undefined }, y]), { mesaj: `${KILITLI_KALEM_SIRASI} (kalem 1).`, alan: 'satirlar.1' });
    assert.deepEqual(kilitliKalemReddi([k], kilit, [y, { ...y, id: 99 }]), { mesaj: KALEM_BASKA_SIPARISIN, alan: 'satirlar.1' });
  });
});

describe('SIP-42 karşılama yolu (saf)', () => {
  test('SIP-42 stoktan ya da satın alınan kalemde parti olmaz; üretilende ve partisiz kalemde serbest', () => {
    const parti = [{ emirTuru: 'seri', adet: '1' }];
    assert.equal(karsilamaPartiReddi('stok', parti), PARTI_YALNIZ_URETILENDE);
    assert.equal(karsilamaPartiReddi('satin-al', parti), PARTI_YALNIZ_URETILENDE);
    assert.equal(karsilamaPartiReddi('uret', parti), null);
    assert.equal(karsilamaPartiReddi('stok', []), null);
  });
  test('SIP-43 (3429-3 F2): üretilmeyen kartta "Üret" ya da boş yol "Stoktan" olur; üretilende ve seçilmiş başka yolda değişmez', () => {
    assert.equal(kalemKarsilamasi('ticari_mal', undefined), 'stok');
    assert.equal(kalemKarsilamasi('ticari_mal', 'uret'), 'stok');
    assert.equal(kalemKarsilamasi('ticari_mal', 'satin-al'), 'satin-al');
    assert.equal(kalemKarsilamasi('mamul', undefined), 'uret');
    assert.equal(kalemKarsilamasi('yarimamul', 'stok'), 'stok');
    assert.equal(kalemKarsilamasi(null, undefined), 'uret');
  });
  test('SIP-44 (3429-3 F3): açık satın alma talebine bağlı kalem varken sipariş iptal edilmez; ileti talepleri sayar; öteki komutlar etkilenmez', () => {
    assert.equal(bagliTalepReddi('iptal', []), null);
    assert.equal(bagliTalepReddi('geri-al', ['ST-1']), null);
    assert.equal(bagliTalepReddi('iptal', ['ST-1', 'ST-2']), `${BAGLI_ACIK_TALEP}: ST-1, ST-2.`);
    assert.equal(bagliTalepReddi('iptal', ['A', 'B', 'C', 'D', 'E', 'F', 'G']), `${BAGLI_ACIK_TALEP}: A, B, C, D, E ve 2 talep daha.`);
  });

  test('SIP-78 (4929): sevk edilmiş ya da sevk işindeki sipariş iptal edilmez; sevk işin önündedir, iptal edilmiş iş sayılmaz, öteki komutlar etkilenmez', () => {
    const sevk = (isId: number | null, durum: string, iptal = false) => ({ isId, durum, iptal });
    assert.equal(bagliSevkReddi('iptal', 'onayli', []), null);
    assert.equal(bagliSevkReddi('iptal', 'onayli', [sevk(1, 'yolda', true), sevk(2, 'planlandi', true)]), null);
    assert.equal(bagliSevkReddi('kapat', 'onayli', [sevk(1, 'yolda')]), null);
    for (const giden of [sevk(1, 'yolda'), sevk(1, 'tamamlandi'), sevk(null, 'tamamlandi')]) {
      assert.equal(bagliSevkReddi('iptal', 'onayli', [sevk(2, 'planlandi'), giden]), `${SEVK_EDILMIS_IPTAL}.`);
    }
    assert.equal(bagliSevkReddi('iptal', 'taslak', [sevk(1, 'yolda')]), `${SEVK_EDILMIS_IPTAL} (önce yeniden onaylayın).`);
    assert.equal(bagliSevkReddi('iptal', 'onayli', [sevk(3, 'havuzda'), sevk(3, 'havuzda'), sevk(4, 'planlandi')]), `${SEVK_ISINDE_IPTAL}: #3, #4.`);
    assert.equal(bagliSevkReddi('iptal', 'onayli', [1, 2, 3, 4, 5, 6].map((i) => sevk(i, 'planlandi'))), `${SEVK_ISINDE_IPTAL}: #1, #2, #3, #4, #5 ve 1 iş daha.`);
  });
});

describe('teklif kuralları (saf)', () => {
  test('TKL-03 talep yalnız yeni teklifte düzenlenir', () => {
    assert.equal(talepDuzenlemeReddi('yeni'), null);
    for (const d of ['verildi', 'revizyon', 'kabul', 'red', 'siparis'] as const) assert.equal(talepDuzenlemeReddi(d), YALNIZ_YENI_TEKLIF);
  });

  test('TKL-04 her talep satırına tam bir fiyat: eksik, fazla, yinelenen ve yabancı satır reddedilir', () => {
    assert.equal(fiyatReddi([1, 2], [2, 1]), null);
    assert.equal(fiyatReddi([1, 2], [1]), FIYAT_EKSIK);
    assert.equal(fiyatReddi([1, 2], [1, 2, 3]), FIYAT_EKSIK);
    assert.equal(fiyatReddi([1, 2], [1, 1]), FIYAT_EKSIK);
    assert.equal(fiyatReddi([1, 2], [1, 3]), FIYAT_EKSIK);
  });

  test('TKL-05 geçişler', () => {
    assert.equal(teklifGecisReddi('yeni', 'surum'), null);
    assert.equal(teklifGecisReddi('revizyon', 'surum'), null);
    assert.equal(teklifGecisReddi('verildi', 'kabul'), null);
    assert.equal(teklifGecisReddi('verildi', 'revizyon'), null);
    assert.equal(teklifGecisReddi('kabul', 'siparis'), null);
    assert.equal(teklifGecisReddi('yeni', 'kabul'), 'Teklif durumu "yeni"; kabul edilemez.');
    assert.equal(teklifGecisReddi('kabul', 'red'), 'Teklif durumu "kabul edildi"; reddedilemez.');
    assert.equal(teklifGecisReddi('siparis', 'siparis'), 'Teklif durumu "siparişe dönüştü"; siparişe dönüştürülemez.');
    assert.deepEqual((['surum', 'revizyon', 'kabul', 'red', 'siparis'] as const).map(teklifHedefi), ['verildi', 'revizyon', 'kabul', 'red', 'siparis']);
  });

  test('4576 a: kabul geri alınır; siparişe dönmüşse yalnız bağlı sipariş iptalken; dönüş son sürümün iskonto onayına göre', () => {
    assert.equal(kabulGeriAlmaReddi('kabul', null), null);
    assert.equal(kabulGeriAlmaReddi('siparis', 'iptal'), null);
    for (const d of ['taslak', 'onayli', 'kapandi'] as const) assert.equal(kabulGeriAlmaReddi('siparis', d), KABUL_GERI_SIPARIS_ACIK);
    assert.equal(kabulGeriAlmaReddi('siparis', null), KABUL_GERI_SIPARIS_ACIK);
    assert.equal(kabulGeriAlmaReddi('verildi', null), 'Teklif durumu "verildi"; geri alınacak kabul yok.');
    assert.equal(kabulGeriAlmaReddi('red', null), 'Teklif durumu "reddedildi"; geri alınacak kabul yok.');
    assert.deepEqual([kabulGeriAlmaHedefi(false), kabulGeriAlmaHedefi(true)], ['verildi', 'onay-bekliyor']);
  });

  test('TKL-11 (291 a) eşiği aşan iskonto onay bekler; onay yalnız bekleyen teklife, bekleyen teklif kabul edilmez', () => {
    assert.deepEqual(['0', '9.99', '10', '10.01', '99.99'].map((o) => surumHedefi(o)), ['verildi', 'verildi', 'verildi', 'onay-bekliyor', 'onay-bekliyor']);
    assert.equal(teklifGecisReddi('onay-bekliyor', 'iskonto-onay'), null);
    assert.equal(teklifHedefi('iskonto-onay'), 'verildi');
    assert.equal(teklifGecisReddi('verildi', 'iskonto-onay'), 'Teklif durumu "verildi"; onaylanacak iskonto yok.');
    assert.equal(teklifGecisReddi('onay-bekliyor', 'kabul'), 'Teklif durumu "onay bekliyor"; kabul edilemez.');
    assert.equal(teklifGecisReddi('onay-bekliyor', 'revizyon'), 'Teklif durumu "onay bekliyor"; revizyon istenemez.');
    assert.equal(teklifGecisReddi('onay-bekliyor', 'surum'), null);
    assert.equal(teklifGecisReddi('onay-bekliyor', 'red'), null);
  });

  test('TKL-12 (293) dört göz açıkken sürümü veren onaylayamaz; kapalıyken ya da başkası onaylar', () => {
    assert.equal(dortGozReddi(true, 7, 7), 'Dört göz kuralı açık: kendi verdiğiniz sürümün iskontosunu başka bir yetkili onaylamalı.');
    assert.equal(dortGozReddi(true, 7, 8), null);
    assert.equal(dortGozReddi(false, 7, 7), null);
    assert.equal(dortGozReddi(true, 7, 7, 'termin'), 'Dört göz kuralı açık: kendi verdiğiniz sürümün terminini başka bir yetkili onaylamalı.');
    assert.equal(dortGozReddi(true, 7, 8, 'termin'), null);
  });

  test('TKL-06 kartsız satır siparişe dönüşmez; reddedilmiş ve dönüşmüş teklife kart bağlanmaz', () => {
    assert.equal(kartsizSatirReddi([1, 2]), null);
    assert.equal(kartsizSatirReddi([1, null]), KARTSIZ_SATIR);
    assert.equal(kartBaglamaReddi('kabul'), null);
    assert.equal(kartBaglamaReddi('red'), KART_BAGLANAMAZ);
    assert.equal(kartBaglamaReddi('siparis'), KART_BAGLANAMAZ);
  });
});

describe('teklif termin ve fiyat denemesi kuralları (saf)', () => {
  const islem = (opId: string, d: Partial<DenemeKalemi['islemler'][number]> = {}): DenemeKalemi['islemler'][number] => ({
    opId, tezgah: 'T1', fason: false, baslangic: '2099-07-01T08:00:00+03:00', bitis: '2099-07-01T11:00:00+03:00',
    ayarSaat: 1, islemeSaat: 2, tl: 250, ...d,
  });
  const kalem = (satirId: number, d: Partial<DenemeKalemi> = {}): DenemeKalemi => ({
    satirId, yerlesti: true, bitis: '2099-07-10T16:00:00+03:00', planTermini: '2099-07-14', malzemeTl: 100, malzemeGelisi: null,
    satinalma: [], islemler: [islem(`${satirId}.10`)], eksikVeri: [], ...d,
  });
  const satir = (id: number, malzemeNo: number | null, miktar = '10') => ({ id, sira: id, malzemeNo, tanim: `Kalem ${id}`, miktar });
  const g = { gecerlilik: '2099-06-30', istenenTermin: null, genelGiderSaatBasi: 10 };

  test('TKL-14 maliyet aynı yerleşimden: malzeme, işlem (ayar dahil), fason ve tezgâh saatine genel gider; biri bilinmiyorsa toplam null', () => {
    const m = kalemMaliyeti(kalem(1, { islemler: [islem('1.10'), islem('1.20', { fason: true, tl: 30, ayarSaat: 0, islemeSaat: 0 })] }), 10, 10);
    assert.equal(m.toplam, 100 + 50 + 200 + 30 + 3 * 10);
    assert.equal(m.birim, 41);
    assert.deepEqual(m.dokum.map((d) => [d.tur, d.tutar]), [['malzeme', '100.00'], ['isleme', '250.00'], ['fason', '30.00'], ['genel-gider', '30.00']]);
    assert.equal(kalemMaliyeti(kalem(1, { islemler: [islem('1.10', { tl: null })] }), 10, 10).toplam, null);
    assert.equal(kalemMaliyeti(kalem(1), 10, null).toplam, null);
    assert.equal(kalemMaliyeti(kalem(1, { malzemeTl: null }), 10, 10).toplam, null);
    assert.equal(kalemMaliyeti(kalem(1, { yerlesti: false }), 10, 10).toplam, null);
  });

  test('TKL-20 (2661 a, 2669 b, Güvenlik K2): gizli oranlı ayda oranla değişen her sayı null; genel gider hariç maliyet de yok; öteki alanlar aynı', () => {
    const sonuc: DenemeSonucu = { planSurumu: '412', kalemler: [kalem(1), kalem(2, { planTermini: '2099-07-20' })], kayanlar: [], plan: null };
    const satirlar = [satir(1, 11), satir(2, 12), satir(3, null)];
    const yaprak = (o: unknown, yol = '', m = new Map<string, unknown>()): Map<string, unknown> => {
      if (o !== null && typeof o === 'object') for (const [k, v] of Object.entries(o)) yaprak(v, `${yol}.${k}`, m);
      else m.set(yol, o);
      return m;
    };
    const a = yaprak(denemeCevabi(satirlar, sonuc, { ...g, genelGiderSaatBasi: 10 }));
    const b = yaprak(denemeCevabi(satirlar, sonuc, { ...g, genelGiderSaatBasi: 17 }));
    const turuyen = [...a.keys()].filter((k) => a.get(k) !== b.get(k));
    assert.ok(turuyen.includes('.maliyetToplami') && turuyen.includes('.genelGiderSaatBasi') && turuyen.includes('.kalemler.0.birimMaliyet'), turuyen.join(' '));
    const gizli = denemeCevabi(satirlar, sonuc, { ...g, genelGiderSaatBasi: 10, genelGiderGizli: true });
    const m = yaprak(gizli);
    for (const k of turuyen) assert.equal(m.get(k), null, `${k} gizli ayda görünüyor`);
    // Dökümün genel gidersiz tutarları da 2669 b gereği gizlidir (oranla değişmeseler de); öteki alanlar aynı kalır.
    const dokumTutari = /\.dokum\.\d+\.tutar$/;
    for (const [k, v] of m) if (!turuyen.includes(k) && k !== '.genelGiderGizli' && !dokumTutari.test(k)) assert.equal(v, a.get(k), `${k} gereksiz değişti`);
    assert.equal(gizli.genelGiderGizli, true);
    // Genel gider hariç toplam da verilmez (2669 b): kalem toplamı ve birim maliyet null.
    assert.ok(gizli.kalemler.every((k) => k.toplamMaliyet === null && k.birimMaliyet === null));
    // Dökümde görünen hiçbir tutar yok: genel gidersiz satırların hiçbir alt kümesi hariç maliyeti vermez (Maliyet 21:55Z).
    assert.ok(gizli.kalemler.flatMap((k) => k.dokum ?? []).every((d) => d.tutar === null));
    const haric = denemeCevabi(satirlar, sonuc, { ...g, genelGiderSaatBasi: 0 }).maliyetToplami;
    assert.ok(![...m.values()].some((v) => v === haric));
    assert.equal(denemeCevabi(satirlar, sonuc, g).genelGiderGizli, false);
  });

  test('TKL-13 kartlı kalemler tek denemede: plan termini en geç kalemin; kartsız plansız; yerleşmeyen varsa termin yok; motor yoksa cozucu-yok', () => {
    const sonuc: DenemeSonucu = { planSurumu: '412', kalemler: [kalem(1), kalem(2, { planTermini: '2099-07-20' })], kayanlar: [], plan: null };
    const c = denemeCevabi([satir(1, 11), satir(2, 12), satir(3, null)], sonuc, g);
    assert.equal(c.durum, 'hazir');
    assert.equal(c.planTermini, '2099-07-20');
    assert.equal(c.termin, '2099-07-20');
    assert.equal(c.terminGun, 20);
    assert.equal(c.yetisir, null);
    assert.equal(c.onayGerekli, false);
    assert.deepEqual(c.kalemler.map((k) => [k.plansiz, k.yerlesti]), [[false, true], [false, true], [true, false]]);
    assert.equal(c.maliyetToplami, '760.00');
    assert.equal(c.kalemler[2]?.toplamMaliyet, null);
    const yarim = denemeCevabi([satir(1, 11), satir(2, 12)], { ...sonuc, kalemler: [kalem(1), kalem(2, { yerlesti: false, planTermini: null })] }, g);
    assert.equal(yarim.planTermini, null);
    assert.equal(yarim.maliyetToplami, null);
    assert.equal(denemeCevabi([satir(1, 11)], null, g).durum, 'cozucu-yok');
    const kartsiz = denemeCevabi([satir(3, null)], null, g);
    assert.equal(kartsiz.durum, 'hazir');
    assert.equal(kartsiz.planTermini, null);
    assert.equal(kartsiz.maliyetToplami, null);
    assert.deepEqual(denemeCevabi([satir(1, 11)], sonuc, { ...g, genelGiderSaatBasi: null }).kalemler[0]?.eksikVeri, [GENEL_GIDER_YOK]);
    // 3347: genel gider yalnız maliyet notudur; yerleşmeyen kalemde yazılmaz, sebep motorun notu olarak kalır
    const yerlesmeyen = { ...sonuc, kalemler: [kalem(1, { yerlesti: false, planTermini: null, eksikVeri: ['OP 10 Ornek: işi yapabilecek tezgâh ya da fasoncu yok (İstasyonlar > Makineler)'] })] };
    assert.deepEqual(denemeCevabi([satir(1, 11)], yerlesmeyen, { ...g, genelGiderSaatBasi: null }).kalemler[0]?.eksikVeri,
      ['OP 10 Ornek: işi yapabilecek tezgâh ya da fasoncu yok (İstasyonlar > Makineler)']);
  });

  test('TKL-13 (48 b, 63 b) istenen termin: termin odur, yetişip yetişmediği plandan; başka siparişi geciktiriyorsa plancı onayı', () => {
    const kayan = { siparis: 'S-1', once: '2099-07-01T10:00:00+03:00', sonra: '2099-07-03T10:00:00+03:00', termin: '2099-07-02', gecikir: true };
    const sonuc: DenemeSonucu = { planSurumu: null, kalemler: [kalem(1, { planTermini: '2099-07-08' })], kayanlar: [kayan], plan: null };
    const c = denemeCevabi([satir(1, 11)], sonuc, { ...g, istenenTermin: '2099-07-05' });
    assert.equal(c.termin, '2099-07-05');
    assert.equal(c.planTermini, '2099-07-08');
    assert.equal(c.yetisir, false);
    assert.equal(c.onayGerekli, true);
    assert.equal(denemeCevabi([satir(1, 11)], { ...sonuc, kayanlar: [{ ...kayan, gecikir: false }] }, { ...g, istenenTermin: '2099-07-10' }).onayGerekli, false);
    assert.equal(denemeCevabi([satir(1, 11)], { ...sonuc, kayanlar: [{ ...kayan, gecikir: false }] }, { ...g, istenenTermin: '2099-07-10' }).yetisir, true);
    // Arkaya eklemede kayma bilgidir, onay istemez.
    assert.equal(denemeCevabi([satir(1, 11)], sonuc, g).onayGerekli, false);
    // 3301: yerleşim verilmezse istenen terminden çıkar; istenen terminle arkaya eklemede termin ve yetişme yazılır, onay doğmaz.
    assert.equal(c.yerlesim, 'geriye');
    assert.equal(denemeCevabi([satir(1, 11)], sonuc, g).yerlesim, 'arkaya');
    const arkaya = denemeCevabi([satir(1, 11)], sonuc, { ...g, istenenTermin: '2099-07-05', yerlesim: 'arkaya' });
    // Risk 3301 K-ek: arkaya eklemede istenen termine yetişmeyen teklifte termin planınkidir (müşteriye istenen termin yazılmaz).
    assert.deepEqual([arkaya.yerlesim, arkaya.termin, arkaya.yetisir, arkaya.onayGerekli], ['arkaya', '2099-07-08', false, false]);
    const yetisen = denemeCevabi([satir(1, 11)], sonuc, { ...g, istenenTermin: '2099-07-10', yerlesim: 'arkaya' });
    assert.deepEqual([yetisen.termin, yetisen.yetisir], ['2099-07-10', true]);
    // 3326: seçilen günde başlatmada termin planınkidir, istenen termin yalnız ölçülür; başlangıç günü yalnız baslat'ta yazılır, onay doğmaz.
    const bas = denemeCevabi([satir(1, 11)], sonuc, { ...g, istenenTermin: '2099-07-10', yerlesim: 'baslat', baslangic: '2099-07-01' });
    assert.deepEqual([bas.yerlesim, bas.baslangic, bas.termin, bas.yetisir, bas.onayGerekli], ['baslat', '2099-07-01', '2099-07-08', true, false]);
    assert.equal(denemeCevabi([satir(1, 11)], sonuc, { ...g, yerlesim: 'arkaya', baslangic: '2099-07-01' }).baslangic, null);
    assert.equal(gunFarki('2099-02-27', '2099-03-01'), 2);
  });

  test('TKL-15 (63 b) iskonto ve termin onayı ayrı; teklif ikisi bitmeden verilmez', () => {
    assert.equal(onayHedefi({ iskonto: false, termin: false }), 'verildi');
    assert.equal(onayHedefi({ iskonto: true, termin: false }), 'onay-bekliyor');
    assert.equal(onayHedefi({ iskonto: false, termin: true }), 'onay-bekliyor');
    assert.equal(surumHedefi('0', true), 'onay-bekliyor');
    assert.equal(teklifGecisReddi('verildi', 'termin-onay'), 'Teklif durumu "verildi"; onaylanacak termin yok.');
    assert.equal(teklifGecisReddi('onay-bekliyor', 'termin-onay'), null);
  });

  test('TKL-16 (180, 65 a) maliyet toplamı fiyat görene, döküm ve genel gider oranı maliyet okuyana; termin herkese', () => {
    const c = denemeCevabi([satir(1, 11)], { planSurumu: null, kalemler: [kalem(1)], kayanlar: [], plan: null }, g);
    const hic = denemeSuzgeci(c, { toplam: false, dokum: false });
    assert.equal(hic.termin, c.termin);
    assert.equal(hic.maliyetToplami, null);
    assert.equal(hic.genelGiderSaatBasi, null);
    assert.deepEqual([hic.kalemler[0]?.birimMaliyet, hic.kalemler[0]?.toplamMaliyet, hic.kalemler[0]?.dokum], [null, null, null]);
    const toplam = denemeSuzgeci(c, { toplam: true, dokum: false });
    assert.equal(toplam.maliyetToplami, '380.00');
    assert.equal(toplam.kalemler[0]?.birimMaliyet, '38.0000');
    assert.equal(toplam.kalemler[0]?.dokum, null);
    assert.equal(denemeSuzgeci(c, { toplam: true, dokum: true }).kalemler[0]?.dokum?.length, 3);
  });

  test('TKL-17 (49) yer tutan satış taslağı yalnız istenen termin ya da yerleşim (3301) değişince yeniden yerleşir; geçerliliği geçmişse yeri yoktur', () => {
    const y = (istenenTermin: string | null, yerlesim: 'arkaya' | 'geriye' | null = null, gecerli = true) => ({ istenenTermin, yerlesim, gecerli });
    assert.equal(yenidenYerlesirMi(null, null, 'arkaya'), true);
    assert.equal(yenidenYerlesirMi(y(null), null, 'arkaya'), false);
    assert.equal(yenidenYerlesirMi(y('2099-07-05'), '2099-07-05', 'geriye'), false);
    assert.equal(yenidenYerlesirMi(y(null), '2099-07-05', 'geriye'), true);
    assert.equal(yenidenYerlesirMi(y('2099-07-05'), null, 'arkaya'), true);
    assert.equal(yenidenYerlesirMi(y(null, null, false), null, 'arkaya'), true);
    // 3301: yerleşimi yazılmamış eski taslak istenen terminden çıkar; aynı termin ve yerleşimle yeniden dizilmez, yerleşim değişince dizilir.
    assert.equal(yenidenYerlesirMi(y('2099-07-05'), '2099-07-05', 'arkaya'), true);
    assert.equal(yenidenYerlesirMi(y('2099-07-05', 'arkaya'), '2099-07-05', 'arkaya'), false);
    assert.equal(yenidenYerlesirMi(y('2099-07-05', 'arkaya'), '2099-07-05', 'geriye'), true);
    // 3326: başlangıç günü değişince yeniden dizilir.
    const b = (baslangic: string | null) => ({ istenenTermin: null, yerlesim: 'baslat' as const, baslangic, gecerli: true });
    assert.equal(yenidenYerlesirMi(b('2099-07-01'), null, 'baslat', '2099-07-01'), false);
    assert.equal(yenidenYerlesirMi(b('2099-07-01'), null, 'baslat', '2099-07-02'), true);
    assert.deepEqual(kilitler({ planSurumu: null, kalemler: [kalem(1)], kayanlar: [], plan: null }).map((k) => [k.satirId, k.opId, k.tezgah]), [[1, '1.10', 'T1']]);
  });

  test('TKL-18 motor sonucu satırlara sırayla eşlenir; kayan siparişin gecikmesi anla, termini günle; taslak kilidi motora adım başına gider', () => {
    const islemM = { adim: '10', makineId: 'T1', fason: false, baslangic: '2099-07-01T08:00:00+03:00', bitis: '2099-07-01T11:00:00+03:00', ayarSaat: 1, islemeSaat: 2, tl: 250 };
    const kalemM = (planTermini: string | null) => ({
      tamam: planTermini !== null, bitis: null, planTermini, malzemeTl: 100, satinalma: [], islemler: [islemM], eksik: ['ucret'],
      malzeme: [{ kod: 'ORN-HM-1', birim: 'kg', gelis: '2099-07-03T08:00:00+03:00' }, { gelis: null }, { kod: 'ORN-HM-1', birim: 'kg', gelis: '2099-07-05T08:00:00+03:00' }],
    });
    const kayan = (sonra: string, termin: string | null) => ({ siparis: 'p-1', emirNo: null, once: '2099-07-01T10:00:00+03:00', sonra, termin });
    const r = motorSonucu([7, 9], {
      kalemler: [kalemM('2099-07-14'), kalemM(null)],
      kayan: [kayan('2099-07-04T10:00:00+03:00', '2099-07-02T23:00:00+03:00'), kayan('2099-07-02T10:00:00+03:00', '2099-07-02T23:00:00+03:00'), kayan('2099-07-04T10:00:00+03:00', null)],
    });
    assert.deepEqual(r.kalemler.map((k) => [k.satirId, k.yerlesti, k.planTermini, k.malzemeGelisi, k.eksikVeri]), [
      [7, true, '2099-07-14', '2099-07-05T08:00:00+03:00', ['ucret']], [9, false, null, '2099-07-05T08:00:00+03:00', ['ucret']],
    ]);
    assert.deepEqual(r.kalemler[0]?.islemler.map((i) => [i.opId, i.tezgah, i.tl]), [['10', 'T1', 250]]);
    // 3384-c a: hammadde stok kodları tekrarsız; kodsuz satır atlanır.
    assert.deepEqual(r.kalemler[0]?.hammaddeler, [{ kod: 'ORN-HM-1', birim: 'kg' }]);
    assert.deepEqual(r.kayanlar.map((k) => [k.siparis, k.termin, k.gecikir]), [['p-1', '2099-07-02', true], ['p-1', '2099-07-02', false], ['p-1', null, false]]);
    // Motor denemeye verilenden fazla kalem dönerse fazlası eşlenmez.
    assert.equal(motorSonucu([7], { kalemler: [kalemM('2099-07-14'), kalemM('2099-07-14')], kayan: [] }).kalemler.length, 1);
    const taslak = { taslakId: 5, gecerlilik: '2099-07-31', termin: '2099-07-14', kalemler: [{ satirId: 7, malzemeNo: 11, adet: '10' }, { satirId: 8, malzemeNo: null, adet: '1' }],
      kilitler: [{ satirId: 7, opId: '10', tezgah: 'T1', baslangic: '2099-07-01T08:00:00+03:00' }, { satirId: 7, opId: '20', tezgah: 'T2', baslangic: '2099-07-02T08:00:00+03:00' }] };
    assert.deepEqual(motorTaslaklari([taslak, { ...taslak, taslakId: 6, termin: null }]), [{
      id: '5', gecerlilik: '2099-07-31', kalemler: [{ malzemeNo: 11, adet: 10, termin: '2099-07-14', yerlesim: {
        10: { makineId: 'T1', baslangic: '2099-07-01T08:00:00+03:00' }, 20: { makineId: 'T2', baslangic: '2099-07-02T08:00:00+03:00' },
      } }],
    }]);
  });

  test('TKL-19 şerit etiketi: sipariş emir noyla (yoksa kimlikle), satış taslağı teklif noyla, bu teklif adıyla; plan yoksa null', () => {
    const b = { makineId: 'T1', kalem: null, adim: '10', baslangic: '2099-07-01T08:00:00+03:00', bitis: '2099-07-01T10:00:00+03:00', gecikir: false };
    const p = { baslangic: '2099-07-01T08:00:00+03:00', bitis: '2099-07-20T00:00:00+03:00', kapaliGunler: [], hatlar: [{ makineId: 'T1', ad: 'Tezgah 1', fason: false }], bloklar: [
      { ...b, tur: 'siparis' as const, is: 'p-1', emirNo: 'E-1' }, { ...b, tur: 'siparis' as const, is: 'p-2', emirNo: null },
      { ...b, tur: 'satis-taslagi' as const, is: '5', emirNo: null }, { ...b, tur: 'teklif' as const, is: 'teklif', emirNo: null, kalem: 1 },
    ] };
    assert.deepEqual(planSeridi(p, new Map([['5', 'TK-2099-001']]))?.bloklar.map((x) => x.etiket), ['E-1', 'p-2', 'TK-2099-001', 'Bu teklif']);
    assert.equal(planSeridi(undefined, new Map()), null);
    assert.equal(planSeridi(null, new Map()), null);
  });

  test('TKL-20 adet çarpanı: 1 olduğu gibi, ötekiler tam adede yuvarlanır (en az 1); aynı adeti veren çarpan tekrarlanmaz, teklifin kendi adedi kalır', () => {
    assert.deepEqual([carpilmisAdet('10.000', '0.5'), carpilmisAdet('10.000', '1'), carpilmisAdet('3.000', '0.5'), carpilmisAdet('1.000', '0.5'), carpilmisAdet('2.500', '4')],
      ['5.000', '10.000', '2.000', '1.000', '10.000']);
    const satir = (carpan: '0.5' | '1' | '2' | '4', adet: string) => ({ carpan, termin: null, maliyetToplami: null, kalemler: [{ satirId: 1, adet, birimMaliyet: null }] });
    assert.deepEqual(adetSatirlari([satir('0.5', '1.000'), satir('1', '1.000'), satir('2', '2.000'), satir('4', '4.000')]).map((x) => x.carpan), ['1', '2', '4']);
  });
});

// 3245 d: teklif formu
describe('teklif formu kuralları', () => {
  test('3328 saklanan teklif metni şemaya uymazsa yok sayılır; kabul, red ve siparişte metin değişmez', () => {
    const icerik = { baslik: 'ORN', giris: '', sartlar: [], imza1: '', imza2: '', alt: '' };
    assert.deepEqual(formMetni({ dil: 'tr', icerik }), { dil: 'tr', icerik });
    assert.equal(formMetni({ dil: 'tr', icerik: { ...icerik, baslik: ' ' } }), null);
    assert.equal(formMetni({ dil: 'de', icerik }), null);
    assert.equal(formMetni({ icerik: 'bozuk' }), null);
    assert.equal(formMetni(null), null);
    for (const d of ['kabul', 'red', 'siparis'] as const) assert.equal(formMetniReddi(d), FORM_METNI_KAPALI);
    for (const d of ['yeni', 'onay-bekliyor', 'verildi', 'revizyon'] as const) assert.equal(formMetniReddi(d), null);
  });
  test('firma adresi: boş parça atlanır, hiçbiri yoksa null', () => {
    assert.equal(firmaAdresi({ adres: 'ORN Sokak 0', postaKodu: '00000', ilce: 'Örnekilçe', il: 'Örnekil' }), 'ORN Sokak 0\n00000 Örnekilçe / Örnekil');
    assert.equal(firmaAdresi({ adres: null, postaKodu: null, ilce: null, il: 'Örnekil' }), 'Örnekil');
    assert.equal(firmaAdresi({ adres: ' ', postaKodu: null, ilce: null, il: null }), null);
  });
  test('form toplamları kuruş üzerinden çıkar', () => {
    assert.deepEqual(formToplamlari('152075.00', '144471.25', '28894.25', '20'),
      { araToplam: '152075.00', kdvHaric: '144471.25', kdvTutari: '28894.25', kdvOrani: '20', iskontoTutari: '7603.75', genelToplam: '173365.50' });
    assert.equal(formToplamlari('0.10', '0.10', '0.02', '20').iskontoTutari, '0.00');
  });
  test('bozuk saklanan içerik boş alanlarla çizilir; kopya varsayılan taşımaz, kaynağın türünde kalır', () => {
    assert.deepEqual(kurumIcerigi('bozuk'), { unvan: '', adres: '', telefon: '', eposta: '', vergi: '' });
    assert.equal(sablonIcerigi({ baslik: 5 }).baslik, 'TEKLİF FORMU');
    const k = sablonKopyasi({ dil: 'en', tur: 'siparis', icerik: { baslik: 'QUOTATION', giris: '', sartlar: ['a'], imza1: '', imza2: '', alt: '' } }, 'Kopya');
    assert.deepEqual(k, { ad: 'Kopya', dil: 'en', tur: 'siparis', icerik: { baslik: 'QUOTATION', giris: '', sartlar: ['a'], imza1: '', imza2: '', alt: '' } });
  });
  test('4516 M2: iptal edilen siparişin form metni değişmez; taslak, onaylı ve kapanan siparişte değişir', async () => {
    const { siparisFormMetniReddi, SIPARIS_FORM_METNI_KAPALI } = await import('./kurallar.ts');
    assert.equal(siparisFormMetniReddi('iptal'), SIPARIS_FORM_METNI_KAPALI);
    for (const d of ['taslak', 'onayli', 'kapandi'] as const) assert.equal(siparisFormMetniReddi(d), null);
  });
});

describe('3400 talep kalemi', () => {
  test('kartsız kalem seçilen birimi ve girilen oranı taşır; karta bağlı kalemde birim yazılmaz, kartta oran varsa kartınki geçer', async () => {
    const { talepKalemi } = await import('./kurallar.ts');
    const kartsiz = { malzemeNo: null, tanim: 'a', miktar: '1', birim: 'set', yerlilikOrani: '40' };
    assert.deepEqual(talepKalemi(kartsiz, null), kartsiz);
    const bagli = { malzemeNo: 7, tanim: 'b', miktar: '1', birim: 'kg', yerlilikOrani: '10' };
    assert.deepEqual(talepKalemi(bagli, '62.50'), { ...bagli, birim: null, yerlilikOrani: '62.50' });
    assert.deepEqual(talepKalemi(bagli, null), { ...bagli, birim: null, yerlilikOrani: '10' });
  });
});

test('3425 a: yalnız iptal edilmiş ve arşivde olmayan sipariş arşive kalkar; yalnız arşivdeki çıkar', () => {
  for (const durum of ['taslak', 'onayli', 'kapandi'] as const) assert.equal(siparisArsivReddi(durum, false, true), SIPARIS_ARSIVLENEMEZ);
  assert.equal(siparisArsivReddi('iptal', false, true), null);
  assert.equal(siparisArsivReddi('iptal', true, true), SIPARIS_ARSIVDE);
  assert.equal(siparisArsivReddi('iptal', true, false), null);
  assert.equal(siparisArsivReddi('iptal', false, false), SIPARIS_ARSIVDE_DEGIL);
});

describe('SIP-40 (3427-4 a) onaylı siparişin yeni sürümü', () => {
  const baslik = {
    firmaId: 7, siparisTarihi: '2026-10-01', paraBirimi: 'TRY', musteriSiparisNo: null, termin: '2026-11-15', kdvOrani: '20.00',
    odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: 30,
  };
  const kalem = { id: 5, sira: 1, malzemeNo: 31, miktar: '100.000', birimFiyat: '12.5000', termin: null, aciklama: null };
  const onceki = { baslik, kalemler: [kalem] };

  test('SIP-40 yalnız arşivde olmayan onaylı sipariş', () => {
    assert.equal(revizyonReddi('onayli', false), null);
    for (const d of ['taslak', 'iptal'] as const) assert.equal(revizyonReddi(d, false), REVIZYON_YALNIZ_ONAYLI);
    assert.equal(revizyonReddi('kapandi', false), REVIZYON_KAPANMIS, '4895: ek adet için yol söylenir');
    assert.equal(revizyonReddi('onayli', true), REVIZYON_YALNIZ_ONAYLI);
  });

  test('SIP-40 müşteri, para birimi, sipariş tarihi, kalem sayısı, kimliği ve malzemesi değişmez; miktar değişir (4895), sayı biçimi fark sayılmaz', () => {
    assert.equal(revizyonGirdiReddi(onceki, { baslik, kalemler: [{ ...kalem, miktar: '100' }] }), null);
    assert.deepEqual(revizyonGirdiReddi(onceki, { baslik: { ...baslik, firmaId: 8 }, kalemler: [kalem] }), { mesaj: REVIZYON_SABIT_ALAN, alan: 'firmaId' });
    assert.deepEqual(revizyonGirdiReddi(onceki, { baslik: { ...baslik, paraBirimi: 'EUR' }, kalemler: [kalem] })?.alan, 'paraBirimi');
    assert.deepEqual(revizyonGirdiReddi(onceki, { baslik: { ...baslik, siparisTarihi: '2026-10-02' }, kalemler: [kalem] })?.alan, 'siparisTarihi');
    assert.deepEqual(revizyonGirdiReddi(onceki, { baslik, kalemler: [kalem, { ...kalem, id: undefined }] }), { mesaj: REVIZYON_KALEM_SABIT, alan: 'satirlar' });
    assert.equal(revizyonGirdiReddi(onceki, { baslik, kalemler: [{ ...kalem, miktar: '90' }] }), null);
    assert.deepEqual(revizyonGirdiReddi(onceki, { baslik, kalemler: [{ ...kalem, malzemeNo: 32 }] })?.alan, 'satirlar.0');
    assert.deepEqual(revizyonGirdiReddi(onceki, { baslik, kalemler: [{ ...kalem, id: 6 }] })?.alan, 'satirlar.0');
  });

  test('SIP-40 değişiklik listesi başlık sonra kalem sırasıyla; aynı sayı farklı yazılsa değişmemiştir; fiyat görmeyene değer gizli', () => {
    assert.deepEqual(revizyonDegisiklikleri(onceki, { baslik: { ...baslik, kdvOrani: '20' }, kalemler: [{ ...kalem, birimFiyat: '12.50' }] }), []);
    const d = revizyonDegisiklikleri(onceki, {
      baslik: { ...baslik, termin: '2026-11-25', odemeVadesiGun: null }, kalemler: [{ ...kalem, birimFiyat: '13', termin: '2026-11-20', aciklama: 'Not' }],
    });
    assert.deepEqual(d, [
      { alan: 'termin', kalemSira: null, eski: '2026-11-15', yeni: '2026-11-25', fiyat: false },
      { alan: 'odemeVadesiGun', kalemSira: null, eski: '30', yeni: null, fiyat: true },
      { alan: 'birimFiyat', kalemSira: 1, eski: '12.5000', yeni: '13', fiyat: true },
      { alan: 'termin', kalemSira: 1, eski: null, yeni: '2026-11-20', fiyat: false },
      { alan: 'aciklama', kalemSira: 1, eski: null, yeni: 'Not', fiyat: false },
    ]);
    assert.deepEqual(d.map(degisiklikFiyatsiz)[2], { alan: 'birimFiyat', kalemSira: 1, eski: null, yeni: null, fiyat: true });
    assert.deepEqual(d.map(degisiklikFiyatsiz)[0], d[0]);
    assert.deepEqual(d.map(degisiklikFiyatsiz)[1], { alan: 'odemeVadesiGun', kalemSira: null, eski: null, yeni: null, fiyat: true });
  });

  test('4895: miktar ve parti adetleri değişiklik satırı olur; 100.000 ile 100 aynıdır', () => {
    assert.deepEqual(revizyonDegisiklikleri(onceki, { baslik, kalemler: [{ ...kalem, miktar: '100' }] }), []);
    assert.deepEqual(revizyonDegisiklikleri({ baslik, kalemler: [{ ...kalem, partiler: '10 FAI, 90 Seri' }] }, { baslik, kalemler: [{ ...kalem, miktar: '110', partiler: '10 FAI, 100 Seri' }] }), [
      { alan: 'miktar', kalemSira: 1, eski: '100.000', yeni: '110', fiyat: false },
      { alan: 'partiler', kalemSira: 1, eski: '10 FAI, 90 Seri', yeni: '10 FAI, 100 Seri', fiyat: false },
    ]);
  });

  test('SIP-40 ceza oranı, ceza tavanı ve ödeme vadesi fiyat alanıdır; eski kayıtta fiyat: false olsa da alan adıyla maskelenir, kalem termini maskelenmez', () => {
    const d = revizyonDegisiklikleri(onceki, { baslik: { ...baslik, cezaOraniGun: '0.5', cezaTavaniOrani: '10', odemeVadesiGun: 60 }, kalemler: [kalem] });
    assert.deepEqual(d.map((x) => [x.alan, x.fiyat]), [['cezaOraniGun', true], ['cezaTavaniOrani', true], ['odemeVadesiGun', true]]);
    assert.deepEqual(d.map(degisiklikFiyatsiz).map((x) => [x.eski, x.yeni]), [[null, null], [null, null], [null, null]]);
    const eski = { alan: 'cezaOraniGun', kalemSira: null, eski: null, yeni: '0.5', fiyat: false };
    assert.deepEqual(degisiklikFiyatsiz(eski), { ...eski, yeni: null, fiyat: true });
    const kdv = revizyonDegisiklikleri(onceki, { baslik: { ...baslik, kdvOrani: '10' }, kalemler: [kalem] });
    assert.deepEqual(kdv, [{ alan: 'kdvOrani', kalemSira: null, eski: '20.00', yeni: '10', fiyat: false }]);
    assert.deepEqual(kdv.map(degisiklikFiyatsiz), kdv, '3635: KDV oranı fiyat sayılmaz, fiyat görmeyene açık kalır');
    const kalemTermin = { alan: 'termin', kalemSira: 1, eski: null, yeni: '2026-11-20', fiyat: false };
    assert.deepEqual(degisiklikFiyatsiz(kalemTermin), kalemTermin);
    assert.deepEqual(degisiklikFiyatsiz({ alan: 'termin', kalemSira: null, eski: '2026-11-15', yeni: '2026-11-25', fiyat: false }).yeni, '2026-11-25');
  });
});

test('SIP-41 (3429-1 a): eksikle kapatma gerekçe ister; eksik yoksa ya da başka komutta istenmez, ilk beş eksik iletide', () => {
  assert.equal(kapanisReddi('kapat', [], undefined), null);
  assert.equal(kapanisReddi('kapat', ['Fatura kesilmedi.'], 'Müşteri istemedi'), null);
  assert.equal(kapanisReddi('iptal', ['Fatura kesilmedi.'], undefined), null);
  assert.equal(kapanisReddi('kapat', ['Fatura kesilmedi.'], '  '), `${KAPANIS_GEREKCESI}: Fatura kesilmedi.`);
  const yedi = Array.from({ length: 7 }, (_, i) => `E${String(i)}.`);
  assert.equal(kapanisReddi('kapat', yedi, undefined), `${KAPANIS_GEREKCESI}: E0. E1. E2. E3. E4. ve 2 eksik daha`);
});

describe('3635 teklif sürümünde fiyat alanları fiyatsız cevapta gitmez (sürüm farkı bunlara dayanır)', () => {
  test('iskonto, toplam, KDV tutarı, genel toplam ve satır fiyatları null olur; KDV oranı ve koşullar kalır', () => {
    const surum = {
      surumNo: 2, iskontoOrani: '5.00', teslimGun: 25, terminTarihi: null, odemeKosulu: '45 gün', gecerlilik: '2026-12-05', aciklama: 'ORN-not', olusturma: '2026-11-16T14:05:00+03:00',
      fiyatlar: [{ satirId: 1, birimFiyat: '118.0000', iskontoluFiyat: '112.1000', tutar: '22420.00', birimFiyati: '1180.0000' }], toplam: '22420.00',
      kdvOrani: '20.00', kdvTutari: '4484.00', genelToplam: '26904.00', iskontoOnaylayan: null, iskontoOnayAni: null,
    };
    const cevap = teklifFiyatsiz({ surumler: [surum] } as unknown as Parameters<typeof teklifFiyatsiz>[0]);
    const v = cevap.surumler[0];
    assert.equal(v?.iskontoOrani, null);
    assert.equal(v?.toplam, null);
    assert.equal(v?.kdvTutari, null);
    assert.equal(v?.genelToplam, null);
    assert.deepEqual(v?.fiyatlar, [{ satirId: 1, birimFiyat: null, iskontoluFiyat: null, tutar: null, birimFiyati: null }]);
    assert.equal(v?.kdvOrani, '20.00', 'KDV oranı fiyat sayılmaz, herkese gider');
    assert.equal(v?.teslimGun, 25);
    assert.equal(v?.odemeKosulu, '45 gün');
  });
});

test('3637: kabul ve sipariş durumunda sürüm, iskonto onayı ve yeni kabul geçişi açık; red, revizyon ve ikinci siparişe dönüş kapalı', () => {
  for (const d of ['kabul', 'siparis'] as const) {
    assert.equal(kabulSonrasiMi(d), true);
    assert.equal(teklifGecisReddi(d, 'surum'), null);
    assert.equal(teklifGecisReddi(d, 'iskonto-onay'), null);
    assert.equal(teklifGecisReddi(d, 'kabul'), null);
    assert.notEqual(teklifGecisReddi(d, 'red'), null);
    assert.notEqual(teklifGecisReddi(d, 'revizyon'), null);
    assert.notEqual(teklifGecisReddi(d, 'termin-onay'), null);
  }
  assert.equal(teklifGecisReddi('kabul', 'siparis'), null);
  assert.notEqual(teklifGecisReddi('siparis', 'siparis'), null);
  assert.equal(kabulSonrasiMi('verildi'), false);
});

test('3637: kabul sonrası sürüm teklif durumunu değiştirmez; kabulden önce hedef durum işler', () => {
  assert.equal(surumDurumu('kabul', 'onay-bekliyor'), 'kabul');
  assert.equal(surumDurumu('siparis', 'verildi'), 'siparis');
  assert.equal(surumDurumu('verildi', 'onay-bekliyor'), 'onay-bekliyor');
  assert.equal(surumDurumu('yeni', 'verildi'), 'verildi');
});

test('3637: kabulden sonra plan taslağı reddedilir; yeni kabul kabul edilenden sonraki, iskontosu onaylı sürüme olur', () => {
  assert.equal(kabulSonrasiPlanReddi('kabul', true), KABUL_SONRASI_PLAN);
  assert.equal(kabulSonrasiPlanReddi('siparis', true), KABUL_SONRASI_PLAN);
  assert.equal(kabulSonrasiPlanReddi('kabul', false), null);
  assert.equal(kabulSonrasiPlanReddi('verildi', true), null);
  // 3946: ilk kabulde de onaysız iskontolu sürüm kabul edilmez.
  assert.equal(yenidenKabulReddi('verildi', null, 1, true), KABUL_ONAYSIZ_ESKI_SURUM);
  assert.equal(yenidenKabulReddi('verildi', null, 1, false), null);
  assert.equal(yenidenKabulReddi('kabul', 2, 2, false), KABUL_ZATEN);
  assert.equal(yenidenKabulReddi('siparis', 2, 1, false), KABUL_ZATEN);
  assert.equal(yenidenKabulReddi('kabul', 2, 3, true), KABUL_ONAYSIZ_ISKONTO);
  assert.equal(yenidenKabulReddi('siparis', 2, 3, false), null);
});

test('3637: Siparişe uygula yalnız siparişe dönmüş teklifte, kabul edilen ve siparişte olmayan sürüm için', () => {
  const t = { durum: 'siparis' as const, siparisId: 7, kabulSurumu: 3 };
  assert.equal(siparisUygulaReddi(t, 3, 1), null);
  assert.equal(siparisUygulaReddi(t, 3, null), null);
  assert.equal(siparisUygulaReddi(t, 3, 3), UYGULA_ZATEN);
  assert.equal(siparisUygulaReddi(t, 2, 1), UYGULA_KABULSUZ);
  assert.equal(siparisUygulaReddi({ ...t, durum: 'kabul', siparisId: null }, 3, null), UYGULA_SIPARIS_YOK);
  assert.equal(siparisUygulaReddi({ ...t, siparisId: null }, 3, null), UYGULA_SIPARIS_YOK);
});

describe('3829 satış RFQ geçişleri', () => {
  test('4001-8 a: her alan kendi aşamasından sonra da düzenlenir, teklife dönmüş ve iptal edilmişte düzenlenmez; teklife dönmüş, NO-GO ve iptal edilmiş RFQ iptal edilmez', () => {
    const beklenen = {
      rfq: ['taslak', 'degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'no-go'],
      'on-teknik': ['degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'no-go'],
      'go-no-go': ['karar-bekliyor', 'go', 'no-go'],
    } as const;
    for (const d of RFQ_DURUMLARI) {
      for (const [alan, durumlar] of Object.entries(beklenen) as [keyof typeof beklenen, readonly string[]][]) {
        assert.equal(rfqDuzenlemeReddi(d, alan), durumlar.includes(d) ? null : RFQ_DUZENLENMEZ[alan], `${alan} ${d}`);
      }
      assert.equal(rfqDuzenlemeReddi(d), rfqDuzenlemeReddi(d, 'rfq'), d);
      assert.equal(rfqIptalReddi(d), ['teklife-dondu', 'no-go', 'iptal'].includes(d) ? RFQ_IPTAL_EDILEMEZ : null, d);
    }
  });
  test('açılmış RFQ\'nun müşterisi değişmez (belge klasörü taşınmaz)', () => {
    assert.equal(rfqMusteriReddi(7, 7), null);
    assert.equal(rfqMusteriReddi(7, 8), RFQ_MUSTERI_DEGISMEZ);
  });
});

describe('3829 dilim 3: değerlendirme ve GO / NO-GO kuralları', () => {
  test('her geçiş yalnız kendi başlangıç durumlarında; öbür her durumda ret iletisi', () => {
    const beklenen = {
      gonder: ['taslak'], bitir: ['degerlendirmede'], beklet: ['degerlendirmede', 'karar-bekliyor'],
      devam: ['beklemede'], karar: ['karar-bekliyor'], yeniden: ['no-go'], teklif: ['go'],
    };
    assert.deepEqual(RFQ_GECIS_KAYNAKLARI, beklenen);
    for (const [gecis, kaynaklar] of Object.entries(beklenen)) {
      for (const d of RFQ_DURUMLARI) {
        const ret = rfqGecisReddi(gecis as keyof typeof beklenen, d);
        assert.equal(ret === null, kaynaklar.includes(d), `${gecis} ${d}`);
      }
    }
  });

  test('SIP-RFQ-12: belge durumu son teklif sürümünün kaydına göre; sürüm yoksa null', () => {
    assert.equal(rfqBelgeDurumu(null, 1, false), null);
    assert.equal(rfqBelgeDurumu(1, 3, false), null);
    assert.equal(rfqBelgeDurumu(null, 1, true), 'yeni');
    assert.equal(rfqBelgeDurumu(2, 2, true), 'ayni');
    assert.equal(rfqBelgeDurumu(2, 3, true), 'degisti');
  });

  test('SIP-RFQ-11: belge etiketi iptal dışındaki her durumda yazılır', () => {
    for (const d of RFQ_DURUMLARI) assert.equal(rfqBelgeEtiketReddi(d) === null, d !== 'iptal', d);
  });

  test('SIP-RFQ-9: teklif açıklaması RFQ açıklaması ve açık sorulardan; ikisi de boşsa null, 1000 karakteri aşan kesilir', () => {
    assert.equal(rfqTeklifAciklamasi(null, null), null);
    assert.equal(rfqTeklifAciklamasi('  ', ' '), null);
    assert.equal(rfqTeklifAciklamasi('Deneme açıklama', null), 'Deneme açıklama');
    assert.equal(rfqTeklifAciklamasi(null, 'Soru 1\nSoru 2'), 'Müşteriye açık sorular:\nSoru 1\nSoru 2');
    assert.equal(rfqTeklifAciklamasi('A', 'B'), 'A\n\nMüşteriye açık sorular:\nB');
    const uzun = rfqTeklifAciklamasi('x'.repeat(900), 'y'.repeat(2000));
    assert.equal(uzun?.length, TEKLIF_ACIKLAMA_EN_COK);
    assert.ok(uzun?.endsWith('…'));
    assert.equal(rfqTeklifAciklamasi('x'.repeat(1000), null), 'x'.repeat(1000));
    // Kesilen yerdeki boşluk atılır: veritabanı kısıtı baştaki ve sondaki boşluğu reddeder.
    assert.ok(!/\s…$/.test(rfqTeklifAciklamasi('x'.repeat(998), 'y') ?? ''));
  });

  const tam: RfqDegerlendirmeDurumu = {
    basliklar: {
      geometri: { durum: 'uygun', not: null }, tezgah: { durum: 'risk', not: 'n' }, malzeme: { durum: 'engel', not: 'n' },
      fason: { durum: 'uygun', not: null }, kalite: { durum: 'uygun', not: null }, takim: { durum: 'uygun', not: null },
    },
    oneri: 'sartli',
    kalemler: [{ sira: 1, yapilabilirlik: 'yapilabilir', not: null }, { sira: 2, yapilabilirlik: 'sartli', not: 'n' }],
  };
  test('eksiksiz değerlendirme bitirilir; her eksik kendi alanıyla döner', () => {
    assert.deepEqual(rfqDegerlendirmeEksikleri(tam), []);
    const alanlar = (d: RfqDegerlendirmeDurumu) => rfqDegerlendirmeEksikleri(d).map((e) => e.alan);
    assert.equal(alanlar({ ...tam, basliklar: null }).length, 6);
    assert.deepEqual(alanlar({ ...tam, basliklar: { ...tam.basliklar!, kalite: { durum: null, not: null } } }), ['basliklar.kalite.durum']);
    assert.deepEqual(alanlar({ ...tam, basliklar: { ...tam.basliklar!, tezgah: { durum: 'risk', not: null } } }), ['basliklar.tezgah.not']);
    assert.deepEqual(alanlar({ ...tam, basliklar: { ...tam.basliklar!, malzeme: { durum: 'engel', not: null } } }), ['basliklar.malzeme.not']);
    assert.deepEqual(alanlar({ ...tam, kalemler: [{ sira: 1, yapilabilirlik: null, not: null }] }), ['kalemler.0.yapilabilirlik']);
    assert.deepEqual(alanlar({ ...tam, kalemler: [{ sira: 1, yapilabilirlik: 'yapilamaz', not: null }] }), ['kalemler.0.not']);
    assert.deepEqual(alanlar({ ...tam, oneri: null }), ['oneri']);
  });
  test('engel: herhangi bir başlıkta Engel varsa doğru; değerlendirme yoksa yanlış', () => {
    assert.equal(rfqEngelVarMi(tam.basliklar), true);
    assert.equal(rfqEngelVarMi({ ...tam.basliklar!, malzeme: { durum: 'risk', not: 'n' } }), false);
    assert.equal(rfqEngelVarMi(null), false);
  });
  test('karar: NO-GO nedenli, "diğer" açıklamalı; neden yalnız NO-GO\'da; engelli GO gerekçeli', () => {
    assert.equal(rfqKararReddi({ karar: 'no-go', neden: null, aciklama: null }, false)?.alan, 'neden');
    assert.equal(rfqKararReddi({ karar: 'no-go', neden: 'diger', aciklama: null }, false)?.alan, 'aciklama');
    assert.equal(rfqKararReddi({ karar: 'no-go', neden: 'diger', aciklama: 'x' }, false), null);
    assert.equal(rfqKararReddi({ karar: 'no-go', neden: 'termin', aciklama: null }, true), null);
    assert.equal(rfqKararReddi({ karar: 'go', neden: 'teknik', aciklama: null }, false)?.alan, 'neden');
    assert.equal(rfqKararReddi({ karar: 'go', neden: null, aciklama: null }, true)?.alan, 'aciklama');
    assert.equal(rfqKararReddi({ karar: 'go', neden: null, aciklama: 'x' }, true), null);
    assert.equal(rfqKararReddi({ karar: 'go', neden: null, aciklama: null }, false), null);
  });
  test('aynı kalem iki kez: ikincinin sırası döner', () => {
    assert.equal(rfqKalemTekrari([1, 2, 3]), null);
    assert.equal(rfqKalemTekrari([1, 2, 1]), 2);
    assert.equal(rfqKalemTekrari([]), null);
  });
});

describe('3902 RFQ formları (saf)', () => {
  const soru = (anahtar: string, tip: FormSorusu['tip'], ek: Partial<FormSorusu> = {}): FormSorusu =>
    ({ anahtar, metin: `Deneme ${anahtar}`, ipucu: null, tip, secenekler: [], agirlik: null, ...ek });
  const bolumlu = (tur: RfqFormTuru, sorulari: Record<string, FormSorusu[]>, esik: string | null = null): FormSablonIcerigi =>
    ({ bolumler: RFQ_FORM_BOLUMLERI[tur].map((anahtar) => ({ anahtar, sorular: sorulari[anahtar] ?? [] })), esik });

  test('şablon: bölümler sabit, tip türe uyar, seçim iki seçenek, puan ağırlık, anahtar tekil, eşik yalnız GO/NO-GO', () => {
    assert.equal(rfqFormSablonReddi('rfq', bolumlu('rfq', { ticari: [soru('a', 'metin')] })), null);
    assert.equal(rfqFormSablonReddi('rfq', { bolumler: [{ anahtar: 'ticari', sorular: [] }], esik: null })?.alan, 'icerik.bolumler');
    assert.equal(rfqFormSablonReddi('rfq', bolumlu('rfq', { ticari: [soru('a', 'puan', { agirlik: 2 })] }))?.alan, 'icerik.bolumler.0.sorular.0.tip');
    assert.equal(rfqFormSablonReddi('rfq', bolumlu('rfq', { teknik: [soru('a', 'secim', { secenekler: ['X'] })] }))?.alan, 'icerik.bolumler.1.sorular.0.secenekler');
    assert.equal(rfqFormSablonReddi('rfq', bolumlu('rfq', { ticari: [soru('a', 'metin')], kalite: [soru('a', 'metin')] }))?.alan, 'icerik.bolumler.2.sorular.0.anahtar');
    assert.equal(rfqFormSablonReddi('rfq', bolumlu('rfq', {}, '3'))?.alan, 'icerik.esik');
    assert.equal(rfqFormSablonReddi('go-no-go', bolumlu('go-no-go', { risk: [soru('a', 'puan')] }, '3'))?.alan, 'icerik.bolumler.3.sorular.0.agirlik');
    assert.equal(rfqFormSablonReddi('go-no-go', bolumlu('go-no-go', { risk: [soru('a', 'puan', { agirlik: 2 })] }))?.alan, 'icerik.esik');
    assert.equal(rfqFormSablonReddi('on-teknik', bolumlu('on-teknik', { tezgah: [soru('a', 'durum')] })), null);
  });

  test('cevap: şablonda olmayan soru ve tipine uymayan değer reddedilir; boş cevap kabul', () => {
    const icerik = bolumlu('rfq', { ticari: [soru('e', 'evet-hayir'), soru('s', 'secim', { secenekler: ['X', 'Y'] })] });
    assert.equal(rfqFormCevapReddi(icerik, { e: { deger: 'evet', not: null }, s: { deger: null, not: null } }), null);
    assert.equal(rfqFormCevapReddi(icerik, { yok: { deger: 'evet', not: null } })?.alan, 'cevaplar.yok');
    assert.equal(rfqFormCevapReddi(icerik, { e: { deger: 'belki', not: null } })?.alan, 'cevaplar.e.deger');
    assert.equal(rfqFormCevapReddi(icerik, { s: { deger: 'Z', not: null } })?.alan, 'cevaplar.s.deger');
    const puanli = bolumlu('go-no-go', { risk: [soru('p', 'puan', { agirlik: 1 })] }, '3');
    assert.equal(rfqFormCevapReddi(puanli, { p: { deger: '6', not: null } })?.alan, 'cevaplar.p.deger');
  });

  test('ağırlıklı puan: Σ ağırlık × puan / Σ ağırlık, yalnız puanlananlar; eşikte GO, altında NO-GO; puan yoksa null', () => {
    const icerik = bolumlu('go-no-go', { stratejik: [soru('a', 'puan', { agirlik: 3 })], risk: [soru('b', 'puan', { agirlik: 1 }), soru('c', 'puan', { agirlik: 5 })] }, '3.5');
    assert.deepEqual(rfqAgirlikliPuan(icerik, { a: { deger: '4' }, b: { deger: '2' } }), { puan: '3.50', oneri: 'go' });
    assert.deepEqual(rfqAgirlikliPuan(icerik, { a: { deger: '4' }, b: { deger: '2' }, c: { deger: '1' } }), { puan: '2.11', oneri: 'no-go' });
    assert.deepEqual(rfqAgirlikliPuan(icerik, {}), { puan: null, oneri: null });
  });
});

describe('RFQ araması sınırı (3902-4)', () => {
  test('SIP-RFQ-19: sınır 1-50 arasına kırpılır, geçersiz sayı 20 olur', () => {
    assert.deepEqual([0, 1, 7.9, 50, 51, -3, Number.NaN, Number.POSITIVE_INFINITY].map(rfqAramaSiniri), [1, 1, 7, 50, 50, 1, 20, 20]);
  });
});

describe('4323 D2: emre bağlı teslim takvimi satırı (saf)', () => {
  const kayitli = [{ id: 11, satir_id: 5, sira: 1, adet: '30' }, { id: 12, satir_id: 5, sira: 2, adet: '60' }];
  const bagli = new Set([12]);
  test('bağlı satırın adedi değişirse ya da satır çıkarılırsa 409 iletisi ve satırın yeri; termin değişimi ve bağsız satır serbest', () => {
    const red = { mesaj: TAKVIM_BAGLI_SATIR, alan: 'satirlar.0.teslimTakvimi.1' };
    assert.deepEqual(bagliTakvimReddi(kayitli, bagli, [{ id: 5, teslimTakvimi: [{ id: 11, adet: '30' }, { id: 12, adet: '61' }] }]), red);
    assert.deepEqual(bagliTakvimReddi(kayitli, bagli, [{ id: 5, teslimTakvimi: [{ id: 11, adet: '90' }] }]), red);
    assert.equal(bagliTakvimReddi(kayitli, bagli, [{ id: 5, teslimTakvimi: [{ adet: '30' }, { id: 12, adet: '60.000' }] }]), null, 'bağsız satır yenilenir; 60 = 60.000');
    assert.equal(bagliTakvimReddi(kayitli, bagli, [{ id: 5 }]), null, 'takvim gönderilmezse yazılmaz, denetlenmez');
    assert.equal(bagliTakvimReddi(kayitli, new Set(), [{ id: 5, teslimTakvimi: [] }]), null, 'bağsız takvim serbest');
  });
  test('Risk n1: silinecek kilitsiz kalemin bağlı satırı 409; kalem gövdedeyse satırın yeri, değilse satirlar; bağsız silinir', () => {
    assert.deepEqual(silinenBagliTakvimReddi(kayitli, bagli, [{ id: 9 }, { id: 5 }]), { mesaj: TAKVIM_BAGLI_SATIR, alan: 'satirlar.1.teslimTakvimi.1' });
    assert.deepEqual(silinenBagliTakvimReddi(kayitli, bagli, [{ id: 9 }]), { mesaj: TAKVIM_BAGLI_SATIR, alan: 'satirlar' });
    assert.equal(silinenBagliTakvimReddi(kayitli, new Set([99]), [{ id: 5 }]), null);
    assert.equal(silinenBagliTakvimReddi([], bagli, []), null);
  });
});

describe('4324 D1 teslim birimleri (saf)', () => {
  const kalem = { miktar: '30', termin: '2027-01-20', takvim: [{ id: 7, sira: 2, adet: '20', termin: '2027-01-20' }, { id: 5, sira: 1, adet: '10', termin: '2027-01-10' }] };
  const ozet = (b: ReturnType<typeof teslimBirimleri>) => b.map((x) => [x.takvimSira, x.teslimler.map((t) => `${t.adet}@${t.gun}`).join(' ')]);
  test('takvimsiz kalem tek birim, kalemin miktarı ve termini, bütün çıkışlar', () => {
    const b = teslimBirimleri({ miktar: '5', termin: '2027-01-05', takvim: [] }, [{ takvimId: null, adet: '2', gun: '2027-01-03' }, { takvimId: 9, adet: '3', gun: '2027-01-04' }]);
    assert.deepEqual(b.map((x) => [x.takvimId, x.miktar, x.termin, x.teslimler.length]), [[null, '5', '2027-01-05', 2]]);
  });
  test('bağlı çıkış satırına; bağsız ve bilinmeyen satırlı çıkış günü sırasıyla en erken açık satıra bölünür; artan son satıra (fazla teslim)', () => {
    const b = teslimBirimleri(kalem, [
      { takvimId: 7, adet: '5', gun: '2027-01-02' },
      { takvimId: 99, adet: '12', gun: '2027-01-08' },
      { takvimId: null, adet: '20', gun: '2027-01-06' },
    ]);
    assert.deepEqual(ozet(b), [[1, '10@2027-01-06'], [2, '5@2027-01-02 10@2027-01-06 5@2027-01-08 7@2027-01-08']]);
  });
});

describe('teklif e-postası (4516)', () => {
  test('geçerlilik tarihi yokken o cümle düşer, öbür cümleler kalır', () => {
    const m = 'Sayın {müşteri},\n\nEkte {teklif no} teklifimiz var. Teklifimiz {geçerlilik} tarihine kadar geçerlidir.\n\nSaygılarımızla,';
    assert.equal(gecerliliksizMetin(m), 'Sayın {müşteri},\n\nEkte {teklif no} teklifimiz var.\n\nSaygılarımızla,');
    assert.equal(gecerliliksizMetin('Tek satır {geçerlilik}'), '');
    assert.equal(gecerliliksizMetin('Yer tutucusuz metin.'), 'Yer tutucusuz metin.');
  });
  test('hazır CC: izinli alan adındaki kendi adresi ve şablonun CC\'si tekrarsız', () => {
    assert.deepEqual(teklifEpostasiCc('ben@ornek.local', ['Mudur@ornek.local', 'ben@ORNEK.local'], ['ornek.local']), ['ben@ornek.local', 'Mudur@ornek.local']);
    assert.deepEqual(teklifEpostasiCc('ben@baska.local', [], ['ornek.local']), []);
    assert.deepEqual(teklifEpostasiCc(null, ['a@ornek.local'], ['ornek.local']), ['a@ornek.local']);
  });
});
