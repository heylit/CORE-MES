import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import { eskiRotaAraci } from './eski-rota-ortak.test.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

// 5541 K3, K30: planın adaya geçirdiği iş, rota güncellenince o tezgâhta kalır; plan yeniden canlıya alınınca da geri dönmez.
describe('Kokpit (gerçek PostgreSQL): rota güncellenince planın seçtiği tezgâh (5541)', () => {
  const o = taslaktanCanliyaOrtami(), r = eskiRotaAraci(o.planOrtami);
  const { c, tamam, calismaOku, planla, tasi, yayinla, gorulen } = o;
  before(() => r.sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, i FROM rol r, unnest(ARRAY['uretim-emirleri.duzenle','uretim-emirleri.adim-yaz','plan.kilitle']) i WHERE r.kod = 'planlama_proje' ON CONFLICT DO NOTHING"));
  afterEach(() => o.temizle());
  const makine = async (isId: number) => { const m = (await r.sahip().tek<{ m: number }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE id = $1', [isId]))!.m; return m === o.planOrtami.durum().makineB ? 'B' : 'A'; };
  const plandaki = async (isId: number) => { const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((x) => x.isEmriId === isId); return y === undefined ? 'yok' : y.kaynak.id === o.planOrtami.durum().makineB ? 'B' : 'A'; };
  const adayB = () => [{ kaynak: { tur: 'makine' as const, id: o.planOrtami.durum().makineB }, ayarSuresiDk: 0, birimSureDk: 15 }] as unknown as AdimGirdisi['adaylar'];
  const plandaTasi = async (emir: number) => {
    const D = (await calismaOku()).calisma['D'] as { urunler: { id: string; rota: { k: string }[] }[]; siparisler: { id: string; urun: string }[] };
    const urun = D.siparisler.find((s) => s.id === String(emir))!.urun;
    await tasi(`${String(emir)}.${D.urunler.find((u) => u.id === urun)!.rota[1]!.k}`, o.makineB(), 60);
    await yayinla(await gorulen());
  };

  type Rota = 'aday duruyor' | 'aday çıktı' | 'tezgâhı değişti' | 'güncelleme yok';
  // Emrin tezgâhı ve plandaki tezgâh: güncellemeden önce, sonra, plan yeniden canlıya alınınca.
  const dene = async (hal: string, rota: Rota) => {
    const { urun, rev } = await r.urunAc([r.adim('A', 6), r.adim('A', 12, { bilesenler: [], adaylar: adayB() }), r.adim('A', 18, { bilesenler: [] })]);
    const { emir, isler } = await r.emirAc(rev), is = isler[1]!;
    await yayinla({ calismaSurumu: await planla() });
    if (hal === 'elle makineli') await r.emreYaz(emir, 'adim-kaynagi', { opNo: 20, kaynak: { tur: 'makine', id: o.planOrtami.durum().makineB } });
    else if (hal !== 'taşınmamış') await plandaTasi(emir);
    if (hal === 'sırasız') await r.sahip().sorgu('UPDATE plan_yerlesimi SET elle_sira = NULL WHERE is_emri_id = $1', [is]);
    if (hal === 'kilitli') await r.sahip().sorgu('UPDATE plan_yerlesimi SET kilitli = true WHERE is_emri_id = $1', [is]);
    const oku = async () => `${await makine(is)}${await plandaki(is)}`;
    const yerler = [await oku()];
    let satirlar: string[] = [];
    if (rota !== 'güncelleme yok') {
      await r.revizyonAc(urun, rev, (e) => e.map((x, n) => (n === 2 ? { ...x, birimSureDk: 19 } : n === 0 || rota === 'aday duruyor' ? x : { ...x, adaylar: [], ...(rota === 'aday çıktı' ? {} : { kaynak: { tur: 'makine' as const, id: o.planOrtami.durum().makineB } }) })));
      satirlar = await r.guncelle(emir);
    }
    yerler.push(await oku());
    await yayinla({ calismaSurumu: await planla() });
    yerler.push(await oku());
    return { yerler: yerler.join(' '), uyari: satirlar.some((x) => x.startsWith('OP 20: tezgâhı değişti; planda elle')) };
  };

  for (const [hal, rota, yerler, uyari] of [
    ['sırasız', 'aday duruyor', 'BB BB BB', false], ['elle sıralı', 'aday duruyor', 'BB BB BB', false], ['kilitli', 'aday duruyor', 'BB BB BB', false],
    // Plan elle yerleştirileni eski tezgâhında tutar; sonuç bunu söyler.
    ['elle sıralı', 'aday çıktı', 'BB AB BB', true], ['kilitli', 'aday çıktı', 'BB AB BB', true],
    ['taşınmamış', 'tezgâhı değişti', 'AA BA BB', true],
    // İş emrinde seçilip planda taşınmayan tezgâha plan kendi tezgâhını yazar; güncelleme bunu değiştirmez.
    ['elle makineli', 'güncelleme yok', 'BA BA AA', false], ['elle makineli', 'aday duruyor', 'BA BA AA', false],
  ] as const) test(`${hal}, ${rota}: emir ve plan ${yerler}${uyari ? ', uyarı' : ''}`, async () => { assert.deepEqual(await dene(hal, rota), { yerler, uyari }); });
});
