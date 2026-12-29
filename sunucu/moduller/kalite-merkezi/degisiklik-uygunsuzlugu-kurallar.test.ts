import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { degisiklikNcrGovdesi, kararNotuEkle, kararPlani, kimlikSirasi, siradakiKimlik, type BagliKayit } from './degisiklik-uygunsuzlugu-kurallar.ts';

const kayit = (kimlik: string, hal: 'acik' | 'birakti' | 'tuttu'): BagliKayit => ({ kimlik, acik: hal === 'acik', birakir: hal === 'birakti' });
const [A, B, C] = ['ncr-degisiklik-7', 'ncr-degisiklik-7-2', 'ncr-degisiklik-7-3'] as const;

describe('değişiklik kararının uygunsuzluğu (5411, saf)', () => {
  test('kimlik karar satırından türer: sıradaki boş numara; silinmişin kimliği yeniden kullanılır', () => {
    assert.deepEqual([siradakiKimlik(7, []), siradakiKimlik(7, [A]), siradakiKimlik(7, [A, B]), siradakiKimlik(7, [B]), siradakiKimlik(7, [A, C])], [A, B, C, A, B]);
    assert.deepEqual(['ncr-degisiklik-7-10', B, A].sort(kimlikSirasi), [A, B, 'ncr-degisiklik-7-10']);
  });

  test('yeni kayıt ne zaman açılır, not kime düşer', () => {
    const plan = (kayitlar: BagliKayit[], g: { ayirir?: boolean; toplam?: bigint; ayrilmamis?: bigint } = {}) => kararPlani(7, { ayirir: true, toplam: 10n, ayrilmamis: 0n, ...g, kayitlar });
    assert.deepEqual(plan([], { ayrilmamis: 10n }), { notlar: [], ac: A });
    // Lotun hepsi başka uygunsuzluğun kırmızısıysa da karar kendi kaydını açar.
    assert.deepEqual(plan([]), { notlar: [], ac: A });
    assert.deepEqual(plan([], { toplam: 0n }), { notlar: [], ac: null });
    assert.deepEqual(plan([], { ayirir: false, ayrilmamis: 10n }), { notlar: [], ac: null });
    assert.deepEqual(plan([kayit(A, 'acik')]), { notlar: [A], ac: null });
    assert.deepEqual(plan([kayit(A, 'acik')], { ayrilmamis: 4n }), { notlar: [A], ac: B });
    assert.deepEqual(plan([kayit(A, 'acik')], { ayirir: false, ayrilmamis: 4n }), { notlar: [A], ac: null });
    assert.deepEqual(plan([kayit(A, 'birakti')], { ayrilmamis: 10n }), { notlar: [], ac: B });
    assert.deepEqual(plan([kayit(A, 'tuttu')]), { notlar: [], ac: null });
    assert.deepEqual(plan([kayit(A, 'tuttu')], { ayrilmamis: 4n }), { notlar: [], ac: B });
    assert.deepEqual(plan([kayit(A, 'birakti'), kayit(B, 'birakti')], { ayrilmamis: 10n }), { notlar: [], ac: C });
  });

  test('gövde: lotlu kayıtta miktar boştur, lotsuzda yazar; not yalnız tanımı değiştirir', () => {
    const g = { emirNo: 'ECO-1', kod: 'hurda' as const, not: null, malzemeKod: 'ORN-1', malzemeAd: 'ORN parça', revizyon: null, birim: 'kg', lotNo: 'LT-1', toplam: 2345n, sonradan: null };
    const NOT = "Parça işlenip kontrolü geçince 'Yeniden işle' ile kapatın";
    const lotlu = degisiklikNcrGovdesi(g, 'NCR-1', 'Deneme', '2026-12-28');
    assert.deepEqual([lotlu.miktar, lotlu.lot, lotlu.mrb, lotlu.durum, lotlu.tanim], ['', 'LT-1', 'Karar bekliyor', 'Açık', 'ECO-1 kararı: Hurdaya ayır. Karar anında lotta 2,345 kg.']);
    const lotsuz = degisiklikNcrGovdesi({ ...g, lotNo: null, not: 'ORN not' }, 'NCR-1', 'Deneme', '2026-12-28');
    assert.deepEqual([lotsuz.miktar, lotsuz.lot, lotsuz.tanim], [2.345, '', 'ECO-1 kararı: Hurdaya ayır. Lotu olmayan 2,345 kg; stokta ayrılmadı, depoda elle ayırın. Not: ORN not']);
    const notlu = kararNotuEkle(lotlu, { emirNo: 'ECO-1', kod: 'rework', not: null });
    assert.deepEqual({ ...notlu, tanim: lotlu.tanim }, lotlu);
    assert.ok(String(notlu.tanim).startsWith(String(lotlu.tanim)) && String(notlu.tanim).endsWith(`kararı: Yeniden işlem emri aç. ${NOT}; geçen adet o zaman yazılır.`), String(notlu.tanim));
    // Lotsuz parça ayrılmadığı için kapanışta adedi sorulmaz.
    const tanimi = (lotNo: string | null) => degisiklikNcrGovdesi({ ...g, kod: 'rework', lotNo }, 'NCR-1', 'Deneme', '2026-12-28').tanim;
    assert.deepEqual([tanimi('LT-1'), tanimi(null)], [`ECO-1 kararı: Yeniden işlem emri aç. Karar anında lotta 2,345 kg. ${NOT}; geçen adet o zaman yazılır.`,
      `ECO-1 kararı: Yeniden işlem emri aç. Lotu olmayan 2,345 kg; stokta ayrılmadı, depoda elle ayırın. ${NOT}.`]);
  });
});
