import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { PlanCevabi } from '../paylasilan/sozlesme/plan.ts';
import { tesisGunu } from '../paylasilan/zaman.ts';
import { planTestOrtami } from './moduller/plan/plan-ortak.test.ts';
import { anSabit } from './moduller/plan/plan-saat.test.ts';

// Uçtan uca plan akışları (4230): B1 rotadaki adımlar vardiyalı tezgâhlara yerleşir, iş çalışma saati dışına düşmez; B2 aynı tezgâha
// düşen iki iş çakışmaz, dolu saate taşınan iş çakışma uyarısıyla reddedilir. Gerçek kablolama planTestOrtami'nden (roller, rota, emre kopyalama).
// Doğrulananlar yerleşimin tezgâhın çalışma takvimine göre konumu ve işlerin birbirine göre sırasıdır; an ne olursa olsun aynı kalır.
// B2 saati gerçek anda sabitler: motor işi şimdiki dakikanın başına koyar, taşıma bir dakikadan eski başlangıcı reddeder; yerleştirme ile
// taşıma arasında dakika dönerse hedef geçmişte kalır. Veriler ORN- örnektir.
// akis-modulleri: istasyonlar, plan, rota, uretim-emirleri, vardiya
type Aralik = readonly [number, number];
const DK = 60_000;

describe('akış B (4230): vardiyalı yerleşim ve çakışma, gerçek PostgreSQL', () => {
  const { c, tamam, istek, yeniAdim, isEmirleriAc, yer, tg, taslaktaOner } = planTestOrtami();

  // Vardiyalı merkez: 08:00-12:00, 10:00-10:15 mola; haftanın her günü. Merkezde tek istasyon, verilen sayıda tezgâh.
  async function vardiyaliTezgahlar(kod: string, sayi: number): Promise<number[]> {
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: `ORN-IM-${kod}`, ad: `ORN merkez ${kod}`, aciklama: null });
    const ist = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: `ORN-IST-${kod}`, ad: `ORN istasyon ${kod}`, isMerkeziId: merkez.id })).id;
    const ad = `ORN sabah ${kod}`;
    const v = await tamam<{ vardiyalar: { id: number; ad: string }[] }>(c.yonetici, 'POST', '/vardiyalar', {
      ad, baslangic: '08:00', bitis: '12:00', molalar: [{ baslangic: '10:00', bitis: '10:15' }], aktif: true,
    });
    const vardiya = v.vardiyalar.find((x) => x.ad === ad)!.id;
    for (let gun = 1; gun <= 7; gun++) await tamam(c.yonetici, 'POST', '/vardiya-matrisi/degistir', { isMerkeziId: merkez.id, gun, vardiyaId: vardiya, acik: true });
    const tezgahlar: number[] = [];
    for (let i = 1; i <= sayi; i++) {
      tezgahlar.push((await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: `ORN-M-${kod}-${String(i)}`, ad: `ORN tezgah ${kod} ${String(i)}`, istasyonId: ist })).id);
    }
    return tezgahlar;
  }

  async function takvim(makine: number): Promise<Aralik[]> {
    const bugun = tesisGunu(Date.now()); // saat-serbest: motor şimdiden yerleştirir; pencere yerleşimi kapsar, ölçü takvime göre konumdur
    const bitis = tesisGunu(Date.now() + 30 * 86_400_000); // saat-serbest: 30 günlük pencere, ölçü takvime göre konumdur
    const t = await tamam<{ takvim: { araliklar: { baslangic: string; bitis: string }[] } }>(c.planlama, 'GET',
      `/calisma-takvimi?tur=makine&id=${String(makine)}&baslangic=${bugun}&bitis=${bitis}`);
    return t.takvim.araliklar.map((a) => [Date.parse(a.baslangic), Date.parse(a.bitis)] as const);
  }
  const ortusme = (t: Aralik[], a: number, z: number): number => t.reduce((top, [x, w]) => top + Math.max(0, Math.min(w, z) - Math.max(x, a)), 0);
  const aralik = (p: PlanCevabi, isEmriId: number): Aralik => { const y = yer(p, isEmriId); return [Date.parse(y.baslangic), Date.parse(y.bitis)]; };

  test('B1 istasyon ve vardiya yerleşimi: iki adımlı emir vardiyalı tezgâhlara oturur, adımlar yalnız çalışma aralığında çalışır, ikinci adım ilkinin arkasında', async () => {
    const [m1, m2] = await vardiyaliTezgahlar('B1', 2);
    // 10 adet: 1. adım 30 + 10 × 2 = 50 dk; 2. adım 20 + 10 × 25 = 270 dk, tek vardiyanın çalışma süresini (225 dk) aşar ve molayı ister istemez geçer.
    const [i1, i2] = await isEmirleriAc([
      yeniAdim({ kaynak: { tur: 'makine', id: m1! }, ayarSuresiDk: 30, birimSureDk: 2 }),
      yeniAdim({ kaynak: { tur: 'makine', id: m2! }, ayarSuresiDk: 20, birimSureDk: 25 }),
    ]);
    const p = await taslaktaOner();
    assert.deepEqual([yer(p, i1!).kaynak, yer(p, i2!).kaynak], [{ tur: 'makine', id: m1 }, { tur: 'makine', id: m2 }], 'adımlar rotadaki tezgâhta');
    for (const [ie, makine, sure] of [[i1!, m1!, 50], [i2!, m2!, 270]] as const) {
      const t = await takvim(makine);
      const [a, z] = aralik(p, ie);
      assert.ok(t.some(([x, w]) => x <= a && a < w), `iş emri ${String(ie)} çalışma aralığında başlar`);
      assert.ok(t.some(([x, w]) => x < z && z <= w), `iş emri ${String(ie)} çalışma aralığında biter`);
      assert.equal(Math.round(ortusme(t, a, z) / DK), sure, `iş emri ${String(ie)}: süre yalnız çalışma aralığında geçer`);
    }
    const [, z1] = aralik(p, i1!);
    const [a2, z2] = aralik(p, i2!);
    assert.ok(a2 >= z1, 'ikinci adım birincinin bitişinden önce başlamaz');
    assert.ok(z2 - a2 > 270 * DK, 'uzun adım mola ve vardiya arası boyunca bekler, o sürede çalışmaz');
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(p.taslak!.id)}/vazgec`, { surum: p.taslak!.surum });
  });

  test('B2 çakışan iki iş: aynı tezgâha düşen iki emir üst üste yerleşmez; dolu saate taşınan iş çakışma uyarısıyla reddedilir', async () => {
    await anSabit(async () => {
      const [m] = await vardiyaliTezgahlar('B2', 1);
      const [i1] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: m! }, ayarSuresiDk: 30, birimSureDk: 6 })]);
      const [i2] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: m! }, ayarSuresiDk: 30, birimSureDk: 6 })]);
      const p = await taslaktaOner();
      const t = await takvim(m!);
      const ikisi = (x: PlanCevabi): [Aralik, Aralik] => [aralik(x, i1!), aralik(x, i2!)];
      const kesisir = ([a1, z1]: Aralik, [a2, z2]: Aralik): boolean => a1 < z2 && a2 < z1;
      {
        const [r1, r2] = ikisi(p);
        assert.equal(kesisir(r1, r2), false, 'motor iki işi aynı tezgâhta üst üste koymaz');
        for (const [a, z] of [r1, r2]) assert.equal(Math.round(ortusme(t, a, z) / DK), 90, 'her iş yalnız çalışma aralığında 90 dk');
      }
      // Planlamacı sonraki işi öncekinin başladığı ana taşır: komut çakışma uyarısıyla reddedilir, taslak değişmez.
      const [hedef] = aralik(p, [i1!, i2!].sort((x, y) => aralik(p, x)[0] - aralik(p, y)[0])[0]!);
      const tasinan = aralik(p, i1!)[0] === hedef ? i2! : i1!;
      const r = await istek(c.planlama, 'POST', `/plan/is-emirleri/${String(tasinan)}/tasi`, {
        taslak: tg(p), kaynak: { tur: 'makine', id: m }, baslangic: new Date(hedef).toISOString(), planSurumu: p.surum,
      });
      assert.equal(r.statusCode, 409, r.body);
      assert.deepEqual(r.json(), { kod: 'CAKISMA', mesaj: 'Bu makine ya da kişide aynı zamana yerleşmiş başka iş var.' }, 'planlamacı uyarıyla durdurulur');
      const sonra = await tamam<PlanCevabi>(c.planlama, 'GET', `/plan?taslak=${String(p.taslak!.id)}`);
      assert.deepEqual(ikisi(sonra), ikisi(p), 'ret taslağı değiştirmez; iki iş yerinde, üst üste değil');
      await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(p.taslak!.id)}/vazgec`, { surum: p.taslak!.surum });
    });
  });
});
