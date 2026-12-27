import assert from 'node:assert/strict';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5027: birimi dört haneli parça (0,3333 kg) fasona parça parça gidip döner. Dokuz parça 3,000 kg'dır; miktar toplamların farkıyla yazılır,
// küsurat sağlam parçada kalır: hiçbir adet firmada kalmaz, sonraki adım gelenin hepsini sayar. K numaraları kabul maddeleridir.
export function kesirliFasonOrtami(vt: string) {
  const t = fasonOrtami(vt);
  const { o, istek, isKur, say, tamamla, firmada, stokOzeti } = t;
  const KESIR = { birAdet: '0.3333', stok: '3' };
  const MUAYENELI = { kontrol: 'eski' as const, fasonEk: { kontrolTuru: 'kaynakta' as const, muayeneSuresiSaat: 1 } };
  const hazir = async (g: Parameters<typeof isKur>[0] = {}): Promise<FasonIsi> => {
    const x = await isKur({ ...KESIR, ...g });
    await say(x.k.id, 9);
    return x;
  };
  const kg = (m: number): number => Math.round(m * 1000) / 1000;
  const toplam = async (malzemeId: number): Promise<number> => kg(await t.toplam(malzemeId));
  // Firmada parça yok, fason kapanır; sonraki adım dönen adedi sayar. Red ve hurdadan artan küsurat en çok `kusurat` kadardır, eksi hiç yoktur.
  const kapat = async (x: FasonIsi, adet: number, kusurat = 0): Promise<void> => {
    assert.deepEqual(await firmada(x), []);
    assert.equal(await tamamla(x), 200);
    await sonAdim(x, adet, kusurat);
  };
  const sonAdim = async (x: FasonIsi, adet: number, kusurat = 0): Promise<void> => {
    await t.istasyonaAl(x);
    await say(x.k.id, adet);
    const kalan = await o().sahip.sorgu<{ m: number }>("SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 AND kalite_durumu <> 'red'", [x.k.ham]);
    assert.ok(kalan.every((s) => s.m > 0) && kg(kalan.reduce((n, s) => n + s.m, 0)) <= kusurat, JSON.stringify(await stokOzeti(x)));
    assert.deepEqual(t.uyarilar.splice(0), []);
  };
  const duzelt = async (x: FasonIsi, sira: number, dogruAdet: number): Promise<void> => {
    const h = (await o().sahip.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' AND ters_hareket_id IS NULL ORDER BY id", [x.isEmriId]))[sira]!.id;
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/is-emirleri/${x.isEmriId}/fason-gidis/${h}/duzelt`, { dogruAdet, gerekce: 'Deneme düzeltme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  return { t, KESIR, MUAYENELI, hazir, kg, toplam, kapat, sonAdim, duzelt };
}
