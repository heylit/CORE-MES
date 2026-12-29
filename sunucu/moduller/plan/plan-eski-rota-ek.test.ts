import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { eskiRotaAraci } from './eski-rota-ortak.test.ts';
import { kaynakOku } from './planlama-servis.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

const YETKI = "INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, i FROM rol r, unnest(ARRAY['uretim-emirleri.bol-birlestir','uretim-emirleri.duzenle','uretim-emirleri.adim-yaz']) i WHERE r.kod = 'planlama_proje' ON CONFLICT DO NOTHING";
describe('plan (gerçek PostgreSQL): güncellenen emrin rotası, Test bakışının ekleri (5528, 5541)', () => {
  const o = planTestOrtami(), r = eskiRotaAraci(o);
  let firma = 0;
  before(async () => { await r.sahip().sorgu(YETKI); firma = (await r.sahip().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason T', 'tedarikci', $1, true) RETURNING id", [o.durum().yoneticiId]))!.id; });
  afterEach(() => r.kapat());
  const motor = async (emir: number) => {
    const no = (await r.sahip().tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [emir]))!.n;
    const { durum, ek } = await o.vt().okumaTx((db) => kaynakOku(db, { id: 1, ad: 'Deneme', islemler: [...ISLEMLER] } as Kullanici)) as unknown as { durum: { calisanAdimlar: { anahtar: string }[] }; ek: { numuneAdetleri: Record<string, unknown> } };
    const b = (l: string[]) => l.filter((x) => x.startsWith(`${no}|`)).map((x) => x.slice(no.length + 1)).sort();
    return { calisan: b(durum.calisanAdimlar.map((x) => x.anahtar)), numune: b(Object.keys(ek.numuneAdetleri)) };
  };
  const emirde = async (emir: number) => (await r.sahip().sorgu<{ m: string }>("SELECT op_no || ' ' || durum || ' ' || coalesce(makine_id::text, CASE WHEN fason_firma_id IS NULL THEN '-' ELSE 'fason' END) || ' ' || coalesce(trim_scale(birim_sure_dk)::text, '-') || CASE WHEN kontrol_disi THEN ' dis' ELSE '' END AS m FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira", [emir])).map((x) => x.m);

  test('T10: güncellenmiş emirde çalışan adım ve numune adedi rotanın numarasıyla okunur', async () => {
    const { urun, rev } = await r.urunAc([r.adim('A', 6), r.adim('B', 1, { operasyonTipiId: o.tip('BM'), bilesenler: [] }), r.adim('A', 18, { bilesenler: [] })]);
    await r.sahip().sorgu('INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 20, $2::jsonb, $3)',
      [urun, JSON.stringify([{ kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' } }]), o.durum().yoneticiId]);
    const { emir } = await r.emirAc(rev, { adet: 500 });
    assert.deepEqual((await motor(emir)).numune, ['20']);
    await r.degistir(urun, rev, 'ortaya');
    await r.guncelle(emir);
    await r.sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE uretim_emri_id = $1 AND operasyon_tipi_id = $2", [emir, o.tip('BM')]);
    const m = await motor(emir);
    assert.deepEqual({ calisan: m.calisan, numune: m.numune }, { calisan: ['30'], numune: ['30'] });
  });

  test('T5: rework kolu olan emir, rotası değişince koluyla birlikte aynı yerde kalır', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    const ek = { oncekiOpNo: null, opNo: 12, tur: 'rework', ad: 'Rework', operasyonTipiId: o.tip('TRN'), kaynak: { tur: 'makine', id: o.durum().makineA }, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: null };
    await r.emreYaz(emir, 'bol', { adimSira: 2, adet: 2, birlesmeOpNo: 30, ekAdimlar: [ek] });
    const kol = (await r.sahip().tek<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1', [emir]))!.id;
    const once = await r.oku([emir, kol]);
    assert.equal(once.yerler.length, 5);
    await r.degistir(urun, rev, 'ilk-cikti');
    assert.deepEqual(await r.oku([emir, kol]), once);
  });

  test('5541: rotanın kendi koyduğu dış kontrol, emirde değiştirilen başka adımın makinesini rotaya döndürmez', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await r.emreYaz(emir, 'adim-kaynagi', { opNo: 30, kaynak: { tur: 'makine', id: o.durum().makineB } });
    await r.baslat(emir, 10);
    const gkk = o.tip('GKK');
    await r.revizyonAc(urun, rev, ([a, b, s]) => [{ ...a!, kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, adaylar: [] } as AdimGirdisi,
      { ...r.adim('A', 1, { bilesenler: [] }), opNo: null, operasyonTipiId: gkk, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 2, kontrolDisi: true } as AdimGirdisi, b!, s!]);
    await r.guncelle(emir);
    const l = await emirde(emir);
    assert.ok(l.some((x) => x.startsWith(`30 bekliyor ${String(o.durum().makineB)}`)), l.join(' / '));
  });
});
