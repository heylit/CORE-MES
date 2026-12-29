import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { MusteriMallariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri, musteriKartlari, musterininKartlari, type KartSahibiEngeli } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { emirlerinMusterileri, emirNolari, sahibininIsiMi, uretimEmriOzeti, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, MUSTERI_MALI_SEVK, musteriFazlasiIletisi, musteriMaliIletisi, SIPARIS_BASKA_MUSTERI } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { adimBilgisi, oncekiSayilan } from './adim-plani.ts';

// Kartın sahibi değişmeden önce malzemeler sorar: stokta miktarı var mı, yeni sahibi olmayan bir müşterinin işine ayrılmış mı.
export async function kartSahibiEngeli(db: Db, malzemeId: number, yeniSahip: number | null): Promise<KartSahibiEngeli> {
  const stokta = (await sorgular.degerGrubuMalzemeToplamlari(db, [malzemeId])).some((g) => binde(g.toplam) !== 0n);
  if (yeniSahip === null) return { stokta, tersEmirler: [] };
  const emirler = [...new Set((await sorgular.rezerveler(db, [malzemeId])).map((r) => r.uretimEmriId))];
  const musteriler = await emirlerinMusterileri(db, emirler);
  const ters = emirler.filter((id) => !sahibininIsiMi(yeniSahip, musteriler.get(id) ?? []));
  const nolar = ters.length === 0 ? new Map<number, string>() : await emirNolari(db, ters);
  return { stokta, tersEmirler: ters.map((id) => nolar.get(id) ?? String(id)) };
}

// Müşterinin malı olup bu işlerde kullanılamayan kartlar: emir -> kartlar. İşin kendi ürünü sayılmaz, o işten çıkmıştır. kilitle: karar
// işlem bitene kadar geçerli kalsın diye kart paylaşımlı kilitlenir; sahibi aynı anda değiştiren bekler.
async function kullanilamayanlar(db: Db, malzemeIdler: readonly number[], emirIdler: readonly number[], kilitle: boolean): Promise<Map<number, { malzemeId: number; musteriSayisi: number }[]>> {
  const sahipler = emirIdler.length === 0 ? new Map<number, number>() : await musterininKartlari(db, malzemeIdler, kilitle);
  if (sahipler.size === 0) return new Map();
  const musteriler = await emirlerinMusterileri(db, emirIdler);
  const ozetler = await uretimEmriOzetleri(db, [...new Set(emirIdler)]);
  return new Map([...new Set(emirIdler)].flatMap((emir) => {
    const isin = musteriler.get(emir) ?? [];
    const l = [...sahipler].filter(([no, sahip]) => no !== ozetler.get(emir)?.malzemeNo && !sahibininIsiMi(sahip, isin)).map(([malzemeId]) => ({ malzemeId, musteriSayisi: isin.length }));
    return l.length === 0 ? [] : [[emir, l] as const];
  }));
}
const iletiler = async (db: Db, malzemeIdler: readonly number[], uretimEmriId: number, kilitle: boolean): Promise<string[]> => {
  const l = (await kullanilamayanlar(db, malzemeIdler, [uretimEmriId], kilitle)).get(uretimEmriId) ?? [];
  if (l.length === 0) return [];
  const kartlar = await malzemeOzetleri(db, l.map((x) => x.malzemeId));
  const emirNo = (await emirNolari(db, [uretimEmriId])).get(uretimEmriId) ?? String(uretimEmriId);
  return l.map((x) => musteriMaliIletisi(kartlar.get(x.malzemeId)?.kod ?? `#${String(x.malzemeId)}`, emirNo, x.musteriSayisi));
};
// Ayırma, toplama ve üretime verme: müşterinin malı başka işe verilmez.
export async function sahibininIsineVer(db: Db, malzemeId: number, uretimEmriId: number): Promise<void> {
  const [ileti] = await iletiler(db, [malzemeId], uretimEmriId, true);
  if (ileti !== undefined) throw cakisma(ileti);
}
// Bitmiş işten artan parça: hammaddesi müşterinin malıysa parça da yalnız onun işine verilir. Kolun hammaddesini üst işi harcamış olabilir.
export async function artaniSahibininIsineVer(db: Db, eskiEmirId: number, yeniEmirId: number): Promise<void> {
  const sahipler = await musteriKartlari(db);
  if (sahipler.size === 0) return;
  const zincir = [eskiEmirId];
  for (let ust = (await uretimEmriOzeti(db, eskiEmirId))?.ustEmirId ?? null; ust !== null; ust = (await uretimEmriOzeti(db, ust))?.ustEmirId ?? null) zincir.push(ust);
  const kullanilan = (await sorgular.emirlerinHamTuketimi(db, [...sahipler.keys()], zincir)).filter((x) => binde(x.miktar) > 0n).map((x) => x.malzemeId);
  for (const m of [...new Set(kullanilan)].sort((a, b) => a - b)) await sahibininIsineVer(db, m, yeniEmirId);
}
// Olmuş işin kaydı (sayım, başlatma, fire): yazılır, yanlışlık söylenir.
export async function baskaIsinMaliUyarisi(db: Db, malzemeIdler: readonly number[], uretimEmriId: number): Promise<string | null> {
  const l = await iletiler(db, malzemeIdler, uretimEmriId, false);
  return l.length === 0 ? null : l.join(' ');
}
// Başlatma ve sayım: adımın girdisi başka müşterinin malıysa söylenir. Sayım ayrıca siparişten fazla çıkan parçanın müşterinin malından
// yapıldığını söyler; fazlası satılabilir, kararı kişinindir.
export async function girdiMaliUyarisi(db: Db, uretimEmriId: number, isEmriId: number | null): Promise<string | null> {
  const bilgi = isEmriId === null ? null : await adimBilgisi(db, isEmriId);
  return bilgi === null ? null : baskaIsinMaliUyarisi(db, [...new Set(bilgi.girdiler.map((x) => x.malzemeNo))], uretimEmriId);
}
export async function sayimMaliUyarisi(db: Db, g: { uretimEmriId: number; isEmriId: number | null; fark: string }, sayim: 'saglam' | 'hurda'): Promise<string | null> {
  if (binde(g.fark) <= 0n) return null;
  const sahipler = await musteriKartlari(db);
  if (sahipler.size === 0) return null;
  const uyarilar = [await girdiMaliUyarisi(db, g.uretimEmriId, g.isEmriId)];
  const bilgi = g.isEmriId === null ? null : await adimBilgisi(db, g.isEmriId);
  const emir = sayim === 'hurda' || bilgi?.sonAdim !== true ? null : await uretimEmriOzeti(db, g.uretimEmriId);
  if (emir !== null && g.isEmriId !== null) {
    const fazla = await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n) - BigInt(emir.adet) * 1000n;
    const kullanilan = fazla <= 0n ? [] : (await sorgular.emirlerinHamTuketimi(db, [...sahipler.keys()], [g.uretimEmriId])).filter((x) => binde(x.miktar) > 0n);
    if (kullanilan.length > 0) {
      const kartlar = await malzemeOzetleri(db, kullanilan.map((x) => x.malzemeId));
      uyarilar.push(musteriFazlasiIletisi(emir.emirNo, bindenMetin(fazla), kullanilan.map((x) => kartlar.get(x.malzemeId)?.kod ?? String(x.malzemeId))));
    }
  }
  return uyarilar.filter((x) => x !== null).join(' ') || null;
}
// Kendiliğinden ayırma: işin alamayacağı emirler sıraya girmez.
export async function sahibininEmirleri(db: Db, malzemeId: number, emirIdler: readonly number[], kilitle = false): Promise<ReadonlySet<number>> {
  const ters = await kullanilamayanlar(db, [malzemeId], emirIdler, kilitle);
  return new Set(emirIdler.filter((id) => !ters.has(id)));
}
// Elle çıkış. Sevkte alıcı yazılmadığı için müşterinin malı yalnız kendi siparişiyle ya da "Müşteriye iade" ile çıkar.
export async function elleCikisDenetle(db: Db, malzemeIdler: readonly number[], uretimEmriId: number | null, cikisNedeni: string): Promise<string | null> {
  const olmus = cikisNedeni !== 'sevk' && cikisNedeni !== 'uretime_sarf';
  if (uretimEmriId !== null) {
    if (olmus) return baskaIsinMaliUyarisi(db, malzemeIdler, uretimEmriId);
    for (const m of [...new Set(malzemeIdler)].sort((a, b) => a - b)) await sahibininIsineVer(db, m, uretimEmriId);
    return null;
  }
  if (cikisNedeni === 'sevk') await emirsizSevkDenetle(db, malzemeIdler);
  return null;
}
export async function emirsizSevkDenetle(db: Db, malzemeIdler: readonly number[]): Promise<void> {
  const [no] = [...(await musterininKartlari(db, malzemeIdler, true)).keys()];
  if (no !== undefined) throw cakisma(MUSTERI_MALI_SEVK((await malzemeOzetleri(db, [no])).get(no)?.kod ?? `#${String(no)}`));
}
// Siparişten sevk ve ayırma: müşteri siparişin firmasıdır.
export async function firmayaVerilmeyenler(db: Db, malzemeIdler: readonly number[], firmaId: number, kilitle: boolean): Promise<ReadonlySet<number>> {
  return new Set([...await musterininKartlari(db, malzemeIdler, kilitle)].filter(([, sahip]) => sahip !== firmaId).map(([no]) => no));
}

export async function firmayaVerDenetle(db: Db, malzemeId: number, firmaId: number, kod: string): Promise<void> {
  if ((await firmayaVerilmeyenler(db, [malzemeId], firmaId, true)).has(malzemeId)) throw cakisma(SIPARIS_BASKA_MUSTERI(kod));
}
// Stoktan karşılama adayları: işin müşterisine ait olmayan kartlar seçenek değildir. İşi olmayan ihtiyaç bizimdir.
export async function isteKullanilmayanlar(db: Db, sahipler: ReadonlyMap<number, number>, uretimEmriId: number | null): Promise<ReadonlySet<number>> {
  if (sahipler.size === 0) return new Set();
  const musteriler = uretimEmriId === null ? [] : (await emirlerinMusterileri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  return new Set([...sahipler].filter(([, sahip]) => !sahibininIsiMi(sahip, musteriler)).map(([no]) => no));
}

// Parçayı yapan işlerin harcadığı müşteri malı, parçanın gittiği firmanın değilse söylenir. Parti sahibi 2. adıma kadar tutulmadığı için
// çıkış durmaz.
export async function baskasininMalindanUyarisi(db: Db, emirIdler: readonly number[], firmaId: number | null): Promise<string | null> {
  const emirler = [...new Set(emirIdler)];
  if (emirler.length === 0) return null;
  const sahipler = await musteriKartlari(db);
  if (sahipler.size === 0) return null;
  const kullanilan = (await sorgular.emirlerinHamTuketimi(db, [...sahipler.keys()], emirler)).filter((x) => binde(x.miktar) > 0n && sahipler.get(x.malzemeId) !== firmaId);
  if (kullanilan.length === 0) return null;
  const nolar = await emirNolari(db, kullanilan.map((x) => x.uretimEmriId));
  const kartlar = await malzemeOzetleri(db, kullanilan.map((x) => x.malzemeId));
  const adlar = [...new Set(kullanilan.map((x) => `${nolar.get(x.uretimEmriId) ?? String(x.uretimEmriId)}: ${kartlar.get(x.malzemeId)?.kod ?? String(x.malzemeId)}`))];
  return `Bu parça başka müşterinin gönderdiği malzemeden yapıldı (${adlar.join(', ')}). Malzemenin sahibi kartında yazar.`;
}
// Fasondan başka kartla dönen müşteri malı: dönen kartın sahibi aynı müşteri değilse mal kabulde söylenir; sonrasında lot sahibini taşımaz.
export async function donenMalUyarisi(db: Db, gidenId: number, donenId: number): Promise<string | null> {
  if (gidenId === donenId) return null;
  const sahipler = await musterininKartlari(db, [gidenId, donenId], false);
  const sahip = sahipler.get(gidenId);
  if (sahip === undefined || sahipler.get(donenId) === sahip) return null;
  const kartlar = await malzemeOzetleri(db, [gidenId, donenId]);
  const kod = (no: number) => kartlar.get(no)?.kod ?? String(no);
  return `${kod(donenId)}, müşterinin gönderdiği ${kod(gidenId)} malzemesinden yapıldı; yalnız o müşterinin işine verin.`;
}
// Stok ekranlarının "Müşterinin malı" işareti. Müşterileri okumayan kişi adı görmez.
export async function musteriMallari(db: Db, k: Kullanici): Promise<MusteriMallariCevabi> {
  const sahipler = await musteriKartlari(db);
  const adlar = islemVarMi(k, 'musteri-tedarikci.oku') ? await firmaAdlari(db, [...new Set(sahipler.values())]) : new Map<number, string>();
  return { mallar: [...sahipler].map(([malzemeId, firma]) => ({ malzemeId, musteri: adlar.get(firma) ?? null })) };
}

// İşin müşterisini değiştiren yazma (emri siparişe bağlama, projenin müşterisi): işe ayrılmış müşteri malı yeni müşterinin değilse yazılmaz.
// Değişiklikten önce de ters olan ayırma bu yazmayı durdurmaz.
export async function musterisiDegisirken<T>(db: Db, is: () => Promise<T>): Promise<T> {
  const sahipler = await musteriKartlari(db);
  if (sahipler.size === 0) return is();
  const tersler = async (): Promise<{ malzemeId: number; uretimEmriId: number }[]> => {
    const r = await sorgular.rezerveler(db, [...sahipler.keys()]);
    const musteriler = await emirlerinMusterileri(db, r.map((x) => x.uretimEmriId));
    return r.filter((x) => !sahibininIsiMi(sahipler.get(x.malzemeId)!, musteriler.get(x.uretimEmriId) ?? []));
  };
  const once = new Set((await tersler()).map((x) => `${String(x.malzemeId)}:${String(x.uretimEmriId)}`));
  const sonuc = await is();
  const yeni = (await tersler()).find((x) => !once.has(`${String(x.malzemeId)}:${String(x.uretimEmriId)}`));
  if (yeni !== undefined) {
    const kod = (await malzemeOzetleri(db, [yeni.malzemeId])).get(yeni.malzemeId)?.kod ?? String(yeni.malzemeId);
    const no = (await emirNolari(db, [yeni.uretimEmriId])).get(yeni.uretimEmriId) ?? String(yeni.uretimEmriId);
    throw cakisma(`${no} işine başka müşterinin malzemesi ayrılmış (${kod}). Önce o ayırmayı kaldırın.`);
  }
  return sonuc;
}
