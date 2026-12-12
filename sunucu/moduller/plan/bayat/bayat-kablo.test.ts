import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { kullaniciYukle } from '../../kisiler/disari.ts';
import { emirBaslat, emirBitir, fasonDonusuKaydet } from '../../uretim-emirleri/disari.ts';
import { planTestOrtami } from '../plan-ortak.test.ts';

// 2319 (Test ön bakışı): S7 dinleyicileri sunucu/kablolama.ts'teki bağlarla kurulur. Bu testler dinleyiciyi doğrudan çağırmaz; olayı
// uretim-emirleri'nin gerçek komutu verir, işaret yalnız bağ kuruluysa yazılır (sunucu testleri kablolamayla yüklenir). Bağ kopukken
// iki test de kırmızıdır. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): S7 bağları kablolamadan', () => {
  const { c, vt, tamam, yeniAdim, isEmirleriAc, taslaktaOner, girdiyiIstasyonaKoy, durum } = planTestOrtami();
  const emriOf = async (isEmriId: number) =>
    (await vt().tx((db) => db.tek<{ id: number }>('SELECT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId])))!.id;
  const ileri = (ids: number[]) => vt().tx((db) => db.sorgu(
    `UPDATE plan_yerlesimi SET baslangic = baslangic + interval '1 day', bitis = bitis + interval '1 day' WHERE is_emri_id = ANY($1::int[])`, [ids]));
  const say = (neden: string, emirId: number) => vt().tx((db) => db.tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM plan_bayat_olayi WHERE neden = $1 AND uretim_emri_id = $2', [neden, emirId]));
  const canliyaAl = async () => {
    const p = await taslaktaOner();
    const o = (await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${p.taslak!.id}/onaya-gonder`, { surum: p.taslak!.surum }))
      .senaryolar.find((x) => x.id === p.taslak!.id)!;
    await tamam(c.mudur, 'POST', `/plan/senaryolar/${o.id}/canliya-al`, { surum: o.surum, cakismalariKabul: true });
  };

  test('BK-K1: emir bitti bağı: gerçek bitir komutu canlıda erken biten emri işaretler', async () => {
    const [i1] = await isEmirleriAc([yeniAdim()]);
    await canliyaAl();
    await ileri([i1!]);
    const e1 = await emriOf(i1!);
    await girdiyiIstasyonaKoy(i1!);
    await vt().tx(async (db) => {
      const k = (await kullaniciYukle(db, durum().yoneticiId))!;
      await emirBaslat(db, k, e1);
      await emirBitir(db, k, e1, 1);
    });
    assert.equal((await say('emir-bitti', e1))?.n, 1);
  });

  test('BK-K2: fason hareketi bağı: gerçek fason gidişi işaretlemez, dönüşü canlıdaki emri işaretler', async () => {
    const firma = (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme fasoncu 2319', tur: 'tedarikci', fason: true })).firma.id;
    const fasonAdim = yeniAdim({ ad: 'Deneme kaplama', kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 2 });
    const [f1, m1] = await isEmirleriAc([fasonAdim, yeniAdim()]);
    await canliyaAl();
    const e = await emriOf(m1!);
    assert.equal(await emriOf(f1!), e);
    const gidis = await tamam<{ hareketId: number }>(c.yonetici, 'POST', `/adimli-emirler/${e}/is-emirleri/${f1}/fason-gidis`, { adet: 10 });
    assert.ok(gidis.hareketId > 0);
    assert.equal((await say('fason-donusu', e))?.n, 0, 'gidiş işaretlemez');
    await vt().tx((db) => fasonDonusuKaydet(db, durum().yoneticiId, e, f1!, 10, 0));
    assert.equal((await say('fason-donusu', e))?.n, 1, 'dönüş işaretler');
  });

  // 4410: gidiş düzeltmesi kendi olayıyla gelir (fason hareketi olayı değil); canlıdaki emri dönüşle aynı nedenle işaretler, kaynak ters satırdır.
  test('BK-K3: fason gidişi düzeltme bağı: gerçek düzeltme canlıdaki emri işaretler; iş emri durumu değişmez', async () => {
    const firma = (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme fasoncu 4410', tur: 'tedarikci', fason: true })).firma.id;
    const fasonAdim = yeniAdim({ ad: 'Deneme kaplama', kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 2 });
    const [f1, m1] = await isEmirleriAc([fasonAdim, yeniAdim()]);
    await canliyaAl();
    const e = await emriOf(m1!);
    const gidis = await tamam<{ hareketId: number }>(c.yonetici, 'POST', `/adimli-emirler/${e}/is-emirleri/${f1}/fason-gidis`, { adet: 10 });
    const durum = () => vt().tx((db) => db.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [f1]));
    const once = await durum();
    const ters = await tamam<{ tersHareketId: number }>(c.yonetici, 'POST', `/adimli-emirler/${e}/is-emirleri/${f1}/fason-gidis/${gidis.hareketId}/duzelt`, { dogruAdet: 7, gerekce: 'Fazla yazıldı' });
    const isaret = await vt().tx((db) => db.tek<{ kaynak: number | null }>(
      "SELECT kaynak_id AS kaynak FROM plan_bayat_olayi WHERE neden = 'fason-donusu' AND uretim_emri_id = $1", [e]));
    assert.equal(isaret?.kaynak, ters.tersHareketId, 'düzeltme işaretler');
    assert.deepEqual(await durum(), once);
  });
});
