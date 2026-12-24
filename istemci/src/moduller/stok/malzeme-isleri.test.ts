import { describe, expect, it } from 'vitest';
import type { GelecekSepetCevabi, IsMalzemeleriCevabi, MalzemeIstegi } from '#paylasilan/sozlesme/stok.ts';
import { kontrolFarki, type KontrolIsi, type KontrolSatiri } from './kontrol-kurallar.ts';
import {
  BURADA, durumSayilari, EKSIK, GELDI, gelenBolumleri, girdiHali, iseGore, isleriSuz, ISSIZ, ISTENDI, istekVerilir, satirdaYazilan, topluEylem, yereGore, YOLDA, type KartEylemi, type MalzemeKarti,
} from './malzeme-isleri.ts';
import { ornekTeslim } from './test-ortak.tsx';

let sira = 0;
const isi = (anahtar: string): KontrolIsi => ({ anahtar, ad: anahtar, is: null, miktar: '1 adet', nereden: 'A', nereye: 'B', yaz: () => Promise.resolve() });
const kart = (isId: number | null, eylem: KartEylemi | null, ek: Partial<MalzemeKarti> = {}): MalzemeKarti => {
  const anahtar = `k${String((sira += 1))}`;
  return {
    anahtar, isId, isAd: isId === null ? null : `Parça ${String(isId)}`, isNo: isId === null ? null : `UE-${String(isId)}`, yer: 'Depo', ad: `Malzeme ${anahtar}`, miktar: '1 adet',
    durum: eylem === 'al' ? GELDI : eylem === 'iste' ? EKSIK : BURADA, ton: 'bilgi', eylem, isi: eylem === null ? null : isi(anahtar), ciz: null, ...ek,
  };
};

describe('4843 iş iş gruplama', () => {
  it('başlık parça adı, alt satır emir no; adı bilinmeyen iş emir no ile, işi olmayan ayrı grupta ve sonda', () => {
    const g = iseGore([kart(null, 'al'), kart(1, 'al'), kart(2, 'al', { isAd: null }), kart(3, 'al', { isAd: null, isNo: null })]);
    expect(g.map((x) => [x.baslik, x.alt])).toEqual([['Parça 1', 'UE-1'], ['UE-2', null], ['İş #3', null], [ISSIZ, null]]);
  });
  it('aynı parçanın iki emri iki satırdır; aynı emrin satırları ayrı uçtan gelse de tek satır, adı bilen satırdan', () => {
    const g = iseGore([kart(1, 'al', { isAd: 'Mil' }), kart(2, 'al', { isAd: 'Mil' }), kart(1, 'iste', { isAd: null, isNo: null })]);
    expect(g.map((x) => [x.baslik, x.alt, x.kartlar.length])).toEqual([['Mil', 'UE-1', 2], ['Mil', 'UE-2', 1]]);
  });
  it('çalışan iş üsttedir; iki çalışan işin ikisi de', () => {
    expect(iseGore([kart(1, 'al'), kart(2, 'al'), kart(3, 'al')], new Set([3, 2])).map((g) => [g.anahtar, g.simdi])).toEqual([['is-2', true], ['is-3', true], ['is-1', false]]);
  });
  it('bölümler: çalışan, gelen, eksik, tamam; hem gelen hem eksik iş yalnız gelende. Hiçbir satır düşmez', () => {
    const kartlar = [kart(1, null), kart(2, 'al'), kart(2, 'iste'), kart(3, 'iste'), kart(4, null, { durum: ISTENDI }), kart(5, null)];
    const b = gelenBolumleri(iseGore(kartlar, new Set([1])));
    expect(b.map((x) => [x.anahtar, x.gruplar.map((g) => g.anahtar), x.kapali ?? false])).toEqual([
      ['simdi', ['is-1'], false], ['gelen', ['is-2'], false], ['eksik', ['is-3', 'is-4'], true], ['tamam', ['is-5'], true],
    ]);
    for (const n of [5, 30, 100]) {
      const l = Array.from({ length: n }, (_, i) => [kart(i, i % 3 === 0 ? 'al' : null), kart(i, i % 3 === 1 ? 'iste' : null)]).flat();
      expect(gelenBolumleri(iseGore(l, new Set([0]))).flatMap((x) => x.gruplar).flatMap((g) => g.kartlar), String(n)).toHaveLength(2 * n);
    }
  });
  it('tek iş varken bölümü kapalı gelmez', () => {
    expect(gelenBolumleri(iseGore([kart(1, 'iste')]))).toMatchObject([{ anahtar: 'eksik', kapali: false }]);
  });
  it('depocuda yere göre: iş sayısı ve malzeme sayısı; çok malzemeli yer önce, eşitlikte Türkçe ada göre', () => {
    const g = yereGore([kart(1, 'al', { yer: 'Şerit' }), kart(1, 'al', { yer: 'Çelik' }), kart(null, 'al', { yer: 'Depo' }), kart(2, 'al', { yer: 'Depo' })], 'red');
    expect(g.map((x) => [x.anahtar, x.alt])).toEqual([['red-Depo', '1 iş · 2 malzeme'], ['red-Çelik', '1 iş · 1 malzeme'], ['red-Şerit', '1 iş · 1 malzeme']]);
  });
});

describe('4843 toplu düğme ve satır', () => {
  it('1 ve 3 malzemede çıkar, 4 malzemede çıkmaz; satırda yazılan ile düğmenin yazdığı aynıdır', () => {
    for (const [n, cikar] of [[1, true], [3, true], [4, false]] as const) {
      const [g] = iseGore([...Array.from({ length: n }, () => kart(1, 'al')), kart(1, null)]);
      expect(topluEylem(g!)?.isler.map((x) => x.anahtar) ?? null, String(n)).toEqual(cikar ? satirdaYazilan(g!).map((k) => k.anahtar) : null);
      if (!cikar) expect(satirdaYazilan(g!)).toEqual([]);
    }
  });
  it('farklı işlem ya da kendi kartı gereken satır varsa çıkmaz (yasak)', () => {
    expect(topluEylem(iseGore([kart(1, 'al'), kart(1, 'iste')])[0]!)).toBeNull();
    expect(topluEylem(iseGore([kart(1, 'gonder'), kart(1, 'gonder', { isi: null })])[0]!)).toBeNull();
    expect(topluEylem(iseGore([kart(1, null)])[0]!)).toBeNull();
  });
  it('yapılacak yoksa tek malzeme satırda yazar; durum sayıları tamam olanı yalnız tek başınaysa yazar', () => {
    expect(satirdaYazilan(iseGore([kart(1, null)])[0]!)).toHaveLength(1);
    expect(satirdaYazilan(iseGore([kart(1, null), kart(1, null)])[0]!)).toEqual([]);
    expect(durumSayilari(iseGore([kart(1, null), kart(1, null)])[0]!).map((d) => [d.durum, d.sayi])).toEqual([[BURADA, 2]]);
    expect(durumSayilari(iseGore([kart(1, null), kart(1, 'iste'), kart(1, 'iste')])[0]!).map((d) => [d.durum, d.sayi])).toEqual([[EKSIK, 2]]);
  });
});

describe('4843 arama', () => {
  const g = iseGore([kart(1, 'al', { isAd: 'IŞIK Mili', ad: 'İnce çubuk', yer: 'Torna 1' }), kart(1, 'al', { isAd: 'IŞIK Mili', ad: 'Sac' }), kart(2, 'al', { isAd: 'Kapak' })]);
  it('iş, emir no, malzeme ve yerle; Türkçe I ve İ aynı harfe iner', () => {
    for (const a of ['ışık', 'ue-1', 'İNCE', 'ince', 'torna', ' Sac ']) expect(isleriSuz(g, a).map((x) => x.anahtar), a).toEqual(['is-1']);
    expect(isleriSuz(g, '')).toHaveLength(2);
    expect(isleriSuz(g, 'yok')).toEqual([]);
  });
  it('bir malzemesi uyan iş bütün malzemesiyle kalır: toplu düğme gizli satır yazmaz', () => {
    expect(isleriSuz(g, 'sac')[0]!.kartlar).toHaveLength(2);
  });
});

describe('4843 işin girdisinin hâli', () => {
  type M = IsMalzemeleriCevabi['isler'][number]['malzemeler'][number];
  const m = (ek: Partial<M> = {}): M => ({ malzemeId: 7, kod: null, ad: null, birim: 'adet', birAdet: '1.000', gereken: '10.000', istasyonda: '2.000', eksik: true, yerler: [], istek: null, tasinan: false, ...ek });
  const yolda = (miktar: string, uretimEmriId = 1, malzemeId = 7) => ornekTeslim({ malzemeId, uretimEmriId, miktar });
  const bekleyen = (miktar: string) => ({ ...yolda(miktar) }) as unknown as GelecekSepetCevabi['satirlar'][number];
  it('yoldaki eksiği karşılıyorsa istenmez; bir kısmını karşılıyorsa eksik kalır ve yoldaki söylenir', () => {
    expect(girdiHali(m(), 1, [yolda('8.000')], [])).toEqual({ hal: 'gelende', yolda: 8 });
    expect(girdiHali(m(), 1, [yolda('4.000')], [bekleyen('4.000')])).toEqual({ hal: 'gelende', yolda: 8 });
    expect(girdiHali(m(), 1, [yolda('4.000')], [])).toEqual({ hal: 'eksik', yolda: 4 });
    // Satırın kendi `yolda`sı aynı teslimdir; eksiğe ikinci kez sayılmaz (4868).
    expect(girdiHali(m({ yolda: '4.000' }), 1, [yolda('4.000')], []).hal).toBe('eksik');
  });
  it('eksiği karşılayan teslim gelenlerde görünmüyorsa Yolda yazar, istenmez; açık istek önce gelir, bir kısmı yoldaysa eksik kalır (4868)', () => {
    expect(girdiHali(m({ yolda: '8.000' }), 1, [], [])).toEqual({ hal: 'yolda', yolda: 0 });
    expect(girdiHali(m({ yolda: '8.000', istek: { id: 1, no: 'MI-1', durum: 'acik' } }), 1, [], []).hal).toBe('istendi');
    expect(girdiHali(m({ yolda: '7.999' }), 1, [], []).hal).toBe('eksik');
    expect(gelenBolumleri(iseGore([kart(1, null, { durum: YOLDA })]))).toMatchObject([{ anahtar: 'eksik' }]);
  });
  it('başka işin ya da başka malzemenin teslimi sayılmaz', () => {
    expect(girdiHali(m(), 1, [yolda('8.000', 2), yolda('8.000', 1, 9)], [])).toEqual({ hal: 'eksik', yolda: 0 });
  });
  it('istasyondaki ve emre verilen yetiyorsa tamam; açık istek varsa istendi, kapanan istek eksik', () => {
    const istek = (durum: MalzemeIstegi['durum']) => ({ istek: { id: 1, no: 'MI-1', durum } });
    expect(girdiHali(m({ emreVerilen: '8.000' }), 1, [], []).hal).toBe('tamam');
    expect(girdiHali(m(istek('acik')), 1, [], []).hal).toBe('istendi');
    expect(girdiHali(m(istek('iptal')), 1, [], []).hal).toBe('eksik');
  });
  it('depo isteği: tamamı yolda ya da toplama listesindeyse Gönder yok', () => {
    const i = (ek: Partial<MalzemeIstegi>) => ({ durum: 'acik', toplamaId: null, ...ek }) as MalzemeIstegi;
    const yoldaTeslim = { id: 1, no: 'TS-1' } as unknown as NonNullable<MalzemeIstegi['yoldaTeslim']>;
    expect([i({}), i({ durum: 'teslim' }), i({ toplamaId: 3 }), i({ yoldaTeslim }), i({ yoldaTeslim, yoldaKismi: { yolda: '1', kalan: '2' } })].map(istekVerilir)).toEqual([true, false, false, false, true]);
  });
});

describe('4843 kontrol kutusu: gösterilen ile güncel', () => {
  const s: KontrolSatiri = { anahtar: 'a', ad: 'Sac', is: null, miktar: '5 adet', nereden: 'Depo', nereye: 'Freze 2', imza: '5.000' };
  it.each<[string, KontrolSatiri[], string | null]>([
    ['aynıysa fark yok; öteki satırlar karışmaz', [{ ...s, anahtar: 'b', miktar: '9 adet' }, { ...s, ad: 'Yeni ad' }], null],
    ['listeden düştü', [], 'yok'], ['sayı değişti', [{ ...s, miktar: '3 adet' }], 'degisti'], ['yer değişti', [{ ...s, nereye: 'Freze 3' }], 'degisti'],
    ['yazılı sayı aynı, kayıt başka', [{ ...s, imza: '5.001' }], 'degisti'],
  ])('%s', (_ad, guncel, tur) => { expect(kontrolFarki(s, guncel)?.tur ?? null).toBe(tur); });
});
