import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SepetCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { IzsizGoturulecek } from './malzeme-takibi.ts';
import { bildirimGonder } from '../../bildirim/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { ISTEK_GECIS_KAYNAKLARI, ISTEK_KAPANDI_ARABADA, SATIR_BASKASINDA, ISTEK_TAMAMI_GITTI, binde, bindenMetin, cikisOnerisi, devralinacakMiktar, istegeKalan, partiEtiketi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { kapaliIslerinLotlari } from './kendi-lotu.ts';
import { emirNoDe, emirNoHaritasi, korumali, sktBugun } from './ortak.ts';
import { oneriIsaretleri } from './parti-sahibi.ts';
import { islerineBagla, istekIstasyonlari, istekKapsaminiDenetle, istekleriAdlandir, sepet } from './teslim.ts';

// Depocunun iki listesinden Götürülecek (4868): açık istekler, arabadakiler ve alınacak göz tek okumada. Sorgu sayısı istekle büyümez.
const LISTE_SINIRI = 500;
export async function goturulecekler(db: Db, k: Kullanici): Promise<IzsizGoturulecek> {
  const istasyonlar = await istekIstasyonlari(db, k);
  const ham = await sorgular.acikIstekler(db, istasyonlar, LISTE_SINIRI);
  const toplam = ham.length < LISTE_SINIRI ? ham.length : await sorgular.acikIstekSayisi(db, istasyonlar);
  const teslimler = new Map((await sorgular.yoldaTeslimleri(db, ham.map((i) => i.id))).map((t) => [t.istekId, t]));
  const kalani = (i: { id: number; miktar: string }): bigint => { const t = teslimler.get(i.id); return t === undefined ? binde(i.miktar) : istegeKalan(i.miktar, t); };
  // Tamamı yolda olan istek depo için bitmiştir; listede durmaz, sayısı yazılır.
  const acik = ham.filter((i) => kalani(i) > 0n);
  const idler = acik.map((i) => i.id), malzemeler = [...new Set(acik.map((i) => i.malzemeId))];
  const satirlar = (await islerineBagla(db, [await istekleriAdlandir(db, acik)]))[0]!;
  const arabalar = await sorgular.arabadakiler(db, idler);
  const redler = new Map((await sorgular.sonRedler(db, idler)).map((r) => [r.istekId, r]));
  const bakiyeler = await sorgular.serbestBakiyelerToplu(db, malzemeler);
  const lotEmirleri = await sorgular.hammaddeLotEmirleri(db, bakiyeler.flatMap((b) => (b.partiId === null ? [] : [b.partiId])));
  const kapaliIsin = lotEmirleri.size > 0 ? await kapaliIslerinLotlari(db, bakiyeler) : () => null;
  const anahtar = (x: { malzemeId: number; konumId: number; partiId: number | null }): string => `${x.malzemeId}:${x.konumId}:${x.partiId ?? ''}`;
  const ayrilan = new Map((await sorgular.gozdenAyrilanlar(db, malzemeler)).map((x) => [anahtar(x), binde(x.miktar)]));
  const kisiler = await kisiAdlari(db, [...new Set(arabalar.map((a) => a.kisiId))]);
  const nolar = await emirNoHaritasi(db, [...bakiyeler.map((b) => b.uretimEmriId), ...arabalar.map((a) => a.partiEmirId)]);
  const isaret = await oneriIsaretleri(db, bakiyeler, acik.map((i) => i.uretimEmriId));
  const bugun = sktBugun();
  return {
    yolda: ham.length - acik.length, gizli: toplam - ham.length,
    istekler: satirlar.map((i) => {
      const benimkiler = arabalar.filter((a) => a.istekId === i.id);
      const kalan = kalani(i) - benimkiler.reduce((t, a) => t + binde(a.miktar), 0n);
      // Süren başka emrin üretim lotu bu isteğe önerilmez (teslim penceresiyle aynı eleme).
      const uygun = bakiyeler.filter((b) => b.malzemeId === i.malzemeId && (b.partiId === null || !lotEmirleri.has(b.partiId) || lotEmirleri.get(b.partiId) === i.uretimEmriId || (i.uretimEmriId !== null && kapaliIsin(b) !== null)));
      const oneri = (serbest: (b: (typeof uygun)[number]) => bigint) => cikisOnerisi(uygun.map((b) => ({
        ...isaret(b, i.uretimEmriId),
        bakiyeId: b.id, konumId: b.konumId, konumKod: b.konumKod, konumTur: b.konumTur, partiId: b.partiId, miktar: bindenMetin(serbest(b)), ilkGiris: b.ilkGiris, sonKullanma: b.sonKullanma,
        partiEtiketi: b.partiId === null ? null : partiEtiketi(b, emirNoDe(nolar, b.uretimEmriId)),
      })), bindenMetin(kalan), bugun);
      const alinacak = kalan <= 0n ? [] : oneri((b) => { const m = binde(b.miktar) - (ayrilan.get(anahtar(b)) ?? 0n); return m > 0n ? m : 0n; }).oneriler;
      const red = redler.get(i.id);
      return {
        ...i, kalan: bindenMetin(kalan > 0n ? kalan : 0n),
        arabadakiler: benimkiler.map((a) => ({
          satirId: a.satirId, kisiId: a.kisiId, kisiAd: kisiler.get(a.kisiId) ?? null, benim: a.kisiId === k.id, miktar: bindenMetin(binde(a.miktar)), eklenme: a.eklenme, konumKod: a.konumKod, partiId: a.partiId,
          partiEtiketi: a.partiId === null ? null : partiEtiketi({ lotNo: a.lotNo, tedarikciPartiNo: a.tedarikciPartiNo, dokumNo: a.dokumNo, uretimEmriId: a.partiEmirId }, emirNoDe(nolar, a.partiEmirId)),
        })),
        oneriler: alinacak.map(({ bakiyeId: _bakiye, ...o }) => o),
        neden: kalan <= 0n || alinacak.length > 0 ? null : oneri((b) => binde(b.miktar)).veriYetersiz ? 'stok-yok' as const : 'ayrilmis' as const,
        red: red === undefined ? null : { neden: red.neden, konumKod: red.konumKod, miktar: bindenMetin(binde(red.miktar)) },
      };
    }),
  };
}

// "Ben götüreyim": yalnız isteğe bağlı satır el değiştirir; stok hareketi yazılmaz, istek yeniden açılmaz. Eski sahibi o an bırakıyorsa
// isteğin kilidini ilk alan kazanır, ikinci satırı yerinde bulamaz.
export async function arabadanDevral(db: Db, k: Kullanici, satirId: number, eskiKisiId: number): Promise<SepetCevabi> {
  const once = await sorgular.sepetSatiriSahibi(db, satirId);
  if (once === null || once.kisiId !== eskiKisiId) throw cakisma(SATIR_BASKASINDA);
  if (once.kisiId === k.id) throw cakisma('Bu satır zaten sepetinizde.');
  if (once.istekId === null) throw cakisma('Yalnız isteğe bağlı satır devralınır.');
  const istek = (await sorgular.istekBul(db, once.istekId, true))!;
  await istekKapsaminiDenetle(db, k, istek.istasyonId);
  if (!ISTEK_GECIS_KAYNAKLARI.teslim.includes(istek.durum)) throw cakisma(ISTEK_KAPANDI_ARABADA);
  const satir = (await sorgular.sepetSatirlari(db, eskiKisiId, true)).find((x) => x.id === satirId && x.istekId === istek.id);
  if (satir === undefined) throw cakisma(SATIR_BASKASINDA);
  // Eski sahibinin öteki satırı sayılmaz: iki satır birbirini kilitler, ikisi de devralınamazdı.
  const digerArabalar = (await sorgular.arabadakiler(db, [istek.id])).filter((x) => x.kisiId !== eskiKisiId).reduce((t, x) => t + binde(x.miktar), 0n);
  const kalan = istegeKalan(istek.miktar, await sorgular.istegeTeslimler(db, istek.id));
  const tasinan = devralinacakMiktar(binde(istek.miktar), kalan, binde(satir.miktar), digerArabalar);
  if (tasinan <= 0n) throw cakisma(kalan <= 0n ? ISTEK_TAMAMI_GITTI : 'İsteğin kalanı zaten sepette; bu satır fazla.');
  const miktar = bindenMetin(tasinan), artan = binde(satir.miktar) - tasinan;
  const benim = (await sorgular.sepetSatirlari(db, k.id, true)).find((x) => x.istekId === istek.id && x.malzemeId === satir.malzemeId && x.kaynakKonumId === satir.kaynakKonumId
    && x.partiId === satir.partiId && x.refakatPartisiId === satir.refakatPartisiId);
  await korumali(async () => {
    if (benim === undefined) await sorgular.sepetSatiriniDevret(db, satirId, eskiKisiId, k.id, miktar);
    else {
      await sorgular.sepettenSil(db, satirId, eskiKisiId);
      await sorgular.sepetSatirinaEkle(db, benim.id, { kisiId: k.id, miktar, refakatPartisiId: null, hedefKonumId: null, tavan: null });
    }
  });
  const o = await malzemeOzeti(db, satir.malzemeId);
  const birim = o?.birim ? ` ${o.birim}` : '';
  await bildirimGonder(db, {
    tur: 'stok.araba-devralindi', kayitNo: istek.no, baslik: `${istek.no}: ${o?.ad ?? o?.kod ?? 'malzeme'} artık başkasında`.slice(0, 200),
    metin: `${miktar}${birim} malzemeyi ${(await kisiAdlari(db, [k.id])).get(k.id) ?? 'başka depocu'} götürüyor; sepetinden çıktı.${artan > 0n ? ` ${bindenMetin(artan)}${birim} fazla; istasyona başka yoldan gitti, depoya geri koy.` : ''}`,
    kisiler: [eskiKisiId], haric: k.id, kaynakKimlik: `${istek.no}:${satirId}`,
  });
  return sepet(db, k.id);
}
