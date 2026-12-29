import assert from 'node:assert/strict';
import type { FasonMalzemeKalemi } from '#paylasilan/sozlesme/stok.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5464 dosyalarının ortağı: ilk operasyonu fason olan işin dönüşünde ham maddenin sorulması. describe içinde bir kez çağrılır.
export type Karar = 'dussun' | 'dusuldu';
type Soru = FasonMalzemeKalemi['malzemeler'];
interface SoruCevabi { mesaj?: string; ayrinti?: { fasonMalzemesi?: FasonMalzemeKalemi[] }; uyarilar?: string[] }
export function ilkAdimOrtami(ad: string) {
  const t = fasonOrtami(ad);
  const { o } = t;
  const siparisler = new Map<number, number>();
  const siparisi = async (x: FasonIsi): Promise<number> => {
    const no = siparisler.get(x.firma) ?? await t.hizmetSiparisi(x.firma);
    siparisler.set(x.firma, no);
    return no;
  };
  const donusDene = async (x: FasonIsi, adet: number, malzemeler?: object[], ek: { hasarAdet?: number; fazlaBildirimi?: number; [ad: string]: unknown } = {}): Promise<{ durum: number; govde: SoruCevabi }> => {
    const { hasarAdet, fazlaBildirimi, ...satir } = ek;
    return await t.donus(x, adet, {
      siparisSatirId: await siparisi(x), ...satir, fasonIsi: { isEmriId: x.isEmriId, ...(malzemeler === undefined ? {} : { malzemeler }), ...(hasarAdet === undefined ? {} : { hasarAdet }), ...(fazlaBildirimi === undefined ? {} : { fazlaBildirimi }) },
    }) as { durum: number; govde: SoruCevabi };
  };
  const cevapla = (s: Soru, karar: Karar | ((malzemeId: number) => Karar)): object[] => s.map((m) => ({
    malzemeId: m.malzemeId, karar: typeof karar === 'string' ? karar : karar(m.malzemeId),
    satirlar: m.satirlar.map(({ konumId, partiId, kaliteDurumu, miktar }) => ({ konumId, partiId, kaliteDurumu, miktar })),
  }));
  // Soru sorulur ve hiçbir şey yazılmaz.
  const sorulur = async (x: FasonIsi, adet: number, ek: Parameters<typeof donusDene>[3] = {}): Promise<Soru> => {
    const once = [await t.stokOzeti(x), await t.donen(x)];
    const c = await donusDene(x, adet, undefined, ek);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual([await t.stokOzeti(x), await t.donen(x)], once, 'soru stok ve dönüş yazmaz');
    const k = c.govde.ayrinti?.fasonMalzemesi ?? [];
    assert.equal(k.length, 1, JSON.stringify(c.govde));
    return k[0]!.malzemeler;
  };
  const kisaca = (s: Soru): [string, string, [string, string, string][]][] => s.map((m) => [m.gereken, m.eksik, m.satirlar.map((r) => [r.konum, r.kaliteDurumu, r.miktar])]);
  const don = async (x: FasonIsi, adet: number, karar?: Karar | ((malzemeId: number) => Karar), ek: Parameters<typeof donusDene>[3] = {}): Promise<string[]> => {
    const c = await donusDene(x, adet, karar === undefined ? undefined : cevapla(await sorulur(x, adet, ek), karar), ek);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.uyarilar ?? [];
  };
  const konumAc = async (kod: string, tur: string): Promise<number> => (await o().sahip.tek<{ id: number }>(
    `INSERT INTO stok_konum (depo_id, kod, tur, bolme_no, kat_no)
       SELECT min(id), $1, $2, CASE WHEN $2 = 'raf_gozu' THEN 1 END, CASE WHEN $2 = 'raf_gozu' THEN 1 END FROM stok_depo RETURNING id`, [kod, tur]))!.id;
  const koy = (malzemeId: number, konumId: number, miktar: string, g: { partiId?: number; kalite?: string } = {}) => o().sahip.sorgu(
    'INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [malzemeId, konumId, g.partiId ?? null, g.kalite ?? 'serbest', miktar]);
  // Malzemenin firmaya geçmediği dönemde yazılmış gidiş gibi (5464): stok ve elle verilen gidiş anında görünmez, sonra yerine konur.
  const malzemesizGidis = async (x: FasonIsi, adet: number): Promise<number> => {
    const kartlar = [x.k.ham, x.k.ikinci];
    const cevir = () => o().sahip.sorgu('UPDATE stok_bakiye SET miktar = -miktar WHERE malzeme_id = ANY($1::int[]) AND statu_id IS NULL', [kartlar]);
    await cevir();
    const n = await t.eskiGidis(x, adet);
    await cevir();
    return n;
  };
  // 5470'ten önce yazılmış gidiş gibi: elle verilen, öndeki malzemesiz operasyonun (OP 10) hâliyle firmanın Yolda'sına geçmiştir.
  const ondeEskiGidis = async (x: FasonIsi, adet: number): Promise<void> => {
    await malzemesizGidis(x, adet);
    await o().sahip.tx(async (sahip) => {
      await sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
      const verilen = (await sahip.tek<{ id: number; miktar: string }>("SELECT id, miktar FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'cikis' AND malzeme_id = $2", [x.k.id, x.k.ham]))!;
      const statu = (await sahip.tek<{ id: number }>("SELECT max(id) AS id FROM recete_rota_statu WHERE kaynak_adim = (SELECT kaynak_adim FROM recete_rota_statu WHERE id = $1)", [x.k.statuler[0]]))!.id;
      const yolda = (await sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE firma_id = $1 AND tur = 'yolda'", [x.firma]))?.id
        ?? (await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT min(id), $2, 'yolda', $1 FROM stok_depo RETURNING id", [x.firma, `YLD-${String(x.firma)}`]))!.id;
      const gidisNo = (await sahip.tek<{ id: number }>("SELECT max(id) AS id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1", [x.isEmriId]))!.id;
      const kisi = "(SELECT kisi_id FROM stok_hareketi WHERE id = $1)";
      await sahip.sorgu(`INSERT INTO stok_hareketi (tur, miktar, malzeme_id, geri_alinan_id, hedef_konum_id, uretim_emri_id, hedef_kalite_durumu, kisi_id, aciklama)
        SELECT 'geri_alma', miktar, malzeme_id, id, kaynak_konum_id, uretim_emri_id, 'serbest', kisi_id, 'Elle verilen stoğa alındı' FROM stok_hareketi WHERE id = $1`, [verilen.id]);
      for (const [kaynakStatu, hedefKonum, aciklama] of [[null, null, 'Elle verilen stoğa alındı'], [statu, yolda, `Fason gönderimi · emir ${(await sahip.tek<{ no: string }>("SELECT emir_no AS no FROM uretim_emri WHERE id = $1", [x.k.id]))!.no} · gidis ${String(gidisNo)}`]] as const) await sahip.sorgu(
        `INSERT INTO stok_hareketi (tur, miktar, malzeme_id, kaynak_konum_id, hedef_konum_id, kaynak_statu_id, hedef_statu_id, uretim_emri_id, kaynak_kalite_durumu, hedef_kalite_durumu, kisi_id, aciklama)
         SELECT 'transfer', miktar, malzeme_id, kaynak_konum_id, COALESCE($2::int, kaynak_konum_id), $3, $4, uretim_emri_id, 'serbest', 'serbest', ${kisi}, $5 FROM stok_hareketi WHERE id = $1`,
        [verilen.id, hedefKonum, kaynakStatu, statu, aciklama]);
      await sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [x.k.ham, yolda, statu, 'serbest', verilen.miktar]);
      await sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    });
  };
  // Kalan operasyonlar içeride sayılır; dönen parça önce istasyona alınır.
  const bitir = async (x: FasonIsi, adet: number, oplar: readonly number[] = [20, 30]): Promise<void> => {
    await t.istasyonaAl(x);
    for (const op of oplar) await t.say(x.k.id, adet, 0, op);
  };
  const urunAdedi = async (x: FasonIsi): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [x.k.id]))!.m;
  const ayrilan = async (x: FasonIsi, malzemeId = x.k.ham): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND statu_id IS NULL', [x.k.id, malzemeId]))!.m;
  const dusulmemis = async (x: FasonIsi): Promise<number> => (await o().sahip.tek<{ m: number }>(
    "SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND aciklama LIKE 'Malzemesi stoktan düşülmemiş fason dönüşü%'", [x.k.id]))!.m;
  const ozetle = (x: FasonIsi, malzemeId: number) => o().sahip.sorgu<{ k: string; q: string; m: number }>(
    'SELECT k.kod AS k, b.kalite_durumu AS q, b.miktar::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 ORDER BY 1, 2', [malzemeId]).then((l) => l.map((r) => [r.k, r.q, r.m]));
  return { ...t, gidis: malzemesizGidis, donusDene, cevapla, sorulur, kisaca, don, konumAc, koy, ondeEskiGidis, bitirKalani: bitir, urunAdedi, ayrilan, dusulmemis, ozetle };
}
