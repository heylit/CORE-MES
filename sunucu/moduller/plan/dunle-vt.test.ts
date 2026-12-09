import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { DunkuPlanCevabi } from '#paylasilan/sozlesme/plan-dunle.ts';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { canliyaAlmaEtkisi } from './dunle-kurallar.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import * as sorgular from './sorgular.ts';

// 4236 K4: seçilen andaki onaylı yer onaylı plan geçmişinden kurulur; aradaki canlıya alma, yerini değiştirdiği işlerle ve taslağın
// değişiklik satırlarıyla gelir. Gerçek canlıya alma yoluyla (taslak, onaya gönder, canlıya al); veri uydurmadır.
describe('plan (gerçek PostgreSQL): dünle karşılaştır', () => {
  const { c, istek, tamam, kisiEkle, girisCerezi, yeniAdim, isEmirleriAc, planOku, yer, tg, taslaktaOner, durum } = planTestOrtami();
  const gonder = async (id: number, surum: number, sahip = c.planlama) => {
    const s = (await tamam<SenaryolarCevabi>(sahip, 'GET', '/plan/senaryolar')).senaryolar.find((x) => x.id === id);
    if (s?.durum === 'onayda') return s.surum;
    return (await tamam<SenaryolarCevabi>(sahip, 'POST', `/plan/senaryolar/${id}/onaya-gonder`, { surum })).senaryolar.find((x) => x.id === id)!.surum;
  };
  let ortam: TestVeritabani | undefined;
  let makineA = 0;
  let makineB = 0;
  before(() => { ({ ortam, makineA, makineB } = durum()); });
  const sahip = () => ortam!.sahip;
  const vtSimdi = async () => (await sahip().tek<{ an: string }>("SELECT to_json(clock_timestamp()) #>> '{}' AS an"))!.an;
  const canliyaAl = async (p: PlanCevabi) => {
    await tamam<SenaryolarCevabi>(c.mudur, 'POST', `/plan/senaryolar/${p.taslak!.id}/canliya-al`, { surum: await gonder(p.taslak!.id, p.taslak!.surum), cakismalariKabul: true });
    return p.taslak!.id;
  };
  const dunku = (an: string) => tamam<DunkuPlanCevabi>(c.planlama, 'GET', `/plan/planlama-calismasi/dunku-plan?an=${encodeURIComponent(an)}`);

  test('taşınan işin seçilen andaki yeri eski makinede, bugünkü yeri yenisinde; canlıya alma kişi ve taşıma satırıyla gelir', async () => {
    const [ie] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: makineA } })]);
    await canliyaAl(await taslaktaOner());
    // 248 a: iş 4 saatin dışına alınır (yerinde güncelleme; yazma anı değişmez).
    await sahip().sorgu("UPDATE plan_yerlesimi SET baslangic = baslangic + interval '1 day', bitis = bitis + interval '1 day' WHERE is_emri_id = $1", [ie]);
    const ilk = yer(await planOku(), ie!);
    const an = await vtSimdi();

    let p = await taslaktaOner();
    p = await tamam<PlanCevabi>(c.planlama, 'POST', `/plan/is-emirleri/${ie!}/tasi`, {
      taslak: tg(p), kaynak: { tur: 'makine', id: makineB }, baslangic: new Date(Date.parse(ilk.baslangic) + 24 * 3600_000).toISOString(),
    });
    const senaryo = await canliyaAl(p);

    const d = await dunku(an);
    assert.equal(d.kayitVar, true);
    const is = d.isler.find((x) => x.isEmriId === ie);
    assert.ok(is, 'iş listede');
    assert.deepEqual(is.once?.kaynak, { tur: 'makine', id: makineA });
    assert.equal(Date.parse(is.once!.baslangic), Date.parse(ilk.baslangic));
    assert.deepEqual(is.canli?.kaynak, { tur: 'makine', id: makineB });
    const alma = d.canliyaAlmalar.find((x) => x.senaryoId === senaryo);
    assert.ok(alma, 'canlıya alma listede');
    assert.ok(alma.isEmriIdleri.includes(ie!), 'yerini değiştirdiği işler arasında');
    assert.ok(alma.kisi !== null && alma.kisi.length > 0, 'canlıya alan kişinin adı');
    assert.ok(alma.degisiklikler.some((x) => x.tur === 'tasi' && x.isEmriIdleri.includes(ie!)), 'taşıma satırı');
    assert.ok(Date.parse(alma.zaman) > Date.parse(an));

    // Test bakışı 5: ikinci bir canlıya alma (iş geri taşınır) öncekinin değişiklik satırlarına karışmaz.
    const ikinciAn = await vtSimdi();
    let p2 = await taslaktaOner();
    p2 = await tamam<PlanCevabi>(c.planlama, 'POST', `/plan/is-emirleri/${ie!}/tasi`, { taslak: tg(p2), kaynak: { tur: 'makine', id: makineA }, baslangic: ilk.baslangic });
    const senaryo2 = await canliyaAl(p2);
    const iki = await dunku(an);
    const alma1 = iki.canliyaAlmalar.find((x) => x.senaryoId === senaryo), alma2 = iki.canliyaAlmalar.find((x) => x.senaryoId === senaryo2);
    assert.deepEqual(alma1?.degisiklikler, alma.degisiklikler, 'ilk canlıya almanın satırları değişmedi');
    assert.ok(alma2 && alma2.degisiklikler.length > 0 && alma2.degisiklikler.length === (await dunku(ikinciAn)).canliyaAlmalar[0]?.degisiklikler.length);
    assert.deepEqual(iki.isler.find((x) => x.isEmriId === ie)?.canli?.kaynak, { tur: 'makine', id: makineA });

    // Canlıya almadan sonraki an: iş yerinde, aradaki canlıya alma yok.
    const sonra = await dunku(await vtSimdi());
    assert.deepEqual(sonra.isler.find((x) => x.isEmriId === ie)?.once?.kaynak, { tur: 'makine', id: makineA });
    assert.equal(sonra.canliyaAlmalar.some((x) => x.senaryoId === senaryo || x.senaryoId === senaryo2), false);
  });

  test('geçmişin başından önceki an: kayıt yok, liste boş', async () => {
    const d = await dunku('2000-01-01T00:00:00Z');
    assert.equal(d.kayitVar, false);
    assert.deepEqual([d.isler, d.canliyaAlmalar, d.defter], [[], [], []]);
    // Test bakışı 6: panel "geçmiş ... tarihinden beri" cümlesini kayıt başından kurar.
    assert.ok(d.kayitBasi !== null && Date.parse(d.kayitBasi) > Date.parse('2000-01-01T00:00:00Z'), 'kayıt başı');
  });

  test('defter en yeni 500 neden satırıyla sınırlı; kesilme işaretlenir, reddedilen satır gelmez', async () => {
    const an = await vtSimdi();
    await sahip().sorgu(
      `INSERT INTO plan_degisiklik_defteri (olay, bekleyen_id, ne, kisi_id)
       SELECT CASE WHEN i % 100 = 0 THEN 'reddedildi' ELSE 'uygulandi' END, 'ORN-b' || i, 'ORN değişiklik ' || i, (SELECT min(id) FROM kisi)
         FROM generate_series(1, 520) AS i`,
    );
    const d = await dunku(an);
    assert.equal(d.defterKesildi, true);
    assert.equal(d.defter.length, 500);
    assert.equal(d.defter.at(-1)?.ne, 'ORN değişiklik 520', 'en yeni satır kalır');
    assert.equal(d.defter[0]?.ne, 'ORN değişiklik 16', 'en eski 15 neden satırı düşer');
    assert.equal(d.defter.some((x) => x.olay === 'reddedildi'), false);
    assert.equal((await dunku(await vtSimdi())).defterKesildi, false);
  });

  // Test bakışı 4: defter ayrıntısı bugünkü defter ucuyla aynı süzülür; para ayrıntısı maliyet okumayana boş.
  test('para olayının defter ayrıntısı maliyet okumayana boş, okuyana tutarıyla', async () => {
    const kisi = async (ad: string, islemler: string[]) => {
      const rol = await sahip().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${ad}`]);
      for (const islem of islemler) await sahip().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol!.id, islem]);
      await kisiEkle(ad, rol!.id);
      return girisCerezi(ad);
    };
    const okur = await kisi('dunle_okur', ['plan.planlama-oku', 'plan.oku']);
    const maliyetci = await kisi('dunle_maliyet', ['plan.planlama-oku', 'plan.oku', 'finans.maliyet-oku']);
    const an = await vtSimdi();
    await sahip().sorgu(
      "INSERT INTO plan_degisiklik_defteri (olay, bekleyen_id, ne, ayrinti, kisi_id) VALUES ('uygulandi', 'ORN-p', 'Tezgâh saat maliyeti değişti', 'ORN-T1: 400 → 450 TL/sa', (SELECT min(id) FROM kisi))",
    );
    const ayrinti = async (cerez: string) => (await tamam<DunkuPlanCevabi>(cerez, 'GET', `/plan/planlama-calismasi/dunku-plan?an=${encodeURIComponent(an)}`))
      .defter.find((x) => x.bekleyenId === 'ORN-p')?.ayrinti;
    assert.equal(await ayrinti(okur), '');
    assert.equal(await ayrinti(maliyetci), 'ORN-T1: 400 → 450 TL/sa');
  });

  test('gelecekteki an: 400, plan okunmaz', async () => {
    const r = await istek(c.planlama, 'GET', `/plan/planlama-calismasi/dunku-plan?an=${encodeURIComponent('2099-01-01T00:00:00Z')}`);
    assert.equal(r.statusCode, 400, r.body);
  });

  // 300 iş x 200 canlıya alma (60 bin geçmiş satırı) seçilen andan sonra: satırların hepsi doğru okunur. Süre (hedef 300 ms, plan 4236 K4)
  // yalnız çıktıya yazılır, doğrulanmaz: duvar saati yük altındaki makinede kararsızdır (Test bakışı önerisi).
  test('60 bin geçmiş satırında seçilen andan sonraki satırlar ve canlıya alma etkisi doğru okunur; süre çıktıya yazılır', async () => {
    const ids = Array.from({ length: 300 }, (_, i) => 900_001 + i);
    await sahip().sorgu(
      `INSERT INTO plan_canli_gecmisi (tablo, islem, is_emri_id, plan_surumu, satir, zaman)
       SELECT 'yerlesim', 'silme', ie, a, jsonb_build_object('makine_id', 1 + a % 3, 'kisi_id', NULL,
              'baslangic', t + interval '1 hour', 'bitis', t + interval '3 hours', 'yazma', t - interval '10 minutes'), t
         FROM unnest($1::int[]) AS ie, generate_series(1, 200) AS a,
              LATERAL (SELECT timestamptz '2035-01-01 00:00+00' + a * interval '10 minutes' AS t) z`,
      [ids],
    );
    await sahip().sorgu('ANALYZE plan_canli_gecmisi');
    const an = '2035-01-01T00:00:00Z';
    const sureler: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const gecmis = await sorgular.canliGecmisiSonra(sahip(), ids, an);
      const simdiki = await sorgular.canliHamYerleri(sahip(), ids);
      const etki = canliyaAlmaEtkisi(gecmis, simdiki);
      sureler.push(performance.now() - t0);
      assert.equal(gecmis.length, 60_000);
      assert.ok(etki.size >= 200, 'her canlıya alma işleri oynatmış');
    }
    const orta = sureler.sort((a, b) => a - b)[1]!;
    process.stdout.write(`# dunle 60 bin satir: ${orta.toFixed(0)} ms (hedef 300)\n`);
    // Olağan durum: dünden beri on canlıya alma (seçilen andan sonra 3 bin satır).
    const t1 = performance.now();
    const son = await sorgular.canliGecmisiSonra(sahip(), ids, '2035-01-02T07:40:00Z');
    canliyaAlmaEtkisi(son, await sorgular.canliHamYerleri(sahip(), ids));
    process.stdout.write(`# dunle son on canliya alma (${son.length} satir): ${(performance.now() - t1).toFixed(0)} ms\n`);
  });
});
