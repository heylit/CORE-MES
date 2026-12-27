// 5279 testlerinin (baska-is-hammaddesi*) ortak kurulumu: A işi için istasyona getirilmiş hammaddeyi başka istasyona gönderen beş yol. Veriler
// uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { BaskaIsOnayi, BaskaIsPayi, IstegeLotlarlaGonderGovdesi, MalzemeIstegiCevabi, SepetCevabi, SepetTeslimEtCevabi, TeslimGonderGovdesi, UretimHazirligiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kararEksisiOrtami, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';
import { hamPaylariniOku } from './servis/ham-payi.ts';

export interface Sonuc { durum: number; mesaj: string; soru: BaskaIsPayi[] | null; teslim: number }
export interface Istek { kaynak: Yer; hedef: Yer; parti: number | null; miktar: string; is: Emir | null; onay?: BaskaIsOnayi; kimlik?: string }
export const YOLLAR = ['kabul', 'gonder', 'lotlarla', 'okut', 'sepet'] as const;
export type Yol = (typeof YOLLAR)[number];
// Kabul et ve lotlarla gönderme isteğe bağlıdır; isteğin işi vardır.
export const ISSIZ_YOLLAR: readonly Yol[] = ['gonder', 'okut', 'sepet'];
export const onayi = (s: Sonuc): BaskaIsOnayi => s.soru!.map((x) => ({ uretimEmriId: x.uretimEmriId, miktar: x.miktar }));

export function baskaIsOrtami(onek: string) {
  const ortam = kararEksisiOrtami(onek);
  const { yer, alindi, emirAc, gonder, istasyon, istek, kisiler, makineEkle, o, olur, tx, yeniFreze } = ortam;
  type Cevap = Awaited<ReturnType<typeof istek>>;
  const teslimSayisi = async (): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim WHERE malzeme_id = $1', [yer.hm]))!.n;

  // İşler aynı hammaddeyi kullanır, hammadde depodadır. ayni: hepsi tek istasyonda; yoksa her işin istasyonu ayrıdır.
  const isler = async (adetler: readonly number[], g: { ayni?: boolean; birim?: string } = {}): Promise<Emir[]> => {
    await yeniFreze();
    const ist = g.ayni === true ? await istasyon('talasli') : null;
    const l: Emir[] = [];
    for (const adet of adetler) {
      const e = await emirAc(adet, { ist: ist ?? await istasyon('talasli'), hamYeri: yer.depo, ...(l[0] ? { parti: l[0].parti } : {}), ...(g.birim === undefined ? {} : { birim: g.birim }) });
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, await makineEkle(e.ist.id)]);
      l.push(e);
    }
    return l;
  };
  const yeniLot = async (konum = yer.depo.konum): Promise<number> => {
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '40', konumId: konum }] }));
    return (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]))!.id;
  };
  const lotsuzGiris = async (miktar = 20): Promise<void> => {
    await o().sahip.sorgu(`WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
        h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, miktar, giris_kaynagi, kisi_id) VALUES ('giris', $1, $2, $4, 'mal_kabul', $3) RETURNING id),
        x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
      INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, $4, now())`, [yer.hm, yer.depo.konum, kisiler.get('yonetici'), miktar]);
  };
  // Depodan istasyona, işin adıyla ya da işsiz (is: null).
  const yola = (yeri: Yer, is: Emir | null, parti: number | null, miktar: number | string) => gonder({ id: 0, ist: yer.depo, parti: 0 }, Number(miktar), {
    miktar: String(miktar), statuId: null, partiId: parti, uretimEmriId: is?.id ?? null, hedef: { istasyonId: yeri.id } });
  const getir = async (yeri: Yer, is: Emir | null, parti: number | null, miktar: number | string): Promise<void> => alindi(await yola(yeri, is, parti, miktar), miktar);

  const sonuc = async (c: Cevap, once: number): Promise<Sonuc> => ({
    durum: c.durum, mesaj: c.govde.mesaj ?? '', soru: (c.govde as { ayrinti?: { baskaIs?: BaskaIsPayi[] } }).ayrinti?.baskaIs ?? null, teslim: await teslimSayisi() - once,
  });
  const onayEki = (x: Istek) => (x.onay === undefined ? {} : { baskaIsOnayi: x.onay });
  const istegiAc = async (x: Istek): Promise<MalzemeIstegiCevabi['istek']> => (await olur(istek<MalzemeIstegiCevabi>('yonetici', 'POST', '/stok/malzeme-istekleri/ac', {
    malzemeId: yer.hm, miktar: x.miktar, istasyonId: x.hedef.id, kaynakIstasyonId: x.kaynak.id, uretimEmriId: x.is?.id ?? null, not: null, kaynakKimligi: randomUUID() }))).istek;
  const kabulEt = async (i: { id: number; surum: number }, x: Istek): Promise<Sonuc> => {
    const once = await teslimSayisi();
    return sonuc(await istek('alan', 'POST', `/stok/malzeme-istekleri/${String(i.id)}/kabul-et`, { surum: i.surum, miktar: x.miktar, partiId: x.parti, statuId: null, kaynakKimligi: x.kimlik ?? randomUUID(), ...onayEki(x) }), once);
  };
  const elleGonder = async (x: Istek, ek: Partial<TeslimGonderGovdesi> = {}, kim = 'yonetici'): Promise<Sonuc> => {
    const once = await teslimSayisi();
    return sonuc(await istek(kim, 'POST', '/stok/teslimler/gonder', {
      malzemeId: yer.hm, miktar: x.miktar, statuId: null, partiId: x.parti, kaynak: { istasyonId: x.kaynak.id }, hedef: { istasyonId: x.hedef.id }, uretimEmriId: x.is?.id ?? null, not: null,
      kaynakKimligi: x.kimlik ?? randomUUID(), ...onayEki(x), ...ek }), once);
  };
  const lotlarla = async (istekId: number, parcalar: IstegeLotlarlaGonderGovdesi['parcalar'], x: Pick<Istek, 'onay' | 'kimlik'> = {}): Promise<Sonuc> => {
    const once = await teslimSayisi();
    return sonuc(await istek('yonetici', 'POST', `/stok/malzeme-istekleri/${String(istekId)}/lotlarla-gonder`, {
      parcalar, kaynakKimligi: x.kimlik ?? randomUUID(), ...(x.onay === undefined ? {} : { baskaIsOnayi: x.onay }) }), once);
  };
  const okutarakAl = async (x: Istek): Promise<Sonuc> => {
    const once = await teslimSayisi();
    const kod = x.parti === null ? `MLZ:${String(yer.hm)}` : `LOT:${(await o().sahip.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [x.parti]))!.n}`;
    const yerKodu = (await o().sahip.tek<{ k: string }>('SELECT kod AS k FROM stok_konum WHERE id = $1', [x.kaynak.konum]))!.k;
    return sonuc(await istek('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', {
      kod, yerKodu, istasyonId: x.hedef.id, partiId: x.parti, statuId: null, miktar: x.miktar, uretimEmriId: x.is?.id ?? null, kaynakKimligi: x.kimlik ?? randomUUID(), ...onayEki(x) }), once);
  };
  const sepete = async (x: Istek, kim = 'operator'): Promise<number> => {
    const g = { malzemeId: yer.hm, kaynakKonumId: x.kaynak.konum, partiId: x.parti, miktar: x.miktar, hedef: { istasyonId: x.hedef.id } };
    return (await olur(istek<SepetCevabi>(kim, 'POST', '/stok/sepet/satir-ekle', g))).satirlar.filter((s) => s.malzemeId === yer.hm).at(-1)!.id;
  };
  const sepettenGonder = async (satirlar: readonly { satirId: number; onay?: BaskaIsOnayi }[], kim = 'operator') => olur(istek<SepetTeslimEtCevabi>(kim, 'POST', '/stok/sepet/gonder', {
    satirlar: satirlar.map((s) => ({ satirId: s.satirId, ...(s.onay === undefined ? {} : { baskaIsOnayi: s.onay }) })), kaynakKimligi: randomUUID() }));

  // Aynı gönderimi seçilen yoldan yapar; ikinci çağrı (onaylı) aynı isteği ya da sepet satırını kullanır. Sepette iş yalnız kartla yazılır.
  const yol = (ad: Yol) => {
    let i: { id: number; surum: number } | null = null;
    let satirId: number | null = null;
    return async (x: Istek): Promise<Sonuc> => {
      if (ad === 'gonder') return elleGonder(x);
      if (ad === 'okut') return okutarakAl(x);
      if (ad === 'sepet') {
        satirId ??= await sepete(x);
        const once = await teslimSayisi();
        const c = await sepettenGonder([{ satirId, ...(x.onay === undefined ? {} : { onay: x.onay }) }]);
        const kalan = c.kalanlar[0];
        return { durum: kalan === undefined ? 200 : 409, mesaj: kalan?.neden ?? '', soru: kalan?.baskaIs ?? null, teslim: await teslimSayisi() - once };
      }
      i ??= await istegiAc(x);
      return ad === 'kabul' ? kabulEt(i, x) : lotlarla(i.id, [{ konumId: x.kaynak.konum, partiId: x.parti, miktar: x.miktar, okutuldu: true }], x);
    };
  };

  const ham = async (y: Yer): Promise<number[]> => (await o().sahip.sorgu<{ m: number }>(
    'SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar <> 0 ORDER BY 1', [yer.hm, y.konum])).map((x) => x.m);
  const sonNot = async (): Promise<string | null> => (await o().sahip.tek<{ a: string | null }>('SELECT aciklama AS a FROM stok_teslim WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [yer.hm]))!.a;
  const no = async (e: Emir): Promise<string> => (await o().sahip.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [e.id]))!.n;
  // Yoldaki her teslim alınır.
  const hepsiAlindi = async (): Promise<void> => {
    for (const t of await o().sahip.sorgu<{ id: number; surum: number; m: string }>("SELECT id::int AS id, surum, miktar::text AS m FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'yolda' ORDER BY id", [yer.hm])) await alindi(t, t.m);
  };
  // İşin istasyondaki payı; satırda işlerin payı yoksa 0.
  const payi = (yeri: Yer, e: Emir, parti: number | null): Promise<number> => tx(async (db) => {
    const p = (await hamPaylariniOku(db, [{ malzemeId: yer.hm, emirler: [e.id] }], { tekIs: true }))({ malzemeId: yer.hm, konumId: yeri.konum, partiId: parti, kaliteDurumu: 'serbest' }, [e.id]);
    return p === null ? 0 : Number(p.kendi) / 1000;
  });
  // İşin terminaldeki malzeme satırı ve oradan "malzeme iste"nin yazdığı miktar.
  const malzemesi = async (e: Emir): Promise<{ eksik: boolean; istenen: number }> => {
    const h = await olur(istek<UretimHazirligiCevabi>('yonetici', 'POST', '/stok/uretim-hazirligi', { istasyonId: e.ist.id, uretimEmriId: e.id }));
    const i = await o().sahip.tek<{ m: number }>("SELECT miktar::float8 AS m FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 AND durum <> 'iptal' ORDER BY id DESC LIMIT 1", [e.id]);
    return { eksik: h.eksikler.some((x) => x.malzemeId === yer.hm), istenen: i?.m ?? 0 };
  };
  const kapat = (e: Emir): Promise<unknown> => o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = adet WHERE id = $1", [e.id]);

  // Sorulan işler ve miktarları, iş numarasıyla.
  const sorulan = async (s: Sonuc, ...beklenen: readonly (readonly [Emir, number])[]): Promise<void> => {
    assert.equal(s.durum, 409, JSON.stringify(s));
    assert.equal(s.teslim, 0, 'onaysız teslim yazılmaz');
    const l = await Promise.all(beklenen.map(async ([e, m]): Promise<[string, number]> => [await no(e), m]));
    assert.deepEqual(new Map(s.soru?.map((x) => [x.emirNo, Number(x.miktar)])), new Map(l), s.mesaj);
    for (const [n] of l) assert.ok(s.mesaj.includes(n), s.mesaj);
  };
  const gitti = (s: Sonuc, teslim = 1): void => { assert.deepEqual([s.durum, s.soru, s.teslim], [200, null, teslim], s.mesaj); };

  return { ...ortam, isler, yeniLot, lotsuzGiris, yola, getir, istegiAc, kabulEt, elleGonder, lotlarla, okutarakAl, sepete, sepettenGonder, yol, ham, sonNot, no, hepsiAlindi, payi, malzemesi, kapat, sorulan, gitti, teslimSayisi };
}
