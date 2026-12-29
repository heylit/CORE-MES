import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { DEGISIMLER, eskiRotaAraci } from './eski-rota-ortak.test.ts';
import { kaynakOku } from './planlama-servis.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

type Op = { m: string; S: number; C: number; job?: string };
type UrunKaydi = { id: string; asil?: string; netKg?: number; rota: { k: string; asilK?: string; opNo?: number }[] };

// 5528: Kokpit, canlı plan ve taslak eski rotalı emri aynı adımlarla görür; motorun rota kaydı ("<ürün>~<revizyon>") emir kapanınca düşer.
describe('Kokpit (gerçek PostgreSQL): eski rotalı emir (5528)', () => {
  const o = taslaktanCanliyaOrtami(), r = eskiRotaAraci(o.planOrtami);
  const { c, vt, tamam, calismaOku, planla, tasi, yayinla, gorulen, taslagim } = o;
  before(() => r.sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, i FROM rol r, unnest(ARRAY['uretim-emirleri.duzenle','uretim-emirleri.adim-yaz','plan.kilitle']) i WHERE r.kod = 'planlama_proje' ON CONFLICT DO NOTHING"));
  afterEach(() => o.temizle());
  const urunler = async () => ((await calismaOku()).calisma['D'] as { urunler: UrunKaydi[] }).urunler;
  // Emrin adımları rota sırasıyla: tezgâh, planın saatinden başlangıç ve bitiş.
  const adimlari = async (emir: number, ops?: Record<string, Op>) => {
    const { calisma } = await calismaOku();
    const D = calisma['D'] as { urunler: UrunKaydi[]; siparisler: { id: string; urun: string }[] };
    const urun = D.siparisler.find((s) => s.id === String(emir))!.urun;
    const l = ops ?? calisma.plan!.ops;
    return D.urunler.find((u) => u.id === urun)!.rota.map((x) => { const y = l[`${String(emir)}.${x.k}`]; return y === undefined ? null : [y.m, Number(y.S.toFixed(4)), Number(y.C.toFixed(4))]; });
  };

  for (const d of DEGISIMLER) test(`plan yeniden kurulunca adımlar yerinde, canlıya alınınca aynı saatte: ${d}`, async () => {
    const { urun, rev } = await r.urunAc();
    const { emir, isler } = await r.emirAc(rev);
    await planla();
    const once = await adimlari(emir);
    assert.deepEqual(once.map((x) => Math.round((x![2]! as number - (x![1]! as number)) * 60)), [60, 120, 180]);
    await r.degistir(urun, rev, d);
    await yayinla({ calismaSurumu: await planla() });
    assert.deepEqual(await adimlari(emir), once);
    const p = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
    const D = (await calismaOku()).calisma['D'] as { meta: { baslangic: string } }, sifir = Date.parse(`${D.meta.baslangic}T00:00:00+03:00`);
    assert.deepEqual(isler.map((id) => { const y = p.yerlesimler.find((x) => x.isEmriId === id)!; return [String(y.kaynak.id), Number(((Date.parse(y.baslangic) - sifir) / 3_600_000).toFixed(2)), Number(((Date.parse(y.bitis) - sifir) / 3_600_000).toFixed(2))]; }),
      once.map((x) => [x![0], Number((x![1] as number).toFixed(2)), Number((x![2] as number).toFixed(2))]));
  });

  test('elle taşınan adım, rota değiştikten sonra yazılan taslakta ve canlıda bıraktığı yerdedir', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir, isler } = await r.emirAc(rev);
    await yayinla({ calismaSurumu: await planla() });
    const ikinci = `${String(emir)}.${(await urunler()).find((u) => u.id === String(urun))!.rota[1]!.k}`;
    const S = Math.ceil((await adimlari(emir))[1]![1] as number) + 30;
    await tasi(ikinci, o.makineA(), S);
    await r.degistir(urun, rev, 'basa');
    await planla();
    await tasi(ikinci, o.makineA(), S);
    const t = (await taslagim()).taslak as unknown as { calisma?: { plan: { ops: Record<string, Op> } } };
    if (t.calisma !== undefined) assert.equal(t.calisma.plan.ops[ikinci]!.S, S);
    await yayinla(await gorulen());
    const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((x) => x.isEmriId === isler[1])!;
    const D = (await calismaOku()).calisma['D'] as { meta: { baslangic: string } };
    assert.equal((Date.parse(y.baslangic) - Date.parse(`${D.meta.baslangic}T00:00:00+03:00`)) / 3_600_000, S);
  });

  test('güncellenmiş emirde yeni rotada olmayan süren adım Kokpit\'te tezgâhı tutar, sonraki onu bekler', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await r.baslat(emir, 10);
    await r.degistir(urun, rev, 'ilk-cikti');
    await r.guncelle(emir);
    await planla();
    const { calisma } = await calismaOku();
    const ek = calisma['ekAdimlar'] as { m: string; from: number; to: number; baslik: string }[];
    assert.equal(ek.length, 1);
    assert.ok(ek[0]!.baslik.endsWith('OP 10'), ek[0]!.baslik);
    assert.ok(Math.abs((ek[0]!.to - ek[0]!.from) * 60 - 60) < 16, JSON.stringify(ek));
    const l = await adimlari(emir);
    assert.ok((l[0]![1] as number) >= ek[0]!.to - 1e-3, JSON.stringify([l, ek]));
  });

  test('rota kaydı ağırlığı üründen alır, adımın üründeki karşılığını ve kendi numarasını taşır; emir bitince düşer', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await planla();
    const { calisma, surum } = await calismaOku();
    const D = calisma['D'] as { urunler: UrunKaydi[] };
    await o.calismaKaydet({ ...calisma, D: { ...D, urunler: D.urunler.map((u) => (u.id === String(urun) ? { ...u, netKg: 2.5 } : u)) } } as typeof calisma, surum);
    await r.degistir(urun, rev, 'ilk-cikti');
    await planla();
    const kimlik = `${String(urun)}~${String(rev)}`;
    const kayit = (await urunler()).find((u) => u.id === kimlik)!, asil = (await urunler()).find((u) => u.id === String(urun))!;
    assert.deepEqual([kayit.asil, kayit.netKg, asil.asil, asil.netKg], [String(urun), 2.5, undefined, 2.5]);
    assert.deepEqual(kayit.rota.map((x) => [x.opNo, x.asilK]), [[10, undefined], [20, asil.rota[0]!.k], [30, asil.rota[1]!.k]]);
    await r.sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 10, baslama = now(), bitis = now() WHERE uretim_emri_id = $1", [emir]);
    await r.sahip().sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [emir]);
    await planla();
    assert.equal((await urunler()).some((u) => u.id === kimlik), false);
  });

  test('rotayı okuyamayan kişi de aynı adımı çalışıyor görür', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await r.degistir(urun, rev, 'ilk-cikti');
    await r.baslat(emir, 20);
    const oku = async (islemler: readonly string[]) => {
      const { emirler } = (await vt().okumaTx((db) => kaynakOku(db, { id: 1, ad: 'Deneme', islemler: [...islemler] } as Kullanici))).durum as unknown as { emirler: { opStatus: Record<string, string> } };
      return Object.entries(emirler.opStatus).filter(([k]) => k.startsWith(`${String(emir)}|`));
    };
    const yetkili = await oku(ISLEMLER);
    assert.deepEqual(yetkili, [[`${String(emir)}|root|2`, 'calisiyor']]);
    assert.deepEqual(await oku(ISLEMLER.filter((i) => i !== 'sayfa.recete-rota' && !i.startsWith('rota.'))), yetkili);
  });

  test('sorgu sayısı eski rotalı emir sayısıyla büyümez', async () => {
    const say = async () => {
      let n = 0;
      await vt().okumaTx((db) => kaynakOku(new Proxy(db, { get: (h, ad, al) => {
        const f = Reflect.get(h, ad, al) as unknown;
        return typeof f !== 'function' ? f : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (f as (...y: unknown[]) => unknown).apply(h, x); };
      } }) as Db, { id: 1, ad: 'Deneme', islemler: [...ISLEMLER] } as Kullanici));
      return n;
    };
    const kur = async () => { const { urun, rev } = await r.urunAc(); await r.emirAc(rev); await r.degistir(urun, rev, 'ortaya'); };
    await kur();
    const bir = await say();
    for (let i = 0; i < 4; i += 1) await kur();
    assert.equal(await say(), bir);
  });

  test('ürünün eski ve yeni rotalı emirleri aynı çalışmada kendi rotalarıyla durur', async () => {
    const { urun, rev } = await r.urunAc();
    const eski = (await r.emirAc(rev)).emir, yeniRev = await r.revizyonAc(urun, rev, (e) => [...e, { ...r.adim('B', 5, { bilesenler: [] }), opNo: null } as AdimGirdisi]);
    const yeni = (await r.emirAc(yeniRev)).emir;
    await planla();
    assert.deepEqual([(await adimlari(eski)).length, (await adimlari(yeni)).length], [3, 4]);
  });
});
