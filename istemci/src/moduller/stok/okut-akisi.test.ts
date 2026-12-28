import { describe, expect, it } from 'vitest';
import type { KaliteDurumu, OkutCozCevabi, OkutYeri } from '#paylasilan/sozlesme/stok.ts';
import { EMIR_ETIKETI_ILETISI, OKUT_BASI, birakmaHedefi, kartFazlalari, lotunSatiri, okutulanHedef, okutuldu, okutYolu, panelOkutuldu, sepetEkleGovdesi, sepetliOkutuldu, sepetTasinir, teslimGovdesi, zatenSepetteki, type OkutKaynagi } from './okut-akisi.ts';

const yer = (konumId: number, tur: OkutYeri['tur'], istasyonId: number | null = null): OkutYeri => ({ konumId, kod: `K${konumId}`, ad: null, tur, istasyonId });
const malzeme = (yerler: OkutYeri[]): OkutCozCevabi => ({
  tur: 'malzeme', malzeme: { id: 901, kod: 'HM-1', ad: 'Deneme sac', birim: 'kg' }, parti: null,
  yerler: yerler.map((y) => ({ ...y, partiId: null, partiEtiketi: null, statuId: null, miktar: '4.000' })),
});
const kaynak = (y: OkutYeri, statuId: number | null = null): OkutKaynagi => ({ malzemeId: 901, malzemeAd: 'Deneme sac', birim: 'kg', yer: y, partiId: null, partiEtiketi: null, statuId, miktar: '4.000' });

const KISI: OkutCozCevabi = { tur: 'kisi', kod: 'KSI-9-A-x', kisi: { id: 9, ad: 'Deneme Alıcı' }, istasyon: { id: 3, kod: 'T3', ad: 'Torna 3' } };

describe('QR okut akışı', () => {
  it('tek yerdeki malzeme doğrudan "nereye"ye geçer; birden çok yer seçim ister; yer yoksa söylenir', () => {
    expect(okutuldu(OKUT_BASI, malzeme([yer(1, 'istasyon', 3)])).adim).toBe('nereye');
    expect(okutuldu(OKUT_BASI, malzeme([yer(1, 'istasyon', 3), yer(2, 'kabul')])).adim).toBe('kaynak-sec');
    expect(okutuldu(OKUT_BASI, malzeme([]))).toEqual({ adim: 'ne', ileti: 'Deneme sac: alabileceğin bir yerde serbest stok yok.' });
  });

  it('4703: numarasız kart depodan kartın kalanı kadar alır; istasyondaki ve statülü satır serbest miktarıyla gelir', () => {
    const kartli = (y: OkutYeri, serbest: string, kalan: string, statuId: number | null = null): OkutCozCevabi => {
      const c = malzeme([y]);
      return c.tur !== 'malzeme' ? c : { ...c, yerler: c.yerler.map((x) => ({ ...x, partiId: 40, partiEtiketi: 'LT-000040', statuId, miktar: serbest })), kartKalani: { ihtiyac: '10', kalan } };
    };
    const miktari = (c: OkutCozCevabi) => { const d = okutuldu(OKUT_BASI, c); return d.adim === 'nereye' ? d.kaynak.miktar : d.adim === 'kaynak-sec' ? [d.secenekler[0]!.miktar, d.ileti] : d; };
    expect(miktari(kartli(yer(6, 'raf_gozu'), '40', '10'))).toBe('10');
    expect(miktari(kartli(yer(6, 'raf_gozu'), '3', '10'))).toBe('3');
    expect(miktari(kartli(yer(9, 'istasyon', 3), '40', '10'))).toBe('40');
    expect(miktari(kartli(yer(6, 'raf_gozu'), '40', '10', 5))).toBe('40');
    // Kalan yok: sepete kendiliğinden atılmaz, okutan gözü seçerse ihtiyaç kadar gelir.
    const verilmis = kartli(yer(6, 'raf_gozu'), '40', '0');
    expect(miktari(verilmis)).toEqual(['10', 'Kartın malzemesi verilmiş (ihtiyaç 10). Yine de vermek için gözü seçin.']);
    expect(sepetliOkutuldu(OKUT_BASI, verilmis, false)).toMatchObject({ tur: 'akis', durum: { adim: 'kaynak-sec' } });
    expect(sepetliOkutuldu(OKUT_BASI, kartli(yer(6, 'raf_gozu'), '40', '10'), false)).toMatchObject({ tur: 'sepete-at', kaynak: { miktar: '10' } });
  });

  it('4703: kart fazlası aynı kartın satırlarını birlikte sayar; kalanı bilinmeyen ya da kartsız satır uyarı vermez', () => {
    const s = (kart: number | null, miktar: string, kalan?: string) => ({ miktar, refakat: kart === null ? null : { id: kart, etiket: `UE-${kart}-P1` }, ...(kalan === undefined ? {} : { kartKalani: { ihtiyac: '10', kalan } }) });
    expect([...kartFazlalari([s(1, '10', '10'), s(2, '40.5', '10'), s(3, '40'), s(null, '40')])]).toEqual([[2, 'Kartta kalan 10; 30,5 fazla gidiyor.']]);
    expect(kartFazlalari([s(1, '6', '10'), s(1, '6', '10')]).get(1)).toBe('Kartta kalan 10; 2 fazla gidiyor.');
  });

  // 4817: her kart sepette ayrı satırdır; ekran satırı sunucuyla aynı kuralla bulur.
  describe('4817 lotun sepetteki satırı', () => {
    const satir = (id: number, kart: number | null, miktar: string, ek: { partiId?: number; kaynakKonumId?: number } = {}) =>
      ({ id, malzemeId: 901, partiId: 4, kaynakKonumId: 6, refakat: kart === null ? null : { id: kart, etiket: `UE-${kart}-P1` }, miktar, ...ek });
    const okutma = (kart?: number, miktar = '100') => ({ ...kaynak(yer(6, 'raf_gozu')), partiId: 4, miktar, ...(kart === undefined ? {} : { refakatPartisiId: kart }) });
    const bul = (satirlar: ReturnType<typeof satir>[], kart?: number) => lotunSatiri(satirlar, { malzemeId: 901, partiId: 4, konumId: 6, refakatPartisiId: kart })?.id ?? null;

    it('kart kendi satırını bulur, yoksa kartsız satırı; başka kartın satırını bulmaz', () => {
      expect(bul([satir(1, 11, '20'), satir(2, 12, '30')], 12)).toBe(2);
      expect(bul([satir(1, 11, '20'), satir(2, null, '30')], 12)).toBe(2);
      expect(bul([satir(1, 11, '20')], 12)).toBeNull();
    });

    it('kartsız okutma kartsız satırı, yoksa tek satırı bulur; iki kartın satırı varken hiçbirini seçmez', () => {
      expect(bul([satir(1, 11, '20'), satir(2, null, '30')])).toBe(2);
      expect(bul([satir(1, 11, '20')])).toBe(1);
      expect(bul([satir(1, 11, '20'), satir(2, 12, '30')])).toBeNull();
    });

    it('başka lotun ve başka gözün satırı sayılmaz', () => {
      const baska = [satir(1, 11, '20', { partiId: 5 }), satir(2, 11, '20', { kaynakKonumId: 7 })];
      expect(bul(baska, 11)).toBeNull();
      expect(zatenSepetteki(baska, okutma(undefined, '10'))).toBeNull();
    });

    it('ikinci kart "zaten sepette" sayılmaz; aynı kart sayılır', () => {
      expect(zatenSepetteki([satir(1, 11, '20')], okutma(12))).toBeNull();
      expect(zatenSepetteki([satir(1, 11, '20')], okutma(11))).toBe('20');
    });

    it('lot etiketi: iki kartın satırları lotun tamamını tutuyorsa toplamı, tutmuyorsa null', () => {
      const ikisi = [satir(1, 11, '20.5'), satir(2, 12, '79.5')];
      expect(zatenSepetteki(ikisi, okutma())).toBe('100');
      expect(zatenSepetteki(ikisi, okutma(undefined, '100.001'))).toBeNull();
    });
  });

  it('alınamayan yer ilk okutmada kaynak olmaz; bilinmeyen kod söylenir', () => {
    expect(okutuldu(OKUT_BASI, { tur: 'yer', yer: yer(5, 'kabul'), satirlar: null })).toEqual({ adim: 'ne', ileti: 'K5 yerinden alamazsın; önce malzemeyi okut.' });
    expect(okutuldu(OKUT_BASI, { tur: 'bilinmiyor', kod: 'ZZZ' })).toEqual({ adim: 'ne', ileti: 'Kod tanınmadı: ZZZ' });
    expect(okutuldu(OKUT_BASI, { tur: 'eski-kart', kod: 'UE:12', uretimEmriId: 12 })).toEqual({ adim: 'ne', ileti: EMIR_ETIKETI_ILETISI(12) });
    expect(okutuldu(OKUT_BASI, { tur: 'raf', raf: { id: 1, kod: 'A1' }, gozler: [] })).toEqual({ adim: 'ne', ileti: 'Raf A1: gözü seç ya da gözün etiketini okut.' });
  });

  it('"nereye"de yalnız yer kabul edilir; aynı yer reddedilir', () => {
    const d = okutuldu(OKUT_BASI, malzeme([yer(1, 'istasyon', 3)]));
    expect(okutuldu(d, malzeme([yer(2, 'kabul')]))).toMatchObject({ adim: 'nereye', ileti: 'Nereye bırakılacağını okut: istasyon, raf ya da alan etiketi.' });
    expect(okutuldu(d, { tur: 'yer', yer: yer(9, 'istasyon', 3), satirlar: [] })).toMatchObject({ adim: 'nereye', ileti: 'Malzeme zaten burada; başka bir yer okut.' });
    expect(okutuldu(d, { tur: 'yer', yer: yer(7, 'ara_alan'), satirlar: [] })).toMatchObject({ adim: 'onay', hedef: { konumId: 7 } });
  });

  it('depo işlemi olan serbest stoğu istasyon dışı yerler arasında taşır; statülü, istasyonlu ya da depo işlemsiz teslimdir', () => {
    expect(okutYolu(kaynak(yer(5, 'kabul')), yer(6, 'raf_gozu'), true)).toBe('tasima');
    expect(okutYolu(kaynak(yer(5, 'kabul')), yer(6, 'raf_gozu'), false)).toBe('teslim');
    expect(okutYolu(kaynak(yer(5, 'kabul'), 3), yer(6, 'raf_gozu'), true)).toBe('teslim');
    expect(okutYolu(kaynak(yer(5, 'kabul')), yer(9, 'istasyon', 3), true)).toBe('teslim');
    expect(okutYolu(kaynak(yer(9, 'istasyon', 3)), yer(6, 'raf_gozu'), true)).toBe('teslim');
  });

  it('teslim gövdesi istasyonu istasyon olarak, konumu konum olarak gönderir', () => {
    expect(teslimGovdesi(kaynak(yer(9, 'istasyon', 3)), yer(7, 'ara_alan'), '2', 'k-1')).toEqual({
      malzemeId: 901, miktar: '2', partiId: null, statuId: null, kaynak: { istasyonId: 3 }, hedef: { konumId: 7 }, not: 'QR okut', kaynakKimligi: 'k-1',
    });
  });

  it('teslim et hedefi okutulur: istasyon istasyon olarak, konum konum olarak; yer olmayan kod söylenir', () => {
    expect(okutulanHedef({ tur: 'yer', yer: yer(20, 'istasyon', 1), satirlar: [] })).toEqual({ yer: { istasyonId: 1 }, alici: null });
    expect(okutulanHedef({ tur: 'yer', yer: yer(6, 'raf_gozu'), satirlar: null })).toEqual({ yer: { konumId: 6 }, alici: null });
    expect(okutulanHedef(KISI)).toEqual({ yer: { istasyonId: 3 }, alici: { kod: 'KSI-9-A-x', ad: 'Deneme Alıcı' } });
    expect(okutulanHedef(malzeme([]))).toBe('Nereye bırakılacağını okut: istasyon, raf ya da alan etiketi.');
    expect(okutulanHedef({ tur: 'bilinmiyor', kod: 'ZZZ' })).toBe('Kod tanınmadı: ZZZ');
  });

  it('kişi kodu kaynak olmaz; nereye adımında kişinin istasyonu hedeftir, malzeme zaten oradaysa reddedilir (372 a)', () => {
    expect(okutuldu(OKUT_BASI, KISI)).toEqual({ adim: 'ne', ileti: 'Kişinin kodu kaynak olmaz; önce malzemeyi okut, kişiyi nereye adımında okut.' });
    const d = okutuldu(OKUT_BASI, malzeme([yer(1, 'istasyon', 1)]));
    expect(okutuldu(d, KISI)).toMatchObject({ adim: 'onay', hedef: { alici: { kod: 'KSI-9-A-x', ad: 'Deneme Alıcı' }, istasyon: { id: 3 } } });
    const ayni = okutuldu(OKUT_BASI, malzeme([yer(1, 'istasyon', 3)]));
    expect(okutuldu(ayni, KISI)).toMatchObject({ adim: 'nereye', ileti: 'Malzeme zaten Torna 3 istasyonunda; başka bir yer okut.' });
  });

  it('kişiye teslim her zaman teslim kaydıdır ve alıcı kodunu taşır', () => {
    const h = { alici: { kod: 'KSI-9-A-x', ad: 'Deneme Alıcı' }, istasyon: { id: 3, kod: 'T3', ad: 'Torna 3' } };
    expect(okutYolu(kaynak(yer(5, 'kabul')), h, true)).toBe('teslim');
    expect(teslimGovdesi(kaynak(yer(5, 'kabul')), h, '1', 'k-2')).toEqual({
      malzemeId: 901, miktar: '1', partiId: null, statuId: null, kaynak: { konumId: 5 }, hedef: { istasyonId: 3 }, aliciKodu: 'KSI-9-A-x', not: 'QR okut', kaynakKimligi: 'k-2',
    });
  });

  it('pencere okuyucusu: ilk okutmada kişi Teslim et\'e yönlendirir; sonraki adımda ve öteki kodlarda akış sürer', () => {
    expect(panelOkutuldu(OKUT_BASI, KISI)).toEqual({ tur: 'teslim-et', hedef: { yer: { istasyonId: 3 }, alici: { kod: 'KSI-9-A-x', ad: 'Deneme Alıcı' } } });
    expect(panelOkutuldu(OKUT_BASI, malzeme([yer(1, 'istasyon', 1)]))).toMatchObject({ tur: 'akis', durum: { adim: 'nereye' } });
    const d = okutuldu(OKUT_BASI, malzeme([yer(1, 'istasyon', 1)]));
    expect(panelOkutuldu(d, KISI)).toMatchObject({ tur: 'akis', durum: { adim: 'onay' } });
    expect(panelOkutuldu(OKUT_BASI, { tur: 'bilinmiyor', kod: 'ZZZ' })).toEqual({ tur: 'akis', durum: { adim: 'ne', ileti: 'Kod tanınmadı: ZZZ' } });
  });
  it('kart #123: refakat kartı okutulunca kaynak kartı taşır, yol her zaman teslimdir, gövdeye kart girer; yalnız gelen varsa teslim al söylenir', () => {
    const refakat = {
      id: 12, qr: 'RP:12', etiket: 'UE-000001-P1', uretimEmriId: 1, emirNo: 'UE-000001', sira: 1, malzemeId: 901, malzemeKod: 'HM-1', malzemeAd: 'Deneme sac', birim: 'kg',
      partiId: 40, lotNo: 'LT-000040', tedarikciPartiNo: null, dokumNo: 'D-1', sertifikaNo: null, verilen: '0', adet: null, durum: 'acik' as const, surum: 1, kayitZamani: '2026-10-22T10:00:00+03:00', lotaBaglanmaZamani: null,
      ust: null, birlestigi: null, birlesmeZamani: null,
    };
    const kartli = { ...(malzeme([yer(5, 'kabul')]) as Extract<OkutCozCevabi, { tur: 'malzeme' }>), refakat, gelenler: [] };
    const d = okutuldu(OKUT_BASI, kartli);
    expect(d).toMatchObject({ adim: 'nereye', kaynak: { refakatPartisiId: 12 } });
    const k = (d as Extract<typeof d, { adim: 'nereye' }>).kaynak;
    expect(okutYolu(k, yer(6, 'raf_gozu'), true)).toBe('teslim');
    expect(teslimGovdesi(k, yer(9, 'istasyon', 3), '2', 'k-1')).toMatchObject({ refakatPartisiId: 12, hedef: { istasyonId: 3 } });
    expect(teslimGovdesi(kaynak(yer(5, 'kabul')), yer(9, 'istasyon', 3), '2', 'k-1')).not.toHaveProperty('refakatPartisiId');
    const gelen = { ...kartli, yerler: [], gelenler: [{} as never] };
    expect(okutuldu(OKUT_BASI, gelen)).toEqual({ adim: 'ne', ileti: 'UE-000001-P1: sana gelen teslim var; aşağıdan teslim al.' });
    // 614 1a: ana eylem teslim al ya da işi aç ise akış başlamaz, iş sonuç kartından yapılır; teslim et ise nereye beklenir.
    expect(panelOkutuldu(OKUT_BASI, { ...kartli, anaEylem: 'isi-ac' })).toEqual({ tur: 'akis', durum: OKUT_BASI });
    expect(panelOkutuldu(OKUT_BASI, { ...kartli, anaEylem: 'teslim-al' })).toEqual({ tur: 'akis', durum: OKUT_BASI });
    expect(panelOkutuldu(OKUT_BASI, { ...kartli, anaEylem: 'teslim-et' })).toMatchObject({ tur: 'akis', durum: { adim: 'nereye' } });
    expect(okutuldu(d, { tur: 'raf', raf: { id: 1, kod: 'A1' }, gozler: [] })).toMatchObject({ adim: 'nereye', ileti: 'Raf A1: gözü seç ya da gözün etiketini okut.' });
  });

  // Aynı lotun satırları: [kalite, miktar]; hepsi ayrı yerde değil, aynı gözdedir.
  const kaliteli = (satirlar: [KaliteDurumu, string][], statuId: number | null = null): Extract<OkutCozCevabi, { tur: 'malzeme' }> => ({
    ...(malzeme([]) as Extract<OkutCozCevabi, { tur: 'malzeme' }>), yerler: satirlar.map(([kaliteDurumu, miktar]) => ({ ...yer(6, 'raf_gozu'), partiId: 8, partiEtiketi: 'TP-8', statuId, kaliteDurumu, miktar })),
  });
  it('4845: karar bekleyen ve red satır kaynak olmaz; aynı lotun tek serbest satırı bugünkü gibi tek okutmayla alınır', () => {
    for (const oteki of ['karar_bekliyor', 'red'] as const) {
      const c = kaliteli([[oteki, '3'], ['serbest', '5']]);
      expect(sepetliOkutuldu(OKUT_BASI, c, false)).toMatchObject({ tur: 'sepete-at', kaynak: { kaliteDurumu: 'serbest', miktar: '5' } });
      expect(okutuldu(OKUT_BASI, c)).toMatchObject({ adim: 'nereye', kaynak: { kaliteDurumu: 'serbest' } });
    }
    const bekler = { adim: 'ne', ileti: 'Deneme sac: parça kalite kararı bekliyor; karar verilince alınır.' };
    expect(okutuldu(OKUT_BASI, kaliteli([['karar_bekliyor', '3']]))).toEqual(bekler);
    expect(okutuldu(OKUT_BASI, kaliteli([['red', '1'], ['karar_bekliyor', '3']], 5))).toEqual(bekler);
    expect(sepetliOkutuldu(OKUT_BASI, kaliteli([['karar_bekliyor', '3']]), false)).toEqual({ tur: 'akis', durum: bekler });
    expect(okutuldu(OKUT_BASI, kaliteli([['red', '3']]))).toEqual({ adim: 'ne', ileti: 'Deneme sac: parça kalitece reddedildi; alınamaz.' });
    const goz = { tur: 'yer' as const, yer: yer(6, 'raf_gozu'), satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, kaliteDurumu: 'red' as const, miktar: '3' }] };
    expect(okutuldu(OKUT_BASI, goz)).toEqual({ adim: 'ne', ileti: 'K6: parça kalitece reddedildi; alınamaz.' });
  });
  it('4845: şartlı satır sepete ve taşımaya girmez, kendi kalitesiyle teslim edilir; serbestle yan yanaysa hangisi olduğu seçilir', () => {
    const c = kaliteli([['karar_bekliyor', '3'], ['sartli', '2']]);
    const d = sepetliOkutuldu(OKUT_BASI, c, false);
    expect(d).toMatchObject({ tur: 'akis', durum: { adim: 'nereye', kaynak: { kaliteDurumu: 'sartli', miktar: '2' } } });
    const k = (okutuldu(OKUT_BASI, c) as { kaynak: OkutKaynagi }).kaynak;
    expect(okutYolu(k, yer(7, 'raf_gozu'), true)).toBe('teslim');
    expect(okutYolu({ ...k, kaliteDurumu: 'serbest' }, yer(7, 'raf_gozu'), true)).toBe('tasima');
    const kisi = { alici: { kod: 'KSI-9-A-x', ad: 'Deneme Alıcı' }, istasyon: { id: 3, kod: 'T3', ad: 'Torna 3' } };
    for (const [hedef, birak] of [[yer(9, 'istasyon', 3), false], [yer(7, 'raf_gozu'), true], [kisi, false]] as const) {
      expect(teslimGovdesi(k, hedef, '2', 'k-1', birak)).toMatchObject({ partiId: 8, kaliteDurumu: 'sartli' });
      expect(teslimGovdesi({ ...k, kaliteDurumu: 'serbest' }, hedef, '2', 'k-1', birak)).not.toHaveProperty('kaliteDurumu');
    }
    const goz = { tur: 'yer' as const, yer: yer(6, 'raf_gozu'), satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, kaliteDurumu: 'sartli' as const, miktar: '2' }] };
    expect(okutuldu(OKUT_BASI, goz)).toMatchObject({ adim: 'nereye', kaynak: { kaliteDurumu: 'sartli' } });
    expect(sepetliOkutuldu(OKUT_BASI, kaliteli([['serbest', '5'], ['sartli', '2']]), false)).toMatchObject({
      tur: 'akis', durum: { adim: 'kaynak-sec', secenekler: [{ kaliteDurumu: 'serbest' }, { kaliteDurumu: 'sartli' }] },
    });
  });
  it('5430: yerin etiketi okutulunca seçilen satır parçanın payını taşır', () => {
    const goz = { tur: 'yer' as const, yer: yer(6, 'raf_gozu'), satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme çubuk', partiId: 8, partiEtiketi: 'TP-8', statuId: 5, kaliteDurumu: 'serbest' as const, miktar: '1.750', birAdet: 0.0175 }] };
    expect(okutuldu(OKUT_BASI, goz)).toMatchObject({ adim: 'nereye', kaynak: { miktar: '1.750', birAdet: 0.0175 } });
  });
  it('4845: refakat kartında kart emri ve kalanı durur, karar bekleyen satır yerine geçmez', () => {
    const c = { ...kaliteli([['karar_bekliyor', '40'], ['serbest', '40']]), refakat: { id: 12, etiket: 'UE-000001-P1' } as never, gelenler: [], kartKalani: { ihtiyac: '10', kalan: '10' } };
    expect(okutuldu(OKUT_BASI, c)).toMatchObject({ adim: 'nereye', kaynak: { kaliteDurumu: 'serbest', miktar: '10', refakatPartisiId: 12 } });
    const sartli = okutuldu(OKUT_BASI, { ...c, yerler: c.yerler.map((y) => ({ ...y, kaliteDurumu: 'sartli' as const })).slice(0, 1) });
    expect(teslimGovdesi((sartli as { kaynak: OkutKaynagi }).kaynak, yer(9, 'istasyon', 3), '2', 'k-1')).toMatchObject({ refakatPartisiId: 12, kaliteDurumu: 'sartli' });
  });

  it('1338 a: statüsüz malzeme sepete atılır, statülü eski akışla gider; sepet doluyken yer ve kişi bırakma hedefidir', () => {
    expect(sepetliOkutuldu(OKUT_BASI, malzeme([yer(1, 'kabul')]), false)).toMatchObject({ tur: 'sepete-at', kaynak: { yer: { konumId: 1 } } });
    expect(sepetliOkutuldu(OKUT_BASI, malzeme([yer(1, 'kabul')]), true)).toMatchObject({ tur: 'sepete-at' }); // art arda okutma sepete ekler
    const statulu: OkutCozCevabi = { ...malzeme([yer(1, 'istasyon', 3)]), yerler: [{ ...yer(1, 'istasyon', 3), partiId: null, partiEtiketi: null, statuId: 4, miktar: '2.000' }] } as OkutCozCevabi;
    expect(sepetliOkutuldu(OKUT_BASI, statulu, false)).toMatchObject({ tur: 'akis', durum: { adim: 'nereye' } });
    expect(sepetliOkutuldu(OKUT_BASI, malzeme([yer(1, 'kabul'), yer(2, 'raf_gozu')]), false)).toMatchObject({ tur: 'akis', durum: { adim: 'kaynak-sec' } });
    expect(sepetliOkutuldu(OKUT_BASI, { tur: 'yer', yer: yer(7, 'raf_gozu'), satirlar: [] }, true)).toEqual({ tur: 'birak', hedef: yer(7, 'raf_gozu') });
    expect(sepetliOkutuldu(OKUT_BASI, KISI, true)).toEqual({ tur: 'birak', hedef: { alici: { kod: KISI.tur === 'kisi' ? KISI.kod : '', ad: 'Deneme Alıcı' }, istasyon: { id: 3, kod: 'T3', ad: 'Torna 3' } } });
    expect(sepetliOkutuldu(OKUT_BASI, KISI, false)).toMatchObject({ tur: 'teslim-et' }); // sepet boşken kişi kodu Teslim et'i açar
    expect(sepetliOkutuldu(OKUT_BASI, { tur: 'yer', yer: yer(7, 'raf_gozu'), satirlar: [] }, false)).toMatchObject({ tur: 'akis', durum: { adim: 'ne' } });
  });

  it('1338 a: sepet gövdesi kaynağın tamamını ve kartını taşır; depocu kartsız satırı istasyon dışına taşır, gerisi teslimdir', () => {
    expect(sepetEkleGovdesi({ ...kaynak(yer(5, 'kabul')), partiId: 12, refakatPartisiId: 4 })).toEqual({ malzemeId: 901, miktar: '4.000', kaynakKonumId: 5, partiId: 12, refakatPartisiId: 4 });
    expect(sepetEkleGovdesi(kaynak(yer(5, 'kabul')))).not.toHaveProperty('refakatPartisiId');
    const kisi = { alici: { kod: 'K', ad: null }, istasyon: { id: 3, kod: 'T3', ad: 'Torna 3' } };
    expect(birakmaHedefi(kisi)).toEqual({ istasyonId: 3 });
    expect(birakmaHedefi(yer(6, 'raf_gozu'))).toEqual({ konumId: 6 });
    expect([sepetTasinir(true, false, yer(6, 'raf_gozu')), sepetTasinir(false, false, yer(6, 'raf_gozu')), sepetTasinir(true, true, yer(6, 'raf_gozu')),
      sepetTasinir(true, false, yer(9, 'istasyon', 3)), sepetTasinir(true, false, kisi)]).toEqual([true, false, false, false, false]);
  });
});
