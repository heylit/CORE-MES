// 5383'ün stok denemelerinin ortak kurulumu: uygunsuzluk açma ve kapatma, kararı beklenen sayım, ilk parça kararı. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { kmEtkilenenSorusu, type KmKarantinaPartileriCevabi, type KmOnaylaCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { type EtkilenenSecim, type EtkilenenSoru, ilkSatirlar } from './etkilenen-cevap-ortak.test.ts';
import { emirBaslat, emirNolari, emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';

// describe içinde bir kez çağrılır.
export function uygunsuzlukKarariOrtami(onek: string) {
  const t = olcumAyirmasiOrtami(onek);
  const { basla, ekle, emirAc, isEmriNo, istek, kisi, o, olur, statu, tx, yer } = t;
  const kayitlar = new Map<string, { govde: Record<string, unknown>; surum: number }>();
  const lotNo = async (parti: number): Promise<string> => (await o().vt.tek<{ l: string }>('SELECT lot_no AS l FROM stok_parti WHERE id = $1', [parti]))!.l;
  const emirNo = async (id: number): Promise<string> => (await tx((db) => emirNolari(db, [id]))).get(id)!;
  // Uygunsuzluğu bir kez kaydetmeyi dener; hangi parçaların etkilendiği sorulursa kayıt yazılmaz, soru döner.
  const dene = async (kimlik: string, alanlar: Record<string, unknown>, etkilenenParcalar?: EtkilenenSecim) => {
    const onceki = kayitlar.get(kimlik), govde = { ...(onceki?.govde ?? { no: kimlik, durum: 'Açık' }), ...alanlar };
    const c = await istek<KmOnaylaCevabi>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: onceki?.surum ?? null, ...(etkilenenParcalar === undefined ? {} : { etkilenenParcalar }) });
    if (c.durum === 200) kayitlar.set(kimlik, { govde, surum: c.govde.surum });
    const hata = c.govde as { mesaj?: string; ayrinti?: unknown };
    const soru = kmEtkilenenSorusu.safeParse(hata.ayrinti);
    return { durum: c.durum, govde: c.govde, mesaj: hata.mesaj ?? '', soru: soru.success ? soru.data.etkilenenParcalar : null };
  };
  // Uygunsuzluğu açar ya da verilen alanlarını değiştirir; ekrana dönen ileti döner. Hangi parça olduğu sorulursa sec cevaplar; verilmezse
  // işlenmemişten başlayarak kırmızı olmayan parça yazılır.
  const yaz = async (kimlik: string, alanlar: Record<string, unknown>, sec: (s: EtkilenenSoru) => EtkilenenSecim = ilkSatirlar): Promise<Omit<KmOnaylaCevabi, 'etiketler' | 'surum'>> => {
    let c = await dene(kimlik, alanlar);
    if (c.soru !== null) c = await dene(kimlik, alanlar, sec(c.soru));
    const { surum: _surum, etiketler, ...ileti } = await olur(Promise.resolve(c));
    // Kırmızıya parça ayrıldıysa yeni etiketi gelir, stok değişmediyse gelmez; hangi etiket olduğu ncr-karantina testindedir.
    const soz = ileti.bilgi ?? ileti.uyari ?? '';
    if (/hiçbir parça ayrılmadı|stok değişmedi/.test(soz)) assert.equal(etiketler, undefined, soz);
    for (const e of etiketler ?? []) assert.equal(e.tur, 'kalite-durum');
    return ileti;
  };
  // Emir verilirse (lotun emri) açılışın hareketi onu taşır; verilmezse uygunsuzluk yalnız lot numarasıyla açılır.
  const ac = async (kimlik: string, parti: number, miktar?: number, emir?: Emir, sec?: (s: EtkilenenSoru) => EtkilenenSecim): Promise<void> => {
    await yaz(kimlik, { lot: await lotNo(parti), emir: emir === undefined ? '' : await emirNo(emir.id), ...(miktar === undefined ? {} : { miktar }) }, sec);
  };
  const sil = async (kimlik: string): Promise<void> => {
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/sil`, { surum: kayitlar.get(kimlik)!.surum }));
  };
  // Pencerenin sorduğu lotlar; bırakılacak parça kalmadıysa boştur.
  const sorulan = async (kimlik: string) => (await olur(istek<KmKarantinaPartileriCevabi>('yonetici', 'GET', `/kalite-merkezi/ncr/${kimlik}/karantina-partileri`))).partiler;
  const kapatmayiDene = (kimlik: string, mrb: string, serbestMiktarlar: { partiId: number; miktar: string }[] = [], mrbGerekce = 'ORN-VIR-1') => {
    const { govde, surum } = kayitlar.get(kimlik)!;
    return istek<{ uyari?: string; ayrinti?: { karantinaPartileri?: KmKarantinaPartileriCevabi['partiler'] } }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`,
      { govde: { ...govde, durum: 'Kapalı', mrb, mrbGerekce }, surum, serbestMiktarlar });
  };
  const kapat = async (kimlik: string, mrb: string, serbestMiktarlar: { partiId: number; miktar: string }[] = []): Promise<string> =>
    (await olur(kapatmayiDene(kimlik, mrb, serbestMiktarlar))).uyari ?? '';
  // Adet bildirilmeden kapatınca pencerenin o karar için sorduğu lotlar; hiçbir şey sorulmuyorsa kayıt kapanır.
  const kapanisSorusu = async (kimlik: string, mrb: string) => (await kapatmayiDene(kimlik, mrb)).govde.ayrinti?.karantinaPartileri ?? [];
  // "Tamir" ile kapatır; adet verilmezse bırakılabilenin bütünü bırakılır. Kapanışın uyarısı döner.
  const tamir = async (kimlik: string, adet?: number): Promise<string> =>
    kapat(kimlik, 'Tamir (müşteri onaylı)', (await sorulan(kimlik)).map((p) => ({ partiId: p.partiId, miktar: adet === undefined ? p.redMiktar : String(adet) })));

  // İlk parça kararı beklenen sayım.
  const bekler = async (e: Emir, adet: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { kararBekliyor: true })));
  };
  // İki adım aynı anda sürerken verilen adıma başlama ve sayım; sayımda operatöre dönen uyarı.
  const adimaBasla = async (e: Emir, opNo: number): Promise<void> => {
    const op = await kisi('operator'), isEmriId = await isEmriNo(e.id, opNo);
    await tx((db) => emirBaslat(db, op, e.id, undefined, undefined, isEmriId));
  };
  const adimaSay = async (e: Emir, opNo: number, adet: number, kararBekliyor = false): Promise<string | null> => {
    const op = await kisi('operator'), isEmriId = await isEmriNo(e.id, opNo);
    return (await tx((db) => operatorTerminaliyle(db, () =>
      emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), kararBekliyor ? { kararBekliyor, isEmriId } : { ilkParca: 'gerekmez', isEmriId })))).uyari;
  };
  const ilkParca = (e: Emir, karar: 'onay' | 'ret', isEmriId?: number) =>
    olur(istek<{ adet: number; uyari?: string }>('yonetici', 'POST', `/kalite-merkezi/ilk-parca/${String(e.id)}/karar`, { karar, gerekce: 'ORN gerekçe', ...(isEmriId === undefined ? {} : { isEmriId }) }));
  const baslayan = async (g: Parameters<typeof emirAc>[1] = {}): Promise<Emir> => { const e = await emirAc(35, g); await basla(e.id); return e; };
  // Lotun OP 10 parçası (verilirse başka adımın): [serbest, bekleyen, red]. Uygunsuzluk lotun işlenmemiş malzemesini de alır: lot 40 adettir, pencere onu da sorar.
  const dagilim = (s: readonly { q: string; m: number }[]): number[] => ['serbest', 'karar_bekliyor', 'red'].map((q) => s.find((x) => x.q === q)?.m ?? 0);
  const lotun = async (parti: number, op = 10): Promise<number[]> =>
    dagilim(await o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 AND statu_id = $2 GROUP BY 1', [parti, statu.get(op)]));
  const malKabul = async (e: Emir, miktar: string): Promise<number> => {
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar, konumId: e.ist.konum }] }));
    return ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
  };
  // Lotun işlenmemiş malzemesi: [serbest, bekleyen, red].
  const ham = async (parti: number): Promise<number[]> => dagilim(await o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 AND statu_id IS NULL GROUP BY 1', [parti]));
  return { ...t, ac, adimaBasla, adimaSay, baslayan, bekler, dene, emirNo, ham, ilkParca, kapanisSorusu, kapat, kapatmayiDene, lotNo, lotun, malKabul, sil, sorulan, tamir, yaz };
}
