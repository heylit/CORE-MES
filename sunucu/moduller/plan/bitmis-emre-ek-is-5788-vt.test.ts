import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { MotorYerlesimiCevabi, PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 5788: rotasındaki bütün işler bitmişse emrin siparişi motorun girdisinden düşer; elle eklenen iş (tamir, yeniden işleme, ek) hâlâ açıktır.
describe('plan (gerçek PostgreSQL): rotası bitmiş emrin ek işi (5788)', () => {
  const o = planTestOrtami();
  const { c, tamam, durum } = o;
  const oku = (emir: number) => o.vt().tx((db) => db.sorgu<{ id: number; n: number; tip: number; durum: string }>(
    'SELECT id, op_no AS n, operasyon_tipi_id AS tip, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [emir]));
  const ac = async (adimSayisi: number) => {
    const { makineA, denemeProjeId } = durum();
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, Array.from({ length: adimSayisi }, (_, i) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...(i === 0 ? {} : { bilesenler: [] }) })));
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null });
    return (await o.vt().tx((db) => db.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [k.isEmriIdleri[0]])))!.u;
  };
  const ekle = async (emir: number, tur = 'ek'): Promise<number> => {
    const l = await oku(emir), son = l.at(-1)!;
    const { emir: e } = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${String(emir)}`);
    await tamam(c.planlama, 'POST', `/adimli-emirler/${String(emir)}/ek-adim`, { surum: e.surum, oncekiOpNo: son.n, opNo: son.n + 5, ad: 'Ek iş', operasyonTipiId: son.tip,
      kaynak: { tur: 'makine', id: durum().makineB }, tur, aciklama: null, ayarSuresiDk: '30', birimSureDk: '1', terminGun: null });
    return (await oku(emir)).at(-1)!.id;
  };
  const say = async (emir: number) => {
    const { makineA, makineB } = durum(), vt = o.vt();
    const { id } = (await vt.tx((db) => db.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme operator'")))!;
    await vt.tx((db) => db.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT $1, istasyon_id FROM makine WHERE id = ANY($2::int[]) ON CONFLICT DO NOTHING', [id, [Number(makineA), Number(makineB)]]));
    const op = (await vt.tx((db) => kullaniciYukle(db, id)))!;
    const bekleyen = (await oku(emir)).find((x) => x.durum === 'bekliyor')!;
    // Ara durumu açılmamış üründe parça ham maddesiyle taşınır: iş başka istasyondaysa girdisi oraya konur.
    if (bekleyen.n % 1000 === 10 || bekleyen.n % 10 > 0) await o.girdiyiIstasyonaKoy(bekleyen.id, '5');
    await o.vt().tx((db) => emirBaslat(db, op, emir));
    await o.vt().tx((db) => emirSayim(db, op, emir, { tur: 'saglam', adet: 5 }, { ilkParca: 'gerekmez' }));
    await o.vt().tx((db) => emirBitir(db, op, emir));
  };
  const acikIs = async (ekler: number[], once: number[] = []) => {
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    assert.deepEqual(m.yerlesmeyen.filter((x) => ekler.includes(x.isEmriId)), []);
    const t = await o.taslaktaOner();
    for (const y of [m.yerlesimler, t.yerlesimler]) {
      for (const id of ekler) assert.ok(y.some((x) => x.isEmriId === id), `iş ${String(id)} yerleşmedi`);
      for (const id of once) assert.ok(!y.some((x) => x.isEmriId === id), 'bitmiş iş yeniden yerleşmez');
    }
    return m;
  };

  for (const adim of [1, 2]) test(`rotasının ${String(adim)} işi terminalden bitince ek iş yerleşir, elle taşınır ve bitirilir`, async () => {
    const emir = await ac(adim), ek = await ekle(emir);
    for (let i = 0; i < adim; i++) await say(emir);
    const l = await oku(emir);
    assert.deepEqual(l.map((x) => x.durum), [...Array.from({ length: adim }, () => 'tamam'), 'bekliyor']);
    await acikIs([ek], l.slice(0, adim).map((x) => x.id));
    const baslangic = ileriAn(1, 9).toISOString();
    const p = await tamam<PlanCevabi>(c.planlama, 'POST', '/plan/yerlestir', { taslak: null, isEmriId: ek, kaynak: { tur: 'makine', id: durum().makineB }, baslangic });
    assert.equal(p.yerlesimler.find((x) => x.isEmriId === ek)?.baslangic, baslangic);
    await say(emir);
    assert.ok((await oku(emir)).every((x) => x.durum === 'tamam'));
    assert.ok(!(await o.planOku()).yerlesimler.some((x) => l.some((y) => y.id === x.isEmriId)), 'bütün işleri biten emir plandan düşer');
  });

  test('tamir ve yeniden işleme işleri de yerleşir; ardışık ikisi sırayla', async () => {
    const emir = await ac(1), e1 = await ekle(emir, 'tamir'), e2 = await ekle(emir, 'rework');
    await say(emir);
    const m = await acikIs([e1, e2]);
    const yer = (id: number) => m.yerlesimler.find((x) => x.isEmriId === id)!;
    assert.ok(Date.parse(yer(e2).baslangic) >= Date.parse(yer(e1).bitis));
  });

  test('alt parçanın rotası bitmişse ona eklenen iş yerleşir, üst parça onu bekler', async () => {
    const { makineA, makineB, denemeProjeId } = durum();
    const a = (x = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...x });
    const altlar = [await o.kartAc('yarimamul'), await o.kartAc('yarimamul')];
    for (const x of altlar) await o.yururlugeAlinmisRota(x, [a()]);
    const rev = await o.yururlugeAlinmisRota(await o.mamulAc(), [a({ bilesenler: altlar.map((malzemeId) => ({ malzemeId, miktar: 1, fireYuzde: 0 })) })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const emir = (await o.vt().tx((db) => db.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [k.isEmriIdleri[0]])))!.u;
    const l = await oku(emir), altIs = l[0]!, kok = l.at(-1)!;
    const { emir: e } = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${String(emir)}`);
    await tamam(c.planlama, 'POST', `/adimli-emirler/${String(emir)}/ek-adim`, { surum: e.surum, oncekiOpNo: altIs.n, opNo: altIs.n + 5, ad: 'Ek iş', operasyonTipiId: altIs.tip,
      kaynak: { tur: 'makine', id: makineB }, tur: 'ek', aciklama: null, ayarSuresiDk: '30', birimSureDk: '1', terminGun: null });
    const ek = (await oku(emir)).find((x) => x.n === altIs.n + 5)!.id;
    await say(emir);
    assert.equal((await oku(emir)).find((x) => x.id === altIs.id)!.durum, 'tamam');
    const m = await acikIs([ek, kok.id], [altIs.id]);
    const yer = (id: number) => m.yerlesimler.find((x) => x.isEmriId === id)!;
    assert.ok(Date.parse(yer(kok.id).baslangic) >= Date.parse(yer(ek).bitis));
  });
});
