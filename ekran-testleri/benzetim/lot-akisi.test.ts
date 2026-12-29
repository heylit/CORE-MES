import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { robotAyariOku } from './ayar.ts';
import { KOPMA_YOK } from './denetci/lot-kopmalari.ts';
import { cikanPaylar, kopmaSatiri, kopmaSatiriYaz, lotSatiriYaz, lotSayilari, lotSayisi, lotlaKayit, sorulanLot } from './lot-akisi.ts';
import type { AdimSatiri } from './sozlesme.ts';
import { HATA_TURU } from './tiklama-hata/senaryolar/liste.ts';
import { LOT_SENARYOLARI } from './tiklama-lot/senaryolar/liste.ts';
import { KISA_TUR } from './tiklama/senaryolar/liste.ts';

const satirlar = (ne: 'iş' | 'dizi', lotlu: number, toplam: number): Omit<AdimSatiri, 'zaman'>[] => {
  const l: Omit<AdimSatiri, 'zaman'>[] = [];
  lotSatiriYaz({ adim: (s) => { l.push(s); } }, { gun: 1, rol: 'r', ne, sayi: [lotlu, toplam] });
  return l;
};

describe('üretim lotu akışı açık koşulan turlar', () => {
  it('hiçbir iş lotla yürümediyse satır geçti değil denenmedi olur', () => {
    assert.deepEqual(satirlar('iş', 0, 29).map((s) => [s.sonuc, s.gelen]), [['denenmedi', '0 / 29 iş']]);
    assert.deepEqual(satirlar('iş', 0, 0).map((s) => s.sonuc), ['denenmedi']);
    assert.deepEqual(satirlar('dizi', 3, 5).map((s) => [s.sonuc, s.gelen]), [['gecti', '3 / 5 dizi']]);
  });

  it('rapor sayıyı satırdan okur; lot satırı olmayan turda sayı yoktur', () => {
    assert.deepEqual(lotSayilari([...satirlar('dizi', 60, 75), ...satirlar('iş', 90, 200)]), { dizi: [60, 75], is: [90, 200] });
    assert.equal(lotSayilari([{ senaryo: 'Z6', gelen: '3 / 5 iş' }]), null);
    assert.deepEqual(lotSayisi([{ lotlu: true }, { lotlu: false }, { lotlu: true }]), [2, 3]);
  });

  it('lotun kaybolduğu yerler sayı sayı okunur, sayı kaç olursa olsun satır turu düşürmez; satır birkaç kez yazıldıysa sonuncusu', () => {
    const l: Omit<AdimSatiri, 'zaman'>[] = [];
    const kayit = { adim: (s: Omit<AdimSatiri, 'zaman'>) => { l.push(s); } };
    kopmaSatiriYaz(kayit, { gun: 1, rol: 'r', sayilar: KOPMA_YOK });
    assert.deepEqual(kopmaSatiri(l)?.sayilar, KOPMA_YOK);
    kopmaSatiriYaz(kayit, { gun: 2, rol: 'r', sayilar: { ...KOPMA_YOK, lotsuz: 12, ustLot: 3 }, ret: 7 });
    assert.deepEqual(kopmaSatiri(l)?.sayilar, { ...KOPMA_YOK, lotsuz: 12, ustLot: 3, ret: 7 });
    assert.deepEqual([l.map((s) => s.sonuc), lotSayilari(l), kopmaSatiri(satirlar('iş', 1, 1))], [['gecti', 'gecti'], null, null]);
  });

  it('terminalin sorduğu lotlardan biri seçilir; soru değilse lot okunmaz', async () => {
    let okunan = 0;
    const oku = (): Promise<unknown> => { okunan += 1; return Promise.resolve({ lotlar: [{ id: 4, lotNo: 'UL-20261229-0001' }, { id: 9, lotNo: 'UL-20261229-0002' }] }); };
    assert.equal(await sorulanLot('Bu iş emri tamamlandı.', 0, oku), null);
    assert.equal(okunan, 0);
    const soru = 'Hangi lotla? İstasyonda bu işin aynı malzemesinden birden çok lot var (UL-20261229-0002, UL-20261229-0001); malzeme kartını okutun ya da listeden seçin.';
    assert.deepEqual([await sorulanLot(soru, 0, oku), await sorulanLot(soru, 1, oku), await sorulanLot(soru, 2, oku)], [4, 9, 4]);
  });

  it('soruya verilen cevap yeni kimlikle gider; reddedilen kimlik yeniden gönderilirse sunucu kaydı atlar', () => {
    assert.deepEqual(lotlaKayit({ cid: 'X-7', state: 'running' }, 9), { cid: 'X-7-lot', state: 'running', refakatPartisiId: 9 });
  });

  it('çıkan parça lot lot gönderilir; toplam istenendir, boş satır atlanır', () => {
    const satir = (partiId: number, miktar: string): unknown => ({ partiId, statuId: 61, malzemeId: 5, uretimEmriId: 3, miktar });
    const paylar = (cikan: readonly unknown[], istenen: number): [number | null, number][] => cikanPaylar(cikan, istenen).map((p) => [p.partiId, p.miktar]);
    assert.deepEqual(paylar([satir(1, '0'), satir(2, '5'), satir(3, '10')], 7.5), [[2, 5], [3, 2.5]]);
    assert.deepEqual(paylar([satir(2, '5'), satir(3, '2.5')], 10), [[2, 5], [3, 5]]);
    assert.deepEqual(paylar([], 5), []);
  });

  it('ayar yalnız 1 ile açılır; yanlış değer koşuyu başlatmaz', () => {
    const oku = (deger?: string): boolean => robotAyariOku({ TMIV2_ORTAM: 'test', TMIV2_PG_HOST: '127.0.0.1', TMIV2_PG_DATABASE: 'tmiv2_robot', TMIV2_ROBOT_LOT_AKISI: deger }, '/depo').lotAkisi;
    assert.deepEqual([oku(), oku(''), oku('0'), oku('1')], [false, false, false, true]);
    assert.throws(() => oku('evet'), /TMIV2_ROBOT_LOT_AKISI/);
  });

  it('lot senaryolarının adları tekildir, öteki turlarla çakışmaz ve beş karakteri aşmaz; adımları tekildir', () => {
    assert.deepEqual(LOT_SENARYOLARI.map((s) => s.ad), ['L1', 'L2', 'L3']);
    const adlar = [...LOT_SENARYOLARI, ...KISA_TUR, ...HATA_TURU].map((s) => s.ad);
    assert.equal(new Set(adlar).size, adlar.length);
    for (const s of LOT_SENARYOLARI) assert.equal(new Set(s.adimlar).size, s.adimlar.length, s.ad);
  });
});
