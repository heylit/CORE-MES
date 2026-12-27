// 4877 D3c'nin ortak kurulumu: OP 10 torna, OP 20 freze; ölçüm OP 10'un makinesinde. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { before } from 'node:test';
import type { KmAyirma, KmAyirmaAyrintisi, KmAyirmaKarariCevabi, KmAyirmaKarariGovdesi, KmAyirmaOnizlemesi } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import type { KmKarantinaSorusu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// describe içinde bir kez çağrılır.
export function olcumAyirmasiOrtami(onek: string) {
  const t = ayrilanParcaOrtami(onek);
  const { yer, ekle, isEmriNo, istek, kisiler, o, olur, statu } = t;
  const balonlar: number[] = [];
  before(async () => {
    const urun = await ekle("SELECT max(malzeme_id)::int AS id FROM rota_revizyonu WHERE harf = 'ZZ'");
    const yon = kisiler.get('yonetici');
    const ozet = createHash('sha256').update(onek).digest('hex');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, yon]);
    const belge = await ekle("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [yon]);
    const resim = await ekle(
      "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'ORN resim', $4, $4) RETURNING id", [urun, belge, ozet, yon]);
    for (const no of [1, 2]) {
      balonlar.push(await ekle("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, 'Ø10', '9.95', '10.05', $3) RETURNING id", [resim, no, yon]));
    }
  });

  // Ölçüm OP 10'un makinesindedir; makine ve iş emri verilmezse (null) yazılmamıştır. an verilmezse şimdi ölçülür.
  const olc = async (e: Emir, uygun: boolean, g: { balon?: 1 | 2; op?: number; makine?: number | null; isEmri?: null; an?: string; kim?: string } = {}): Promise<number> => {
    const isEmriId = g.isEmri === null ? null : await isEmriNo(e.id, g.op ?? 10);
    return ekle(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, makine_id, zaman)
       VALUES ($1, $2, $3, $4, 'operator', $5, $6, $7, COALESCE($8::timestamptz, clock_timestamp())) RETURNING id::int AS id`,
      [balonlar[(g.balon ?? 1) - 1], e.id, uygun ? '10' : '100', uygun, kisiler.get(g.kim ?? 'operator'), isEmriId, g.makine === undefined ? e.ist.makine : g.makine, g.an ?? null]);
  };
  const onizle = (olcumId: number): Promise<KmAyirmaOnizlemesi> => olur(istek<KmAyirmaOnizlemesi>('yonetici', 'GET', `/kalite-merkezi/olcum-cevaplari/${String(olcumId)}/ayirma`));
  const cevapla = (olcumId: number, gorulen: Pick<KmAyirmaOnizlemesi, 'ayrilacak' | 'kalan'>, kim = 'yonetici') =>
    istek<{ tamam: true; ayrilan: number | null }>(kim, 'POST', `/kalite-merkezi/olcum-cevaplari/${String(olcumId)}`, { cevap: 'dogru', gorulen: { ayrilacak: gorulen.ayrilacak, kalan: gorulen.kalan } });
  const ayirmaNo = async (olcumId: number): Promise<number> => ekle('SELECT id FROM kalite_merkezi_ayirma WHERE olcum_id = $1', [olcumId]);
  // Ön izler, "doğru" der; ayırmanın kimliği ve ön izlemesi döner.
  const dogru = async (olcumId: number): Promise<KmAyirmaOnizlemesi & { id: number }> => {
    const g = await onizle(olcumId);
    await olur(cevapla(olcumId, g));
    return { ...g, id: await ayirmaNo(olcumId) };
  };
  const karar = (id: number, g: KmAyirmaKarariGovdesi, kim = 'yonetici') => istek<KmAyirmaKarariCevabi>(kim, 'POST', `/kalite-merkezi/ayirmalar/${String(id)}/karar`, g);
  const liste = async (e: Pick<Emir, 'id'>): Promise<KmAyirma[]> =>
    (await olur(istek<{ ayirmalar: KmAyirma[] }>('yonetici', 'GET', '/kalite-merkezi/ayirmalar'))).ayirmalar.filter((a) => a.uretimEmriId === e.id);
  const ayrinti = (id: number): Promise<KmAyirmaAyrintisi> => olur(istek<KmAyirmaAyrintisi>('yonetici', 'GET', `/kalite-merkezi/ayirmalar/${String(id)}`));

  // Adımın sayımı: [sağlam, ilk parça bekleyeni, ayrılan, red, hurda].
  const sayim = async (e: Emir, op = 10): Promise<number[]> => {
    const s = (await o().vt.tek<Record<'s' | 'b' | 'a' | 'r' | 'h', number>>(
      `SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS s, COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor' AND ayirma_id IS NULL), 0)::int AS b,
              COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor' AND ayirma_id IS NOT NULL), 0)::int AS a, COALESCE(sum(adet) FILTER (WHERE tur = 'red'), 0)::int AS r,
              COALESCE(sum(adet) FILTER (WHERE tur = 'hurda'), 0)::int AS h FROM uretim_sayimi WHERE is_emri_id = $1`, [await isEmriNo(e.id, op)]))!;
    return [s.s, s.b, s.a, s.r, s.h];
  };
  // OP 10 hâlinin her yerdeki [serbest, karar bekleyen, red] bakiyesi.
  const kalite = async (konum: number | null = null): Promise<number[]> => {
    const s = (await o().vt.tek<Record<'s' | 'b' | 'r', number>>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'serbest'), 0)::float AS s, COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'karar_bekliyor'), 0)::float AS b,
              COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'red'), 0)::float AS r FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND ($3::int IS NULL OR konum_id = $3)`, [yer.hm, statu.get(10), konum]))!;
    return [s.s, s.b, s.r];
  };
  // Ayrılandan açılan uygunsuzluğu "Olduğu gibi kullan" ile kapatır, sorulan adetlerin tamamını bırakır; kapanışın uyarısı döner.
  const uygunsuzluguKapat = async (kimlik: string): Promise<string> => {
    const b = (await o().vt.tek<{ govde: Record<string, unknown>; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
    const yol = `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`;
    const govde = { govde: { ...b.govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan (müşteri onaylı)', mrbGerekce: 'ORN' }, surum: b.surum };
    const soru = await istek<{ ayrinti: KmKarantinaSorusu }>('yonetici', 'POST', yol, govde);
    assert.equal(soru.durum, 409, JSON.stringify(soru.govde));
    const serbestMiktarlar = soru.govde.ayrinti.karantinaPartileri.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar }));
    return (await olur(istek<{ uyari?: string }>('yonetici', 'POST', yol, { ...govde, serbestMiktarlar }))).uyari ?? '';
  };
  const ret = async (c: Promise<{ durum: number; govde: { mesaj?: string } }>, durum: number, ileti: RegExp): Promise<void> => {
    const x = await c;
    assert.equal(x.durum, durum, JSON.stringify(x.govde));
    assert.match(x.govde.mesaj ?? '', ileti);
  };
  return { ...t, hataliKarari: t.karar, ayirmaNo, ayrinti, balonlar, cevapla, dogru, kalite, karar, liste, olc, onizle, ret, sayim, uygunsuzluguKapat };
}
