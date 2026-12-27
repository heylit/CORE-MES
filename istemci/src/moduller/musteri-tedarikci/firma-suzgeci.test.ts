import { describe, expect, it } from 'vitest';
import type { FirmaKaydi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import {
  FIRMA_SUZGECLERI, adreseSuzgec, adreseUyar, adrestenSuzgec, eksikBilgi, firmaSuzucu, iliskiDegistir, iliskiMetni, iliskidenTur, suzgecIliskisi, suzgecSayilari, suzgeceUyar, type Iliski,
} from './firma-suzgeci.ts';

const f = (o: Partial<FirmaKaydi> & { id: number }): FirmaKaydi => ({
  kod: `ORN-${String(o.id)}`, ad: `Ornek ${String(o.id)}`, tur: 'musteri', fason: false, vergiNo: null, il: null, aktif: true, logoCariKodu: null, logoKayitNo: null,
  telefon: null, ePosta: null, musteriSinifi: null, eskiKodlar: [], kategoriler: [], sektorler: [], ...o,
});
const bulur = (kayit: Partial<FirmaKaydi>, ara: string): boolean => firmaSuzucu(ara)(f({ id: 1, ...kayit }));

describe('Firma süzgeci (5360)', () => {
  it('T1 iki yönlü firma iki süzgeçte de; Fason yalnız işaretli; pasif yalnız Pasif\'te; Tümü yalnız aktif', () => {
    const l = [
      f({ id: 1 }), f({ id: 2, tur: 'ikisi' }), f({ id: 3, tur: 'tedarikci', fason: true }), f({ id: 4, tur: 'tedarikci' }),
      f({ id: 5, aktif: false }), f({ id: 6, tur: 'tedarikci', fason: true, aktif: false }),
    ];
    expect(suzgecSayilari(l)).toEqual({ hepsi: 4, musteri: 2, tedarikci: 3, fason: 1, pasif: 2 });
    const idler = Object.fromEntries(FIRMA_SUZGECLERI.map((s) => [s, l.filter((x) => suzgeceUyar(x, s)).map((x) => x.id)]));
    expect(idler).toEqual({ hepsi: [1, 2, 3, 4], musteri: [1, 2], tedarikci: [2, 3, 4], fason: [3], pasif: [5, 6] });
  });

  it('T19 ilişki kutularının sekiz birleşimi: tür ve fason çevirisi; hiçbiri seçilmezse tür yok', () => {
    const tur = (musteri: boolean, tedarikci: boolean, fason: boolean) => iliskidenTur({ musteri, tedarikci, fason });
    expect([tur(false, false, false), tur(true, false, false), tur(false, true, false), tur(true, true, false), tur(false, true, true), tur(true, true, true)])
      .toEqual([null, 'musteri', 'tedarikci', 'ikisi', 'tedarikci', 'ikisi']);
    // Fason tedarikçisiz kalamaz: kalan iki birleşime (yalnız fason, müşteri + fason) ekrandan varılamaz.
    const bos: Iliski = { musteri: false, tedarikci: false, fason: false };
    for (const musteri of [false, true]) {
      const fasonlu = iliskiDegistir({ ...bos, musteri }, 'fason', true);
      expect(fasonlu).toEqual({ musteri, tedarikci: true, fason: true });
      expect(iliskiDegistir(fasonlu, 'tedarikci', false)).toEqual({ musteri, tedarikci: false, fason: false });
      expect(iliskiDegistir(fasonlu, 'fason', false)).toEqual({ musteri, tedarikci: true, fason: false });
      expect(iliskiDegistir(fasonlu, 'musteri', !musteri)).toEqual({ musteri: !musteri, tedarikci: true, fason: true });
    }
  });

  it('yeni firmanın ilişkisi açık süzgeçten gelir; Tümü ve Pasif\'te hiçbiri seçili gelmez', () => {
    expect(FIRMA_SUZGECLERI.map((s) => iliskidenTur(suzgecIliskisi(s)))).toEqual([null, 'musteri', 'tedarikci', 'tedarikci', null]);
    expect(FIRMA_SUZGECLERI.filter((s) => suzgecIliskisi(s).fason)).toEqual(['fason']);
    expect(iliskiMetni({ tur: 'ikisi', fason: true })).toBe('Müşteri, Tedarikçi, Fason');
  });

  it('T4, T5 arama: eski kodların hepsi, Türkçe harf ve aksan farkı, birden çok alan; % ve _ joker değildir', () => {
    expect(bulur({ eskiKodlar: ['ESKI-2', 'ESKI-1'] }, 'eski-1')).toBe(true);
    for (const ara of ['IŞIK', 'ışık', 'isik', 'Işık']) expect(bulur({ ad: 'Örnek Işık Kaplama' }, ara), ara).toBe(true);
    for (const ara of ['İMALAT', 'imalat', 'IMALAT']) expect(bulur({ ad: 'Örnek İmalat' }, ara), ara).toBe(true);
    expect(bulur({ il: 'İzmir', kategoriler: [{ tur: 'hizmet', kod: 'kap', ad: 'Kaplama' }] }, 'kaplama izmir')).toBe(true);
    expect(bulur({ sektorler: [{ kod: 'sv', ad: 'Savunma' }] }, 'savunma')).toBe(true);
    expect(bulur({ il: 'İzmir' }, 'kaplama izmir')).toBe(false);
    expect(bulur({}, '%')).toBe(false);
    expect(bulur({}, '_')).toBe(false);
    expect(bulur({}, '  ')).toBe(true);
  });

  // 999 kullanılmayan alan kodudur.
  it('T6 telefon: boşluk, parantez, +90 ve baştaki sıfır farkı sayılmaz', () => {
    const yazimlar = ['0999 111 22 33', '09991112233', '+90 999 111 22 33', '(999) 111 22 33', '0090 999 111 22 33', '1112233', '111 22'];
    for (const telefon of ['0999 111 22 33', '+90 (999) 111 22 33', '999 111 22 33']) {
      for (const ara of yazimlar) expect(bulur({ telefon }, ara), `${telefon} <- ${ara}`).toBe(true);
      expect(bulur({ telefon }, '0999 111 22 34')).toBe(false);
    }
    // İki hane her numarada geçer; telefonda aranmaz.
    expect(bulur({ kod: 'ORN', ad: 'Ornek', telefon: '0999 111 22 33' }, '11')).toBe(false);
    expect(bulur({ il: 'İzmir', telefon: '0999 111 22 33' }, 'izmir 0999')).toBe(true);
    expect(bulur({ telefon: null }, '0999 111 22 33')).toBe(false);
  });

  it('boşlukla yazılan numara bütün aranır: parçaları vergi no ve kodda geçen firma gelmez', () => {
    const yabanci = { kod: 'ORN-0012', vergiNo: '4440999001', telefon: '0999 555 00 12' };
    expect(bulur(yabanci, '0999 444 00 12')).toBe(false);
    expect(bulur({ ...yabanci, telefon: '0999 444 00 12' }, '0999 444 00 12')).toBe(true);
    expect(bulur({ vergiNo: '4440999001' }, '444 099 9001')).toBe(true);
    expect(bulur({ eskiKodlar: ['120 01 007'] }, '120 01 007')).toBe(true);
    expect(bulur({ ad: 'Ornek 34 120 Atolye' }, '34 120')).toBe(true);
  });

  it('T10 adres: aktif üç değerli, tür ile aktif=false Pasif ve ilişki süzgeci verir; süzgeç değişince öteki parametreler kalır', () => {
    const oku = (m: string) => { const s = adrestenSuzgec(new URLSearchParams(m)); return [s.suzgec, s.iliski]; };
    expect(oku('')).toEqual(['hepsi', null]);
    expect(oku('aktif=')).toEqual(['hepsi', null]);
    expect(oku('aktif=true&tur=tedarikci')).toEqual(['tedarikci', null]);
    expect(oku('aktif=false')).toEqual(['pasif', null]);
    expect(oku('tur=musteri&aktif=false')).toEqual(['pasif', 'Müşteri']);
    expect(oku('fason=true')).toEqual(['fason', null]);
    expect(oku('tur=bilinmeyen')).toEqual(['hepsi', null]);
    expect(adreseSuzgec(new URLSearchParams('tur=fason&ara=orn&sayfa=3&kategori=hizmet%7Cisil'), 'pasif').toString()).toBe('ara=orn&kategori=hizmet%7Cisil&aktif=false');
    expect(adreseSuzgec(new URLSearchParams('aktif=false'), 'hepsi').toString()).toBe('');
  });

  it('T9 kategori anahtarla eşlenir (aynı ad iki türde), sektörle birlikte "ve"dir', () => {
    const hizmet = f({ id: 1, kategoriler: [{ tur: 'hizmet', kod: 'x', ad: 'Ornek ad' }], sektorler: [{ kod: 'sv', ad: 'Savunma' }] });
    const hammadde = f({ id: 2, kategoriler: [{ tur: 'hammadde', kod: 'x', ad: 'Ornek ad' }] });
    const uyan = (kategori: string, sektor = '') => [hizmet, hammadde].filter((x) => adreseUyar(x, { kategori, sektor })).map((x) => x.id);
    expect(uyan('hizmet|x')).toEqual([1]);
    expect(uyan('hammadde|x')).toEqual([2]);
    expect(uyan('hammadde|x', 'sv')).toEqual([]);
    expect(uyan('', 'sv')).toEqual([1]);
    expect(uyan('')).toEqual([1, 2]);
  });

  it('T25 eksik bilgi: doluysa boş; tedarikçide faaliyet türü de sayılır, okunmadıysa söylenmez', () => {
    const dolu = { vergiNo: '1', telefon: '1', ePosta: 'a@ornek.test', adres: 'Ornek' };
    const adlar = (l: { ad: string }[]) => l.map((e) => e.ad);
    expect(eksikBilgi({ tur: 'musteri', ...dolu }, 0)).toEqual([]);
    expect(adlar(eksikBilgi({ tur: 'tedarikci', ...dolu }, 0))).toEqual(['faaliyet türü']);
    expect(eksikBilgi({ tur: 'tedarikci', ...dolu }, null)).toEqual([]);
    expect(adlar(eksikBilgi({ tur: 'ikisi', vergiNo: null, telefon: ' ', ePosta: null, adres: null }, 1))).toEqual(['vergi no', 'telefon', 'e-posta', 'adres']);
  });
});
