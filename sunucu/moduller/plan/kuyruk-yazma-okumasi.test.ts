import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { kuyrukYazGovdesi, type KuyrukYazCevabi, type PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { kablola } from '../../kablolama.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';
import { kuyruklariYaz } from './servis.ts';

// 5301: kuyruk yazma planın bağlamını (işler, rotalar, kaynaklar, takvim) her adımında baştan okumaz; taslağın kendi verisi her adımda yeniden okunur.
// Verdiği yer ayrı ayrı okuyan yazmanınkiyle aynıdır. Veriler uydurmadır.
// Taslağa bağlı olmayan okumalardan örnekler: iş, makine, rota, yetkinlik, sipariş, sayım, kur.
const PAYLASILAN = /FROM (uretim_sayimi|uretim_olayi|makine|rota_adimi|istasyonlar_yetkinlik|finans_kur_cifti|siparisler_siparis_satiri|is_merkezi)\b/;
const paylasilan = (sayi: ReadonlyMap<string, number>) => [...sayi].filter(([k]) => PAYLASILAN.test(k)).map(([k, n]): [string, number] => [k.replace(/\s+/g, ' ').slice(0, 80), n]).sort(([a], [b]) => a.localeCompare(b));
class GeriAl extends Error {}
describe('plan (gerçek PostgreSQL): kuyruk yazmanın okuma sayısı (5301)', () => {
  before(() => { kablola(); });
  const { c, vt, tamam, yeniAdim, isEmirleriAc, durum } = planTestOrtami();

  // Yazma geri alınır: her deneme aynı plandan başlar.
  const dene = async (govde: unknown): Promise<{ cevap: KuyrukYazCevabi; sayi: Map<string, number>; yerler: unknown[] }> => {
    const k: Kullanici = { id: durum().yoneticiId, ad: 'Deneme Yönetici', islemler: [...ISLEMLER] };
    const sayi = new Map<string, number>();
    let sonuc: { cevap: KuyrukYazCevabi; yerler: unknown[] } | undefined;
    await assert.rejects(vt().tx(async (db) => {
      const sayan = new Proxy(db, { get: (h, ad, al) => {
        const d = Reflect.get(h, ad, al) as unknown;
        if (typeof d !== 'function') return d;
        return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') sayi.set(String(x[0]), (sayi.get(String(x[0])) ?? 0) + 1); return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } }) as Db;
      const cevap = await kuyruklariYaz(sayan, k, kuyrukYazGovdesi.parse(govde));
      sonuc = { cevap, yerler: await db.sorgu('SELECT is_emri_id, makine_id, baslangic, bitis FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 ORDER BY is_emri_id', [cevap.taslak]) };
      throw new GeriAl();
    }), GeriAl);
    return { ...sonuc!, sayi };
  };

  test('ek vardiya, elle sıra ve ikinci motor koşusu taslağa bağlı olmayan okumaları yinelemez', async () => {
    const [i1, i2] = await isEmirleriAc([yeniAdim(), yeniAdim()], 5);
    const canli = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
    const isler = [i1, i2].map((i) => { const y = canli.yerlesmemis.find((x) => x.isEmriId === i)!; return { emirNo: y.emirNo, opNo: y.opNo, dondurulmus: false }; });
    const govde = { kuyruklar: [{ kaynak: { tur: 'makine' as const, id: durum().makineA }, baslangic: ileriAn(2, 9).toISOString(), isler }], planSurumu: canli.surum };
    const vardiya = (await tamam<{ vardiyalar: { id: number; ad: string }[] }>(c.yonetici, 'POST', '/vardiyalar', { ad: 'Deneme gece 5301', baslangic: '22:00', bitis: '06:00', molalar: [], aktif: true })).vardiyalar.find((x) => x.ad === 'Deneme gece 5301')!.id;
    const ek = { ekMesai: [{ makineId: durum().makineA, gun: tesisGunu(ileriAn(2, 12)), vardiyaId: vardiya }] };
    const r = await dene(govde), e = await dene({ ...govde, ...ek });
    const beklenen = paylasilan(r.sayi);
    assert.ok(beklenen.length >= 8, `paylaşılan okuma bulunamadı: ${JSON.stringify(beklenen)}`);
    assert.deepEqual(paylasilan(e.sayi), beklenen, 'ek vardiya bağlamı yeniler, paylaşılan okumayı yinelemez');
    assert.deepEqual([e.cevap.yazilan, e.yerler.length], [2, 2]);

    // Canlıda elle sıralanmış iş varken motorun girdisi rota istasyonuna bakar; bunun için vardiya takvimini bir daha kurmaz.
    const takvim = (sayi: ReadonlyMap<string, number>) => [...sayi].reduce((n, [q, x]) => n + (q.includes('make_interval(mins => d)') ? x : 0), 0);
    const [i5] = await isEmirleriAc([yeniAdim()], 3);
    await durum().ortam!.sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id, elle_sira, elle_istasyon_id)
      SELECT $1, $2, now() + interval '5 days', now() + interval '5 days 1 hour', $3, 1, m.istasyon_id FROM makine m WHERE m.id = $2`, [i5, durum().makineA, durum().yoneticiId]);
    const s = await dene(govde);
    assert.ok(takvim(r.sayi) > 0);
    assert.equal(takvim(s.sayi), takvim(r.sayi), 'elle sıra ikinci takvim kurdurmaz');

    // Kişi kuyruklu istek: makine öncülünün saati motordan gelince el işi yeniden yazılır, motor ikinci kez koşar.
    const { ortam, merkezId, operatorId } = durum();
    await ortam!.sahip.sorgu('DELETE FROM plan_yerlesimi WHERE is_emri_id = $1', [i5]);
    const istK = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'KY-EL', ad: 'Deneme el işi', isMerkeziId: merkezId })).id;
    await ortam!.sahip.sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [istK]);
    await ortam!.sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [operatorId, istK]);
    await ortam!.sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) SELECT $1, min(vardiya_id) FROM vardiya_matrisi WHERE is_merkezi_id = $2 ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id', [operatorId, merkezId]);
    const [i3, i4] = await isEmirleriAc([yeniAdim(), yeniAdim({ kaynak: { tur: 'istasyon', id: istK } })], 7);
    const c2 = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
    const [y3, y4] = [i3, i4].map((i) => { const y = c2.yerlesmemis.find((x) => x.isEmriId === i)!; return { emirNo: y.emirNo, opNo: y.opNo, dondurulmus: false }; });
    const b = await dene({ planSurumu: c2.surum, kuyruklar: [{ ...govde.kuyruklar[0]!, isler: [y3, ...isler] }, { kaynak: { tur: 'kisi', id: durum().operatorId }, baslangic: ileriAn(2, 9).toISOString(), isler: [y4] }] });
    const yazim = [...b.sayi].reduce((n, [k, x]) => n + (k.startsWith('INSERT INTO plan_senaryo_yerlesimi ') ? x : 0), 0);
    assert.ok(yazim > 8, `motor yeniden koşmadı: dört iş ${String(yazim)} kez yazıldı`);
    assert.deepEqual(paylasilan(b.sayi), beklenen, 'motorun ikinci koşusu paylaşılan okumayı yinelemez');
  });
});
