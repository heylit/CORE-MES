import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi, bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { kapsamDisiysaReddet, kapsamdaMi, kapsamSuzgeci, kisininKapsami } from '#cekirdek/kapsam.ts';
import type { Kapsam } from '#cekirdek/kapsam.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { z } from 'zod';
import { KAPSAM_DISI_ILETISI } from '#paylasilan/hata.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { turkceSirala } from '#paylasilan/siralama.ts';
import type {
  DuzeltmeSatiri, FazlaMesai, FazlaMesaiGirdisi, GunlukMesaiCevabi, OfisMesaisiCevabi, VardiyaGunleriGovdesi, KaynakTakvimi, KisiVardiyasiTopluGovdesi, MatrisKopyalaGovdesi, MatrisTopluGovdesi, TopluRetAyrintisi, TakvimAraligi, KaynakTuru, KisiVardiyasiGovdesi, MatrisGovdesi, PlanliDurus, PlanliDurusGirdisi, TakvimCevabi, TakvimGunuGovdesi,
  Vardiya, VardiyaGirdisi, VardiyaGuncelleGirdisi, VardiyaPersoneliCevabi,
} from '#paylasilan/sozlesme/vardiya.ts';
import { AZAMI_TAKVIM_GUNU, takvimGunuGovdesi } from '#paylasilan/sozlesme/vardiya.ts';
import type { planliDurusListeSorgusu } from '#paylasilan/sozlesme/vardiya.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import { defterIzleri } from '../denetim/disari.ts';
import { durusNedeniGetir, durusNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { cumartesiIsGunu, departmanListesi, kisilerinCikisTarihleri, kisilerinDepartmanlari, kisilerinIzinleri, resmiTatilGunleri } from '../ik/disari.ts';
import {
  aktifMakineler, calisirMakineler, ekipler, ekipUyeleri, isMerkezleri, istasyonAdlari, istasyonGetir, istasyonKisiAtamalari, istasyonlar, istasyonYetkinlikleri,
  kapasiteKaynaklari, kisininIzinliIsMerkezleri, makineGetir, makineKisiAtamalari,
} from '../istasyonlar/disari.ts';
import {
  aralik, araliklardanCikar, araliklarCakisir, atamaPayi, birlestir, fazlaMesaiDakikaAraligi, vardiyaDakikaAraligi, ayrildiMi, fazlaMesaiKisiHatasi, onayliIzinGunleri, durusAraliklari, durusHatasi, durusuDuzenle, fazlaMesaiHatasi, fazlaMesaiUyanlar, fazlaMesaiVardiyasi, gecmisMi, gunFarki, gunNetDakikasi, gunNetDakikasiEk, gununCalismaAraliklari, gununMolaAraliklari, izinliKisim, gununSonDakikasi, gununVardiyaSaatleri, gununVardiyalari, haftaKopyasi, kaynagaUyanlar, kisiTakvimiGorunur, topluMatris,
  isGunleriniSec, isGunuBagi, kisininIstasyonu, molaDenetle, netDakika, netSureHatasi, sonCalismaGunu, takvimAraliklari, takvimGunleriniBirlestir, tarihEkle, vardiyaKadrosu as kadroHesapla,
  donemFarki, duzeltmeleriUygula, duzenDonemleri, duzeniPaketle, gununDuzeni, ileriAdimlar, ileriDonemlerleUzat, oncekiyleTamamla,
} from './kurallar.ts';
import type { Duzen, DuzenBaslangici, DuzenDonemi, DuzenFarki, DuzenVardiyasi, IleriAdim, IsGunuBagi, IsGunuKaynagi, KadroAtamasi, KadroSatiri, MatrisSatiri, SakliDuzen, TakvimGunu, VarOlanHedefler } from './kurallar.ts';
import { kayitIzleri, kisiAdlari, kisileriListele } from '../kisiler/disari.ts';
import * as s from './sorgular.ts';

const GECMIS = 'vardiya.gecmis-yaz';
export const VARDIYA_YOK = 'Vardiya bulunamadı.';
export const VARDIYA_KISITLARI = {
  vardiya_ad_tekil: { ileti: 'Bu adda bir vardiya var.', alan: 'ad' },
  vardiya_ad_tekil_harfsiz: { ileti: 'Bu adda bir vardiya var (büyük/küçük harf ve boşluk farkı ayrı ad sayılmaz).', alan: 'ad' },
} as const;
const MATRIS_KISITLARI = {
  vardiya_matrisi_is_merkezi_fk: { ileti: 'İş merkezi bulunamadı.', alan: 'isMerkeziId' },
  vardiya_matrisi_vardiya_fk: { ileti: VARDIYA_YOK, alan: 'vardiyaId' },
} as const;
const KISI_KISITLARI = {
  vardiya_kisi_kisi_fk: { ileti: 'Kişi bulunamadı.', alan: 'kisiId' },
  vardiya_kisi_vardiya_fk: { ileti: VARDIYA_YOK, alan: 'vardiyaId' },
} as const;

// Bekleyen satır yoksa hiçbir şey okunmaz.
async function varOlanHedefler(db: Db, satirlar: readonly DuzeltmeSatiri[]): Promise<VarOlanHedefler> {
  const anilan = (tur: DuzeltmeSatiri['tur']) => satirlar.some((x) => x.tur === tur);
  return {
    merkezler: new Set(anilan('matris') ? (await isMerkezleri(db, { pasiflerDahil: true })).map((m) => m.id) : []),
    kisiler: new Set((await kisiAdlari(db, satirlar.flatMap((x) => (x.tur === 'kisi' ? [x.hedefId] : [])))).keys()),
    departmanlar: new Set(anilan('departman') ? (await departmanListesi(db)).map((d) => d.no) : []),
  };
}

const tablodanDuzen = (t: s.DuzenTablolari): Duzen => ({
  vardiyalar: new Map(t.vardiyalar.map(({ id, ad, baslangic, bitis, aktif, molalar }) => [id, { id, ad, baslangic, bitis, aktif, molalar }])),
  matris: t.matris,
  kisiVardiyasi: new Map(t.kisiler.map((k) => [k.kisiId, k.vardiyaId])),
  vardiyaGunleri: t.vardiyaGunleri,
  departmanVardiyasi: new Map(t.departmanlar.map((d) => [d.departmanNo, d.vardiyaId])),
  varsayilanVardiya: t.varsayilan,
});

// VR-34, VR-36: tablolar ve bekleyen ileri tarihli değişiklikler. gunuGelen: ilk günü bugün ya da önce olup henüz tabloya işlenmemiş adımlar
// (bugünkü düzen onları içerir); ileri: bugünden sonra başlayanlar.
export interface DuzenOkumasi { bugun: string; surumler: ReadonlyMap<number, number>; tablo: Duzen; bugunku: Duzen; gunuGelen: IleriAdim<s.IleriKayit>[]; ileri: IleriAdim<s.IleriKayit>[]; okunamayanlar: s.CozulmusIleri[] }
export async function duzeniOku(db: Db, bugun?: string): Promise<DuzenOkumasi> {
  const t = await s.duzenTablolari(db);
  const gun = bugun ?? t.bugun;
  const tablo = tablodanDuzen(t);
  const adimlar = ileriAdimlar(tablo, t.bekleyenler, await varOlanHedefler(db, t.bekleyenler.map((b) => b.satir)));
  const gunuGelen = adimlar.filter((a) => a.ilkGun <= gun);
  return {
    bugun: gun, surumler: new Map(t.vardiyalar.map((v) => [v.id, v.surum])), tablo, bugunku: gunuGelen.at(-1)?.sonraki ?? tablo,
    gunuGelen, ileri: adimlar.slice(gunuGelen.length), okunamayanlar: t.okunamayanlar,
  };
}
const bugunkuDuzen = async (db: Db): Promise<Duzen> => (await duzeniOku(db)).bugunku;

export const vardiyaCevabi = (d: Duzen, surumler: ReadonlyMap<number, number>): Vardiya[] => [...d.vardiyalar.values()].map((v) => {
  const molalar = v.molalar.map(({ baslangic, bitis }) => ({ baslangic, bitis }));
  return { id: v.id, ad: v.ad, baslangic: v.baslangic, bitis: v.bitis, aktif: v.aktif, surum: surumler.get(v.id) ?? 1, molalar, netDakika: netDakika(v.baslangic, v.bitis, molalar) };
});

// VR-35: geri alınmamış düzeltmeler, VR-36: ileri tarihli değişiklikler kurulan dönemlerin üstüne konur.
export async function duzenler(db: Db, enErken: string, duzeltmelerle = true, okuma?: DuzenOkumasi): Promise<readonly DuzenDonemi[]> {
  // Geçmiş en son okunur: arada düzen değişirse yeni düzen değil, saklanan eski düzen geçmişe yazılır.
  const { bugunku, gunuGelen, ileri } = okuma ?? await duzeniOku(db);
  const { saklananlar, oncekiler, duzeltmeler } = await s.duzenGecmisi(db, enErken);
  // Arada işlenmiş adımın saklanan kaydı da okunmuş olabilir; aynı düzendir, bir kez alınır.
  const son = saklananlar.at(-1)?.sonGun ?? '';
  const islenmemis = gunuGelen.map((a) => ({ sonGun: tarihEkle(a.ilkGun, -1), duzen: a.onceki(null) })).filter((x) => x.sonGun > son);
  const gecmis = duzenDonemleri([...oncekiyleTamamla(saklananlar, oncekiler), ...islenmemis], bugunku);
  return duzeltmeleriUygula(ileriDonemlerleUzat(gecmis, ileri), duzeltmelerle ? duzeltmeler : []);
}

// Satırı bugünkü tablolara yazar; vardiya saatinin sürümü çağıranındır.
export async function satiriTabloyaYaz(db: Db, x: Exclude<DuzeltmeSatiri, { tur: 'vardiya' }>): Promise<void> {
  switch (x.tur) {
    case 'matris': await s.matrisGununuYaz(db, x.hedefId, x.gun, x.deger); break;
    case 'vardiya-gunu': await s.vardiyaGunuYaz(db, x.hedefId, x.gun, x.deger); break;
    case 'kisi': await s.kisiVardiyasiYaz(db, x.hedefId, x.deger); break;
    case 'departman': await s.departmanVardiyasiYaz(db, x.hedefId, x.deger); break;
    case 'varsayilan': await s.varsayilanVardiyaYaz(db, x.deger); break;
  }
}

// VR-36: günü gelen ileri tarihli değişiklikler, ilk gün sırasıyla: her adımda önce o güne kadarki düzen saklanır, sonra satırlar tablolara
// yazılır. Kilidi alır. Geçersiz satır "işlenemedi" olur; yazmakta olan komut durmaz. Saklanan son günü döndürür.
async function duzeniKilitle(db: Db): Promise<{ dun: string; duzen: Duzen; sonKayit: { sonGun: string; duzen: SakliDuzen } | null }> {
  const { dun, sonKayit } = await s.duzenGecmisiniKilitle(db);
  const kapatanId = await s.oturumKisisi(db);
  const { gunuGelen, bugunku, okunamayanlar } = await duzeniOku(db, tarihEkle(dun, 1));
  await s.ileriKapat(db, okunamayanlar.map((x) => x.id), 'islenemedi', kapatanId);
  let son: typeof sonKayit = sonKayit;
  for (const a of gunuGelen) {
    const sonGun = tarihEkle(a.ilkGun, -1);
    if (son === null || son.sonGun < sonGun) {
      son = { sonGun, duzen: a.onceki(son?.duzen ?? null) };
      await s.duzenGecmisiEkle(db, son.sonGun, son.duzen);
    }
    for (const { satir, yazanId } of a.gecerli) {
      await s.yazanAdina(db, yazanId, async () => {
        if (satir.tur !== 'vardiya') { await satiriTabloyaYaz(db, satir); return; }
        await s.vardiyaSaatiniYaz(db, satir.hedefId, satir.deger);
        await s.molalariYaz(db, satir.hedefId, satir.deger.molalar);
      });
    }
    await s.ileriKapat(db, a.gecerli.map((x) => x.id), 'islendi', kapatanId);
    await s.ileriKapat(db, a.gecersiz.map((x) => x.id), 'islenemedi', kapatanId);
  }
  return { dun, duzen: bugunku, sonKayit: son };
}

// Dün, bugün ve bekleyen her ilk gün: planın ve olayın baktığı düzen. Dün, bugüne sarkan gece vardiyası için gerekir.
export interface DuzenDonemleri { bugun: string; surumler: ReadonlyMap<number, number>; dunku: Duzen; bugunku: Duzen; ileri: DuzenBaslangici[] }
export async function duzenDonemleriniOku(db: Db): Promise<DuzenDonemleri> {
  const okuma = await duzeniOku(db);
  const dun = tarihEkle(okuma.bugun, -1);
  return {
    bugun: okuma.bugun, surumler: okuma.surumler, bugunku: okuma.bugunku, dunku: gununDuzeni(await duzenler(db, dun, true, okuma), dun),
    ileri: okuma.ileri.map((a) => ({ ilkGun: a.ilkGun, duzen: a.sonraki })),
  };
}

// VR-37 (4931): dünün, bugünün ya da ilerinin düzeni değişince, komutla aynı işlemde haber verilir; dinleyici sunucu/kablolama'da bağlanır
// (ADR 0006). Olay önceki ve sonraki düzenin farkından çıkar: günü gelen kaydın işlenmesi, ad değişikliği ve aynı değerin yeniden
// yazılması haber vermez.
export type DuzenDegistiOlayi = DuzenFarki & { ilkGun: string };
type DuzenDegistiDinleyicisi = (db: Db, olay: DuzenDegistiOlayi) => Promise<unknown>;
const duzenDegistiDinleyicileri: DuzenDegistiDinleyicisi[] = [];
export function duzenDegistiDinle(d: DuzenDegistiDinleyicisi): () => void {
  if (!duzenDegistiDinleyicileri.includes(d)) duzenDegistiDinleyicileri.push(d);
  return () => {
    const i = duzenDegistiDinleyicileri.indexOf(d);
    if (i >= 0) duzenDegistiDinleyicileri.splice(i, 1);
  };
}
export async function duzenFarkiniDuyur(db: Db, once: DuzenDonemleri): Promise<void> {
  const liste = (d: DuzenDonemleri): DuzenBaslangici[] => [{ ilkGun: tarihEkle(d.bugun, -1), duzen: d.dunku }, { ilkGun: d.bugun, duzen: d.bugunku }, ...d.ileri];
  const olay = donemFarki(liste(once), liste(await duzenDonemleriniOku(db)));
  if (olay !== null) for (const d of [...duzenDegistiDinleyicileri]) await d(db, olay);
}

// VR-34: düzeni değiştiren her komut, yetki ve doğrulamadan sonra, matris kilidinden ve bütün yazmalardan önce çağırır (ters sıra karşılıklı kilitler); günün ilk değişikliği dünkü düzeni saklar, sonrakiler onu değiştirmez.
// Değişiklikten önceki düzeni döndürür; komut yazdıktan sonra onu duzenFarkiniDuyur'a verir.
export async function duzeniSakla(db: Db): Promise<DuzenDonemleri> {
  const { dun, duzen, sonKayit } = await duzeniKilitle(db);
  if (sonKayit === null || sonKayit.sonGun < dun) await s.duzenGecmisiEkle(db, dun, duzeniPaketle(duzen, sonKayit?.duzen ?? null));
  return duzenDonemleriniOku(db);
}

async function degisenTakvim(db: Db, once: DuzenDonemleri): Promise<TakvimCevabi> {
  await duzenFarkiniDuyur(db, once);
  return takvim(db);
}

// VR-17 (A7, #517): vardiyaların tek kaynağı bu modüldür; Arkon vardiyaları buradan okur. Pasifler dahil, çağıran süzer.
export async function vardiyaTanimlari(db: Db): Promise<Vardiya[]> {
  const { bugunku, surumler } = await duzeniOku(db);
  return vardiyaCevabi(bugunku, surumler);
}

// Geçmişi okuyan rapor için: verilen her günün o gün geçerli vardiya tanımları (pasifler dahil), tek okumada.
export async function gunlerinVardiyaTanimlari(db: Db, tarihler: readonly string[]): Promise<Map<string, DuzenVardiyasi[]>> {
  if (tarihler.length === 0) return new Map();
  const donemler = await duzenler(db, [...tarihler].sort()[0]!);
  return new Map(tarihler.map((t) => [t, [...gununDuzeni(donemler, t).vardiyalar.values()]]));
}

// Kadronun atamaları: bugün geçerli istasyon, makine ve ekip atamaları, aktif kişi ve aktif istasyon (makine, ekip) üzerinden iş merkezine.
async function kadroAtamalari(db: Db): Promise<KadroAtamasi[]> {
  const merkezi = new Map((await istasyonlar(db, { pasiflerDahil: false })).flatMap((i) => (i.isMerkeziId === null ? [] : [[i.id, i.isMerkeziId] as const])));
  const aktif = new Set((await kisileriListele(db)).filter((k) => k.aktif).map((k) => k.id));
  const makineIstasyonu = new Map((await aktifMakineler(db)).map((m) => [m.id, m.istasyonId]));
  const satirlar: { kisiId: number; istasyonId: number | null | undefined; yuzde: string }[] = [
    ...(await istasyonKisiAtamalari(db)).map((a) => ({ kisiId: a.kisiId, istasyonId: a.istasyonId, yuzde: a.yuzde })),
    ...(await makineKisiAtamalari(db)).map((a) => ({ kisiId: a.kisiId, istasyonId: makineIstasyonu.get(a.makineId), yuzde: a.yuzde })),
  ];
  for (const e of await ekipler(db)) {
    for (const u of await ekipUyeleri(db, e.id)) satirlar.push({ kisiId: u.kisiId, istasyonId: e.istasyonId, yuzde: u.yuzde });
  }
  return satirlar.flatMap((a) => {
    const isMerkeziId = a.istasyonId == null ? undefined : merkezi.get(a.istasyonId);
    return isMerkeziId === undefined || !aktif.has(a.kisiId) ? [] : [{ kisiId: a.kisiId, isMerkeziId, yuzde: a.yuzde }];
  });
}

// Tek tanım (kullanıcı kararı "Tek tanım"): iş merkezi x vardiya kadrosu. İstasyonlar ve Vardiya ekranları, kapasite ve OEE bunu okur.
// Tarih verilirse kadro o günün vardiya düzeniyle kurulur (geçmiş günün yemek kadrosu); atamalar bugünküdür.
export async function vardiyaKadrosu(db: Db, tarih?: string): Promise<KadroSatiri[]> {
  const duzen = tarih === undefined ? await bugunkuDuzen(db) : gununDuzeni(await duzenler(db, tarih), tarih);
  const aktifMi = (id: number) => duzen.vardiyalar.get(id)?.aktif === true;
  const kisiVardiyasi = new Map([...duzen.kisiVardiyasi].filter(([, vardiyaId]) => aktifMi(vardiyaId)));
  const acik = duzen.matris.filter((x) => aktifMi(x.vardiyaId));
  return kadroHesapla(await kadroAtamalari(db), kisiVardiyasi, acik);
}

// Kişi -> vardiya, verilen günün düzeninden: günlük mesai ile yemek sayısı vardiyası seçilmemiş kişiyi aynı kayıttan bilir.
export const gununKisiVardiyalari = async (db: Db, tarih: string): Promise<ReadonlyMap<number, number>> =>
  gununDuzeni(await duzenler(db, tarih), tarih).kisiVardiyasi;

// Kişi payı (kart #1324) tek tanımla: iş merkezi başına kişinin istasyon, makine ve ekip atama yüzdelerinin toplamı, sent olarak.
export async function isMerkeziKisiPaylari(db: Db): Promise<Map<number, Map<number, number>>> {
  const sonuc = new Map<number, Map<number, number>>();
  for (const a of await kadroAtamalari(db)) {
    const l = sonuc.get(a.isMerkeziId) ?? new Map<number, number>();
    l.set(a.kisiId, (l.get(a.kisiId) ?? 0) + Math.round(Number(a.yuzde) * 100));
    sonuc.set(a.isMerkeziId, l);
  }
  return sonuc;
}

// Çalışan makine (tek tanım): iş merkezinin aktif, arızada ya da bakımda olmayan makineleri (durumu girilmemiş çalışır sayılır, IS-01).
export async function calisirMakineSayilari(db: Db): Promise<Map<number, number>> {
  const sonuc = new Map<number, number>();
  for (const i of await istasyonlar(db, { pasiflerDahil: false })) {
    if (i.isMerkeziId === null) continue;
    sonuc.set(i.isMerkeziId, (sonuc.get(i.isMerkeziId) ?? 0) + (await calisirMakineler(db, i.id)).length);
  }
  return sonuc;
}

// VR-28: takvim günleri = Vardiya'nın kendi günleri + İK'nın resmî tatilleri (aralık iki ucu dahil). Aralıksız okuma (takvim ekranı,
// `takvimGunleri`) İK tatillerini geçen yılın başından gelecek yılın sonuna kadar açar: her yıl tekrarlayan tatilin sonu yoktur.
export async function gunleriOku(db: Db, baslangic?: string, bitis?: string): Promise<TakvimGunu[]> {
  let bas = baslangic; let bit = bitis;
  if (bas === undefined || bit === undefined) {
    const yil = Number((await s.bugun(db)).slice(0, 4));
    bas = `${String(yil - 1)}-01-01`; bit = `${String(yil + 1)}-12-31`;
  }
  return takvimGunleriniBirlestir(await s.gunler(db), await resmiTatilGunleri(db, bas, bit));
}

// Düzen tarihin düzenidir (VR-34, VR-35, VR-36), verilmezse bugünün; günler, iş merkezleri ve atamalar bugünküdür.
export async function takvim(db: Db, tarih?: string): Promise<TakvimCevabi> {
  const { bugun, bugunku, surumler } = await duzeniOku(db);
  const oGun = tarih === undefined || tarih === bugun ? undefined : tarih;
  const duzen = oGun === undefined ? bugunku : gununDuzeni(await duzenler(db, oGun), oGun);
  const vardiyalar = vardiyaCevabi(duzen, surumler);
  const matris = [...duzen.matris];
  const harita = new Map(vardiyalar.map((v) => [v.id, v]));
  // Gün gün örtüşen vardiyaların aynı dakikası bir kez sayılır (gunNetDakikasi): hafta toplamı takvimle aynı olur.
  const haftalik = (isMerkeziId: number) => [1, 2, 3, 4, 5, 6, 7].reduce((t, gun) => t + gunNetDakikasi(0, matris
    .filter((x) => x.isMerkeziId === isMerkeziId && x.gun === gun)
    .map((x) => harita.get(x.vardiyaId))
    .filter((v): v is Vardiya => v?.aktif === true), []), 0);
  return {
    vardiyalar,
    matris,
    gunler: await gunleriOku(db),
    isMerkezleri: (await isMerkezleri(db, { pasiflerDahil: true })).map((m) => ({ id: m.id, kod: m.kod, ad: m.ad, aktif: m.aktif, haftalikDakika: haftalik(m.id) })),
    kisiVardiyalari: [...duzen.kisiVardiyasi].map(([kisiId, vardiyaId]) => ({ kisiId, vardiyaId })),
    kadro: (await vardiyaKadrosu(db, oGun)).map(({ isMerkeziId, vardiyaId, kisiIdleri }) => ({ isMerkeziId, vardiyaId, kisiIdleri })),
    bugun,
    vardiyaGunleri: [...duzen.vardiyaGunleri],
    departmanVardiyalari: [...duzen.departmanVardiyasi].map(([departmanNo, vardiyaId]) => ({ departmanNo, vardiyaId })),
    varsayilanVardiyaId: duzen.varsayilanVardiya,
  };
}

export const kapsamiAl = (db: Db, kullanici: Kullanici): Promise<Kapsam> => kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);

// VR-09: vardiya tanımı, tatil ve kapalı gün ile haftayı uygula bütün iş merkezlerini değiştirir: yalnız iş merkezi kısıtı olmayan kişi yazar.
export async function tesisGeneliDenetle(db: Db, kullanici: Kullanici): Promise<void> {
  if (kapsamSuzgeci(await kapsamiAl(db, kullanici)) !== null) {
    throw yetkiYok('Bütün iş merkezlerini etkileyen takvim değişikliği için iş merkezi kısıtın olmamalı.');
  }
}

// VR-03: bugünden önceki takvim günü ancak geçmiş yazma işlemiyle değişir.
async function gecmisDenetle(db: Db, kullanici: Kullanici, tarih: string): Promise<void> {
  if (gecmisMi(tarih, await s.bugun(db)) && !kullanici.islemler.includes(GECMIS)) {
    throw yetkiYok('Geçmiş tarihli takvim değişikliği için yetkin yok.');
  }
}

export function vardiyaDenetle(v: { baslangic: string; bitis: string; molalar: readonly { baslangic: string; bitis: string }[] }): void {
  if (v.baslangic === v.bitis) throw dogrulama('Başlangıç ve bitiş aynı olamaz.', 'bitis');
  const hata = molaDenetle(v.baslangic, v.bitis, v.molalar) ?? netSureHatasi(v.baslangic, v.bitis, v.molalar);
  if (hata) throw dogrulama(hata, 'molalar');
}

export async function vardiyaEkle(db: Db, kullanici: Kullanici, v: VardiyaGirdisi): Promise<TakvimCevabi> {
  await tesisGeneliDenetle(db, kullanici);
  vardiyaDenetle(v);
  const once = await duzeniSakla(db);
  const id = await kisitKorumali(VARDIYA_KISITLARI, () => s.vardiyaEkle(db, v));
  await s.molalariYaz(db, id, v.molalar);
  return degisenTakvim(db, once);
}

export async function vardiyaGuncelle(db: Db, kullanici: Kullanici, id: number, v: VardiyaGuncelleGirdisi): Promise<TakvimCevabi> {
  await tesisGeneliDenetle(db, kullanici);
  vardiyaDenetle(v);
  const once = await duzeniSakla(db);
  await kisitKorumali(VARDIYA_KISITLARI, () => surumluGuncelle({
    guncelle: () => s.vardiyaGuncelle(db, id, v),
    varMi: () => s.vardiyaVarMi(db, id),
    bulunamadiIletisi: VARDIYA_YOK,
  }));
  await s.molalariYaz(db, id, v.molalar);
  return degisenTakvim(db, once);
}

// Matris hücresi iş merkezine bağlıdır: kapsam dışı iş merkezine yazılmaz.
export async function matrisYaz(db: Db, kullanici: Kullanici, g: MatrisGovdesi): Promise<TakvimCevabi> {
  kapsamDisiysaReddet(await kapsamiAl(db, kullanici), g.isMerkeziId);
  const once = await duzeniSakla(db);
  await kisitKorumali(MATRIS_KISITLARI, () => s.matrisYaz(db, g.isMerkeziId, g.gun, g.vardiyaId, g.acik));
  return degisenTakvim(db, once);
}

// VR-06: kaynak iş merkezinin haftası bütün öbür aktif iş merkezlerine kopyalanır; pasif iş merkezinin düzeni değişmez.
export async function haftaUygula(db: Db, kullanici: Kullanici, kaynakIsMerkeziId: number): Promise<TakvimCevabi> {
  await tesisGeneliDenetle(db, kullanici);
  const merkezler = await isMerkezleri(db, { pasiflerDahil: true });
  if (!merkezler.some((m) => m.id === kaynakIsMerkeziId)) throw bulunamadi('İş merkezi bulunamadı.');
  const once = await duzeniSakla(db);
  await s.matrisiKilitle(db);
  const hedefler = merkezler.filter((m) => m.aktif && m.id !== kaynakIsMerkeziId).map((m) => m.id);
  await s.matrisiYenidenYaz(db, hedefler, haftaKopyasi(await s.matris(db), kaynakIsMerkeziId, hedefler));
  return degisenTakvim(db, once);
}

// Toplu komut kapsam dışı kayıtta tek 403 verir; ayrıntı reddedilen kayıtları sayar, ekran nedeni satıra yazar. Hiçbiri yazılmaz.
export function topluKapsamDisi(ayrinti: TopluRetAyrintisi): UygulamaHatasi {
  return new UygulamaHatasi('YETKI_YOK', KAPSAM_DISI_ILETISI, { ayrinti });
}

// Hedef iş merkezleri var olmalı ve kişinin kapsamında olmalı; olmayan 400, kapsam dışı 403 (ikisi de kayıtlarıyla).
export async function hedefMerkezleriDenetle(db: Db, kullanici: Kullanici, hedefler: readonly number[], alan: string): Promise<void> {
  const varolan = new Set((await isMerkezleri(db, { pasiflerDahil: true })).map((m) => m.id));
  const olmayan = hedefler.filter((h) => !varolan.has(h));
  if (olmayan.length) throw dogrulama('İş merkezi bulunamadı.', alan, { isMerkeziIdleri: olmayan } satisfies TopluRetAyrintisi);
  const kapsam = await kapsamiAl(db, kullanici);
  const disi = hedefler.filter((h) => !kapsamdaMi(kapsam, h));
  if (disi.length) throw topluKapsamDisi({ isMerkeziIdleri: disi });
}

// VR-18: seçilen iş merkezleri ve günlerde toplu vardiya; tek kilit, tek yazım (hepsi ya da hiçbiri).
export async function matrisTopluYaz(db: Db, kullanici: Kullanici, g: MatrisTopluGovdesi): Promise<TakvimCevabi> {
  await hedefMerkezleriDenetle(db, kullanici, g.isMerkeziIdleri, 'isMerkeziIdleri');
  const once = await duzeniSakla(db);
  await s.matrisiKilitle(db);
  const yeni = topluMatris(await s.matris(db), g.isMerkeziIdleri, g.gunler, g.vardiyaIdleri, g.kip);
  await kisitKorumali(MATRIS_KISITLARI, () => s.matrisiYenidenYaz(db, g.isMerkeziIdleri, yeni));
  return degisenTakvim(db, once);
}

// VR-19: kaynak haftası yalnız seçilen hedeflere kopyalanır; tesis geneli değildir, her hedef kişinin kapsamında olmalı.
export async function matrisKopyala(db: Db, kullanici: Kullanici, g: MatrisKopyalaGovdesi): Promise<TakvimCevabi> {
  if (g.hedefIsMerkeziIdleri.includes(g.kaynakIsMerkeziId)) throw dogrulama('Kaynak iş merkezi hedeflerde olamaz.', 'hedefIsMerkeziIdleri');
  if (!(await isMerkezleri(db, { pasiflerDahil: true })).some((m) => m.id === g.kaynakIsMerkeziId)) throw bulunamadi('İş merkezi bulunamadı.');
  await hedefMerkezleriDenetle(db, kullanici, g.hedefIsMerkeziIdleri, 'hedefIsMerkeziIdleri');
  const once = await duzeniSakla(db);
  await s.matrisiKilitle(db);
  await s.matrisiYenidenYaz(db, g.hedefIsMerkeziIdleri, haftaKopyasi(await s.matris(db), g.kaynakIsMerkeziId, g.hedefIsMerkeziIdleri));
  return degisenTakvim(db, once);
}

export async function gunYaz(db: Db, kullanici: Kullanici, girdi: TakvimGunuGovdesi): Promise<TakvimCevabi> {
  const g = takvimGunuGovdesi.parse(girdi);
  // VR-28: Vardiya yalnız kapalı gün yazar; resmî tatil İK ayarlarından girilir.
  if (g.tur === 'tatil') throw dogrulama('Resmî tatiller İK ayarlarından girilir; burada yalnız kapalı gün eklenir.', 'tur');
  await tesisGeneliDenetle(db, kullanici);
  await gecmisDenetle(db, kullanici, g.tarih);
  await s.gunYaz(db, g);
  return takvim(db);
}

export async function gunSil(db: Db, kullanici: Kullanici, tarih: string): Promise<TakvimCevabi> {
  await tesisGeneliDenetle(db, kullanici);
  await gecmisDenetle(db, kullanici, tarih);
  if (!(await s.gunSil(db, tarih))) throw bulunamadi('Takvim günü bulunamadı.');
  return takvim(db);
}

// VR-10: Vardiya'nın bütün günleri silinir (İK tatilleri kalır); geçmiş tarihli olanlar yalnız geçmiş yazma işlemiyle, yoksa kalır.
export async function tatilleriTemizle(db: Db, kullanici: Kullanici): Promise<TakvimCevabi> {
  await tesisGeneliDenetle(db, kullanici);
  await s.gunleriSil(db, kullanici.islemler.includes(GECMIS) ? null : await s.bugun(db));
  return takvim(db);
}

// VR-08: kişinin vardiyası kişinin iş merkezi kapsamında yazılır (iş merkezi yoksa herkesin kapsamındadır).
export async function kisiVardiyasiBelirle(db: Db, kullanici: Kullanici, kisiId: number, g: KisiVardiyasiGovdesi): Promise<TakvimCevabi> {
  kapsamDisiysaReddet(await kapsamiAl(db, kullanici), await kisininIsMerkezi(db, kisiId));
  const once = await duzeniSakla(db);
  await kisitKorumali(KISI_KISITLARI, () => s.kisiVardiyasiYaz(db, kisiId, g.vardiyaId));
  return degisenTakvim(db, once);
}

// VR-20: seçilen kişilerin vardiyası tek komutla; kişilerden biri kapsam dışıysa hiçbiri yazılmaz (VR-08 kapsamı her kişide).
export async function kisiVardiyasiTopluBelirle(db: Db, kullanici: Kullanici, g: KisiVardiyasiTopluGovdesi): Promise<TakvimCevabi> {
  const kapsam = await kapsamiAl(db, kullanici);
  const merkezi = await kisilerinIsMerkezi(db, g.kisiIdleri);
  const disi = g.kisiIdleri.filter((k) => !kapsamdaMi(kapsam, merkezi.get(k) ?? null));
  if (disi.length) throw topluKapsamDisi({ kisiIdleri: disi });
  const once = await duzeniSakla(db);
  await kisitKorumali(KISI_KISITLARI, () => s.kisiVardiyalariYaz(db, g.kisiIdleri, g.vardiyaId));
  return degisenTakvim(db, once);
}

export async function kisilerinIsMerkezi(db: Db, kisiIdleri: readonly number[]): Promise<Map<number, number | null>> {
  const atamalar = await istasyonKisiAtamalari(db);
  const istasyonMerkezi = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  return new Map(kisiIdleri.map((k) => {
    const istasyonId = kisininIstasyonu(atamalar.filter((a) => a.kisiId === k));
    return [k, istasyonId === null ? null : istasyonMerkezi.get(istasyonId) ?? null];
  }));
}

async function kisininIsMerkezi(db: Db, kisiId: number): Promise<number | null> {
  const istasyonId = kisininIstasyonu(await istasyonKisiAtamalari(db, { kisiId }));
  if (istasyonId === null) return null;
  return (await istasyonlar(db, { pasiflerDahil: true })).find((i) => i.id === istasyonId)?.isMerkeziId ?? null;
}

interface KisiIstasyonu { kisiId: number; istasyonId: number; yuzde: string }

// Kişinin istasyonu önce istasyon atamasından, yoksa makine ve ekip atamasının istasyonundan bulunur (pasif makine ve ekip sayılmaz).
async function kisiAtamalari(db: Db): Promise<{ istasyon: KisiIstasyonu[]; digerleri: KisiIstasyonu[] }> {
  const istasyon = (await istasyonKisiAtamalari(db)).map((a) => ({ kisiId: a.kisiId, istasyonId: a.istasyonId, yuzde: a.yuzde }));
  const makineIstasyonu = new Map((await aktifMakineler(db)).map((m) => [m.id, m.istasyonId]));
  const digerleri: KisiIstasyonu[] = (await makineKisiAtamalari(db)).flatMap((a) => {
    const istasyonId = makineIstasyonu.get(a.makineId);
    return istasyonId == null ? [] : [{ kisiId: a.kisiId, istasyonId, yuzde: a.yuzde }];
  });
  for (const e of await ekipler(db)) {
    if (e.istasyonId !== null) for (const u of await ekipUyeleri(db, e.id)) digerleri.push({ kisiId: u.kisiId, istasyonId: e.istasyonId, yuzde: u.yuzde });
  }
  return { istasyon, digerleri };
}

const kisininAtamalari = (a: { istasyon: KisiIstasyonu[]; digerleri: KisiIstasyonu[] }, kisiId: number): KisiIstasyonu[] => {
  const kendi = a.istasyon.filter((x) => x.kisiId === kisiId);
  return kendi.length > 0 ? kendi : a.digerleri.filter((x) => x.kisiId === kisiId);
};

// VR-29: kişilerin son çalışma günü (İK çıkış tarihi, pasif kişide dün); sınırı olmayan kişi null. Kişi kaydı yoksa yalnız İK'ya bakılır.
async function sonCalismaGunleri(db: Db, kisiIdleri: readonly number[]): Promise<Map<number, string | null>> {
  if (kisiIdleri.length === 0) return new Map();
  const aktif = new Map((await kisileriListele(db)).map((k) => [k.id, k.aktif]));
  const cikislar = await kisilerinCikisTarihleri(db, kisiIdleri);
  const bugun = await s.bugun(db);
  return new Map(kisiIdleri.map((id) => [id, sonCalismaGunu({ aktif: aktif.get(id) ?? true, cikisTarihi: cikislar.get(id) ?? null, bugun })]));
}

// İstasyon ataması olmayan kişi makine ya da ekip atamasıyla listeye girer: kadroda sayılan herkes listede görünür. VR-29: tarihte
// (verilmezse bugün) işten ayrılmış kişi listede yoktur; pasif kişi bugünden itibaren yoktur, geçmiş günün mesaisinde görünür.
export async function vardiyaPersoneli(db: Db, tarih?: string): Promise<VardiyaPersoneliCevabi> {
  const tumu = await kisiAtamalari(db);
  const istasyonMerkezi = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  const gun = tarih ?? await s.bugun(db);
  const vardiyasi = await gununKisiVardiyalari(db, gun);
  const idler = [...new Set([...tumu.istasyon, ...tumu.digerleri].map((a) => a.kisiId))];
  const adlar = await kisiAdlari(db, idler);
  const sonGun = await sonCalismaGunleri(db, idler);
  const personel = idler.flatMap((kisiId) => {
    const istasyonId = kisininIstasyonu(kisininAtamalari(tumu, kisiId));
    const ad = adlar.get(kisiId);
    if (istasyonId === null || ad === undefined || ayrildiMi(sonGun.get(kisiId) ?? null, gun)) return [];
    return [{ kisiId, ad, istasyonId, isMerkeziId: istasyonMerkezi.get(istasyonId) ?? null, vardiyaId: vardiyasi.get(kisiId) ?? null }];
  });
  return { personel: personel.sort((a, b) => a.ad.localeCompare(b.ad, 'tr') || a.kisiId - b.kisiId) };
}

// 4300: kişi takvimi işin istasyonuyla istenebilir (istasyonId): merkez o istasyonun iş merkezidir, vardiya kişininki. Plan el işini
// istasyonunun iş merkezi ve kişinin vardiyası aynı anda açıkken dizer; canlıya alma aynı takvimi okur. Anahtar `kisi:<id>@<istasyon>`.
export interface TakvimKaynagi { tur: KaynakTuru; id: number; istasyonId?: number }
export interface TakvimAraligiGirdisi { baslangic: string; bitis: string }

// Toplu takvim cevabının anahtarı; çağıran kendi anahtarını kurmaz, bunu alır (istasyonlu kişi anahtarı @istasyon taşır, 4300).
export const takvimAnahtari = (k: TakvimKaynagi): string => `${k.tur}:${k.id}${k.tur === 'kisi' && k.istasyonId !== undefined ? `@${String(k.istasyonId)}` : ''}`;

function araligiDenetle(a: TakvimAraligiGirdisi): number {
  const gun = gunFarki(a.baslangic, a.bitis);
  if (gun < 1) throw dogrulama('Bitiş başlangıçtan önce olamaz.', 'bitis');
  if (gun > AZAMI_TAKVIM_GUNU) throw dogrulama(`Takvim en çok ${AZAMI_TAKVIM_GUNU} gün okunur.`, 'bitis');
  return gun;
}

// VR-04, VR-07, VR-08 (K3), VR-15: kaynakların çalışma takvimleri tek okumada. Makine istasyonunun, istasyon kendi iş merkezinin, kişi en büyük
// yüzdeli istasyon atamasının (istasyon ataması yoksa makine ya da ekip atamasının istasyonunun, soru 30) iş merkezinin takvimini alır; kişinin vardiyası varsa yalnız o vardiya. Kaynağa uyan aktif planlı duruşlar
// aralıklardan ve gün dakikasından düşülür. İş merkezine bağlanamayan kaynak (istasyonsuz makine, ataması olmayan kişi, olmayan kayıt)
// haritada null'dır: sürekli çalışma uydurulmaz.
// yalnizDuzen (4931): planlı duruş, izin ve işten ayrılma sayılmaz; kaynağın vardiya düzenine (ve fazla mesaiye) göre açık olduğu saatlerdir.
// Vardiyası kaldırılan iş merkezi ve kişi kapalıdır (0 dakika, vardiyaTanimli); hiç vardiyası olmamış kaynak tanımsız kalır.
// vardiyasizGunKapali (5605): kişi, vardiyasının olmadığı günde (vardiyası ileride başlıyor ya da kalkmış) iş merkezinin vardiyalarını almaz; o
// güne yazılmış fazla mesai yine çalışmadır. İleriye bakan plan ister; geçmişi sayan okuyanlar VR-08'le kalır, yoksa eski ayların sayısı değişirdi.
export async function calismaTakvimleri(db: Db, kaynaklar: readonly TakvimKaynagi[], aralik: TakvimAraligiGirdisi, yalnizDuzen = false, vardiyasizGunKapali = false): Promise<Map<string, KaynakTakvimi | null>> {
  return new Map([...(await takvimleriHesapla(db, kaynaklar, aralik, 0, yalnizDuzen, yalnizDuzen || vardiyasizGunKapali))].map(([k, h]) => [k, h?.takvim ?? null]));
}

// Plan girdisi: aktif makinelerin aralıktaki planlı duruş gerçekleşmeleri (tesis geneli, iş merkezi ve istasyon duruşları makineye iner),
// tesis duvar saatiyle ('GGGG-AA-GG SS:DD'). Çalışma takvimi bu saatleri zaten düşer (yukarıda); plan motoru takvimi vardiya matrisinden
// kurduğu için duruşu ayrıca duruş satırı olarak alır, yoksa işi duruşun içine yerleştirir ve canlıya alma reddeder.
export interface MakineDurusu { makineId: number; durusId: number; baslik: string; bas: string; bit: string }
const duvarYaz = (baslangic: string, dk: number): string => {
  // 1440: günün dakikası.
  const g = Math.floor(dk / 1440), k = dk - g * 1440, iki = (n: number) => String(n).padStart(2, '0');
  return `${tarihEkle(baslangic, g)} ${iki(Math.floor(k / 60))}:${iki(k % 60)}`;
};
export const makinePlanliDuruslari = async (db: Db, aralik: TakvimAraligiGirdisi): Promise<MakineDurusu[]> => (await panoPlanliDuruslari(db, [], aralik)).makineler;

// Üretim panosu (4714): makinelerin ve verilen istasyonların planlı duruşları tek okumada.
export type IstasyonDurusu = Omit<MakineDurusu, 'makineId'> & { istasyonId: number };
export async function panoPlanliDuruslari(db: Db, istasyonIdleri: readonly number[], aralik: TakvimAraligiGirdisi): Promise<{ makineler: MakineDurusu[]; istasyonlar: IstasyonDurusu[] }> {
  const gunSayisi = araligiDenetle(aralik);
  const duruslar = await s.takvimDuruslari(db, aralik.baslangic, gunSayisi);
  if (duruslar.length === 0) return { makineler: [], istasyonlar: [] };
  const merkezi = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  const istasyonunki = (istasyonId: number | null): Omit<MakineDurusu, 'makineId'>[] => {
    const isMerkeziId = istasyonId === null ? null : merkezi.get(istasyonId) ?? null;
    if (isMerkeziId === null) return [];
    return kaynagaUyanlar(duruslar, isMerkeziId, istasyonId).flatMap((d) => durusAraliklari(d, aralik.baslangic, gunSayisi)
      .map((a) => ({ durusId: d.id, baslik: d.baslik, bas: duvarYaz(aralik.baslangic, a.bas), bit: duvarYaz(aralik.baslangic, a.bit) })));
  };
  return {
    makineler: (await aktifMakineler(db)).flatMap((m) => istasyonunki(m.istasyonId).map((d) => ({ makineId: m.id, ...d }))),
    istasyonlar: istasyonIdleri.flatMap((istasyonId) => istasyonunki(istasyonId).map((d) => ({ istasyonId, ...d }))),
  };
}

// 1970 a: ataması olmayan kişi, bugün yetkin olduğu istasyonun iş merkezinin takvimini alır (vardiyası varsa yalnız o vardiya). Planlama
// insanlı istasyonda kişiyi yetkinlikten aday yapar (1954 a); takvimi olmayan kişi plana ve vardiya ekranına çalışmıyor görünürdü. Birden çok
// yetkin istasyonda önce insanlı istasyon, sonra en küçük kimlik (planlama atölyesinin el tezgâhı grubuyla aynı); pasif istasyon sayılmaz.
async function yetkinlikIstasyonlari(db: Db, liste: readonly { id: number; aktif: boolean }[]): Promise<Map<number, number>> {
  const aktif = new Set(liste.filter((i) => i.aktif).map((i) => i.id));
  const insanli = new Set([...await kapasiteKaynaklari(db, [...aktif])].flatMap(([id, k]) => (k === 'insan' ? [id] : [])));
  const sonuc = new Map<number, number>();
  for (const y of await istasyonYetkinlikleri(db)) {
    if (!aktif.has(y.istasyonId)) continue;
    const eski = sonuc.get(y.kisiId);
    const once = (a: number, b: number) => (insanli.has(a) !== insanli.has(b) ? insanli.has(a) : a < b);
    if (eski === undefined || once(y.istasyonId, eski)) sonuc.set(y.kisiId, y.istasyonId);
  }
  return sonuc;
}

export interface BasladigiGun { araliklar: TakvimAraligi[]; molalar: TakvimAraligi[]; bitis: string | null }
// vardiyalar: molayla ve duruşla bölünmemiş saatleri.
type BasladigiGunHesabi = BasladigiGun & { vardiyalar: TakvimAraligi[] };
interface TakvimHesabi { takvim: KaynakTakvimi; basladigiGunler: BasladigiGunHesabi[] }
// Girdisi aynı kaynakların paylaştığı kısım; aynı nesne birden çok kaynağın cevabındadır, okuyan değiştirmez.
interface OrtakGunler extends Pick<KaynakTakvimi, 'gunler' | 'araliklar'> { basladigiGunler: BasladigiGunHesabi[] }
interface OrtakHesap { ortakDakikalar: readonly number[]; kur: (anlar: readonly string[]) => OrtakGunler }

// basladigiGunSayisi: ilk kaç günün, o gün başlayan vardiyalarının net aralıkları ve bitişi de çevrilsin (günlük mesai ve Arkon gün kaydı
// ister; ek dönüşüm ötekilere yüklenmez).
async function takvimleriHesapla(db: Db, kaynaklar: readonly TakvimKaynagi[], aralik: TakvimAraligiGirdisi, basladigiGunSayisi = 0, yalnizDuzen = false, vardiyasizGunKapali = yalnizDuzen): Promise<Map<string, TakvimHesabi | null>> {
  const gunSayisi = araligiDenetle(aralik);
  const sonuc = new Map<string, TakvimHesabi | null>();
  if (kaynaklar.length === 0) return sonuc;
  const merkezler = new Set((await isMerkezleri(db, { pasiflerDahil: true })).map((m) => m.id));
  const istasyonListesi = await istasyonlar(db, { pasiflerDahil: true });
  const istasyonMerkezi = new Map(istasyonListesi.map((i) => [i.id, i.isMerkeziId]));
  const kisiVar = kaynaklar.some((k) => k.tur === 'kisi');
  const atamalar = kisiVar ? await kisiAtamalari(db) : { istasyon: [], digerleri: [] };
  const yetkinIstasyonu = kisiVar ? await yetkinlikIstasyonlari(db, istasyonListesi) : new Map<number, number>();
  // Önceki günden taşan gece vardiyası için bir gün önce de okunur. Her gün o gün geçerli düzenle hesaplanır (VR-34).
  const donemler = await duzenler(db, tarihEkle(aralik.baslangic, -1));
  // Yıllık takvimde gün tarihi her hesapta yeniden kurulmaz: ilk eleman önceki gündür.
  const gunTarihleri = Array.from({ length: gunSayisi + 1 }, (_, i) => tarihEkle(aralik.baslangic, i - 1));
  const gunTarihi = (i: number): string => gunTarihleri[i + 1]!;
  const gunDuzenleri = new Map(gunTarihleri.map((g) => [g, gununDuzeni(donemler, g)]));
  const sonDuzen = gununDuzeni(donemler, aralik.bitis);
  const aralikDuzenleri = [...new Set(gunDuzenleri.values())];
  const gunler = new Map((await gunleriOku(db, tarihEkle(aralik.baslangic, -1), aralik.bitis)).map((g) => [g.tarih, g]));
  const kapali = new Set(gunler.keys());
  const duruslar = yalnizDuzen ? [] : await s.takvimDuruslari(db, aralik.baslangic, gunSayisi);
  // Önceki günün fazla mesaisi gece yarısını geçip aralığa taşabilir: bir gün önceden okunur.
  const fazlaMesailer = await s.fazlaMesailer(db, tarihEkle(aralik.baslangic, -1), tarihEkle(aralik.baslangic, gunSayisi - 1), false);
  const izinliler = await izinGunleri(db, yalnizDuzen ? [] : kaynaklar, aralik.baslangic, gunSayisi);
  const sonGunler = await sonCalismaGunleri(db, yalnizDuzen ? [] : [...new Set(kaynaklar.filter((k) => k.tur === 'kisi').map((k) => k.id))]);
  // Makinenin istasyonu tek okumada; pasif makine listede yoktur, tek tek okunur.
  const makineIstasyonu = new Map(kaynaklar.some((k) => k.tur === 'makine') ? (await aktifMakineler(db)).map((m) => [m.id, m.istasyonId]) : []);

  // vardiyaId: aralığın son gününde kişinin vardiyası.
  interface Bag { isMerkeziId: number; istasyonId: number | null; vardiyaId: number | null }
  async function merkezVeVardiya(k: TakvimKaynagi): Promise<Bag | null> {
    const merkez = (id: number | null | undefined) => (id !== null && id !== undefined && merkezler.has(id) ? id : null);
    let isMerkeziId: number | null = null;
    let istasyonId: number | null = null;
    if (k.tur === 'is-merkezi') isMerkeziId = merkez(k.id);
    else if (k.tur === 'istasyon') {
      isMerkeziId = merkez(istasyonMerkezi.get(k.id));
      istasyonId = k.id;
    } else if (k.tur === 'makine') {
      istasyonId = makineIstasyonu.has(k.id) ? makineIstasyonu.get(k.id)! : (await makineGetir(db, k.id))?.istasyonId ?? null;
      isMerkeziId = istasyonId === null ? null : merkez(istasyonMerkezi.get(istasyonId));
    } else {
      // Kişinin kendi bağı (atama, istasyonların takvim vermesi, duruş) değişmez: istasyonId yalnız iş merkezini seçer.
      const kisininIstasyonId = k.istasyonId ?? kisininIstasyonu(kisininAtamalari(atamalar, k.id)) ?? yetkinIstasyonu.get(k.id) ?? null;
      isMerkeziId = kisininIstasyonId === null ? null : merkez(istasyonMerkezi.get(kisininIstasyonId));
    }
    if (isMerkeziId === null) return null;
    return { isMerkeziId, istasyonId, vardiyaId: k.tur === 'kisi' ? sonDuzen.kisiVardiyasi.get(k.id) ?? null : null };
  }

  // Matrisinde aktif vardiyası olan iş merkezleri: 0 dakikalı takvimin "vardiya tanımlanmamış" mı "çalışılmıyor" mu olduğunu okuyan ayırır.
  // Aralığın herhangi bir gününde tanımlı olması yeter: düzeni sonradan kapatılan merkezin eski günlerinin süresi gizlenmez.
  // Kişide kendi vardiyası da gerekir (2511 a): vardiyası seçilmemiş kişi iş merkezinin bütün vardiyalarını alır (VR-08) ama tanımsızdır.
  const tanimlari = (l: readonly Duzen[]) => {
    const merkezleri = l.map((d) => new Set(d.matris.filter((m) => d.vardiyalar.get(m.vardiyaId)?.aktif === true).map((m) => m.isMerkeziId)));
    return (isMerkeziId: number, kisiId: number | null): boolean => l.some((d, i) => merkezleri[i]!.has(isMerkeziId) && (kisiId === null || d.kisiVardiyasi.has(kisiId)));
  };
  const aralikta = tanimlari(aralikDuzenleri);
  // yalnizDuzen: vardiyası aralıktan önce kaldırılan kaynak tanımsız değil kapalıdır; bunu yalnız düzen geçmişi söyler.
  let gecmiste: ReturnType<typeof tanimlari> | null = null;
  const tanimliMi = async (isMerkeziId: number, kisiId: number | null): Promise<boolean> => {
    if (aralikta(isMerkeziId, kisiId) || !yalnizDuzen) return aralikta(isMerkeziId, kisiId);
    gecmiste ??= tanimlari((await duzenler(db, '0001-01-01')).map((d) => d.duzen));
    return gecmiste(isMerkeziId, kisiId);
  };
  // Dakikalar bütün kaynaklar için tek sorguda ana çevrilir: önce her kaynağın dakikaları toplanır, sonra sonuç kurulur.
  const kurulacaklar: { anahtar: string; ortak: OrtakHesap; kur: (gunleri: OrtakGunler) => TakvimHesabi }[] = [];
  // Hesap yalnız girdisinden bellidir: iş merkezinin haftası, uyan duruş ve fazla mesai, kişide izin ve son gün. Girdisi aynı olan
  // kaynaklar (tezgâh, istasyon, merkez, kişi) tek hesabı paylaşır; süre kaynak sayısıyla değil farklı düzen sayısıyla büyür.
  const ortakHesaplar = new Map<string, OrtakHesap>();
  const merkezHaftalari = aralikDuzenleri.map((d) => {
    const haftalar = new Map<number, MatrisSatiri[]>();
    for (const m of d.matris) { const l = haftalar.get(m.isMerkeziId); if (l === undefined) haftalar.set(m.isMerkeziId, [m]); else l.push(m); }
    return haftalar;
  });
  for (const k of kaynaklar) {
    const anahtar = takvimAnahtari(k);
    if (sonuc.has(anahtar)) continue;
    // Yer tutucu: haritanın sırası kaynakların sırasıdır.
    sonuc.set(anahtar, null);
    const bag = await merkezVeVardiya(k);
    if (bag === null) continue;
    const kisiId = k.tur === 'kisi' ? k.id : null;
    const girdi = hesapGirdisi(bag, kisiId);
    let ortak = ortakHesaplar.get(girdi.imza);
    if (ortak === undefined) {
      ortak = hesapla(girdi);
      ortakHesaplar.set(girdi.imza, ortak);
    }
    const vardiyaTanimli = await tanimliMi(bag.isMerkeziId, kisiId);
    const kur = ({ basladigiGunler, gunler: takvimGunleri, araliklar }: OrtakGunler): TakvimHesabi => ({ basladigiGunler, takvim: {
      isMerkeziId: bag.isMerkeziId,
      vardiyaId: bag.vardiyaId,
      gunler: takvimGunleri,
      araliklar,
      // VR-26: kişinin çalışma payı; kapasite hesabı tam zamanla çarpar.
      ...(kisiId !== null ? { yuzde: atamaPayi(kisininAtamalari(atamalar, kisiId)) } : {}),
      vardiyaTanimli,
    } });
    kurulacaklar.push({ anahtar, ortak, kur });
  }

  // Takvimi belirleyen her şey ve onun imzası: imzası aynı olan iki kaynağın takvimi aynıdır.
  function hesapGirdisi(bag: Bag, kisiId: number | null) {
    // VR-25: kişi tam gün onaylı izindeyse o gün çalışmaz (vardiya da fazla mesai de); kısmi izin (soru 54) aşağıda düşülür.
    const izinOranlari = kisiId === null ? new Map<string, number>() : izinliler.get(kisiId) ?? new Map<string, number>();
    // VR-29: son çalışma gününden sonra kişinin vardiyası da fazla mesaisi de yoktur (izinli gün gibi 0 dakika, ayrı işaretle).
    const sonGun = kisiId === null ? null : sonGunler.get(kisiId) ?? null;
    // VR-34: aralıktaki her düzende iş merkezinin haftası ve kişinin vardiyası. İmza hepsini taşır: bugünkü düzeni aynı, geçmişi ayrı iki
    // kaynak takvimi paylaşmaz.
    // vardiyasizGunKapali: vardiyası olmayan kişi o gün çalışmaz (plan motoru da onu yalnız kendi vardiyasında çalıştırır).
    const haftalar = new Map(aralikDuzenleri.map((d, i) => {
      const vardiyaId = kisiId === null ? null : d.kisiVardiyasi.get(kisiId) ?? null;
      return [d, { hafta: vardiyasizGunKapali && kisiId !== null && vardiyaId === null ? [] : merkezHaftalari[i]!.get(bag.isMerkeziId) ?? [], vardiyaId }];
    }));
    const uyanMesailer = fazlaMesaiUyanlar(fazlaMesailer, { isMerkeziId: bag.isMerkeziId, istasyonId: bag.istasyonId, kisiId });
    const uyanDuruslar = kaynagaUyanlar(duruslar, bag.isMerkeziId, bag.istasyonId);
    const imza = JSON.stringify([[...haftalar.values()].map((x) => [x.hafta.map((m) => [m.gun, m.vardiyaId]), x.vardiyaId]), uyanMesailer.map((f) => f.id), uyanDuruslar.map((d) => d.id), [...izinOranlari], sonGun]);
    return { bag, izinOranlari, sonGun, haftalar, uyanMesailer, uyanDuruslar, imza };
  }
  // Takvim hesabı, anlara çevrilmeden önce: dakika ekseninde aralıklar ve gün dakikaları.
  function hesapla({ bag, izinOranlari, sonGun, haftalar, uyanMesailer, uyanDuruslar }: ReturnType<typeof hesapGirdisi>) {
    const izinli = (tarih: string) => izinOranlari.get(tarih) === 1;
    const ayrildi = (tarih: string) => ayrildiMi(sonGun, tarih);
    const calismaz = (tarih: string) => izinli(tarih) || ayrildi(tarih);
    const gunVardiyalari = new Map<string, DuzenVardiyasi[]>();
    const gununVardiyalariniVer = (tarih: string) => {
      let l = gunVardiyalari.get(tarih);
      if (l === undefined) {
        const d = gunDuzenleri.get(tarih)!;
        const { hafta, vardiyaId } = haftalar.get(d)!;
        l = calismaz(tarih) ? [] : gununVardiyalari(tarih, bag.isMerkeziId, hafta, d.vardiyalar, kapali, vardiyaId);
        gunVardiyalari.set(tarih, l);
      }
      return l;
    };
    const gununMesaileriniVer = (tarih: string) => (calismaz(tarih) ? [] : uyanMesailer.filter((f) => f.tarih === tarih).map(fazlaMesaiVardiyasi));
    const hepsiniVer = (tarih: string) => [...gununVardiyalariniVer(tarih), ...gununMesaileriniVer(tarih)];
    const planliDuruslar = uyanDuruslar.flatMap((d) => durusAraliklari(d, aralik.baslangic, gunSayisi));
    // Soru 54: kısmi izinli saatler duruş gibi çıkar; fazla mesai izinden etkilenmez (izinli kısım yalnız vardiyanın içindedir).
    const kisiIzinleri = [...izinOranlari].filter(([, oran]) => oran < 1).flatMap(([tarih, oran]) =>
      izinliKisim(gununCalismaAraliklari(gunFarki(aralik.baslangic, tarih) - 1, gununVardiyalariniVer(tarih), planliDuruslar), oran));
    // Duruşlar yalnız çıkarılır: bir kez birleştirilmiş liste her gün yeniden sıralanmaz, çıkan dakikalar aynıdır.
    const durusDakikalari = birlestir([...planliDuruslar, ...kisiIzinleri]);
    const dakikalar = araliklardanCikar(takvimAraliklari(aralik.baslangic, gunSayisi, hepsiniVer, gunTarihi), durusDakikalari);
    const gunluk = Array.from({ length: basladigiGunSayisi }, (_, i) => {
      const vardiyasi = hepsiniVer(tarihEkle(aralik.baslangic, i));
      return { araliklar: gununCalismaAraliklari(i, vardiyasi, durusDakikalari), molalar: gununMolaAraliklari(i, vardiyasi), vardiyalar: gununVardiyaSaatleri(i, vardiyasi), son: gununSonDakikasi(i, vardiyasi) };
    });
    const ortakDakikalar = [
      ...dakikalar.flatMap((a) => [a.bas, a.bit]),
      ...gunluk.flatMap((g) => [...g.araliklar.flatMap((a) => [a.bas, a.bit]), ...g.molalar.flatMap((a) => [a.bas, a.bit]), ...g.vardiyalar.flatMap((a) => [a.bas, a.bit]), ...(g.son === null ? [] : [g.son])]),
    ];
    const kur = (anlar: readonly string[]): OrtakGunler => {
      const cevir = (i: number): TakvimAraligi => ({ baslangic: anlar[2 * i]!, bitis: anlar[2 * i + 1]! });
      let sira = 2 * dakikalar.length;
      const basladigiGunler = gunluk.map((g): BasladigiGunHesabi => {
        const al = () => { sira += 2; return { baslangic: anlar[sira - 2]!, bitis: anlar[sira - 1]! }; };
        const araliklar = g.araliklar.map(al);
        const molalar = g.molalar.map(al);
        const vardiyalar = g.vardiyalar.map(al);
        const bitis = g.son === null ? null : anlar[sira++]!;
        return { araliklar, molalar, vardiyalar, bitis };
      });
      return {
        basladigiGunler,
        araliklar: dakikalar.map((_, i) => cevir(i)),
        gunler: Array.from({ length: gunSayisi }, (_, i) => {
          const tarih = gunTarihi(i);
          const g = gunler.get(tarih);
          const vardiyasi = gununVardiyalariniVer(tarih);
          const mesaileri = gununMesaileriniVer(tarih);
          const vardiyaDakikasi = gunNetDakikasi(i, vardiyasi, durusDakikalari);
          const dakika = mesaileri.length === 0 ? vardiyaDakikasi : gunNetDakikasiEk(i, vardiyasi, mesaileri, durusDakikalari);
          const fazlaMesaiDakika = dakika - vardiyaDakikasi;
          return {
            tarih, dakika, kapali: g ? { tur: g.tur, ad: g.ad } : null,
            ...(izinli(tarih) ? { izinli: true } : {}),
            ...(ayrildi(tarih) ? { ayrildi: true } : {}),
            ...(fazlaMesaiDakika > 0 ? { fazlaMesaiDakika } : {}),
          };
        }),
      };
    };
    return { ortakDakikalar, kur };
  }

  // Aynı dakika aynı ana çevrilir: veritabanına her dakika bir kez gider, hesaplar kendi sıralarıyla geri alır.
  const tekDakikalar = [...new Set([...ortakHesaplar.values()].flatMap((h) => h.ortakDakikalar))];
  const anlar = new Map(tekDakikalar.map((d, i) => [d, i]));
  const tumAnlar = await s.anlaraCevir(db, aralik.baslangic, tekDakikalar);
  const kurulan = new Map([...ortakHesaplar.values()].map((h) => [h, h.kur(h.ortakDakikalar.map((d) => tumAnlar[anlar.get(d)!]!))]));
  for (const k of kurulacaklar) sonuc.set(k.anahtar, k.kur(kurulan.get(k.ortak)!));
  return sonuc;
}

// Kişi kaynaklarının onaylı izin günleri (önceki gün dahil: gece taşması). İzin İK'nındır; okuma ik/disari.ts üzerinden, kişi başına bir sorgu.
async function izinGunleri(db: Db, kaynaklar: readonly TakvimKaynagi[], baslangic: string, gunSayisi: number): Promise<Map<number, Map<string, number>>> {
  const sonuc = new Map<number, Map<string, number>>();
  const ilk = tarihEkle(baslangic, -1);
  const son = tarihEkle(baslangic, gunSayisi - 1);
  const kisiIdleri = [...new Set(kaynaklar.filter((k) => k.tur === 'kisi').map((k) => k.id))];
  const izinler = await kisilerinIzinleri(db, kisiIdleri, ilk, son);
  for (const id of kisiIdleri) sonuc.set(id, onayliIzinGunleri(izinler.get(id) ?? [], ilk, son));
  return sonuc;
}

export async function calismaTakvimi(db: Db, kaynak: TakvimKaynagi, aralik: TakvimAraligiGirdisi): Promise<KaynakTakvimi | null> {
  return (await calismaTakvimleri(db, [kaynak], aralik)).get(takvimAnahtari(kaynak)) ?? null;
}

// GET /calisma-takvimi: kişi kaynağı izin günlerini gösterdiği için VR-27 ile süzülür. Plan, Arkon ve öteki modüller takvimi disari.ts'ten
// okur; bu denetim yalnız uçtadır.
export async function kaynakTakvimiOku(db: Db, kullanici: Kullanici, kaynak: TakvimKaynagi, aralik: TakvimAraligiGirdisi): Promise<KaynakTakvimi | null> {
  if (kaynak.tur === 'kisi') await kisiTakvimiDenetle(db, kullanici, kaynak.id);
  return calismaTakvimi(db, kaynak, aralik);
}

async function kisiTakvimiDenetle(db: Db, kullanici: Kullanici, kisiId: number): Promise<void> {
  const islemler: readonly string[] = kullanici.islemler;
  const amirVeyaPlanlama = islemler.includes('arkon.amir') || islemler.includes('vardiya.yaz');
  const kapsamda = amirVeyaPlanlama && kapsamdaMi(await kapsamiAl(db, kullanici), await kisininIsMerkezi(db, kisiId));
  if (!kisiTakvimiGorunur({ kendisi: kullanici.id === kisiId, ikOkur: islemler.includes('ik.oku'), amirVeyaPlanlama, kapsamda })) {
    throw yetkiYok('Bu kişinin çalışma takvimini görme yetkin yok.');
  }
}

// Arkon gün kaydı (anomali, emek verimi): o gün BAŞLAYAN vardiyaların net aralıkları, gece yarısından sonraki kısım dahil, önceki günden
// taşan kısım hariç; molalar ve planlı duruşlar düşülmüş (fazla mesai dahil). bitis o gün başlayan son vardiyanın bitişidir (gün kaydı o
// ana kadar açık kalır); vardiya yoksa null. Kaynak iş merkezine bağlanamıyorsa null. calismaTakvimi değişmez: Plan ve Kapasite onu okur.
export async function basladigiGunTakvimi(db: Db, kaynak: TakvimKaynagi, tarih: string): Promise<BasladigiGun | null> {
  return (await basladigiGunTakvimleri(db, [kaynak], { baslangic: tarih, bitis: tarih })).get(takvimAnahtari(kaynak))?.get(tarih) ?? null;
}

// Toplu okuma (emek verimi ayı kişi x gün okur): anahtar `tur:id`, iç anahtar tarih; tek hesap turunda.
export async function basladigiGunTakvimleri(db: Db, kaynaklar: readonly TakvimKaynagi[], aralik: TakvimAraligiGirdisi, vardiyasizGunKapali = false): Promise<Map<string, Map<string, BasladigiGun> | null>> {
  const gunSayisi = gunFarki(aralik.baslangic, aralik.bitis);
  const hesaplar = await takvimleriHesapla(db, kaynaklar, aralik, Math.max(gunSayisi, 0), false, vardiyasizGunKapali);
  return new Map([...hesaplar].map(([k, h]) => [k, h === null ? null : new Map(h.basladigiGunler.map(({ vardiyalar: _, ...g }, i) => [tarihEkle(aralik.baslangic, i), g]))]));
}

// Üretim > Canlı (5338): kaynağın verilen andaki vardiyası, düzene göre; planlı duruş vardiyayı bölmez, mola vardiyanın içindedir.
// tanimli false: vardiyası girilmemiş ya da iş merkezine bağlanamıyor; "vardiya sürmüyor" denemez. izinli: kişinin onaylı tam gün izni (nedeni
// verilmez); süren vardiyanın başladığı güne, süren yoksa bugüne bakılır. İşten ayrılmış ya da pasif kişinin vardiyası sürmez.
export interface AndakiVardiya { tanimli: boolean; suruyor: boolean; molada: boolean; izinli: boolean; basladi: string | null; molalar: TakvimAraligi[] }
export async function andakiVardiyalar(db: Db, kaynaklar: readonly TakvimKaynagi[], simdi: number): Promise<Map<string, AndakiVardiya>> {
  // Gece yarısını aşan vardiya dünün düzenindedir.
  const bugun = tesisGunu(simdi);
  const gunler = [tarihEkle(bugun, -1), bugun];
  const hesaplar = await takvimleriHesapla(db, kaynaklar, { baslangic: gunler[0]!, bitis: bugun }, gunler.length, true);
  const izinler = await izinGunleri(db, kaynaklar, gunler[0]!, gunler.length);
  const sonGunler = await sonCalismaGunleri(db, [...new Set(kaynaklar.filter((k) => k.tur === 'kisi').map((k) => k.id))]);
  const icinde = (l: readonly TakvimAraligi[]): boolean => l.some((a) => Date.parse(a.baslangic) <= simdi && simdi < Date.parse(a.bitis));
  return new Map(kaynaklar.map((k) => {
    const h = hesaplar.get(takvimAnahtari(k)) ?? null;
    const sira = h === null ? -1 : h.basladigiGunler.findIndex((g) => icinde(g.araliklar) || icinde(g.molalar));
    const gun = gunler[sira] ?? bugun;
    const suruyor = sira >= 0 && !(k.tur === 'kisi' && ayrildiMi(sonGunler.get(k.id) ?? null, gun));
    return [takvimAnahtari(k), {
      tanimli: h?.takvim.vardiyaTanimli === true, suruyor, molada: suruyor && !icinde(h!.basladigiGunler[sira]!.araliklar),
      izinli: k.tur === 'kisi' && izinler.get(k.id)?.get(gun) === 1,
      basladi: suruyor ? h!.basladigiGunler[sira]!.vardiyalar.map((a) => a.baslangic).filter((b) => Date.parse(b) <= simdi).at(-1) ?? null : null,
      molalar: h?.basladigiGunler.flatMap((g) => g.molalar) ?? [],
    }];
  }));
}

// Makine çizelgesinin ekseni (5338): istasyonun dün ve bugün başlayan vardiyalarının saatleri, başlama sırasıyla. Mola ve planlı duruş bölmez.
export async function vardiyaSaatleri(db: Db, istasyonId: number, simdi: number): Promise<TakvimAraligi[]> {
  const bugun = tesisGunu(simdi);
  const kaynak: TakvimKaynagi = { tur: 'istasyon', id: istasyonId };
  const h = (await takvimleriHesapla(db, [kaynak], { baslangic: tarihEkle(bugun, -1), bitis: bugun }, 2, true)).get(takvimAnahtari(kaynak));
  return h?.basladigiGunler.flatMap((g) => g.vardiyalar) ?? [];
}

// Günlük mesai: vardiya personeli (istasyona atanmış kişiler) ve her birinin o gün başlayan vardiyaları tek okumada. İki gün okunur:
// gece yarısını geçen vardiya ertesi sabaha kadar görünsün.
export async function gunlukMesai(db: Db, tarih: string): Promise<GunlukMesaiCevabi> {
  const { personel } = await vardiyaPersoneli(db, tarih);
  const hesaplar = await takvimleriHesapla(db, personel.map((p) => ({ tur: 'kisi' as const, id: p.kisiId })), { baslangic: tarih, bitis: tarihEkle(tarih, 1) }, 1);
  return {
    tarih,
    satirlar: personel.map((p) => {
      const h = hesaplar.get(takvimAnahtari({ tur: 'kisi', id: p.kisiId })) ?? null;
      const gun = h?.takvim.gunler[0];
      return {
        kisiId: p.kisiId, ad: p.ad, isMerkeziId: p.isMerkeziId, vardiyaId: p.vardiyaId,
        plan: h === null || gun === undefined ? null : { dakika: gun.dakika, kapali: gun.kapali, araliklar: h.basladigiGunler[0]!.araliklar },
      };
    }),
  };
}

// İlk sistemin okuma yolu: bir iş merkezinin bir günkü net dakikası (tatil ve kapalı günde sıfır; tesis ve iş merkezi duruşları düşülmüş).
// Olmayan iş merkezinde sıfırdır.
export async function calismaSuresi(db: Db, isMerkeziId: number, tarih: string): Promise<number> {
  return (await calismaTakvimi(db, { tur: 'is-merkezi', id: isMerkeziId }, { baslangic: tarih, bitis: tarih }))?.gunler[0]?.dakika ?? 0;
}

export const takvimGunleri = (db: Db): Promise<TakvimGunu[]> => gunleriOku(db);
// İş merkezi x haftanın günü x vardiya (takvim cevabındaki `matris` satırları); yalnız okur.
export const vardiyaMatrisi = async (db: Db): Promise<MatrisSatiri[]> => [...(await bugunkuDuzen(db)).matris];
export const kisiVardiyalari = async (db: Db): Promise<{ kisiId: number; vardiyaId: number }[]> =>
  [...(await bugunkuDuzen(db)).kisiVardiyasi].map(([kisiId, vardiyaId]) => ({ kisiId, vardiyaId }));

// Planlı duruş (kart #519, yol haritası A6). Tek sahip Vardiya'dır; Arkon planlı duruş takvimi `disari.ts` üzerinden okur ve yazar.
const DURUS_ISLEMI = 'vardiya.durus-yaz';
const DURUS_YOK = 'Planlı duruş bulunamadı.';
const DURUS_KISITLARI = {
  vardiya_planli_durus_neden_fk: { ileti: 'Duruş nedeni bulunamadı.', alan: 'durusNedeniId' },
  vardiya_planli_durus_is_merkezi_fk: { ileti: 'İş merkezi bulunamadı.', alan: 'isMerkeziId' },
  vardiya_planli_durus_istasyon_fk: { ileti: 'İstasyon bulunamadı.', alan: 'istasyonId' },
  vardiya_planli_durus_kaynak_tekil: { ileti: 'Bu kaynak kimliğiyle bir planlı duruş var.', alan: 'kaynakKimligi' },
} as const;

// Arkon'un okuduğu kayıt: kaynak kimliği Arkon belgesinin kimliğidir (Arkon'dan açılmadıysa null).
export type PlanliDurusKaydi = PlanliDurus & { kaynakKimligi: string | null };

// 5047: satır yalnız son yazanı tutar. Hiç düzenlenmemiş kayıtta o kişi açandır; düzenlenmişte açan defterden okunur, defterden önce
// açılmışsa null kalır.
async function izler(
  db: Db, tablo: 'vardiya_planli_durus' | 'vardiya_fazla_mesai', satirlar: readonly { id: number; surum: number; yazanId: number; yazildi: string }[],
): Promise<KayitIzi[]> {
  const defter = await defterIzleri(db, tablo, satirlar.map((x) => ({ id: x.id })));
  return kayitIzleri(db, satirlar.map((x, i) => (x.surum === 1
    ? { acanId: x.yazanId, acilis: x.yazildi, duzenleyenId: null, duzenleme: null }
    : { acanId: defter[i]?.acanId ?? null, acilis: defter[i]?.acilis ?? null, duzenleyenId: x.yazanId, duzenleme: x.yazildi })));
}

async function duruslaraAdVer(db: Db, satirlar: readonly s.PlanliDurusSatiri[]): Promise<PlanliDurusKaydi[]> {
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((d) => d.yazanId))]);
  return satirlar.map(({ yazanId, ...d }) => ({ ...d, yazan: adlar.get(yazanId) ?? null }));
}
const kaydiAt = ({ kaynakKimligi: _atilan, ...d }: PlanliDurusKaydi): PlanliDurus => d;

export async function planliDurusListesi(db: Db, sorgu: z.output<typeof planliDurusListeSorgusu>): Promise<SayfaliListe<PlanliDurus>> {
  const nedenSirasi = sorgu.sirala === 'neden'
    ? turkceSirala(await durusNedenleriniListele(db, { yalnizAktif: false }), (n) => `${n.kod} ${n.ad}`).map((n) => n.id) : [];
  return sayfaliListe(sorgu, {
    say: () => s.planliDurusSay(db, sorgu.yalnizAktif),
    satirlar: async (dilim) => {
      const satirlar = await s.planliDurusSatirlari(db, sorgu.yalnizAktif, sorgu, nedenSirasi, dilim);
      const iz = await izler(db, 'vardiya_planli_durus', satirlar);
      return (await duruslaraAdVer(db, satirlar)).map((d, i) => ({ ...kaydiAt(d), iz: iz[i] }));
    },
  });
}

export const planliDuruslarinHepsi = async (db: Db): Promise<PlanliDurusKaydi[]> => duruslaraAdVer(db, await s.planliDuruslarinHepsi(db));

async function durusGetir(db: Db, id: number): Promise<PlanliDurusKaydi> {
  const satir = await s.planliDurus(db, id);
  if (satir === null) throw bulunamadi(DURUS_YOK);
  return (await duruslaraAdVer(db, [satir]))[0]!;
}

// VR-11, VR-12: düzenlenmiş ve denetlenmiş girdi.
function durusGirdisi(g: PlanliDurusGirdisi): PlanliDurusGirdisi {
  const d = durusuDuzenle(g);
  const hata = durusHatasi(d);
  if (hata) throw dogrulama(hata.ileti, hata.alan);
  return d;
}

// VR-13: tesis geneli duruşu yalnız iş merkezi kısıtı olmayan kişi yazar; iş merkezi ya da istasyon duruşu kişinin kapsamında olmalı.
async function durusKapsamiDenetle(db: Db, kullanici: Kullanici, d: { kapsam: string; isMerkeziId: number | null; istasyonId: number | null }): Promise<void> {
  const kapsam = await kapsamiAl(db, kullanici);
  if (d.kapsam === 'tesis') {
    if (kapsamSuzgeci(kapsam) !== null) throw yetkiYok('Tesis geneli planlı duruş için iş merkezi kısıtın olmamalı.');
    return;
  }
  let isMerkeziId = d.isMerkeziId;
  if (d.istasyonId !== null) {
    const istasyon = await istasyonGetir(db, d.istasyonId);
    if (istasyon === null) throw dogrulama('İstasyon bulunamadı.', 'istasyonId');
    isMerkeziId = istasyon.isMerkeziId;
  }
  kapsamDisiysaReddet(kapsam, isMerkeziId);
}

// VR-14: duruş nedeni planlı kategoride olmalı; pasif neden yalnız kayıtta zaten seçiliyse kalır.
async function durusNedeniDenetle(db: Db, nedenId: number | null, onceki: number | null): Promise<void> {
  if (nedenId === null) return;
  const neden = await durusNedeniGetir(db, nedenId);
  if (neden === null) throw dogrulama('Duruş nedeni bulunamadı.', 'durusNedeniId');
  if (neden.kategori !== 'planli') throw dogrulama('Planlı duruşun nedeni planlı kategoride olmalı.', 'durusNedeniId');
  if (!neden.aktif && nedenId !== onceki) throw dogrulama('Pasif duruş nedeni seçilemez.', 'durusNedeniId');
}

// VR-31 (VRD-7): bugünden önce başlayan planlı duruş geçmiş kapasiteyi (OEE, emek verimi) değiştirir; takvim günü ve fazla mesai gibi
// `vardiya.gecmis-yaz` ister. Yeni kayıt ve başlangıcı bugünden önceye alınan kayıt denetlenir; var olan kayıtta tek seferlik geçmiş duruş
// değişmez ve silinmez, geçmişte başlamış tekrarlı duruş silinmez (tekrar bitişiyle sonlandırılır). Arkon'dan yazım da buradan geçer.
async function durusGecmisDenetle(db: Db, kullanici: Kullanici, yeni: { baslangic: string } | null, onceki: s.PlanliDurusSatiri | null): Promise<void> {
  if (kullanici.islemler.includes(GECMIS)) return;
  const gecmis = (an: string) => s.bugundenOnceMi(db, an);
  const yeniGecmis = yeni !== null && (onceki === null || Date.parse(yeni.baslangic) !== Date.parse(onceki.baslangic)) && await gecmis(yeni.baslangic);
  const oncekiKilitli = onceki !== null && (onceki.tekrar === 'yok' || yeni === null) && await gecmis(onceki.baslangic);
  if (yeniGecmis || oncekiKilitli) throw yetkiYok('Geçmiş tarihli planlı duruş için yetkin yok.');
}

async function durusEkle(db: Db, kullanici: Kullanici, g: PlanliDurusGirdisi, kaynakKimligi: string | null): Promise<number> {
  const d = durusGirdisi(g);
  await durusKapsamiDenetle(db, kullanici, d);
  await durusGecmisDenetle(db, kullanici, d, null);
  await durusNedeniDenetle(db, d.durusNedeniId, null);
  return kisitKorumali(DURUS_KISITLARI, () => s.planliDurusEkle(db, d, kullanici.id, kaynakKimligi));
}

// Kilitten sonra kapsam (eski ve yeni hedef), sonra kural; yazma sürüm koşullu.
async function durusGuncelle(db: Db, kullanici: Kullanici, onceki: s.PlanliDurusSatiri, g: PlanliDurusGirdisi, surum: number): Promise<void> {
  await durusKapsamiDenetle(db, kullanici, onceki);
  const d = durusGirdisi(g);
  await durusKapsamiDenetle(db, kullanici, d);
  await durusGecmisDenetle(db, kullanici, d, onceki);
  await durusNedeniDenetle(db, d.durusNedeniId, onceki.durusNedeniId);
  await kisitKorumali(DURUS_KISITLARI, () => surumluGuncelle({
    guncelle: () => s.planliDurusGuncelle(db, onceki.id, d, surum, kullanici.id),
    varMi: () => s.planliDurusVarMi(db, onceki.id),
    bulunamadiIletisi: DURUS_YOK,
  }));
}

async function durusSil(db: Db, kullanici: Kullanici, onceki: s.PlanliDurusSatiri, surum: number): Promise<void> {
  await durusKapsamiDenetle(db, kullanici, onceki);
  await durusGecmisDenetle(db, kullanici, null, onceki);
  await surumluGuncelle({
    guncelle: async () => ((await s.planliDurusSil(db, onceki.id, surum)) ? { id: onceki.id } : null),
    varMi: () => s.planliDurusVarMi(db, onceki.id),
    bulunamadiIletisi: DURUS_YOK,
  });
}

async function kilitliDurus(db: Db, id: number): Promise<s.PlanliDurusSatiri> {
  const satir = await s.planliDurusKilitle(db, id);
  if (satir === null) throw bulunamadi(DURUS_YOK);
  return satir;
}

export async function planliDurusOlustur(db: Db, kullanici: Kullanici, g: PlanliDurusGirdisi): Promise<PlanliDurus> {
  return kaydiAt(await durusGetir(db, await durusEkle(db, kullanici, g, null)));
}

export async function planliDurusDegistir(db: Db, kullanici: Kullanici, id: number, g: PlanliDurusGirdisi & { surum: number }): Promise<PlanliDurus> {
  await durusGuncelle(db, kullanici, await kilitliDurus(db, id), g, g.surum);
  return kaydiAt(await durusGetir(db, id));
}

export async function planliDurusKaldir(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<void> {
  await durusSil(db, kullanici, await kilitliDurus(db, id), surum);
}

// VR-16: Arkon'dan yazım ve silme (çağıranın transaction'ında). Uç Arkon'undur; işlem burada denetlenir. Kayıt kimlikle ya da Arkon belge
// kimliğiyle (kaynak kimliği) bulunur ve kilitlenir; Arkon kendi belge sürümünü kilitten sonra `guncelMi` ile denetler, böylece Vardiya
// ekranından araya giren yazım ezilmez. Kaynak kimliğiyle bulunamayan kayıt o kimlikle açılır: yinelenen yazım ikinci kayıt açmaz.
// Kimlikle anılan kayıt yoksa (başka yerden silinmiş) yeniden açılmaz.
export interface ArkonDurusHedefi {
  id: number | null;
  kaynakKimligi: string;
  guncelMi: (onceki: PlanliDurusKaydi | null) => boolean;
}
export type ArkonDurusSonucu = { sonuc: 'yazildi'; kayit: PlanliDurusKaydi | null } | { sonuc: 'cakisma'; guncel: PlanliDurusKaydi | null };

async function arkonHedefiniKilitle(db: Db, kullanici: Kullanici, hedef: ArkonDurusHedefi) {
  if (!kullanici.islemler.includes(DURUS_ISLEMI)) throw yetkiYok('Planlı duruş yazma yetkin yok.');
  const satir = hedef.id !== null ? await s.planliDurusKilitle(db, hedef.id) : await s.kaynakKimligiyleKilitle(db, hedef.kaynakKimligi);
  return { satir, kayit: satir === null ? null : await durusGetir(db, satir.id) };
}

export async function planliDurusYaz(db: Db, kullanici: Kullanici, hedef: ArkonDurusHedefi, g: PlanliDurusGirdisi): Promise<ArkonDurusSonucu> {
  const { satir, kayit } = await arkonHedefiniKilitle(db, kullanici, hedef);
  if (!hedef.guncelMi(kayit)) return { sonuc: 'cakisma', guncel: kayit };
  if (satir === null && hedef.id !== null) throw bulunamadi(DURUS_YOK);
  if (satir === null) return { sonuc: 'yazildi', kayit: await durusGetir(db, await durusEkle(db, kullanici, g, hedef.kaynakKimligi)) };
  await durusGuncelle(db, kullanici, satir, g, satir.surum);
  return { sonuc: 'yazildi', kayit: await durusGetir(db, satir.id) };
}

// Kayıt yoksa bir şey yapılmaz (Arkon başka cihazda silinmiş belgeyi yeniden silebilir); `kayit` silinen kayıttır.
export async function planliDurusSilArkon(db: Db, kullanici: Kullanici, hedef: ArkonDurusHedefi): Promise<ArkonDurusSonucu> {
  const { satir, kayit } = await arkonHedefiniKilitle(db, kullanici, hedef);
  if (satir === null) return { sonuc: 'yazildi', kayit: null };
  if (!hedef.guncelMi(kayit)) return { sonuc: 'cakisma', guncel: kayit };
  await durusSil(db, kullanici, satir, satir.surum);
  return { sonuc: 'yazildi', kayit };
}

// Fazla mesai planı (kart #1324). Yazma `vardiya.yaz`; kapsam, geçmiş tarih ve kişi listesi burada denetlenir.
const FAZLA_MESAI_YOK = 'Fazla mesai bulunamadı.';
const FAZLA_MESAI_KISITLARI = {
  vardiya_fazla_mesai_is_merkezi_fk: { ileti: 'İş merkezi bulunamadı.', alan: 'isMerkeziId' },
  vardiya_fazla_mesai_istasyon_fk: { ileti: 'İstasyon bulunamadı.', alan: 'istasyonId' },
  vardiya_fazla_mesai_kisi_kisi_fk: { ileti: 'Kişi bulunamadı.', alan: 'kisiIdleri' },
} as const;

async function mesailereAdVer(db: Db, satirlar: readonly s.FazlaMesaiSatiri[]): Promise<FazlaMesai[]> {
  const adlar = await kisiAdlari(db, satirlar.map((f) => f.yazanId));
  return satirlar.map(({ yazanId, ...f }) => ({ ...f, dakika: aralik(f.baslangic, f.bitis), yazan: adlar.get(yazanId) ?? null }));
}

export async function fazlaMesaiListesi(db: Db, baslangic: string, bitis: string): Promise<FazlaMesai[]> {
  if (bitis < baslangic) throw dogrulama('Bitiş başlangıçtan önce olamaz.', 'bitis');
  // gunFarki iki ucu da sayar: takvim okumasıyla aynı sınır.
  if (gunFarki(baslangic, bitis) > AZAMI_TAKVIM_GUNU) throw dogrulama(`Aralık en çok ${AZAMI_TAKVIM_GUNU} gün olur.`, 'bitis');
  const satirlar = await s.fazlaMesailer(db, baslangic, bitis, true);
  const iz = await izler(db, 'vardiya_fazla_mesai', satirlar);
  return (await mesailereAdVer(db, satirlar)).map((f, i) => ({ ...f, iz: iz[i] }));
}

async function fazlaMesaiGetir(db: Db, id: number): Promise<FazlaMesai> {
  const satir = await s.fazlaMesai(db, id);
  if (satir === null) throw bulunamadi(FAZLA_MESAI_YOK);
  return (await mesailereAdVer(db, [satir]))[0]!;
}

// VR-22: hedef (iş merkezi ya da istasyonun iş merkezi) ve listedeki her kişi yazanın kapsamında olmalı; kapsam dışı kişiler ayrıntıda döner.
async function fazlaMesaiKapsamiDenetle(db: Db, kullanici: Kullanici, f: { isMerkeziId: number | null; istasyonId: number | null; kisiIdleri: readonly number[] }): Promise<void> {
  const kapsam = await kapsamiAl(db, kullanici);
  let isMerkeziId = f.isMerkeziId;
  if (f.istasyonId !== null) {
    const istasyon = await istasyonGetir(db, f.istasyonId);
    if (istasyon === null) throw dogrulama('İstasyon bulunamadı.', 'istasyonId');
    isMerkeziId = istasyon.isMerkeziId;
  }
  kapsamDisiysaReddet(kapsam, isMerkeziId);
  if (f.kisiIdleri.length === 0) return;
  const merkezi = await kisilerinIsMerkezi(db, f.kisiIdleri);
  const disi = f.kisiIdleri.filter((k) => !kapsamdaMi(kapsam, merkezi.get(k) ?? null));
  if (disi.length) throw topluKapsamDisi({ kisiIdleri: disi });
}

// Fazla mesainin saatleri, iş merkezinin (kişi verilirse kişinin) o günkü ya da komşu günlerin vardiyasına değiyor mu.
export function mesaiVardiyayaDeger(g: { tarih: string; baslangic: string; bitis: string }, donemler: readonly DuzenDonemi[], kapali: ReadonlySet<string>, isMerkeziId: number, kisiId: number | null): boolean {
  const bu = fazlaMesaiDakikaAraligi(g);
  return [-1, 0, 1].some((i) => {
    const tarih = tarihEkle(g.tarih, i);
    const d = gununDuzeni(donemler, tarih);
    return gununVardiyalari(tarih, isMerkeziId, d.matris, d.vardiyalar, kapali, kisiId === null ? null : d.kisiVardiyasi.get(kisiId) ?? null)
      .some((v) => araliklarCakisir(bu, vardiyaDakikaAraligi(v, i)));
  });
}

// VR-30: listedeki kişi (1) bir istasyona bağlı olmalı (istasyon, makine ya da ekip ataması; takvimi olmayan kişiye fazla mesai yazılmaz),
// (2) aynı saatlerde iptal edilmemiş başka bir fazla mesaide olmamalı, (3) kendi vardiyasının (molalar dahil) içinde olmamalı: vardiyayla
// örtüşen dakika takvime girmez, kayıt planlanmış saati yanlış gösterir. Vardiyası seçilmeyen kişi iş merkezinin açık vardiyalarıyla denetlenir
// (takvimdeki gibi); kapalı ya da tatil günü vardiya yoktur. Reddedilen kişiler ayrıntıda döner.
async function fazlaMesaiKisileriDenetle(db: Db, g: FazlaMesaiGirdisi, haricId: number | null): Promise<void> {
  if (g.kisiIdleri.length === 0) return;
  const atamalar = await kisiAtamalari(db);
  const istasyonMerkezi = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  const istasyonu = new Map(g.kisiIdleri.map((k) => [k, kisininIstasyonu(kisininAtamalari(atamalar, k))]));
  // Olmayan kişi burada sayılmaz: yazımda yabancı anahtar 409 "Kişi bulunamadı." verir.
  const varolan = await kisiAdlari(db, g.kisiIdleri);
  const atamasiz = g.kisiIdleri.filter((k) => varolan.has(k) && istasyonu.get(k) === null);
  if (atamasiz.length) throw dogrulama('İstasyon ataması olmayan kişiye fazla mesai yazılamaz.', 'kisiIdleri', { kisiIdleri: atamasiz } satisfies TopluRetAyrintisi);

  const bu = fazlaMesaiDakikaAraligi(g);
  const mevcut = (await s.fazlaMesailer(db, tarihEkle(g.tarih, -1), tarihEkle(g.tarih, 1), false)).filter((f) => f.id !== haricId);
  const mukerrer = g.kisiIdleri.filter((k) => mevcut.some((f) => f.kisiIdleri.includes(k)
    && araliklarCakisir(bu, fazlaMesaiDakikaAraligi(f, gunFarki(g.tarih, f.tarih) - 1))));
  if (mukerrer.length) throw dogrulama('Kişinin bu saatlerde başka bir fazla mesaisi var.', 'kisiIdleri', { kisiIdleri: mukerrer } satisfies TopluRetAyrintisi);

  // VR-34: her günün vardiyası o gün geçerli düzendendir; geçmiş tarihli fazla mesai bugünkü vardiyayla denetlenmez.
  const donemler = await duzenler(db, tarihEkle(g.tarih, -1));
  const kapali = new Set((await gunleriOku(db, tarihEkle(g.tarih, -1), tarihEkle(g.tarih, 1))).map((x) => x.tarih));
  const vardiyada = g.kisiIdleri.filter((k) => {
    const istasyonId = istasyonu.get(k) ?? null;
    const isMerkeziId = istasyonId === null ? null : istasyonMerkezi.get(istasyonId) ?? null;
    if (isMerkeziId === null) return false;
    return mesaiVardiyayaDeger(g, donemler, kapali, isMerkeziId, k);
  });
  if (vardiyada.length) {
    throw dogrulama('Fazla mesai kişinin vardiya saatleriyle çakışıyor; vardiya dışındaki saatleri girin.', 'kisiIdleri', { kisiIdleri: vardiyada } satisfies TopluRetAyrintisi);
  }
}

// VR-21 kural, VR-22 kapsam, VR-23 geçmiş tarih (VR-03 gibi), VR-29 ayrılmış ya da pasif kişi, VR-30 kişi çakışması.
async function fazlaMesaiDenetle(db: Db, kullanici: Kullanici, g: FazlaMesaiGirdisi, haricId: number | null = null): Promise<void> {
  const sonGunler = await sonCalismaGunleri(db, g.kisiIdleri);
  const hata = fazlaMesaiHatasi(g) ?? fazlaMesaiKisiHatasi(g.tarih, g.kisiIdleri.map((kisiId) => ({ kisiId, sonGun: sonGunler.get(kisiId) ?? null })));
  if (hata) throw dogrulama(hata.ileti, hata.alan);
  await gecmisDenetle(db, kullanici, g.tarih);
  await fazlaMesaiKapsamiDenetle(db, kullanici, g);
  await fazlaMesaiKisileriDenetle(db, g, haricId);
}

const fazlaMesaiYazimi = (g: FazlaMesaiGirdisi): s.FazlaMesaiYazimi => ({
  tarih: g.tarih, baslangic: g.baslangic, bitis: g.bitis, kapsam: g.kapsam, isMerkeziId: g.isMerkeziId, istasyonId: g.istasyonId, aciklama: g.aciklama,
});

export async function fazlaMesaiOlustur(db: Db, kullanici: Kullanici, g: FazlaMesaiGirdisi): Promise<FazlaMesai> {
  await fazlaMesaiDenetle(db, kullanici, g);
  const id = await kisitKorumali(FAZLA_MESAI_KISITLARI, async () => {
    const yeni = await s.fazlaMesaiEkle(db, fazlaMesaiYazimi(g), kullanici.id);
    await s.fazlaMesaiKisileriniYaz(db, yeni, g.kisiIdleri);
    return yeni;
  });
  return fazlaMesaiGetir(db, id);
}

// Kilitten sonra eski kaydın tarihi ve kapsamı da denetlenir: kişi kapsamı dışındaki kaydı kendi kapsamına taşıyamaz.
async function kilitliFazlaMesai(db: Db, kullanici: Kullanici, id: number): Promise<s.FazlaMesaiSatiri> {
  const onceki = await s.fazlaMesaiKilitle(db, id);
  if (onceki === null) throw bulunamadi(FAZLA_MESAI_YOK);
  if (onceki.iptal) throw cakisma('İptal edilmiş fazla mesai değişmez.');
  await gecmisDenetle(db, kullanici, onceki.tarih);
  await fazlaMesaiKapsamiDenetle(db, kullanici, onceki);
  return onceki;
}

export async function fazlaMesaiDegistir(db: Db, kullanici: Kullanici, id: number, g: FazlaMesaiGirdisi & { surum: number }): Promise<FazlaMesai> {
  await kilitliFazlaMesai(db, kullanici, id);
  await fazlaMesaiDenetle(db, kullanici, g, id);
  await kisitKorumali(FAZLA_MESAI_KISITLARI, async () => {
    await surumluGuncelle({
      guncelle: () => s.fazlaMesaiGuncelle(db, id, fazlaMesaiYazimi(g), g.surum, kullanici.id),
      varMi: async () => (await s.fazlaMesai(db, id)) !== null,
      bulunamadiIletisi: FAZLA_MESAI_YOK,
    });
    await s.fazlaMesaiKisileriniYaz(db, id, g.kisiIdleri);
  });
  return fazlaMesaiGetir(db, id);
}

// İptal kaydı silmez: kim, ne zaman iptal etti görünür kalır; takvim iptal edilen kaydı okumaz.
export async function fazlaMesaiIptal(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<FazlaMesai> {
  await kilitliFazlaMesai(db, kullanici, id);
  await surumluGuncelle({
    guncelle: () => s.fazlaMesaiIptalEt(db, id, surum, kullanici.id),
    varMi: async () => (await s.fazlaMesai(db, id)) !== null,
    bulunamadiIletisi: FAZLA_MESAI_YOK,
  });
  return fazlaMesaiGetir(db, id);
}

// Takvim (891): aralıkta başlayan tek seferlik planlı duruşlar, kapsamın adıyla. Okuma oturumla açıktır (vardiya uçları gibi); yetkiyi çağıran denetler.
export async function takvimKayitlari(db: Db, baslangic: string, bitis: string): Promise<TakvimKaydi[]> {
  const satirlar = await s.tekSeferlikDuruslar(db, baslangic, bitis);
  if (satirlar.length === 0) return [];
  const merkezler = new Map((await isMerkezleri(db, { pasiflerDahil: true })).map((m) => [m.id, m.ad]));
  const istasyonAdi = await istasyonAdlari(db, satirlar.flatMap((d) => (d.istasyonId === null ? [] : [d.istasyonId])));
  return satirlar.map((d): TakvimKaydi => ({
    kaynak: 'planli-durus', kimlik: String(d.id), tarih: d.gun, no: null, baslik: d.baslik,
    ilgili: d.kapsam === 'tesis' ? 'Bütün atölye'
      : d.kapsam === 'is-merkezi' ? (d.isMerkeziId === null ? null : merkezler.get(d.isMerkeziId) ?? null)
        : (d.istasyonId === null ? null : istasyonAdi.get(d.istasyonId) ?? null),
    durum: d.gecti ? 'Geçti' : 'Planlı', bitti: d.gecti,
  }));
}

// 2452: kişinin iş merkezi, takvim hesabıyla aynı yoldan (en büyük yüzdeli istasyon, makine ya da ekip ataması; yoksa yetkin istasyon, 1970 a).
async function kisilerinMerkezleri(db: Db, kisiIdleri: readonly number[]): Promise<Map<number, number | null>> {
  const merkezler = new Set((await isMerkezleri(db, { pasiflerDahil: true })).map((m) => m.id));
  const istasyonListesi = await istasyonlar(db, { pasiflerDahil: true });
  const istasyonMerkezi = new Map(istasyonListesi.map((i) => [i.id, i.isMerkeziId]));
  const atamalar = await kisiAtamalari(db);
  const yetkin = await yetkinlikIstasyonlari(db, istasyonListesi);
  return new Map(kisiIdleri.map((id) => {
    const istasyonId = kisininIstasyonu(kisininAtamalari(atamalar, id)) ?? yetkin.get(id) ?? null;
    const merkez = istasyonId === null ? undefined : istasyonMerkezi.get(istasyonId);
    return [id, merkez !== undefined && merkez !== null && merkezler.has(merkez) ? merkez : null];
  }));
}

const aktifVardiyaKimlikleri = (d: Duzen): Set<number> => new Set([...d.vardiyalar.values()].filter((v) => v.aktif).map((v) => v.id));

// Aralığın iş günleri dönem dönem: her gün o gün geçerli düzenin bağıyla seçilir; sonBag aralığın son gününün bağıdır.
function donemlerinIsGunleri(donemler: readonly DuzenDonemi[], aralik: TakvimAraligiGirdisi, bagla: (d: Duzen) => IsGunuBagi, kapali: ReadonlySet<string>, sonGun: string | null) {
  const gunler: string[] = [];
  let bas = aralik.baslangic;
  for (const d of donemler) {
    // Aralığın içinden geçen düzeltme dönemi ilk gününden önce böler: aralıktan önce biten dönem gün vermez.
    if (d.sonGun !== null && d.sonGun < aralik.baslangic) continue;
    const bag = bagla(d.duzen);
    const bit = d.sonGun === null || d.sonGun > aralik.bitis ? aralik.bitis : d.sonGun;
    gunler.push(...isGunleriniSec(bas, bit, bag.acik, kapali, sonGun));
    if (bit === aralik.bitis) return { gunler, sonBag: bag };
    bas = tarihEkle(bit, 1);
  }
  throw new Error('Düzen dönemleri aralığı kapsamıyor.');
}

export interface KisiIsGunleri { gunler: string[]; izinliGunler: string[]; kaynak: IsGunuKaynagi; vardiyaId: number | null }

// 2452: kişi başına aralığın iş günleri (iki uç dahil, YYYY-AA-GG artan). İzin iş günü olmaktan çıkarmaz; onaylı tam gün izinler ayrıca
// `izinliGunler`dedir. Bilinmeyen ya da pasif kişi haritada yoktur; çıkış tarihinden sonraki gün iş günü değildir. Tek hesap turu; yetki denetlemez.
// `bagsizDepartmanlar`: İK kartı hesabına bağlı olmayan kişinin departmanını çağıran bilir, buradan okunamaz.
export async function kisilerinIsGunleri(
  db: Db, kisiIdleri: readonly number[], aralik: TakvimAraligiGirdisi, bagsizDepartmanlar: ReadonlyMap<number, number | null> = new Map(),
): Promise<Map<number, KisiIsGunleri>> {
  araligiDenetle(aralik);
  const aktifKisiler = new Set((await kisileriListele(db)).filter((k) => k.aktif).map((k) => k.id));
  const idler = [...new Set(kisiIdleri)].filter((id) => aktifKisiler.has(id));
  const sonuc = new Map<number, KisiIsGunleri>();
  if (idler.length === 0) return sonuc;
  const merkezler = await kisilerinMerkezleri(db, idler);
  const departmanlar = await kisilerinDepartmanlari(db, idler);
  const donemler = await duzenler(db, aralik.baslangic);
  const kapali = new Set((await gunleriOku(db, aralik.baslangic, aralik.bitis)).map((g) => g.tarih));
  const cumartesi = await cumartesiIsGunu(db);
  const sonGunler = await sonCalismaGunleri(db, idler);
  const izinler = await kisilerinIzinleri(db, idler, aralik.baslangic, aralik.bitis);
  for (const id of idler) {
    const departmanNo = departmanlar.get(id) ?? bagsizDepartmanlar.get(id) ?? null;
    const bagla = (d: Duzen) => isGunuBagi({
      isMerkeziId: merkezler.get(id) ?? null, kisiVardiyasi: d.kisiVardiyasi.get(id) ?? null,
      departmanVardiyasi: departmanNo === null ? null : d.departmanVardiyasi.get(departmanNo) ?? null, varsayilanVardiya: d.varsayilanVardiya,
      aktifVardiyalar: aktifVardiyaKimlikleri(d), matris: d.matris, vardiyaGunleri: d.vardiyaGunleri, cumartesiIsGunu: cumartesi,
    });
    const { gunler, sonBag: bag } = donemlerinIsGunleri(donemler, aralik, bagla, kapali, sonGunler.get(id) ?? null);
    const tamIzin = onayliIzinGunleri(izinler.get(id) ?? [], aralik.baslangic, aralik.bitis);
    sonuc.set(id, { gunler, izinliGunler: gunler.filter((g) => tamIzin.get(g) === 1), kaynak: bag.kaynak, vardiyaId: bag.vardiyaId });
  }
  return sonuc;
}

// Alıcısı olmayan sayım için tesisin iş günleri: tesis varsayılan vardiyası, yoksa İK ayarı; kapalı gün ve resmî tatil düşer.
export async function tesisIsGunleri(db: Db, aralik: TakvimAraligiGirdisi): Promise<string[]> {
  return (await departmanIsGunleri(db, [null], aralik)).get(null)!;
}

// Kişi kaydı olmayan çalışan için: departmanın varsayılan vardiyası, yoksa (ya da departman null ise) tesisin iş günleri. İki uç dahil, artan.
export async function departmanIsGunleri(db: Db, departmanNolari: readonly (number | null)[], aralik: TakvimAraligiGirdisi): Promise<Map<number | null, string[]>> {
  araligiDenetle(aralik);
  const donemler = await duzenler(db, aralik.baslangic);
  const cumartesi = await cumartesiIsGunu(db);
  const kapali = new Set((await gunleriOku(db, aralik.baslangic, aralik.bitis)).map((g) => g.tarih));
  return new Map([...new Set(departmanNolari)].map((no) => [no, donemlerinIsGunleri(donemler, aralik, (d) => isGunuBagi({
    isMerkeziId: null, kisiVardiyasi: null, departmanVardiyasi: no === null ? null : d.departmanVardiyasi.get(no) ?? null, varsayilanVardiya: d.varsayilanVardiya,
    aktifVardiyalar: aktifVardiyaKimlikleri(d), matris: [], vardiyaGunleri: d.vardiyaGunleri, cumartesiIsGunu: cumartesi,
  }), kapali, null).gunler]));
}

// Ofis mesaisi bölümü: İK departmanları ve iş merkezi olmayan aktif personel (İK kaydı kişiye bağlı olanlar), ada göre.
export async function ofisMesaisi(db: Db): Promise<OfisMesaisiCevabi> {
  const aktif = (await kisileriListele(db)).filter((k) => k.aktif).map((k) => k.id);
  const departmanlari = await kisilerinDepartmanlari(db, aktif);
  const personelIdleri = [...departmanlari.keys()];
  const merkezler = await kisilerinMerkezleri(db, personelIdleri);
  const ofis = personelIdleri.filter((id) => merkezler.get(id) === null);
  const adlar = await kisiAdlari(db, ofis);
  const vardiyasi = (await bugunkuDuzen(db)).kisiVardiyasi;
  return {
    departmanlar: await departmanListesi(db),
    personel: ofis.flatMap((kisiId) => {
      const ad = adlar.get(kisiId);
      return ad === undefined ? [] : [{ kisiId, ad, departmanNo: departmanlari.get(kisiId) ?? null, vardiyaId: vardiyasi.get(kisiId) ?? null }];
    }).sort((a, b) => a.ad.localeCompare(b.ad, 'tr')),
    cumartesiIsGunu: await cumartesiIsGunu(db),
  };
}

const VARDIYA_FK = { ileti: VARDIYA_YOK, alan: 'vardiyaId' } as const;

// Vardiyanın kendi haftalık günleri: vardiya bütün tesisindir, iş merkezi kısıtı olan kişi yazmaz (tanım gibi).
export async function vardiyaGunleriBelirle(db: Db, kullanici: Kullanici, g: VardiyaGunleriGovdesi): Promise<TakvimCevabi> {
  await tesisGeneliDenetle(db, kullanici);
  if (!(await s.vardiyaVarMi(db, g.vardiyaId))) throw bulunamadi(VARDIYA_YOK);
  const once = await duzeniSakla(db);
  await kisitKorumali({ vardiya_gunu_vardiya_fk: VARDIYA_FK }, () => s.vardiyaGunleriniYaz(db, g.vardiyaId, g.gunler));
  return degisenTakvim(db, once);
}

// Departmanın varsayılan vardiyası; departman İK'da yoksa 404. null varsayılanı kaldırır.
export async function departmanVardiyasiBelirle(db: Db, kullanici: Kullanici, departmanNo: number, vardiyaId: number | null): Promise<TakvimCevabi> {
  await tesisGeneliDenetle(db, kullanici);
  if (!(await departmanListesi(db)).some((d) => d.no === departmanNo)) throw bulunamadi('Departman bulunamadı.');
  const once = await duzeniSakla(db);
  await kisitKorumali({ vardiya_departman_vardiya_fk: VARDIYA_FK }, () => s.departmanVardiyasiYaz(db, departmanNo, vardiyaId));
  return degisenTakvim(db, once);
}

export async function varsayilanVardiyaBelirle(db: Db, kullanici: Kullanici, vardiyaId: number | null): Promise<TakvimCevabi> {
  await tesisGeneliDenetle(db, kullanici);
  const once = await duzeniSakla(db);
  await kisitKorumali({ vardiya_varsayilani_vardiya_fk: VARDIYA_FK }, () => s.varsayilanVardiyaYaz(db, vardiyaId));
  return degisenTakvim(db, once);
}
