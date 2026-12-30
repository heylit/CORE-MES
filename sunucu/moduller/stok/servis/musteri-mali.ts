import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { KiminMalzemesiCevabi, MusteriMallariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { birlikteKartlar, malzemeOzetleri, musteriKartlari, musterininKartlari, type KartSahibiEngeli } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { emirlerinMusterileri, emirNolari, komutOnbelleginde, sahibininIsiMi, uretimEmriOzeti, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, MUSTERI_MALI_SEVK, MUSTERININ_MALI, musteriFazlasiIletisi, musteriMaliIletisi, musteriPartisiIletisi, musteriUrunuIletisi, harcananLotIletisi, ikiMusterininUrunu, SIPARIS_BASKA_MUSTERI } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { adimBilgisi, oncekiSayilan } from './adim-plani.ts';
import { partilerinSahipleri, partininSahibi, uretimlerinSahipleri } from './parti-sahibi.ts';
import { kartinAyrilanAcigi } from './rezerve.ts';

// Kartın sahibi değişmeden önce malzemeler sorar: stokta miktarı var mı, yeni sahibi olmayan bir müşterinin işine ayrılmış mı.
export async function kartSahibiEngeli(db: Db, malzemeId: number, yeniSahip: number | null): Promise<KartSahibiEngeli> {
  const stokta = (await sorgular.degerGrubuMalzemeToplamlari(db, [malzemeId])).some((g) => binde(g.toplam) !== 0n);
  const lotlar = await sorgular.kartinLotDurumu(db, malzemeId, yeniSahip);
  const lotsuz = lotlar.lotsuz, baskaninLotu = yeniSahip === null ? null : lotlar.baskaninLotu;
  if (yeniSahip === null) return { stokta, tersEmirler: [], baskaninLotu, lotsuz };
  const emirler = [...new Set((await sorgular.rezerveler(db, [malzemeId])).map((r) => r.uretimEmriId))];
  const musteriler = await emirlerinMusterileri(db, emirler);
  const ters = emirler.filter((id) => !sahibininIsiMi(yeniSahip, musteriler.get(id) ?? []));
  const nolar = ters.length === 0 ? new Map<number, string>() : await emirNolari(db, ters);
  return { stokta, tersEmirler: ters.map((id) => nolar.get(id) ?? String(id)), baskaninLotu, lotsuz };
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
// partiId: verilen satır biliniyorsa; hem bizim hem müşterinin malı olabilen kartta sahibi parti söyler.
export async function sahibininIsineVer(db: Db, malzemeId: number, uretimEmriId: number, partiId: number | null = null): Promise<void> {
  const [ileti] = await iletiler(db, [malzemeId], uretimEmriId, true);
  if (ileti !== undefined) throw cakisma(ileti);
  const partiden = await baskasininPartisi(db, partiId, uretimEmriId);
  if (partiden !== null) throw cakisma(partiden);
}
async function baskasininPartisi(db: Db, partiId: number | null, uretimEmriId: number): Promise<string | null> {
  const p = partiId === null ? undefined : (await partilerinSahipleri(db, [partiId], uretimEmriId)).get(partiId);
  if (p === undefined) return null;
  const musteriler = (await emirlerinMusterileri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  if (p.sahipler.some((f) => sahibininIsiMi(f, musteriler))) return null;
  const emirNo = (await emirNolari(db, [uretimEmriId])).get(uretimEmriId) ?? String(uretimEmriId);
  const lotNo = p.lotNo ?? (await sorgular.partiBul(db, partiId!))?.lotNo ?? String(partiId);
  return p.lotNo === undefined ? musteriPartisiIletisi(lotNo, emirNo, musteriler.length) : musteriUrunuIletisi(`${lotNo} lotu`, emirNo, musteriler.length);
}
// İki müşterinin malından yapılmış parça, ikisinden birinin işine uyarıyla gider.
export async function ikiMusteriliUyarisi(db: Db, partiId: number | null, uretimEmriId: number | null): Promise<string | null> {
  if (partiId === null || uretimEmriId === null) return null;
  const p = (await partilerinSahipleri(db, [partiId], uretimEmriId)).get(partiId);
  return p?.lotNo === undefined || p.sahipler.length < 2 ? null : ikiMusterininUrunu(`${p.lotNo} lotu`);
}
// Bitmiş işten artan parça: hammaddesi müşterinin malıysa parça da yalnız onun işine verilir. Cevap, yazılıp söylenecek uyarıdır.
export async function artaniSahibininIsineVer(db: Db, eskiEmirId: number, yeniEmirId: number): Promise<string | null> {
  const sahipler = [...(await uretimlerinSahipleri(db, [eskiEmirId])).get(eskiEmirId) ?? []];
  if (sahipler.length === 0) return null;
  // Sahibi aynı anda değiştiren kart yazması bu işlemi bekler.
  await musterininKartlari(db, [...(await musteriKartlari(db)).keys()].sort((a, b) => a - b), true);
  const musteriler = (await emirlerinMusterileri(db, [yeniEmirId])).get(yeniEmirId) ?? [];
  const nolar = await emirNolari(db, [eskiEmirId, yeniEmirId]);
  const ad = `${nolar.get(eskiEmirId) ?? String(eskiEmirId)} işinden artan parça`;
  if (!sahipler.some((f) => sahibininIsiMi(f, musteriler))) throw cakisma(musteriUrunuIletisi(ad, nolar.get(yeniEmirId) ?? String(yeniEmirId), musteriler.length));
  return sahipler.length > 1 ? ikiMusterininUrunu(ad) : null;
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
  const karttan = bilgi === null ? null : await baskaIsinMaliUyarisi(db, [...new Set(bilgi.girdiler.map((x) => x.malzemeNo))], uretimEmriId);
  return [karttan, await harcananLotUyarisi(db, uretimEmriId)].filter((x) => x !== null).join(' ') || null;
}
// Hem bizim hem müşterinin malı olabilen kartta işin harcadığı lota bakılır.
async function harcananLotUyarisi(db: Db, uretimEmriId: number): Promise<string | null> {
  const lotlar = await sorgular.emirlerinSahipliTuketimi(db, [uretimEmriId]);
  if (lotlar.length === 0) return null;
  const musteriler = (await emirlerinMusterileri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  const ters = lotlar.filter((x) => !sahibininIsiMi(x.sahip, musteriler));
  if (ters.length === 0) return null;
  return harcananLotIletisi(ters.map((x) => x.lotNo), (await emirNolari(db, [uretimEmriId])).get(uretimEmriId) ?? String(uretimEmriId), musteriler.length);
}
export async function sayimMaliUyarisi(db: Db, g: { uretimEmriId: number; isEmriId: number | null; fark: string }, sayim: 'saglam' | 'hurda'): Promise<string | null> {
  if (binde(g.fark) <= 0n) return null;
  const sahipler = await musteriKartlari(db);
  if (sahipler.size === 0 && !await komutOnbelleginde(db, 'stok.sahipli-parti', () => sorgular.sahipliPartiVarMi(db))) return null;
  const uyarilar = [await girdiMaliUyarisi(db, g.uretimEmriId, g.isEmriId)];
  const bilgi = g.isEmriId === null ? null : await adimBilgisi(db, g.isEmriId);
  const emir = sayim === 'hurda' || bilgi?.sonAdim !== true ? null : await uretimEmriOzeti(db, g.uretimEmriId);
  if (emir !== null && g.isEmriId !== null) {
    const fazla = await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n) - BigInt(emir.adet) * 1000n;
    const kullanilan = fazla <= 0n ? [] : [
      ...(sahipler.size === 0 ? [] : await sorgular.emirlerinHamTuketimi(db, [...sahipler.keys()], [g.uretimEmriId])).filter((x) => binde(x.miktar) > 0n).map((x) => x.malzemeId),
      ...(await sorgular.emirlerinSahipliTuketimi(db, [g.uretimEmriId])).map((x) => x.malzemeId),
    ];
    if (kullanilan.length > 0) {
      const kartlar = await malzemeOzetleri(db, kullanilan);
      uyarilar.push(musteriFazlasiIletisi(emir.emirNo, bindenMetin(fazla), [...new Set(kullanilan)].map((no) => kartlar.get(no)?.kod ?? String(no))));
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
export interface CikanSatir { malzemeId: number; partiId: number | null }
export async function elleCikisDenetle(db: Db, satirlar: readonly CikanSatir[], uretimEmriId: number | null, cikisNedeni: string): Promise<string | null> {
  const olmus = cikisNedeni !== 'sevk' && cikisNedeni !== 'uretime_sarf';
  if (uretimEmriId !== null) {
    if (olmus) {
      const karttan = await baskaIsinMaliUyarisi(db, satirlar.map((x) => x.malzemeId), uretimEmriId);
      if (karttan !== null) return karttan;
      const partiden = new Set<string>();
      for (const x of satirlar) { const u = await baskasininPartisi(db, x.partiId, uretimEmriId); if (u !== null) partiden.add(u); }
      return partiden.size === 0 ? null : [...partiden].join(' ');
    }
    for (const x of [...satirlar].sort((a, b) => a.malzemeId - b.malzemeId)) await sahibininIsineVer(db, x.malzemeId, uretimEmriId, x.partiId);
    return null;
  }
  if (cikisNedeni === 'sevk') await emirsizSevkDenetle(db, satirlar);
  return null;
}
export async function emirsizSevkDenetle(db: Db, satirlar: readonly CikanSatir[]): Promise<void> {
  const kartli = await musterininKartlari(db, satirlar.map((x) => x.malzemeId), true);
  const partili = await sorgular.partiSahipleri(db, satirlar.flatMap((x) => x.partiId ?? []));
  const x = satirlar.find((s) => kartli.has(s.malzemeId) || (s.partiId !== null && partili.has(s.partiId)));
  if (x !== undefined) throw cakisma(MUSTERI_MALI_SEVK((await malzemeOzetleri(db, [x.malzemeId])).get(x.malzemeId)?.kod ?? `#${String(x.malzemeId)}`));
}
// Siparişten sevk ve ayırma: müşteri siparişin firmasıdır.
export async function firmayaVerilmeyenler(db: Db, malzemeIdler: readonly number[], firmaId: number, kilitle: boolean): Promise<ReadonlySet<number>> {
  return new Set([...await musterininKartlari(db, malzemeIdler, kilitle)].filter(([, sahip]) => sahip !== firmaId).map(([no]) => no));
}

export async function firmayaVerDenetle(db: Db, malzemeId: number, firmaId: number, kod: string): Promise<void> {
  if ((await firmayaVerilmeyenler(db, [malzemeId], firmaId, true)).has(malzemeId)) throw cakisma(SIPARIS_BASKA_MUSTERI(kod));
}
// Siparişten çıkışın satırları: müşterinin lotu yalnız onun siparişiyle, bizimkinden önce çıkar. İki müşterinin malından yapılmış parça en sona kalır.
export async function firmayaCikacaklar<T extends { partiId: number | null }>(db: Db, satirlar: readonly T[], firmaId: number | null): Promise<T[]> {
  const lotlar = await partilerinSahipleri(db, satirlar.flatMap((x) => x.partiId ?? []));
  if (lotlar.size === 0) return [...satirlar];
  const sira = (x: T): number | null => {
    const l = x.partiId === null ? undefined : lotlar.get(x.partiId);
    if (l === undefined) return 1;
    return firmaId === null || !l.sahipler.includes(firmaId) ? null : l.sahipler.length === 1 ? 0 : 2;
  };
  return satirlar.flatMap((x) => { const n = sira(x); return n === null ? [] : [{ x, n }]; }).sort((a, b) => a.n - b.n).map(({ x }) => x);
}
// Stoktan karşılama adayları: işin müşterisine ait olmayan kartlar seçenek değildir. İşi olmayan ihtiyaç bizimdir.
export async function isteKullanilmayanlar(db: Db, sahipler: ReadonlyMap<number, number>, uretimEmriId: number | null): Promise<ReadonlySet<number>> {
  if (sahipler.size === 0) return new Set();
  const musteriler = uretimEmriId === null ? [] : (await emirlerinMusterileri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  return new Set([...sahipler].filter(([, sahip]) => !sahibininIsiMi(sahip, musteriler)).map(([no]) => no));
}

// Parçayı yapan işlerin harcadığı müşteri malı, parçanın gittiği firmanın değilse söylenir.
export async function baskasininMalindanUyarisi(db: Db, emirIdler: readonly number[], firmaId: number | null): Promise<string | null> {
  const emirler = [...new Set(emirIdler)];
  if (emirler.length === 0) return null;
  const sahipler = await musteriKartlari(db);
  const kullanilan = [
    ...(sahipler.size === 0 ? [] : await sorgular.emirlerinHamTuketimi(db, [...sahipler.keys()], emirler)).filter((x) => binde(x.miktar) > 0n && sahipler.get(x.malzemeId) !== firmaId),
    ...(await sorgular.emirlerinSahipliTuketimi(db, emirler)).filter((x) => x.sahip !== firmaId),
  ];
  if (kullanilan.length === 0) return null;
  const nolar = await emirNolari(db, kullanilan.map((x) => x.uretimEmriId));
  const kartlar = await malzemeOzetleri(db, kullanilan.map((x) => x.malzemeId));
  const adlar = [...new Set(kullanilan.map((x) => `${nolar.get(x.uretimEmriId) ?? String(x.uretimEmriId)}: ${kartlar.get(x.malzemeId)?.kod ?? String(x.malzemeId)}`))];
  return `Bu parça başka müşterinin gönderdiği malzemeden yapıldı (${adlar.join(', ')}). Kimin malzemesi olduğu malzeme kartında ya da lotunda yazar.`;
}
// Fasondan başka kartla dönen müşteri malı: dönen kartın sahibi aynı müşteri değilse mal kabulde söylenir; sonrasında lot sahibini taşımaz.
export async function donenMalUyarisi(db: Db, gidenId: number, donenId: number, gidenParti: number | null): Promise<string | null> {
  if (gidenId === donenId) return null;
  const sahipler = await musterininKartlari(db, [gidenId, donenId], false);
  const sahip = sahipler.get(gidenId) ?? await partininSahibi(db, gidenParti) ?? undefined;
  if (sahip === undefined || sahipler.get(donenId) === sahip) return null;
  const kartlar = await malzemeOzetleri(db, [gidenId, donenId]);
  const kod = (no: number) => kartlar.get(no)?.kod ?? String(no);
  return `${kod(donenId)}, müşterinin gönderdiği ${kod(gidenId)} malzemesinden yapıldı; yalnız o müşterinin işine verin.`;
}
// Stok ekranlarının "Müşterinin malı" işareti. Müşterileri okumayan kişi adı görmez.
export async function musteriMallari(db: Db, k: Kullanici): Promise<MusteriMallariCevabi> {
  const sahipler = await musteriKartlari(db);
  const partiler = (await sorgular.eldekiMusteriPartileri(db)).filter((p) => !sahipler.has(p.malzemeId));
  const adlar = await gorulenAdlar(db, k, [...sahipler.values(), ...partiler.map((p) => p.sahip)]);
  return {
    mallar: [...sahipler].map(([malzemeId, firma]) => ({ malzemeId, musteri: adlar.get(firma) ?? null })),
    partiler: partiler.map((p) => ({ partiId: p.partiId, malzemeId: p.malzemeId, musteri: adlar.get(p.sahip) ?? null })),
  };
}
export async function kiminMalzemesi(db: Db, k: Kullanici, malzemeIdler: readonly number[]): Promise<KiminMalzemesiCevabi> {
  const l = [...await birlikteKartlar(db, malzemeIdler)];
  const adlar = await gorulenAdlar(db, k, l.flatMap(([, firma]) => firma ?? []));
  return { sorulanlar: l.map(([malzemeId, id]) => ({ malzemeId, musteri: id === null ? null : { id, ad: adlar.get(id) ?? null } })) };
}
const gorulenAdlar = async (db: Db, k: Kullanici | null, firmalar: readonly number[]): Promise<ReadonlyMap<number, string>> => (
  firmalar.length > 0 && k !== null && islemVarMi(k, 'musteri-tedarikci.oku') ? firmaAdlari(db, [...new Set(firmalar)]) : new Map<number, string>());
// Mal kabul belgesinin sahibi: belgede tek sahip vardır, partilerinden okunur.
export async function belgeninSahibi(db: Db, k: Kullanici, partiIdler: readonly number[]): Promise<{ id: number; ad: string | null } | null> {
  const id = [...(await sorgular.partiSahipleri(db, partiIdler)).values()][0];
  return id === undefined ? null : { id, ad: (await gorulenAdlar(db, k, [id])).get(id) ?? null };
}
// Etiketin satırı; bizim malda null. Kartın bütün miktarı müşterininse sahibini kart söyler.
export async function etiketteMusteriMali(db: Db, k: Kullanici | null, satirlar: readonly { partiId: number; malzemeId: number }[]): Promise<Map<number, string>> {
  const kartli = await musterininKartlari(db, satirlar.map((x) => x.malzemeId)), partili = await sorgular.partiSahipleri(db, satirlar.map((x) => x.partiId));
  const sahibi = new Map(satirlar.flatMap((x) => { const f = kartli.get(x.malzemeId) ?? partili.get(x.partiId); return f === undefined ? [] : [[x.partiId, f] as const]; }));
  const adlar = await gorulenAdlar(db, k, [...sahibi.values()]);
  return new Map([...sahibi].map(([parti, f]) => [parti, MUSTERININ_MALI(adlar.get(f) ?? null)]));
}

// İşin müşterisini değiştiren yazma (emri siparişe bağlama, projenin müşterisi): işe ayrılmış müşteri malı yeni müşterinin değilse yazılmaz.
// Değişiklikten önce de ters olan ayırma bu yazmayı durdurmaz.
export async function musterisiDegisirken<T>(db: Db, is: () => Promise<T>): Promise<T> {
  const sahipler = await musteriKartlari(db);
  const partililer = await sorgular.musteriliAyrilanKartlar(db);
  if (sahipler.size === 0 && partililer.length === 0) return is();
  const tersler = async (): Promise<{ malzemeId: number; uretimEmriId: number }[]> => {
    if (sahipler.size === 0) return [];
    const r = await sorgular.rezerveler(db, [...sahipler.keys()]);
    const musteriler = await emirlerinMusterileri(db, r.map((x) => x.uretimEmriId));
    return r.filter((x) => !sahibininIsiMi(sahipler.get(x.malzemeId)!, musteriler.get(x.uretimEmriId) ?? []));
  };
  const reddet = async (malzemeId: number, uretimEmriId: number): Promise<never> => {
    const kod = (await malzemeOzetleri(db, [malzemeId])).get(malzemeId)?.kod ?? String(malzemeId);
    const no = (await emirNolari(db, [uretimEmriId])).get(uretimEmriId) ?? String(uretimEmriId);
    throw cakisma(`${no} işine başka müşterinin malzemesi ayrılmış (${kod}). Önce o ayırmayı kaldırın.`);
  };
  const once = new Set((await tersler()).map((x) => `${String(x.malzemeId)}:${String(x.uretimEmriId)}`));
  const ayrilanlar = partililer.length === 0 ? [] : (await sorgular.rezerveler(db, partililer)).filter((r) => r.statuId === null && binde(r.miktar) > 0n);
  const isler = [...new Set(ayrilanlar.map((r) => r.uretimEmriId))];
  const onceki = await emirlerinMusterileri(db, isler);
  const aciklar = new Map<number, bigint>();
  for (const no of partililer) aciklar.set(no, await kartinAyrilanAcigi(db, no));
  const sonuc = await is();
  const yeni = (await tersler()).find((x) => !once.has(`${String(x.malzemeId)}:${String(x.uretimEmriId)}`));
  if (yeni !== undefined) return reddet(yeni.malzemeId, yeni.uretimEmriId);
  // Hem bizim hem müşterinin malı olabilen kartta ayrılan, partilere göre tartılır: müşterinin partisinden karşılanan pay yeni müşteriye kalmaz.
  const sonraki = await emirlerinMusterileri(db, isler);
  const degisen = new Set(isler.filter((e) => [...(onceki.get(e) ?? [])].sort().join() !== [...(sonraki.get(e) ?? [])].sort().join()));
  for (const r of ayrilanlar) {
    if (degisen.has(r.uretimEmriId) && await kartinAyrilanAcigi(db, r.malzemeId) > (aciklar.get(r.malzemeId) ?? 0n)) return reddet(r.malzemeId, r.uretimEmriId);
  }
  return sonuc;
}
