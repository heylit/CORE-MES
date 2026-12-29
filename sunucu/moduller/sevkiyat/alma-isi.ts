// 5416: malı bizim aracın alacağı iş, mal araç planı beklenmeden kabul edilince kapanır. Plan ve iş, kabulün satırları yazılmadan önce kilitlenir
// (kilit sırası: plan, iş, emir, kalem, stok); böyle bir iş yoksa plan kilidi alınmaz.
import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { acikIsiKilitle, ayirmaEngeli, istenAyir, type KilitliIs } from './is-ayirma.ts';
import { ALMA_ISI_DEGISTI, almaIsiKapanmadi, almaIsiOnayli, gelmisAlmaIsi, malGeldiMi } from './kurallar.ts';
import * as sorgu from './sorgular.ts';
import { gelenKabulleri } from './tum-isler.ts';

export type AlmaSuzgeci = sorgu.AlmaSuzgeci;
export type AlmaKilidi = ReadonlyMap<number, KilitliIs>;

export async function almaIsleriniKilitle(db: Db, s: AlmaSuzgeci): Promise<AlmaKilidi> {
  const isler = [...new Set((await sorgu.acikAlmaKalemleri(db, s)).map((k) => k.isId))].sort((a, b) => a - b);
  const kilit = new Map<number, KilitliIs>();
  // Bu sırada iptal edilen iş kabulü durdurmaz: kapatılacak iş kalmamıştır.
  for (const id of isler) {
    const kilitli = await acikIsiKilitle(db, id);
    if (kilitli !== null) kilit.set(id, kilitli);
  }
  return kilit;
}
// Kabul yazıldıktan sonra, aynı işlemde: beklediği malın hepsi gelen kalem işinden ayrılır, işi onaysız araçtan düşüp iptal olur. Kabul düzeltilirse kalem
// işsiz, yeniden araç bekler. Onaylı araç planına dokunulmaz; araç daha yola çıkmadıysa uyarı döner. aractan: bu kabulde aracın getirdiği seçilmiş kalemler.
export async function almaIsleriniKapat(db: Db, kilit: AlmaKilidi, s: AlmaSuzgeci, aractan: ReadonlySet<number>): Promise<string[]> {
  const kalemler = await sorgu.kalemleriKilitle(db, (await sorgu.acikAlmaKalemleri(db, s)).map((k) => k.kalemId));
  if (kalemler.some((k) => k.isId !== null && !kilit.has(k.isId))) throw cakisma(ALMA_ISI_DEGISTI);
  const kabuller = await gelenKabulleri(db, kalemler), uyarilar: string[] = [];
  for (const k of kalemler) {
    if (k.isId === null || !malGeldiMi(k.depoZamani, kabuller.get(k.id))) continue;
    const kilitli = kilit.get(k.isId)!;
    if (kilitli.is.durum === 'yolda') {
      const a = (await sorgu.islerinAyrintilari(db, [k.isId]))[0];
      if (a?.yolaCikis == null && !aractan.has(k.id)) uyarilar.push(almaIsiOnayli(a?.aracAd ?? null));
      continue;
    }
    const engel = await ayirmaEngeli(db, kilitli.is);
    if (engel === null) await istenAyir(db, k.id, kilitli); else uyarilar.push(almaIsiKapanmadi(engel));
  }
  return uyarilar;
}
// 5477: araçtan ya da sonuçtan dönen işin malı araç beklenmeden gelmişse iş yeniden planlanmaz, kapanır; yoksa araç gelmiş malı almaya giderdi.
// İşler çağıranda planıyla kilitlidir ve yolda değildir. kapanan: iptal edilen işler.
export async function gelmisAlmaIsleriniKapat(db: Db, isler: readonly KilitliIs[]): Promise<{ kapanan: Set<number>; uyarilar: string[] }> {
  const kilit = new Map(isler.map((x) => [x.is.id, x]));
  const gelis = (await sorgu.islerinKalemleri(db, [...kilit.keys()])).filter((k) => k.yon === 'gelis').map((k) => k.id);
  const kalemler = await sorgu.kalemleriKilitle(db, gelis), kabuller = await gelenKabulleri(db, kalemler);
  const gelen = kalemler.filter((k) => k.isId !== null && malGeldiMi(k.depoZamani, kabuller.get(k.id)));
  const adlar = await firmaAdlari(db, [...new Set(gelen.flatMap((k) => (k.firmaId === null ? [] : [k.firmaId])))]);
  const kapanan = new Set<number>(), uyarilar = new Set<string>();
  for (const k of gelen) {
    const kilitli = kilit.get(k.isId!)!, engel = await ayirmaEngeli(db, kilitli.is);
    if (engel !== null) { uyarilar.add(almaIsiKapanmadi(engel)); continue; }
    await istenAyir(db, k.id, kilitli);
    kapanan.add(kilitli.is.id);
    uyarilar.add(gelmisAlmaIsi(k.firmaId === null ? null : adlar.get(k.firmaId) ?? null));
  }
  return { kapanan, uyarilar: [...uyarilar] };
}
