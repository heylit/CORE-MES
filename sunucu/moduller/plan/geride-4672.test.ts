import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { gunduzde } from './plan-saat.test.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

const SA = 3_600_000;

// 4672 (karar 21.12 madde 2 a): canlı plan gerçeğin gerisindeyse okuma göstergeyi tahminle hesaplar ve ilk uyarı satırı "Plan N saat geride"
// der; saklanan yerleşim değişmez. Zamanlar şimdiye göre geniş tutulur (saatin günün neresinde olduğu sonucu değiştirmez).
describe('plan (gerçek PostgreSQL): canlı plan gerçeğe göre tahmin (4672)', () => {
  const { vt, isEmirleriAc, yeniAdim, durum, planOku, yer, taslaktaOner } = planTestOrtami();

  test('planlanan anı geçmiş, başlamamış iki adım: uyarı ilk satırda, gösterge gecikmeyi sayar, yerleşim saklandığı gibi döner', () => gunduzde(async () => {
    const { makineA, operatorId } = durum();
    // saat-serbest: gunduzde() saati gündüz anında dondurur (plan-saat.test.ts); yerleşimler o andan geriye
    const simdi = Date.now();
    // saat-serbest: dondurulmuş andan göreli an
    const an = (saat: number): string => new Date(simdi + saat * SA).toISOString();
    // Teslim günü saklanan bitişin günü: saklanan plana göre zamanında, şimdiden sonraki tahmine göre gecikmiş (en az 26 saat önce biter).
    // saat-serbest: gunduzde() ile dondurulmuş andan 50 saat önce
    const teslim = tesisGunu(new Date(simdi - 50 * SA));
    const [a1 = 0, a2 = 0] = await isEmirleriAc([yeniAdim(), yeniAdim()], 5, teslim);
    await vt().tx(async (db) => {
      for (const [is, bas, bit] of [[a1, -52, -51], [a2, -51, -50]] as const) {
        await db.sorgu('INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5)',
          [is, makineA, an(bas), an(bit), operatorId]);
      }
    });
    const p = await planOku();
    assert.match(p.uyarilar[0] ?? '', /^Plan [\d,]+ saat geride: 2 iş planlanan anında başlamadı\./);
    assert.ok((p.geride?.saat ?? 0) >= 50, JSON.stringify(p.geride));
    assert.equal(p.geride?.baslamayan, 2);
    assert.ok(p.gostergeler.geciken >= 1, 'tahminle emir gecikmiş sayılır');
    assert.equal(yer(p, a2).bitis, an(-50), 'saklanan yer değişmez');

    // Taslak okuması tahmin etmez: aynı geçmiş yerler taslakta saklandığı gibi, "geride" yok.
    const taslak = await taslaktaOner();
    const id = taslak.taslak!.id;
    await vt().tx(async (db) => {
      for (const [is, bas, bit] of [[a1, -52, -51], [a2, -51, -50]] as const) {
        await db.sorgu('UPDATE plan_senaryo_yerlesimi SET baslangic = $3::timestamptz, bitis = $4::timestamptz WHERE senaryo_id = $1 AND is_emri_id = $2', [id, is, an(bas), an(bit)]);
      }
    });
    const t = await planOku(id);
    assert.equal(t.geride ?? null, null, 'taslakta tahmin yok');
    assert.ok(!t.uyarilar.some((u) => /saat geride/.test(u)), JSON.stringify(t.uyarilar));
    assert.equal(yer(t, a2).bitis, an(-50));
  }));

  test('bir saatten az kayma gürültüdür: geride yok, uyarı satırı yok', () => gunduzde(async () => {
    const { makineA, operatorId } = durum();
    // saat-serbest: gunduzde() saati gündüz anında dondurur (plan-saat.test.ts); yerleşimler o andan geriye
    const simdi = Date.now();
    // saat-serbest: dondurulmuş andan göreli an
    const an = (dk: number): string => new Date(simdi + dk * 60_000).toISOString();
    await vt().tx((db) => db.sorgu('DELETE FROM plan_yerlesimi'));
    const [a1 = 0, a2 = 0] = await isEmirleriAc([yeniAdim(), yeniAdim()], 5, null);
    await vt().tx(async (db) => {
      for (const [is, bas, bit] of [[a1, -40, -30], [a2, -30, -20]] as const) {
        await db.sorgu('INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5)',
          [is, makineA, an(bas), an(bit), operatorId]);
      }
    });
    const p = await planOku();
    assert.equal(p.geride ?? null, null, JSON.stringify(p.geride));
    assert.ok(!p.uyarilar.some((u) => /saat geride/.test(u)), JSON.stringify(p.uyarilar));
  }));
});
