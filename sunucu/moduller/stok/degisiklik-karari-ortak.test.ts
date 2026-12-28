// 5411'in stok denemelerinin ortak kurulumu: kararı bekleyen değişiklik emri, stok kararı ve sonucu. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { before } from 'node:test';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { EmirCevabi, KararHedefi, KararKodu, KararSatiri, StokEtkisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

export interface Eco { id: number; no: string; kararlar: number[] }
export interface KararGirdisi { hedef: KararHedefi; hedefId: number; izinli?: readonly KararKodu[]; mod?: 'mrb' | 'onayli'; oneri?: KararKodu }

// Yayınlanmış, kararı bekleyen emir. Talep, kurul ve yayın adımları kendi testlerindedir; burada satırlar doğrudan yazılır.
export async function ecoYaz(sahip: TestVeritabani['sahip'], kisiId: number, malzemeler: readonly number[], kararlar: readonly KararGirdisi[]): Promise<Eco> {
  const e = (await sahip.tek<{ id: number; no: string }>(
    `INSERT INTO degisiklik_yonetimi_emir (baslik, sinif, aciliyet, durum, gecerlilik_turu, karar_kaynagi_bagli, koordinator_kisi_id, yayin_zamani)
     VALUES ('ORN değişiklik', 'D1', 'normal', 'karar', 'tum', true, $1, now()) RETURNING id, no`, [kisiId]))!;
  await sahip.sorgu('INSERT INTO degisiklik_yonetimi_emir_kalemi (emir_id, malzeme_id, sira) SELECT $1, m.id, m.sira FROM unnest($2::int[]) WITH ORDINALITY AS m(id, sira)', [e.id, [...malzemeler]]);
  const idler: number[] = [];
  for (const k of kararlar) {
    const izinli = k.izinli ?? (k.hedef === 'partisiz_stok' ? ['eski_yedek', 'islem_yok', 'hurda', 'rework'] : ['eski_yedek', 'islem_yok', 'hurda', 'rework', 'beklet']);
    idler.push((await sahip.tek<{ id: number }>(
      `INSERT INTO degisiklik_yonetimi_karar (emir_id, hedef, hedef_id, onerilen_kod, mod, gerekce, izinli_kodlar) VALUES ($1, $2, $3, $4, $5, 'ORN gerekçe', $6::text[]) RETURNING id`,
      [e.id, k.hedef, k.hedefId, k.oneri ?? 'eski_yedek', k.mod ?? 'mrb', [...izinli]]))!.id);
  }
  return { ...e, kararlar: idler };
}

// describe içinde bir kez çağrılır.
export function degisiklikKarariOrtami(onek: string) {
  const t = uygunsuzlukKarariOrtami(onek);
  const { denge, emirAc, istek, kisiler, o, olur, op10, yer, yeniFreze } = t;
  // Değişiklikte uygunsuzluk kararı verebilen ama Kalite Merkezi'ne yazamayan kişi "depo", yalnız etki kararı verebilen "planlama_proje".
  before(async () => {
    await o().sahip.sorgu(`INSERT INTO rol_islemi (rol_id, islem) SELECT id, islem FROM rol JOIN (VALUES ('depo', 'degisiklik-yonetimi.mrb-karar'), ('planlama_proje', 'degisiklik-yonetimi.karar-ver')) AS x(kod, islem) USING (kod)
      ON CONFLICT (rol_id, islem) DO NOTHING`);
  });
  const eco = (kararlar: readonly KararGirdisi[], malzemeler: readonly number[] = [yer.hm]) => ecoYaz(o().sahip, kisiler.get('yonetici')!, malzemeler, kararlar);
  const lotEco = (parti: number, g: Partial<KararGirdisi> = {}) => eco([{ hedef: 'stok', hedefId: parti, ...g }]);
  const emri = (e: Eco): Promise<EmirCevabi> => olur(istek<EmirCevabi>('yonetici', 'GET', `/degisiklik-yonetimi/emirler/${String(e.id)}`));
  const satir = async (e: Eco, sira = 0): Promise<KararSatiri> => (await emri(e)).kararlar.find((k) => k.id === e.kararlar[sira])!;
  const etki = async (e: Eco, sira = 0): Promise<StokEtkisi> => (await satir(e, sira)).stokEtkisi!;
  const kararIste = async (e: Eco, kod: KararKodu, g: { sira?: number; kim?: string; uc?: 'karar' | 'mrb-karar'; aciklama?: string; surum?: number; istekKimligi?: string } = {}) => {
    const surum = g.surum ?? (await o().vt.tek<{ s: number }>('SELECT surum AS s FROM degisiklik_yonetimi_emir WHERE id = $1', [e.id]))!.s;
    return istek<EmirCevabi>(g.kim ?? 'depo', 'POST', `/degisiklik-yonetimi/emirler/${String(e.id)}/${g.uc ?? 'mrb-karar'}`,
      { kararId: e.kararlar[g.sira ?? 0], kod, sapmaReferansi: null, aciklama: g.aciklama ?? null, surum }, g.istekKimligi);
  };
  const karar = async (e: Eco, kod: KararKodu, g: Parameters<typeof kararIste>[2] = {}): Promise<StokEtkisi> =>
    (await olur(kararIste(e, kod, g))).kararlar.find((k) => k.id === e.kararlar[g.sira ?? 0])!.stokEtkisi!;

  interface Kayit { kimlik: string; surum: number; govde: Record<string, unknown> | null }
  // Kararın uygunsuzlukları, açılış sırasıyla.
  const kayitlari = (e: Eco, sira = 0): Promise<Kayit[]> => o().vt.sorgu<Kayit>(
    "SELECT kimlik, surum, govde FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND (kimlik = $1 OR kimlik LIKE $1 || '-%') ORDER BY length(kimlik), kimlik", [`ncr-degisiklik-${String(e.kararlar[sira])}`]);
  // Kalite kaydı kendi ekranından kapatır; sorulan adedin hepsi bırakılır.
  const kaliteKapatir = async (kimlik: string, mrb: string): Promise<void> => {
    const k = (await o().vt.tek<Kayit>("SELECT kimlik, surum, govde FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
    const serbestMiktarlar = mrb === 'Hurda' || mrb === 'Yeniden işle' ? [] : (await t.sorulan(kimlik)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar }));
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, { govde: { ...k.govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN-VIR-1' }, surum: k.surum, serbestMiktarlar }));
  };
  // Kapanışı ekrandaki gibi iki adımda yapar: önce adetsiz gönderir, sorulan her lota verilen adedi yazar (verilmeyene 0).
  const adetleKapatir = async (kimlik: string, mrb: string, adetler: Readonly<Record<number, number>>): Promise<{ soru: { partiId: number; miktar: string; notlar: string[] }[]; uyari: string }> => {
    const k = (await o().vt.tek<Kayit>("SELECT kimlik, surum, govde FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
    const gonder = (serbestMiktarlar?: { partiId: number; miktar: string }[]) =>
      istek<{ uyari?: string; ayrinti?: { karantinaPartileri?: { partiId: number; redMiktar: string; notlar?: string[] }[] } }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`,
        { govde: { ...k.govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN-VIR-1' }, surum: k.surum, ...(serbestMiktarlar === undefined ? {} : { serbestMiktarlar }) });
    const ilk = await gonder(), sorulan = ilk.govde.ayrinti?.karantinaPartileri;
    if (ilk.durum === 200) return { soru: [], uyari: ilk.govde.uyari ?? '' };
    assert.ok(ilk.durum === 409 && sorulan !== undefined, JSON.stringify(ilk.govde));
    const son = await olur(gonder(sorulan.map((p) => ({ partiId: p.partiId, miktar: String(adetler[p.partiId] ?? 0) }))));
    return { soru: sorulan.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar, notlar: p.notlar ?? [] })), uyari: son.uyari ?? '' };
  };
  const sil = async (kimlik: string): Promise<void> => {
    const k = (await o().vt.tek<{ s: number }>("SELECT surum AS s FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/sil`, { surum: k.s }));
  };
  // Lotun bütün parçası: [serbest, karar bekleyen, kırmızı]. Her okumada lotun kırmızıya giden hareketinin defterde sahibi vardır (K3) ve bakiye hareketlerin toplamıdır.
  const lotta = async (parti: number): Promise<number[]> => {
    await denge();
    const s = (await o().vt.tek<Record<'s' | 'b' | 'r', number> & { sahipsiz: number }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'serbest'), 0)::float AS s, COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'karar_bekliyor'), 0)::float AS b,
              COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'red'), 0)::float AS r,
              (SELECT count(*)::int FROM stok_hareketi h WHERE h.parti_id = $1 AND h.hedef_kalite_durumu = 'red' AND h.kaynak_kalite_durumu <> 'red' AND h.aciklama LIKE 'Uygunsuzluk %'
                 AND NOT EXISTS (SELECT 1 FROM kalite_merkezi_karantina k WHERE k.stok_hareketi_id = h.id)) AS sahipsiz
         FROM stok_bakiye WHERE parti_id = $1`, [parti]))!;
    assert.equal(s.sahipsiz, 0, 'kırmızıya giden hareket karantina defterinde');
    return [s.s, s.b, s.r];
  };
  const hareketSayisi = async (): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n;
  // 40'lık hammadde lotu; islenen kadarı OP 10'dan geçmiş.
  const lotluEmir = async (islenen = 0) => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 });
    if (islenen > 0) await op10(e, islenen);
    return e;
  };
  return { ...t, adetleKapatir, eco, emri, etki, hareketSayisi, kaliteKapatir, karar, kararIste, kayitlari, lotEco, lotluEmir, lotta, satir, sil };
}
