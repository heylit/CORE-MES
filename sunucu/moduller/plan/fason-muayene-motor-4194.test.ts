import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { OnizlemeCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';

// 4298: bu dosya geçiş öncesi (eski kontrol modelli) emrin davranışını sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');

// 4194 a: rotadaki fason adımda kaynağında muayene seçiliyse sunucu motoru fasonun termininden sonra muayene süresi kadar da bekletir
// (muayene plana iş olarak girmez, kapasite aranmaz). Motor rotadaki fasonun süresini kendisi bilir; ona yalnız muayene payı gider.
// Ölçü iki iç adım arasındaki aralıktır: şimdiki saate bağlı değildir.
describe('plan (gerçek PostgreSQL): fason termini + kaynağında muayene süresi motorda (4194)', () => {
  const o = planTestOrtami();
  const GUN_MS = 86_400_000;

  const aralik = async (kontrol: { kontrolTuru: 'gkk' | 'kaynakta'; muayeneSuresiSaat?: number | null }): Promise<number> => {
    const { makineA, yoneticiId, denemeProjeId } = o.durum();
    const firma = (await o.vt().tx((db) => db.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason 4194', 'tedarikci', $1, true) RETURNING id", [yoneticiId])))!.id;
    const ic = (bilesenli: boolean) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...(bilesenli ? {} : { bilesenler: [] }) });
    const fason = o.yeniAdim({ kaynak: { tur: 'fason', id: firma }, terminGun: 2, ayarSuresiDk: null, birimSureDk: null, bilesenler: [], ...kontrol });
    const rev = await o.yururlugeAlinmisRota(await o.mamulAc(), [ic(true), fason, ic(false)]);
    const idler = (await o.tamam<{ isEmriIdleri: number[] }>(o.c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 10, teslim: null })).isEmriIdleri;
    const p = await o.taslaktaOner();
    const ilk = o.yer(p, idler[0]!), son = o.yer(p, idler.at(-1)!);
    return (Date.parse(son.baslangic) - Date.parse(ilk.bitis)) / GUN_MS;
  };

  test('GKK: ardıl termin kadar; kaynağında muayene 72 saat: termin + 3 gün; süre boşsa yalnız termin', async () => {
    const gkk = await aralik({ kontrolTuru: 'gkk' });
    assert.ok(gkk >= 2 - 1e-6 && gkk < 3, `GKK ardılı ${String(gkk)} gün sonra`);
    const muayeneli = await aralik({ kontrolTuru: 'kaynakta', muayeneSuresiSaat: 72 });
    assert.ok(muayeneli >= 5 - 1e-6 && muayeneli < 6, `muayeneli ardıl ${String(muayeneli)} gün sonra (termin 2 + muayene 3)`);
    const suresiz = await aralik({ kontrolTuru: 'kaynakta', muayeneSuresiSaat: null });
    assert.ok(suresiz >= 2 - 1e-6 && suresiz < 3, `süresiz muayenede ardıl ${String(suresiz)} gün sonra (yalnız termin)`);
  });

  // Emri açılmamış iş (yeni emir önizlemesi) rotadan kurulur (icAdimlar); muayene payı motora aynı yoldan gider. İki rotanın farkı
  // ölçülür: şimdiki saate bağlı değildir.
  test('yeni emir önizlemesi: kaynağında muayene 72 saat GKK\'ya göre 3 gün geç biter', async () => {
    const bitis = async (kontrol: { kontrolTuru: 'gkk' | 'kaynakta'; muayeneSuresiSaat?: number | null }): Promise<number> => {
      const { makineA, yoneticiId } = o.durum();
      const firma = (await o.vt().tx((db) => db.tek<{ id: number }>(
        "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason 4194 O', 'tedarikci', $1, true) RETURNING id", [yoneticiId])))!.id;
      const ic = (bilesenli: boolean) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...(bilesenli ? {} : { bilesenler: [] }) });
      const fason = o.yeniAdim({ kaynak: { tur: 'fason', id: firma }, terminGun: 2, ayarSuresiDk: null, birimSureDk: null, bilesenler: [], ...kontrol });
      const rev = await o.yururlugeAlinmisRota(await o.mamulAc(), [ic(true), fason, ic(false)]);
      const sorgu = new URLSearchParams({ revizyonId: String(rev), adet: '10', oncelik: '1' }).toString();
      const p = await o.tamam<OnizlemeCevabi>(o.c.planlama, 'GET', `/plan/onizle?${sorgu}`);
      assert.ok(p.odak.bitis, 'yeni emir yerleşir');
      return Date.parse(p.odak.bitis);
    };
    const gkk = await bitis({ kontrolTuru: 'gkk' });
    const muayeneli = await bitis({ kontrolTuru: 'kaynakta', muayeneSuresiSaat: 72 });
    const fark = (muayeneli - gkk) / GUN_MS;
    assert.ok(fark >= 3 - 1 / 24 && fark < 4, `muayeneli önizleme ${String(fark)} gün geç biter (muayene 3 gün)`);
  });

  // Hızlı dene (acil sipariş) deneme emri de rotadan kurulur (denemeIsleri); ardıl adım termin + muayene süresi bekler (Test1 4194-2).
  test('Hızlı dene: deneme emrinin ardılı GKK\'da termin kadar, kaynağında muayene 72 saatte termin + 3 gün sonra başlar', async () => {
    const aralikDeneme = async (ad: string, kontrol: { kontrolTuru: 'gkk' | 'kaynakta'; muayeneSuresiSaat?: number | null }): Promise<number> => {
      const { makineA, yoneticiId, denemeProjeId } = o.durum();
      const firma = (await o.vt().tx((db) => db.tek<{ id: number }>(
        "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason 4194 H', 'tedarikci', $1, true) RETURNING id", [yoneticiId])))!.id;
      const ic = (bilesenli: boolean) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...(bilesenli ? {} : { bilesenler: [] }) });
      const fason = o.yeniAdim({ kaynak: { tur: 'fason', id: firma }, terminGun: 2, ayarSuresiDk: null, birimSureDk: null, bilesenler: [], ...kontrol });
      const rev = await o.yururlugeAlinmisRota(await o.mamulAc(), [ic(true), fason, ic(false)]);
      // Hızlı dene plandaki ilk emrin rotasını dener: önceki emirler kapatılır ki bu rota denensin.
      await o.vt().tx((db) => db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE durum IN ('taslak', 'planli')"));
      await o.tamam(o.c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 10, teslim: null });
      let x = (await o.tamam<SenaryolarCevabi>(o.c.planlama, 'POST', '/plan/senaryolar', { ad })).senaryolar.find((y) => y.ad === ad)!;
      x = (await o.tamam<SenaryolarCevabi>(o.c.planlama, 'POST', `/plan/senaryolar/${x.id}/hizli`, { tur: 'acil', surum: x.surum })).senaryolar.find((y) => y.id === x.id)!;
      const deneme = (await o.planOku(x.id)).yerlesimler.filter((y) => y.isEmriId < 0).sort((a, c) => a.opNo - c.opNo);
      assert.equal(deneme.length, 2, 'deneme emrinin iki iç adımı yerleşir');
      return (Date.parse(deneme[1]!.baslangic) - Date.parse(deneme[0]!.bitis)) / GUN_MS;
    };
    const gkk = await aralikDeneme('Muayene 4194 G', { kontrolTuru: 'gkk' });
    assert.ok(gkk >= 2 - 1e-6 && gkk < 3, `GKK deneme ardılı ${String(gkk)} gün sonra`);
    const muayeneli = await aralikDeneme('Muayene 4194 K', { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 72 });
    assert.ok(muayeneli >= 5 - 1e-6 && muayeneli < 6, `muayeneli deneme ardılı ${String(muayeneli)} gün sonra (termin 2 + muayene 3)`);
  });
});
