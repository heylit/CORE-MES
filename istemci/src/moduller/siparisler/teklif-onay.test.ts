import { describe, expect, it } from 'vitest';
import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { onayNedenleri, surumOnayiBekler, surumVerilmez } from './surum-kosullari.ts';

type Surum = TeklifAyrintiCevabi['surumler'][number];
const surum = (surumNo: number, ek: Partial<Surum> = {}): Surum => ({
  surumNo, iskontoOrani: '0.00', teslimGun: null, terminTarihi: null, odemeKosulu: null, gecerlilik: null, aciklama: null, olusturma: '2026-12-24T09:00:00+03:00', fiyatlar: [],
  toplam: '0.00', kdvOrani: null, kdvTutari: null, genelToplam: null, iskontoOnaylayan: null, iskontoOnayAni: null, onay: { gerekir: false, indirim: null, tutar: null }, ...ek,
});
const BEKLER = { gerekir: true, indirim: null, tutar: null };
const teklif = (durum: TeklifAyrintiCevabi['durum'], ...surumler: Surum[]) => ({ durum, surumler, sonSurumNo: surumler.length }) as unknown as TeklifAyrintiCevabi;
const duz = (l: string[]) => l.map((x) => x.replace(/\s+/g, ' '));

describe('4935: teklif onayı ekran kuralı', () => {
  it('onayı sunucunun alanından okur: iskontosuz sürüm tutardan bekler, onaylanınca beklemez; eski onaysız sürüm verilmez', () => {
    expect(surumOnayiBekler(teklif('onay-bekliyor', surum(1, { onay: BEKLER })))).toBe(true);
    expect(surumOnayiBekler(teklif('onay-bekliyor', surum(1, { iskontoOrani: '15.00' })))).toBe(false);
    expect(surumOnayiBekler(teklif('kabul', surum(1), surum(2, { onay: BEKLER, iskontoOnayAni: '2026-12-24T10:00:00+03:00' })))).toBe(false);
    const t = teklif('verildi', surum(1, { onay: BEKLER }), surum(2));
    expect(t.surumler.map((v) => surumVerilmez(t, v))).toEqual([true, false]);
    // Termin onayı son sürümündür.
    const termin = teklif('onay-bekliyor', surum(1), surum(2));
    expect(termin.surumler.map((v) => surumVerilmez(termin, v))).toEqual([false, true]);
  });

  it('nedenleri sayısıyla yazar: farklı para birimi, kuru olmayan ve eski kurlu tutar', () => {
    const TUTAR = { tutar: '2000.01', sinir: '100000.00', paraBirimi: 'TRY', kur: '50', sinirKuru: '1', kurGunu: '2026-12-23', kurEski: false };
    const tutar = (ek: Partial<typeof TUTAR> | { kur: null; kurGunu: null }) => surum(1, { onay: { gerekir: true, indirim: null, tutar: { ...TUTAR, ...ek } } });
    expect(onayNedenleri(surum(1, { iskontoOrani: '15.50', onay: { ...BEKLER, indirim: '20.00' } }), 'TRY', [])).toEqual(['iskonto %15,5, sınır %10', 'iskonto düşülmüş fiyat, önce verilen en yüksek fiyatın %20 altında, sınır %10']);
    expect(onayNedenleri(surum(1, { onay: { ...BEKLER, indirim: '24.00' } }), 'TRY', [])).toEqual(['fiyat, önce verilen en yüksek fiyatın %24 altında, sınır %10']);
    // Sunucu son onaylı sürümden öncesine bakmaz: 100, 50 (onaylı), 40 -> %20; "en yüksek fiyat" yalın yazılsa %60 yerine %20 okunurdu.
    const ucuncu = surum(3, { onay: { ...BEKLER, indirim: '20.00' } });
    expect(onayNedenleri(ucuncu, 'TRY', [surum(1), surum(2, { iskontoOnayAni: '2026-12-24T10:00:00+03:00' })])).toEqual(['fiyat, son onaylı sürümden bu yana verilen en yüksek fiyatın %20 altında, sınır %10']);
    expect(onayNedenleri(ucuncu, 'TRY', [surum(1), surum(2)])).toEqual(['fiyat, önce verilen en yüksek fiyatın %20 altında, sınır %10']);
    expect(duz(onayNedenleri(tutar({}), 'EUR', []))[0]).toMatch(/^iskontosuz toplam .*2\.000,01.*, sınır .*100\.000,00.* \(23\.12\.2026 alış kuruyla\)$/);
    expect(duz(onayNedenleri(tutar({ kur: null, kurGunu: null }), 'EUR', []))[0]).toMatch(/^EUR kuru kayıtlı değil; .* ile karşılaştırılamadı$/);
    expect(duz(onayNedenleri(tutar({ kurEski: true }), 'EUR', []))[0]).toMatch(/^son kur 23\.12\.2026 tarihli, bir haftadan eski; .* ile karşılaştırılamadı$/);
  });
});
