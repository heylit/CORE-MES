import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, eskiSurum } from '#cekirdek/hata.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { DIS_KAPANIS_MADDELERI, KAPANIS_MADDELERI, KAPANIS_ONAYLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  DisKapanisMaddesi, KapanisCevabi, KapanisGeriAcGovdesi, KapanisListeSatiri, KapanislarSorgusu, KapanisMaddeBilgisi, KapanisMaddesi,
  KapanisMuafGovdesi, KapanisOlayi, KapanisOnayGovdesi, KapanisOnayi, KapanisRetGovdesi, KapanisSonucu,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { emirBittiBildir, emirBittiDinle } from './emir-olaylari.ts';
import { parcaKalmayanlar, ustuOnceKilitle, yapilmayacakAdimlariKapat } from './is-emri-servis.ts';
import {
  grupla, EMIR_YOK, KAPANIS_ANA_EMIRLE, KAPANIS_EMIR_ACIK, KAPANIS_YOK, KAPAT_DAL_SURUYOR, KAPAT_DURMADI, gerekmeyenKapanisMaddeleri, kapanisAcikIhlali, kapanisAsamasi, kapanisGeriAcIhlali, kapanisMaddeHali,
  kapanisMuafIhlali, kapanisOnayIhlali, kapanisSonucu, fasonMu, bekleyenHataliKapanisIhlali, type BekleyenHatali,
} from './kurallar.ts';
import { kararSayaclari } from './servis.ts';
import * as s from './sorgular.ts';
import { ustKaydiKapat } from './ust-kayit.ts';
import type { KapanisEmirSatiri } from './sorgular.ts';

// Onaylı kapanış (1072 a, 1073 a): emir son adımda biter, kapanış onun üstünde ayrı kayıttır. Dış maddelerin sahipleri (Kalite Merkezi,
// Stok, Sevkiyat, Satın Alma) bu modülü okuduğu için çözücüler kablolama.ts'te kaydedilir (hazırlık kalıbı); kayıtsız madde ve çözücünün haritasında olmayan emir 'bilinmiyor'.
export type KapanisCozucusu = (db: Db, uretimEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, KapanisMaddeBilgisi>>;
const cozuculer = new Map<DisKapanisMaddesi, KapanisCozucusu>();
// Önceki çözücüyü döner: test kendi çözücüsünü koyup sonra geri yükler.
export function kapanisCozucusuKaydet(madde: DisKapanisMaddesi, cozucu: KapanisCozucusu | null): KapanisCozucusu | null {
  const onceki = cozuculer.get(madde) ?? null;
  if (cozucu) cozuculer.set(madde, cozucu); else cozuculer.delete(madde);
  return onceki;
}

// Emir bittiği işlemde kapanış açılır. İş emirsiz (istasyonlu) eski emir kapanışa girmez. Hatalı parça kolunun kaydı ana emriyle
// onaylanır (5439): listede durmaz, maddeleri ana emrin kapanışında aranır.
emirBittiDinle(async (db, olay) => {
  const e = await s.ustEmirBul(db, olay.uretimEmriId);
  if (e !== null && e.malzemeNo !== null) await s.kapanisAc(db, olay.uretimEmriId);
});

type Madde = KapanisCevabi['maddeler'][number];

// Kendi maddeleri: bütün iş emirleri ve parti kolları bitti, karar bekleyen parça yok, kararsız hatalı kaydı yok.
async function kendiMaddeleri(db: Db, idler: readonly number[], adimlari: ReadonlyMap<number, readonly s.IsEmriSatiri[]>): Promise<Map<number, Map<KapanisMaddesi, KapanisMaddeBilgisi>>> {
  const kollar = new Map((await s.acikKolSayilari(db, idler)).map((x) => [x.emirId, x.sayi]));
  const sayaclar = await kararSayaclari(db, idler);
  const hatalilar = new Map((await s.kararsizHataliSayilari(db, idler)).map((x) => [x.emirId, x.sayi]));
  const eksikse = (n: number, metin: string): KapanisMaddeBilgisi => (n > 0 ? { durum: 'eksik', ayrinti: metin } : { durum: 'tamam', ayrinti: null });
  return new Map(idler.map((id) => {
    const adimlar = adimlari.get(id) ?? [];
    const bitmemis = adimlar.filter((a) => a.durum !== 'tamam').length;
    const kol = kollar.get(id) ?? 0;
    const bekleyen = sayaclar.get(id)?.kararBekliyor ?? 0;
    const hatali = hatalilar.get(id) ?? 0;
    return [id, new Map<KapanisMaddesi, KapanisMaddeBilgisi>([
      ['is-emirleri', bitmemis + kol > 0
        ? { durum: 'eksik', ayrinti: [bitmemis > 0 ? `${String(bitmemis)} adım bitmedi` : null, kol > 0 ? `${String(kol)} parti kolu açık` : null].filter(Boolean).join(', ') }
        : { durum: 'tamam', ayrinti: `${String(adimlar.length)} / ${String(adimlar.length)} adım tamam` }],
      ['ilk-parca', eksikse(bekleyen, `${String(bekleyen)} parça kalite kararı bekliyor`)],
      ['hatali', eksikse(hatali, `${String(hatali)} hatalı parça kaydı kararsız`)],
    ])];
  }));
}

// Kolun eksiği emrin eksiğidir; hangi kolda olduğu yazılır. Emirde gerekmeyen madde kolda gerekiyorsa aranır.
const MADDE_AGIRLIGI: Record<Madde['durum'], number> = { eksik: 4, bilinmiyor: 3, muaf: 2, tamam: 1, gerekmez: 0 };
const kollariyla = (kendi: readonly Madde[], kollar: readonly { emirNo: string; maddeler: readonly Madde[] }[], muaf: ReadonlySet<string>): Madde[] => kendi.map((m) => {
  const agir = kollar.flatMap((k) => k.maddeler.filter((x) => x.madde === m.madde && MADDE_AGIRLIGI[x.durum] > MADDE_AGIRLIGI[m.durum]).map((x) => ({ ...x, emirNo: k.emirNo })))
    .sort((a, b) => MADDE_AGIRLIGI[b.durum] - MADDE_AGIRLIGI[a.durum])[0];
  if (agir === undefined || agir.durum === 'tamam') return agir === undefined ? m : { madde: m.madde, durum: agir.durum, ayrinti: agir.ayrinti };
  return { madde: m.madde, durum: agir.durum === 'eksik' && muaf.has(m.madde) ? 'muaf' : agir.durum, ayrinti: [agir.emirNo, agir.ayrinti].filter(Boolean).join(': ') };
});

const maddeler = async (db: Db, e: KapanisEmirSatiri): Promise<Madde[]> => (await emirlerinMaddeleri(db, [e])).get(e.uretimEmriId)!;
// Her çözücü ve kendi maddesi bütün emirler için bir kez okunur: açık kapanış listesinin sorgu sayısı emir sayısıyla büyümez.
async function emirlerinMaddeleri(db: Db, istenen: readonly KapanisEmirSatiri[]): Promise<Map<number, Madde[]>> {
  if (istenen.length === 0) return new Map();
  const kollar = await s.kapanistakiHataliKollar(db, istenen.map((e) => e.uretimEmriId));
  const emirler: Pick<KapanisEmirSatiri, 'uretimEmriId' | 'tur' | 'saglamAdet' | 'emirTuru'>[] = [...istenen, ...[...new Map(kollar.map((k) => [k.id, k])).values()].map((k) => ({ uretimEmriId: k.id, tur: k.tur, saglamAdet: k.saglamAdet, emirTuru: k.emirTuru }))];
  const idler = emirler.map((e) => e.uretimEmriId);
  const muafiyetler = grupla(await s.emirlerinKapanisMuafiyetleri(db, emirler.map((e) => ({ id: e.uretimEmriId, tur: e.tur }))), (m) => m.uretimEmriId);
  const adimlar = grupla(await s.isEmirleriGetir(db, idler), (i) => i.uretimEmriId);
  const gerekmezler = new Map(emirler.map((e) => [e.uretimEmriId, gerekmeyenKapanisMaddeleri({
    saglamAdet: e.saglamAdet, emirTuru: e.emirTuru, fasonVar: (adimlar.get(e.uretimEmriId) ?? []).some(fasonMu),
  })]));
  const bilgiler = await kendiMaddeleri(db, idler, adimlar);
  for (const m of DIS_KAPANIS_MADDELERI) {
    const c = cozuculer.get(m);
    const sorulan = idler.filter((id) => !gerekmezler.get(id)!.has(m));
    if (!c || sorulan.length === 0) continue;
    for (const [id, b] of await c(db, sorulan)) bilgiler.get(id)?.set(m, b);
  }
  const muaflar = (id: number): Set<string> => new Set((muafiyetler.get(id) ?? []).map((m) => m.madde));
  const kendi = new Map(idler.map((id): [number, Madde[]] => {
    const muaf = muaflar(id);
    return [id, KAPANIS_MADDELERI.map((madde) => {
      if (gerekmezler.get(id)!.has(madde)) return { madde, durum: 'gerekmez', ayrinti: null };
      const b = bilgiler.get(id)?.get(madde);
      return { madde, durum: kapanisMaddeHali(b, muaf.has(madde)), ayrinti: b?.ayrinti ?? null };
    })];
  }));
  return new Map(istenen.map((e) => [e.uretimEmriId, kollariyla(kendi.get(e.uretimEmriId)!, kollar.filter((k) => k.emirId === e.uretimEmriId).map((k) => ({ emirNo: k.emirNo, maddeler: kendi.get(k.id)! })), muaflar(e.uretimEmriId))]));
}

const eksikSayisi = (l: readonly Madde[]): number => l.filter((m) => m.durum === 'eksik').length;

export async function kapanis(db: Db, id: number): Promise<KapanisCevabi> {
  const e = await s.kapanisEmriBul(db, id);
  if (e === null) throw bulunamadi(KAPANIS_YOK);
  const l = e.eski && e.durum === 'tamam' ? [] : await maddeler(db, e);
  const muaf = await s.kapanisMuafiyetleri(db, id, e.tur);
  const defter = await s.kapanisDefteri(db, id);
  const adlar = await kisiAdlari(db, [...new Set([e.kaliteKisiId, e.mudurKisiId, ...muaf.map((m) => m.kisiId), ...defter.map((d) => d.kisiId)]
    .filter((k): k is number => k !== null))]);
  const kz = (kisiId: number | null, zaman: string | null) => (kisiId === null || zaman === null ? null : { kisiId, kisiAdi: adlar.get(kisiId) ?? null, zaman });
  return {
    uretimEmriId: e.uretimEmriId, emirNo: e.emirNo, urun: { kod: e.parcaNo, ad: e.parcaAd }, emirTuru: e.emirTuru, adet: e.adet,
    saglamAdet: e.saglamAdet, bitis: e.bitis, asama: kapanisAsamasi(e.durum, l), sonuc: kapanisSonucu(e.durum, e.saglamAdet), eski: e.eski,
    maddeler: l,
    onaylar: { kalite: kz(e.kaliteKisiId, e.kaliteZamani), mudur: kz(e.mudurKisiId, e.mudurZamani) },
    muafiyetler: muaf.map((m) => ({ madde: m.madde as KapanisMaddesi, gerekce: m.gerekce, kisiId: m.kisiId, kisiAdi: adlar.get(m.kisiId) ?? null, zaman: m.zaman })),
    defter: defter.map((d) => ({
      olay: d.olay as KapanisOlayi, gerekce: d.gerekce, madde: d.madde as KapanisMaddesi | null, kisiId: d.kisiId, kisiAdi: adlar.get(d.kisiId) ?? null, zaman: d.zaman,
    })),
    surum: e.surum,
  };
}

function listeSatiri(e: KapanisEmirSatiri, l: readonly Madde[]): KapanisListeSatiri {
  const asama = kapanisAsamasi(e.durum, l);
  const bekleyen: KapanisOnayi[] = asama !== 'onay' ? [] : [...(e.kaliteKisiId === null ? ['kalite' as const] : []), ...(e.mudurKisiId === null ? ['mudur' as const] : [])];
  return {
    uretimEmriId: e.uretimEmriId, emirNo: e.emirNo, urun: { kod: e.parcaNo, ad: e.parcaAd }, adet: e.adet, saglamAdet: e.saglamAdet, bitis: e.bitis,
    asama, sonuc: kapanisSonucu(e.durum, e.saglamAdet), bekleyenOnaylar: bekleyen, eksikMadde: eksikSayisi(l),
  };
}

// Aşama sırası: önce belge kontrolü (çok eksikten aza), sonra onay bekleyen (iki onaydan bire).
const kalanIs = (r: KapanisListeSatiri): number => (r.asama === 'belge' ? KAPANIS_ONAYLARI.length + 1 + r.eksikMadde : r.bekleyenOnaylar.length);

// Açık kapanışın aşaması maddelerden hesaplanır; bu yüzden açıklar bellekte süzülüp sayfalanır (VARSAYIM: açık kapanış sayısı yüzlerle sınırlı).
export async function kapanislar(db: Db, q: KapanislarSorgusu): Promise<SayfaliListe<KapanisListeSatiri>> {
  const ara = q.ara ?? null;
  if (q.asama === 'tamam') {
    return sayfaliListe(q, { say: () => s.tamamKapanisSay(db, ara), satirlar: async (d) => (await s.tamamKapanislar(db, ara, q, d)).map((e) => listeSatiri(e, [])) });
  }
  const satirlar: KapanisListeSatiri[] = [];
  const acik = await s.acikKapanislar(db, ara, q.sirala === 'asama' ? {} : { sirala: q.sirala, yon: q.yon });
  const maddeleri = await emirlerinMaddeleri(db, acik);
  for (const e of acik) {
    const r = listeSatiri(e, maddeleri.get(e.uretimEmriId)!);
    if ((q.asama === undefined || r.asama === q.asama) && (q.onay === undefined || r.bekleyenOnaylar.includes(q.onay))) satirlar.push(r);
  }
  if (q.sirala === 'asama') satirlar.sort((a, b) => (kalanIs(b) - kalanIs(a)) * (q.yon === 'azalan' ? -1 : 1));
  return sayfaliListe(q, { say: () => Promise.resolve(satirlar.length), satirlar: (d) => Promise.resolve(satirlar.slice(d.atla, d.atla + d.sinir)) });
}

// Sonucu belli olmamış hatalı parçası olan emirler (emir kimliğiyle).
export async function bekleyenHatalilar(db: Db, idler: readonly number[]): Promise<Map<number, BekleyenHatali>> {
  return new Map((await s.bekleyenHatalilar(db, idler)).map(({ emirId, ...b }) => [emirId, b]));
}

async function kilitli(db: Db, id: number, surum: number): Promise<KapanisEmirSatiri> {
  const k = await s.kapanisBul(db, id, true);
  if (k === null) throw bulunamadi(KAPANIS_YOK);
  if (k.surum !== surum) throw eskiSurum();
  const e = await s.kapanisEmriBul(db, id);
  if (e === null) throw bulunamadi(KAPANIS_YOK);
  if (!e.emirBitti) throw cakisma(KAPANIS_EMIR_ACIK);
  if (e.emriyleKapanir) throw cakisma(KAPANIS_ANA_EMIRLE);
  // Parça beklerken onay da muafiyet de verilmez: emir daha bitmemiştir. Onaylanmış kapanışa sonradan açılan parça dokunmaz.
  const bekleyen = e.durum === 'acik' ? bekleyenHataliKapanisIhlali((await bekleyenHatalilar(db, [id])).get(id)) : null;
  if (bekleyen !== null) throw cakisma(bekleyen);
  return e;
}

const defter = (db: Db, id: number, olay: KapanisOlayi, kisiId: number, gerekce: string | null = null, madde: KapanisMaddesi | null = null) =>
  s.kapanisDefterineYaz(db, { id, olay, kisiId, gerekce, madde });

// UE-KP4: onay sırasızdır; ikinci onay kapanışı tamamlar ve emri kilitler (1080 a). Yetkiyi uç denetler (kapanis-kalite, kapanis-onay).
export async function kapanisOnayla(db: Db, kullanici: Kullanici, id: number, tur: KapanisOnayi, g: KapanisOnayGovdesi): Promise<KapanisCevabi> {
  const e = await kilitli(db, id, g.surum);
  const ihlal = kapanisOnayIhlali(e, tur, e.durum === 'acik' ? eksikSayisi(await maddeler(db, e)) : 0);
  if (ihlal !== null) throw cakisma(ihlal);
  if (!(await s.kapanisOnayYaz(db, id, g.surum, tur, kullanici.id))) throw eskiSurum();
  await defter(db, id, tur === 'kalite' ? 'kalite_onay' : 'mudur_onay', kullanici.id, g.not ?? null);
  if (await s.kapanisTamamla(db, id)) {
    await s.hataliKollariTamamla(db, id);
    await defter(db, id, 'tamamlandi', kullanici.id);
  }
  return kapanis(db, id);
}

// Ret verilmiş onayları düşürür; kapanış açık kalır, maddeler düzelince yeniden onaylanır.
export async function kapanisReddet(db: Db, kullanici: Kullanici, id: number, tur: KapanisOnayi, g: KapanisRetGovdesi): Promise<KapanisCevabi> {
  const e = await kilitli(db, id, g.surum);
  const ihlal = kapanisAcikIhlali(e.durum);
  if (ihlal !== null) throw cakisma(ihlal);
  if (!(await s.kapanisOnaylariniDusur(db, id, g.surum))) throw eskiSurum();
  await defter(db, id, tur === 'kalite' ? 'kalite_ret' : 'mudur_ret', kullanici.id, g.gerekce);
  return kapanis(db, id);
}

// 1076 a: yalnız müdür (kapanis-onay), yalnız eksik madde; tura bağlı, silinmez.
export async function kapanisMuafTut(db: Db, kullanici: Kullanici, id: number, g: KapanisMuafGovdesi): Promise<KapanisCevabi> {
  const e = await kilitli(db, id, g.surum);
  const hal = e.durum === 'acik' ? (await maddeler(db, e)).find((m) => m.madde === g.madde)?.durum ?? 'bilinmiyor' : 'tamam';
  const ihlal = kapanisMuafIhlali(e.durum, hal);
  if (ihlal !== null) throw cakisma(ihlal);
  if (!(await s.kapanisSurumuArtir(db, id, g.surum))) throw eskiSurum();
  await s.kapanisMuafiyetiEkle(db, { id, tur: e.tur, madde: g.madde, kisiId: kullanici.id, gerekce: g.gerekce });
  await defter(db, id, 'muaf', kullanici.id, g.gerekce, g.madde);
  return kapanis(db, id);
}

// 1080 a: yalnız müdür gerekçeyle geri açar; yeni turda iki onay yeniden gerekir.
export async function kapanisGeriAc(db: Db, kullanici: Kullanici, id: number, g: KapanisGeriAcGovdesi): Promise<KapanisCevabi> {
  const e = await kilitli(db, id, g.surum);
  const ihlal = kapanisGeriAcIhlali(e.durum);
  if (ihlal !== null) throw cakisma(ihlal);
  const kollar = await s.emriyleKapananKollar(db, id);
  if (!(await s.kapanisGeriAc(db, id, g.surum))) throw eskiSurum();
  for (const k of kollar) await s.kapanisGeriAc(db, k.id, k.surum);
  await defter(db, id, 'geri_acildi', kullanici.id, g.gerekce);
  return kapanis(db, id);
}

// Emir okumalarındaki kapanış sonucu: kapanış kaydı olmayan ya da açık emirde null.
export async function kapanisSonuclari(db: Db, idler: readonly number[]): Promise<Map<number, KapanisSonucu | null>> {
  return new Map((await s.kapanisDurumlari(db, idler)).map((k) => [k.uretimEmriId, kapanisSonucu(k.durum, k.saglamAdet)]));
}

// 1080 a: tamamlanan emrin kayıtları değişmez. Çağıran emri kilitlemiştir.
export async function kapanisKilitliMi(db: Db, id: number): Promise<boolean> {
  return (await s.kapanisBul(db, id))?.durum === 'tamam';
}

// 1064 ve 1079 a: parçası kalmayan emri planlama kapatır; yapılmamış adımlar kapanır, emir sağlamsız biter ve kapanış onayına düşer.
export async function emirKapat(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<void> {
  await ustuOnceKilitle(db, id);
  const e = await s.ustEmirBul(db, id, true);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  if (e.surum !== surum) throw eskiSurum();
  const hal = (await parcaKalmayanlar(db, [id])).get(id);
  if (hal !== 'hepsi') throw cakisma(hal === 'dal' ? KAPAT_DAL_SURUYOR : KAPAT_DURMADI);
  await yapilmayacakAdimlariKapat(db, (await s.isEmirleriGetir(db, [id])).filter((a) => a.durum === 'bekliyor'));
  if (!(await s.saglamsizBitir(db, id))) throw cakisma(KAPAT_DURMADI);
  await emirBittiBildir(db, { uretimEmriId: id, saglamAdet: 0, kisiId: kullanici.id });
  await ustKaydiKapat(db, id);
}
