import assert from 'node:assert/strict';
import { before } from 'node:test';
import { uretimEmriAc, type IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import type { Cevap } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet } from './servis.ts';

// 5666: siparişten açılan çok katmanlı emir (URUN <- ALT1 x1, ALT2 x2): 1010, 1020 ALT1'in; 2010, 2020 ALT2'nin; 10, 20 montajın adımıdır.
// katmanli-emir-* dosyaları kullanır. Veriler uydurmadır.
export interface K { id: number; urun: number; alt: [number, number]; ham: [number, number]; ist: number }
export function katmanliOrtam(ad: string, lotlu: boolean) {
  const t = hataliElleOrtami(ad, { lotlu });
  before(() => {
    adimStatusuCozucusuKaydet(async (db, g) => (await db.tek<{ id: number }>('SELECT id FROM recete_rota_statu WHERE kaynak_adim = $1', [`${String(g.malzemeNo)}-o${String(g.opNo)}`]))?.id ?? null);
    adimCiktisiCozucusuKaydet(async () => null);
  });
  const olur = async <T>(c: Promise<Cevap<T>>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  let n = 0;
  async function kur(adet = 9, stoktan = false, altTur = 'yarimamul', fasonFirma?: number): Promise<K> {
    await t.kur({ stok: '0' }); // istasyon ve konum açar
    const ist = t.istasyon(), sh = t.o().sahip;
    const kart = async (tur: string): Promise<number> => (await sh.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'EP-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`, [`zk-${String(++n)}`, tur, 5000 + n, JSON.stringify({ id: `zk-${String(n)}`, com: { ad: `ORN ${String(n)}`, birim: 'adet' } }), t.yonetici()]))!.no;
    const urun = await kart('mamul'), alt: [number, number] = [await kart(altTur), await kart(altTur)], ham: [number, number] = [await kart('hammadde'), await kart('hammadde')];
    for (const m of [urun, ...alt]) await sh.sorgu("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, $2, $3, '#112233', 'YM')", [String(m), `OP 10 ${String(m)}`, `${String(m)}-o10`]);
    const rev = (await sh.tek<{ id: number }>("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [urun, t.yonetici()]))!.id;
    const patlatmaId = (await sh.tek<{ id: number }>('INSERT INTO rota_patlatma (kok_malzeme_id, kok_rota_revizyonu_id, ozet, kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [urun, rev, `zk-${String(n)}`, t.yonetici()]))!.id;
    const m = (await sh.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id", [`ZK${String(n)}`, ist]))!.id;
    const projeId = (await sh.tek<{ id: number }>("SELECT id FROM projeler_proje WHERE kod = 'EP.PROJE'"))!.id;
    const bekle = (opNo: number) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null });
    const ad = (s: number, opNo: number, ek: Partial<IsEmriGirdisi>): IsEmriGirdisi => ({ ...t.adim(s, m), opNo, ...ek });
    const d = (i: 0 | 1, op: number) => ({ dal: `K${String(i + 1)}`, adetCarpani: i + 1, dugum: { ad: `0.${String(i + 1)}`, malzemeNo: alt[i], kaynakOpNo: op, birimCarpani: String(i + 1) } });
    const kok = (op: number) => ({ dugum: { ad: '0', malzemeNo: urun, kaynakOpNo: op, birimCarpani: '1' } });
    const { uretimEmriId: id } = await t.tx((db) => uretimEmriAc(db, t.kim('planlama'), { projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: rev, patlatmaId, isEmirleri: [
      ...(stoktan ? [] : [ad(1, 1010, { ...d(0, 10), onculler: [], bilesenler: [{ malzemeNo: ham[0], miktar: '1' }] }), ad(2, 1020, { ...d(0, 20), onculler: [bekle(1010)] })]),
      ad(stoktan ? 1 : 3, 2010, { ...d(1, 10), onculler: [], bilesenler: [{ malzemeNo: ham[1], miktar: '1' }] }), ad(stoktan ? 2 : 4, 2020, { ...d(1, 20), onculler: [bekle(2010)], ...(fasonFirma === undefined ? {} : { kaynak: { tur: 'fason' as const, id: fasonFirma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 }) }),
      ad(stoktan ? 3 : 5, 10, { onculler: [...(stoktan ? [] : [bekle(1020)]), bekle(2020)], ...(stoktan ? { bilesenler: [{ malzemeNo: alt[0], miktar: '1' }] } : {}), ...kok(10) }), ad(stoktan ? 4 : 6, 20, { onculler: [bekle(10)], ...kok(20) }),
    ] }));
    return { id, urun, alt, ham, ist };
  }
  // Partiler gerçek yoldan açılır: hiç başlamamış emir, teslim takvimli sipariş onaylanınca kaleme bağlanır ve takvime bölünür (elle bölme kapalıdır).
  async function takvimeDagit(k: K, adetler: [number, number]): Promise<[number, number]> {
    const sh = t.o().sahip;
    const tek = async (sql: string, p: unknown[]): Promise<number> => (await sh.tek<{ id: number }>(sql, p))!.id;
    const firma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`Deneme Müşteri ${String(k.id)}`, t.yonetici()]);
    const siparis = await tek(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, proje_id)
      SELECT $1, 'taslak', $2, '2026-12-01', '2027-02-01', 20, $3, id FROM projeler_proje WHERE kod = 'EP.PROJE' RETURNING id`, [`ORN-KT-${String(k.id)}`, firma, t.yonetici()]);
    const satir = await tek("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin) VALUES ($1, 1, $2, $3, 5, '2027-02-01') RETURNING id", [siparis, k.urun, adetler[0] + adetler[1]]);
    for (const [i, adet] of adetler.entries()) await sh.sorgu('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4)', [satir, i + 1, adet, `2027-01-${String(10 + i)}`]);
    await sh.sorgu("UPDATE uretim_emri SET durum = 'taslak', acilis_kaynagi = 'siparis_onayi', cozulen_siparis_id = $2 WHERE id = $1", [k.id, siparis]);
    const c = await olur(t.istek<{ acilisUyarilari?: string[] }>('yonetici', 'POST', `/siparisler/${String(siparis)}/onayla`, { surum: 1 }));
    const p = (await sh.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [k.id])).map((x) => x.id);
    assert.equal(p.length, 2, JSON.stringify(c.acilisUyarilari));
    await sh.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE ust_emir_id = $1", [k.id]);
    for (const e of p) await t.makineVer(e, true);
    return [p[0]!, p[1]!];
  }
  const ver = async (k: K, e: number, adet: number): Promise<void> => {
    for (const i of [0, 1] as const) {
      if (lotlu) await t.lotluVer(e, k.ham[i], String(adet * (i + 1)));
      else await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) SELECT $1, id, 'serbest', $2, now() FROM stok_konum WHERE istasyon_id = $3 ON CONFLICT DO NOTHING", [k.ham[i], adet * (i + 1), k.ist]);
    }
  };
  const koy = async (k: K, e: number, m: number, q: number): Promise<void> => {
    if (lotlu) await t.lotluVer(e, m, String(q));
    else await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) SELECT $1, id, 'serbest', $2, now() FROM stok_konum WHERE istasyon_id = $3", [m, q, k.ist]);
  };
  const hal = async (k: K) => {
    const s = async (m: number) => (await t.o().sahip.sorgu<{ e: number | null; s: boolean; q: string; m: number }>(`SELECT p.uretim_emri_id::int AS e, b.statu_id IS NOT NULL AS s, b.kalite_durumu AS q, sum(b.miktar)::float8 AS m
      FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [m])).map((x) => `${String(x.e)}${x.s ? '*' : ''}/${x.q}:${String(x.m)}`);
    return { urun: await s(k.urun), alt1: await s(k.alt[0]), alt2: await s(k.alt[1]), ham1: await s(k.ham[0]), ham2: await s(k.ham[1]) };
  };
  const eksi = async (k: K) => (await t.o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE miktar < 0 AND malzeme_id = ANY($1)', [[k.urun, ...k.alt, ...k.ham]]))!.n;
  return { ...t, olur, katmanKur: kur, takvimeDagit, ver, koy, hal, eksi };
}
