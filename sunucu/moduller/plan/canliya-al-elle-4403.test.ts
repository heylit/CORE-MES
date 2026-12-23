import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MotorYerlesimiCevabi, OnizlemeCevabi, PlanCevabi, PlanlanabilirlikCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaTaslagiCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 4403: canlıya almada yalnız planlamacının elle kararı "elle" yazılır (kilit, elle bölme, elle plan sırası); öteki işler motorun önerisidir.
// Canlıyı motorla okuyan yollar canlı sıra ve tezgâha sadık kalır, taslaktaki öneri hesabı elle olmayan işi yeniden yerleştirir. İstasyonun iki
// tezgâhı ve vardiyası uydurmadır (ORN: 08:00-17:00, her gün).
describe('plan (gerçek PostgreSQL): 4403 canlıya almada elle işareti', () => {
  const { c, tamam, yeniAdim, isEmirleriAc, durum } = planTestOrtami();
  type Op = { m: string; S: number; C: number };
  type Calisma = Record<string, unknown> & { dataVer: number; plan: (Record<string, unknown> & { ops: Record<string, Op> }) | null; w?: Record<string, unknown> };
  const calismaOku = async () => { const r = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi'); return { calisma: r.calisma as unknown as Calisma, surum: r.surum }; };
  const kaydet = async (k: Calisma, s: number | null) => (await tamam<{ kayit: { surum: number } }>(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: k, beklenenSurum: s })).kayit.surum;
  const planKur = async (surum: number) => {
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum, istek: { tur: 'plan-kur' } });
    for (let i = 0; i < 600; i++) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      if (d.durum === 'bitti') return d.cevap;
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      await new Promise((t) => { setTimeout(t, 100); });
    }
    return assert.fail('plan kurma sonucu gelmedi');
  };
  const planiKurVeKaydet = async () => {
    const { calisma, surum } = await calismaOku();
    const kur = await planKur(surum as number);
    if (kur.sonuc.tur !== 'plan-kur') return assert.fail('plan-kur');
    const dataVer = calisma.dataVer + 1;
    await kaydet({ ...calisma, dataVer, plan: { ...kur.sonuc.plan, dataVer, kaynak: 'sifir' } as unknown as Calisma['plan'] }, surum);
  };
  const taslakSurumu = async (taslak: number) => (await tamam<PlanCevabi>(c.planlama, 'GET', `/plan?taslak=${String(taslak)}`)).taslak!.surum;
  const canliyaAl = async (taslak: number) => {
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/onaya-gonder`, { surum: await taslakSurumu(taslak), not: null });
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/canliya-al`, { surum: await taslakSurumu(taslak), cakismalariKabul: true });
  };
  type Iz = { isEmriId: number; makineId: number | null; baslangic: Date; elleSira: number | null; elleKaynak: boolean; kilitli: boolean };
  const IZ = 'is_emri_id AS "isEmriId", makine_id AS "makineId", baslangic, elle_sira AS "elleSira", elle_kaynak AS "elleKaynak", kilitli';
  const canliIzi = async (idler: number[]) => durum().ortam!.sahip.sorgu<Iz>(`SELECT ${IZ} FROM plan_yerlesimi WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id`, [idler]);
  const taslakIzi = async (taslak: number, idler: number[]) => durum().ortam!.sahip.sorgu<Iz>(
    `SELECT ${IZ} FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[]) ORDER BY is_emri_id`, [taslak, idler]);
  const GUN_MS = 86_400_000;

  test('CE-4403: elle iz yok iki false; tezgâh rotanın ikinci tezgâhında kalır; canlı okuması sadık, taslak önerisi elle olmayanı taşır; kilit ve w.sira elle', async () => {
    const sahip = durum().ortam!.sahip;
    const merkez = (await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'RT-E43', ad: 'Deneme 4403', aciklama: null })).id;
    const ist = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'RT-E43', ad: 'Deneme 4403', isMerkeziId: merkez })).id;
    const mk1 = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'RT-E431', ad: 'Deneme 4403-1', istasyonId: ist })).id;
    const mk2 = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'RT-E432', ad: 'Deneme 4403-2', istasyonId: ist })).id;
    const vardiya = (await sahip.sorgu<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('ORN 4403', '08:00', '17:00') RETURNING id"))[0]!.id;
    await sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [merkez, vardiya]);
    const adim = () => yeniAdim({ kaynak: { tur: 'istasyon', id: ist }, ayarSuresiDk: 30, birimSureDk: 10 });
    const [i1] = await isEmirleriAc([adim()], 10) as [number];
    const [i2] = await isEmirleriAc([adim()], 10) as [number];
    const idler = [i1, i2];
    await planiKurVeKaydet();
    const ops = Object.entries((await calismaOku()).calisma.plan!.ops).filter(([, r]) => r.m === String(mk1) || r.m === String(mk2));
    assert.deepEqual(ops.map(([, r]) => r.m).sort(), [String(mk1), String(mk2)].sort(), 'Kokpit iki işi istasyonun iki tezgâhına koyar');

    // Elle hiçbir şey yapılmamış çalışma canlıya alınınca bütün yerleşimler motorun önerisidir; ikinci tezgâhtaki iş orada kalır (Risk k2).
    const y1 = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Deneme 4403 a', calismaSurumu: (await calismaOku()).surum });
    assert.equal(y1.yazilan, 2);
    await canliyaAl(y1.taslak.id);
    const canli = await canliIzi(idler);
    assert.deepEqual(canli.map((x) => [x.elleSira, x.elleKaynak, x.kilitli]), [[null, false, false], [null, false, false]], 'elle iz yok: elle_sira boş, elle_kaynak false');
    assert.deepEqual(canli.map((x) => String(x.makineId)).sort(), ops.map(([, r]) => r.m).sort(), 'tezgâhlar Kokpit\'tekidir (rotanın ikinci tezgâhı dahil)');

    // Canlıyı motorla okuyan yollar canlı sıra ve tezgâha sadıktır (Risk k1): iki gün ileri alınan canlı iş motor yerleşiminde de oradadır.
    await sahip.sorgu(`UPDATE plan_yerlesimi SET baslangic = baslangic + interval '2 days', bitis = bitis + interval '2 days' WHERE is_emri_id = ANY($1::int[])`, [idler]);
    const ileri = await canliIzi(idler);
    const motor = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    for (const x of ileri) {
      const m = motor.yerlesimler.find((y) => y.isEmriId === x.isEmriId)!;
      assert.deepEqual([m.kaynak, Date.parse(m.baslangic)], [{ tur: 'makine', id: x.makineId }, x.baslangic.getTime()], `iş ${String(x.isEmriId)} canlıdaki yerinde`);
    }
    const pl = await tamam<PlanlanabilirlikCevabi>(c.planlama, 'GET', '/plan/planlanabilirlik');
    const emirler = (await sahip.sorgu<{ id: number }>('SELECT DISTINCT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[])', [idler])).map((x) => x.id);
    assert.deepEqual(pl.emirler.filter((e) => emirler.includes(Number(e.uretimEmriId))), [], 'canlıdaki iş planlanamayan sayılmaz');

    // Taslağın öneri hesabı (onerUygula) elle olmayan işi yeniden yerleştirir, elle kaynaklı ve elle sıralı işi yerinde bırakır.
    const ad = 'Deneme 4403 oneri';
    const s = (await tamam<SenaryolarCevabi>(c.planlama, 'POST', '/plan/senaryolar', { ad })).senaryolar.find((x) => x.ad === ad)!;
    await sahip.sorgu('UPDATE plan_senaryo_yerlesimi SET elle_sira = 1, elle_istasyon_id = $3, elle_kaynak = true WHERE senaryo_id = $1 AND is_emri_id = $2', [s.id, i1, ist]);
    const once = await taslakIzi(s.id, idler);
    await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${String(s.id)}/hizli`, { tur: 'oncelik', surum: s.surum });
    const sonra = await taslakIzi(s.id, idler);
    assert.deepEqual([sonra[0]!.makineId, sonra[0]!.baslangic.getTime()], [once[0]!.makineId, once[0]!.baslangic.getTime()], 'elle iş yerinde');
    assert.ok(sonra[1]!.baslangic.getTime() < once[1]!.baslangic.getTime() - GUN_MS, 'elle olmayan iş öneriyle öne alınır');

    // Kilit iki işareti de, elle plan sırası (w.sira) yalnız sırayı elle yapar.
    const { calisma, surum } = await calismaOku();
    const [kilitli, sirali] = [ops.find(([, r]) => r.m === String(mk1))!, ops.find(([, r]) => r.m === String(mk2))!];
    const isi = (id: string) => id.slice(0, id.lastIndexOf('.'));
    const yeni = await kaydet({ ...calisma, locks: { [kilitli[0]]: { m: kilitli[1].m, S: kilitli[1].S } }, w: { ...calisma.w, sira: [isi(sirali[0])] } }, surum);
    const y2 = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Deneme 4403 b', calismaSurumu: yeni });
    const iz = new Map((await taslakIzi(y2.taslak.id, idler)).map((x) => [String(x.makineId), x]));
    const k = iz.get(String(mk1))!;
    const q = iz.get(String(mk2))!;
    assert.deepEqual([k.elleSira !== null, k.elleKaynak, k.kilitli], [true, true, true], 'kilitli iş: sıra ve tezgâh elle, sabit');
    assert.deepEqual([q.elleSira !== null, q.elleKaynak, q.kilitli], [true, false, false], 'w.sira emri: yalnız sıra elle');

    // 4818: istasyonda elle sıradaki iş sırasıyla ve tezgâhıyla planlamacının kararıdır, kilitlenmez; listesindeki tezgâhta değilse elle sayılmaz.
    const c3 = await calismaOku();
    const s3 = await kaydet({ ...c3.calisma, locks: {}, w: { ...c3.calisma.w, sira: [], istSira: { [mk2]: [sirali[0], kilitli[0]] } } }, c3.surum);
    const y4 = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Deneme 4818', calismaSurumu: s3 });
    const iz4 = new Map((await taslakIzi(y4.taslak.id, idler)).map((x) => [String(x.makineId), [x.elleSira !== null, x.elleKaynak, x.kilitli]]));
    assert.deepEqual([iz4.get(String(mk2)), iz4.get(String(mk1))], [[true, true, false], [false, false, false]]);

    // Elle bölme planlamacının tezgâh kararıdır: payları elle_kaynak taşır, sırası elle değildir.
    const c2 = await calismaOku();
    await kaydet({ ...c2.calisma, locks: {}, w: { ...c2.calisma.w, sira: [], istSira: {} }, elleBol: { [kilitli[0]]: [{ adet: 5, m: String(mk1) }, { adet: 5, m: String(mk2) }] } }, c2.surum);
    await planiKurVeKaydet();
    const y3 = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Deneme 4403 c', calismaSurumu: (await calismaOku()).surum });
    const paylar = await sahip.sorgu<{ elleSira: number | null; elleKaynak: boolean; makineId: number }>(
      `SELECT p.elle_sira AS "elleSira", p.elle_kaynak AS "elleKaynak", p.makine_id AS "makineId" FROM plan_senaryo_yerlesim_parcasi p
       WHERE p.senaryo_id = $1 AND p.is_emri_id = ANY($2::int[]) ORDER BY p.parca_no`, [y3.taslak.id, idler]);
    assert.deepEqual(paylar.map((x) => [x.makineId, x.elleSira, x.elleKaynak]), [[mk1, null, true], [mk2, null, true]], 'elle bölünen işin payları');

    // Canlı okuyan yollar canlı yeri okur (Risk k1): istasyonun vardiyası kalkınca motor işi yeniden yerleştiremezdi; canlıdaki yerinde kalır,
    // planlanamayan sayılmaz ve emir önizlemesinin "önce" planı canlı işleri canlı saatinde taşır.
    await sahip.sorgu('DELETE FROM vardiya_matrisi WHERE is_merkezi_id = $1', [merkez]);
    const vardiyasiz = await tamam<PlanlanabilirlikCevabi>(c.planlama, 'GET', '/plan/planlanabilirlik');
    assert.deepEqual(vardiyasiz.emirler.filter((e) => emirler.includes(Number(e.uretimEmriId))), [], 'canlıdaki iş vardiyasız da planlanamayan sayılmaz');
    const rev = (await sahip.sorgu<{ r: number }>('SELECT DISTINCT kaynak_rota_revizyonu_id AS r FROM uretim_emri WHERE id = ANY($1::int[])', [emirler]))[0]!.r;
    const on = await tamam<OnizlemeCevabi>(c.planlama, 'GET', `/plan/onizle?${new URLSearchParams({ revizyonId: String(rev), adet: '2', oncelik: '3' }).toString()}`);
    const canliSon = Math.max(...(await sahip.sorgu<{ b: Date }>('SELECT bitis AS b FROM plan_yerlesimi WHERE is_emri_id = ANY($1::int[])', [idler])).map((x) => x.b.getTime()));
    assert.ok(on.once.sonBitis !== null && Date.parse(on.once.sonBitis) >= canliSon, `önizlemenin önce planı canlı işleri taşır: ${String(on.once.sonBitis)}`);
  });

  test('CE-4403-2: canlı okumada rotadaki tezgâh rota istasyonuyla elle kalır, rota dışındaki tezgâhtaki iş (başka istasyon) serbest kalır', async () => {
    const sahip = durum().ortam!.sahip;
    const merkez = (await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'RT-F43', ad: 'Deneme 4403 F', aciklama: null })).id;
    const ist = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'RT-F43A', ad: 'Deneme 4403 FA', isMerkeziId: merkez })).id;
    const ist2 = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'RT-F43B', ad: 'Deneme 4403 FB', isMerkeziId: merkez })).id;
    await tamam(c.yonetici, 'POST', '/makineler', { kod: 'RT-F431', ad: 'Deneme 4403 F1', istasyonId: ist });
    const aday = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'RT-F432', ad: 'Deneme 4403 F2', istasyonId: ist2 })).id;
    const disari = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'RT-F433', ad: 'Deneme 4403 F3', istasyonId: ist2 })).id;
    const vardiya = (await sahip.sorgu<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('ORN 4403 F', '08:00', '17:00') RETURNING id"))[0]!.id;
    await sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [merkez, vardiya]);
    const adim = () => yeniAdim({ kaynak: { tur: 'istasyon', id: ist }, ayarSuresiDk: 30, birimSureDk: 10, adaylar: [{ kaynak: { tur: 'makine', id: aday }, ayarSuresiDk: 30, birimSureDk: 10 }] });
    const [i1] = await isEmirleriAc([adim()], 10) as [number];
    const [i2] = await isEmirleriAc([adim()], 10) as [number];
    await planiKurVeKaydet();
    const y = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Deneme 4403 F', calismaSurumu: (await calismaOku()).surum });
    await canliyaAl(y.taslak.id);
    assert.deepEqual((await canliIzi([i1, i2])).map((x) => x.elleSira), [null, null]);
    // i1 rotanın aday tezgâhında (başka istasyon), i2 rotada olmayan tezgâhta; ikisi de iki gün ileride.
    await sahip.sorgu(`UPDATE plan_yerlesimi SET makine_id = CASE is_emri_id WHEN $1 THEN $3::int ELSE $4::int END, kisi_id = NULL,
      baslangic = date_trunc('day', now()) + interval '2 days 9 hours', bitis = date_trunc('day', now()) + interval '2 days 11 hours' WHERE is_emri_id IN ($1, $2)`, [i1, i2, aday, disari]);
    const canli = new Map((await canliIzi([i1, i2])).map((x) => [x.isEmriId, x]));
    const motor = new Map((await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi')).yerlesimler.map((x) => [x.isEmriId, x]));
    assert.deepEqual([motor.get(i1)!.kaynak, Date.parse(motor.get(i1)!.baslangic)], [{ tur: 'makine', id: aday }, canli.get(i1)!.baslangic.getTime()], 'rotadaki aday tezgâh: rota istasyonuyla elle, yerinde');
    const i2y = motor.get(i2);
    assert.ok(i2y === undefined || !(i2y.kaynak.tur === 'makine' && i2y.kaynak.id === disari && Date.parse(i2y.baslangic) === canli.get(i2)!.baslangic.getTime()),
      'rota dışındaki tezgâh başka istasyonda: istasyonu değişmiş sayılır, motor yeniden yerleştirir');
    // Canlıda yerleşimi duran ama planlama bağlamında olmayan iş (emri iptal): canlı okuması onu atlar, okumalar hata vermez.
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)", [i2]);
    assert.equal((await canliIzi([i2])).length, 1, 'iptal emrin canlı yerleşimi duruyor');
    const sonra = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    assert.equal(sonra.yerlesimler.some((x) => x.isEmriId === i2), false);
    await tamam<PlanlanabilirlikCevabi>(c.planlama, 'GET', '/plan/planlanabilirlik');
  });
});
