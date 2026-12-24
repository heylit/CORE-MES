import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import {
  gecenHafta, gununHaftasi, haftaAraligi, haftaHurdasi, haftaPenceresi, komsuHaftalar, ozetle, planBitisGunu, planRiski, raporBildirimi, raporKaynagi, raporZamaniGeldi, sapmaGunu, sonrakiHafta, hedefOrani, suruyorMu,
} from './kurallar.ts';

// 4318: hafta sınırları. An hep dışarıdan verilir.
describe('haftalık rapor kuralları (4318)', () => {
  test('ISO haftası: Pazartesi-Pazar, yıl dönümü Perşembeye göre', () => {
    assert.deepEqual(gununHaftasi('2026-12-02'), { hafta: '2026-W49', baslangic: '2026-11-30', bitis: '2026-12-06' });
    assert.deepEqual(gununHaftasi('2026-12-06'), { hafta: '2026-W49', baslangic: '2026-11-30', bitis: '2026-12-06' });
    assert.equal(gununHaftasi('2027-01-01').hafta, '2026-W53');
    assert.equal(gununHaftasi('2025-12-31').hafta, '2026-W01');
  });

  test('hafta adından aralık; yılda olmayan hafta null', () => {
    assert.deepEqual(haftaAraligi('2026-W49'), { hafta: '2026-W49', baslangic: '2026-11-30', bitis: '2026-12-06' });
    assert.deepEqual(haftaAraligi('2026-W01'), { hafta: '2026-W01', baslangic: '2025-12-29', bitis: '2026-01-04' });
    assert.equal(haftaAraligi('2027-W53'), null);
  });

  test('geçen hafta tesis saatiyle: Pazartesi 00:30 tesis saati yeni haftadır', () => {
    const pazartesi = tesisGunBasi('2026-12-07');
    assert.equal(gecenHafta(pazartesi + 30 * 60_000).hafta, '2026-W49');
    assert.equal(gecenHafta(pazartesi - 30 * 60_000).hafta, '2026-W48', 'Pazar 23:30 hâlâ önceki hafta');
  });

  test('gezinme: bu haftaya kadar, gelecek haftaya gidilmez; yıl dönümünde önceki hafta önceki yılın', () => {
    const an = tesisGunBasi('2026-12-09');
    assert.deepEqual(komsuHaftalar(gununHaftasi('2026-12-02'), an), { onceki: '2026-W48', sonraki: '2026-W50' });
    assert.deepEqual(komsuHaftalar(gununHaftasi('2026-12-09'), an), { onceki: '2026-W49', sonraki: null });
    assert.deepEqual(['2026-12-02', '2026-12-09'].map((g) => suruyorMu(gununHaftasi(g), an)), [false, true]);
    assert.equal(suruyorMu(gununHaftasi('2026-12-09'), tesisGunBasi('2026-12-14') - 1), true, 'Pazar gecesi sürüyor');
    assert.equal(suruyorMu(gununHaftasi('2026-12-09'), tesisGunBasi('2026-12-14')), false);
    assert.deepEqual(komsuHaftalar(gununHaftasi('2026-11-25'), an), { onceki: '2026-W47', sonraki: '2026-W49' });
    assert.equal(komsuHaftalar(gununHaftasi('2026-01-01'), an).onceki, '2025-W52');
  });

  test('sapma ve pencere: termin+1 günü 01:00 geç, Pazar 23:30 o haftada; pencere tesis gün başlarıdır', () => {
    const t = (gun: string, saat: number, dakika = 0) => new Date(tesisGunBasi(gun) + saat * 3_600_000 + dakika * 60_000).toISOString();
    assert.equal(sapmaGunu(t('2030-01-09', 1), '2030-01-08'), 1);
    assert.equal(sapmaGunu(t('2030-01-08', 23, 59), '2030-01-08'), 0);
    assert.equal(sapmaGunu(t('2030-01-07', 9), '2030-01-08'), -1);
    assert.equal(sapmaGunu(t('2030-01-07', 9), null), null);
    const p = haftaPenceresi(gununHaftasi('2030-01-09'));
    assert.deepEqual([p.bas.getTime(), p.son.getTime()], [tesisGunBasi('2030-01-07'), tesisGunBasi('2030-01-14')]);
    const pazar = Date.parse(t('2030-01-13', 23, 30));
    assert.ok(pazar >= p.bas.getTime() && pazar < p.son.getTime());
    assert.equal(sonrakiHafta(gununHaftasi('2030-01-09')).hafta, '2030-W03');
  });

  test('özet: oran yalnız terminli emirden, boş hafta null; bilinmeyen sağlam toplamı boşaltmaz; plan bitişi termini aşınca risk', () => {
    const t = (gun: string, saat: number) => new Date(tesisGunBasi(gun) + saat * 3_600_000).toISOString();
    assert.deepEqual(ozetle([]), { tamamlanan: 0, zamaninda: null, terminiYok: 0, saglam: null });
    assert.deepEqual(ozetle([{ saglam: null, termin: null, bitis: t('2030-01-09', 9) }]), { tamamlanan: 1, zamaninda: null, terminiYok: 1, saglam: null });
    assert.deepEqual(ozetle([
      { saglam: 5, termin: '2030-01-09', bitis: t('2030-01-09', 9) },
      { saglam: null, termin: '2030-01-08', bitis: t('2030-01-09', 1) },
    ]), { tamamlanan: 2, zamaninda: 0.5, terminiYok: 0, saglam: 5 });
    // Gün tesis saatindendir: UTC'de hâlâ ayın 15'i olan 16'sı 01:00 termini aşar.
    assert.equal(planBitisGunu([t('2030-01-14', 9), t('2030-01-16', 1), undefined]), '2030-01-16', 'en geç biten adım');
    assert.equal(planBitisGunu([undefined, undefined]), null, 'planda yeri olmayan emirde gün uydurulmaz');
    assert.equal(planBitisGunu([]), null);
    assert.equal(planRiski('2030-01-16', '2030-01-15'), true);
    assert.equal(planRiski('2030-01-15', '2030-01-15'), false);
    assert.equal(planRiski(null, '2030-01-15'), false);
  });

  test('4924: hurda oranı bütün sayılanın içinde hurdadır; sayım yoksa ya da düzeltme eksiye düşürdüyse boş', () => {
    assert.deepEqual(haftaHurdasi({ saglam: 12, hurda: 3 }), { hurda: 3, sayilan: 15, oran: 0.2 });
    assert.deepEqual(haftaHurdasi({ saglam: 5, hurda: 0 }), { hurda: 0, sayilan: 5, oran: 0 }, 'hurdasız haftada %0 gerçektir');
    assert.deepEqual([{ saglam: 0, hurda: 0 }, { saglam: 5, hurda: -1 }, { saglam: -2, hurda: 5 }].map((s) => haftaHurdasi(s).oran), [null, null, null]);
  });

  test('bildirim zamanı Pazartesi 07:00 tesis saati; hafta boyunca geçerli, Pazar gecesi bir önceki haftanındır', () => {
    const u = (gun: string, saat: number, dakika = 0) => tesisGunBasi(gun) + saat * 3_600_000 + dakika * 60_000;
    assert.equal(raporZamaniGeldi(u('2030-01-14', 6, 59)), false);
    assert.equal(raporZamaniGeldi(u('2030-01-14', 7)), true);
    assert.equal(raporZamaniGeldi(u('2030-01-20', 23, 59)), true, 'Pazar gecesi');
    assert.equal(gecenHafta(u('2030-01-20', 23, 59)).hafta, '2030-W02', 'Pazar gecesi hâlâ W02 raporu');
    assert.equal(raporKaynagi('2030-W02'), 'hafta:2030-W02');
  });

  test('bildirim metni: sayılar; boş haftada sıfır değil "yok"; oran yoksa yazılmaz', () => {
    assert.deepEqual(raporBildirimi('2030-W02', { tamamlanan: 14, zamaninda: 0.714, bitenAdim: 63 }),
      { baslik: 'Haftalık üretim raporu: 2030-W02', metin: '14 emir tamamlandı, %71 termininde, 63 adım bitti.' });
    assert.equal(raporBildirimi('2030-W02', { tamamlanan: 14, zamaninda: null, bitenAdim: 63 }, hedefOrani({ hedef: 200, yapilan: 195 })).metin, '14 emir tamamlandı, 63 adım bitti, üretim hedefine ulaşma %98.');
    assert.deepEqual([hedefOrani({ hedef: null, yapilan: 5 }), hedefOrani({ hedef: 0, yapilan: 5 })], [null, null], 'hedefi olmayan hafta %0 ya da %100 değil');
    assert.equal(raporBildirimi('2030-W02', { tamamlanan: 2, zamaninda: null, bitenAdim: 5 }).metin, '2 emir tamamlandı, 5 adım bitti.');
    assert.equal(raporBildirimi('2030-W02', { tamamlanan: 0, zamaninda: null, bitenAdim: 0 }).metin, 'Tamamlanan emir yok, 0 adım bitti.');
  });
});
