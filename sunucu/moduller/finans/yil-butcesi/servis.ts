import type { z } from 'zod';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz } from '#cekirdek/hata.ts';
import { islemKilidiAl, ortakIslemKilidiAl } from '#cekirdek/kilit.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ALIM_KALEMLERI } from '#paylasilan/sozlesme/finans.ts';
import type { GecerliButce, yilButcesiAktarGovdesi, yilButcesiDegisiklikGovdesi, yilButcesiHucreleriGovdesi, YilButcesiCevabi, YilButcesiKalemi, YilButcesiOlayi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { kalemPaylari } from '../butce-raporu/alim-dagilimi.ts';
import { aktarimiBol, bitmisAyFarkiVar, degisiklikHatasi, durumHesapla, enErkenAy, eskidenHucreler, eskiGecerliler, eskiTutarKapaliYil, gecisHatasi, turHatasi, zincir } from './kurallar.ts';
import type { ButceHucresi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// Birim İK departmanıdır; İK finansı okuyacağı için (departman bütçesi) finans onu ithal etmez, liste kablolamadan gelir.
export type BirimCozucusu = (db: Db) => Promise<{ no: number; ad: string }[]>;
let birimCozucusu: BirimCozucusu | null = null;
export const birimCozucusuKaydet = (c: BirimCozucusu | null): void => { birimCozucusu = c; };
export const birimler = async (db: Db): Promise<{ no: number; ad: string }[]> => (birimCozucusu === null ? [] : birimCozucusu(db));

// Satın alma ilk onayda yılsız birim tutarlarını önceki yılın kaydı olarak saklar; finans onun tablosunu yazmaz, işi kablolamada bağlanır.
export type OnayIsi = (db: Db, yil: number, bugun: string) => Promise<void>;
let onayIsi: OnayIsi | null = null;
export const onayIsiKaydet = (i: OnayIsi | null): void => { onayIsi = i; };

const KISITLAR = {
  finans_yil_butcesi_ayri_kisi: 'Bu bütçeyi açan, tutarını giren ya da onaya gönderen kişi onaylayamaz; başka bir yetkili onaylamalı.',
  finans_yil_butcesi_olay_sirasi: 'Bütçenin durumu az önce değişti; sayfa yenilendi.',
  finans_yil_butcesi_tekil: 'Bu yılın bütçesi az önce açıldı; sayfa yenilendi.',
  finans_yil_butcesi_kilitli: 'Onaya gönderilmiş bütçenin tutarı değişmez; önce geri çekin.',
  finans_yil_butcesi_gecmis_ay: 'Başlangıç ayından önceki ayların tutarı değişmez.',
};
const korumali = <T>(is: () => Promise<T>): Promise<T> => kisitKorumali(KISITLAR, is);
export type YazmaSonucu = { id: number; surum: number };

const eskidenDolacaklar = async (db: Db, b: { yil: number; baslangicAyi: number | null }, dolu: readonly sorgular.HucreSatiri[]): Promise<ButceHucresi[]> => {
  const var_ = new Set(dolu.filter((h) => h.birimNo === null).map((h) => `${h.kalem}:${h.ay}`));
  return eskidenHucreler(b.yil, await sorgular.eskiButce(db)).filter((h) => h.ay >= (b.baslangicAyi ?? 1) && !var_.has(`${h.kalem}:${h.ay}`));
};

const yilinSurumleri = async (db: Db, yil: number) => (await sorgular.yilinSurumleri(db, yil)).map((s) => ({ ...s, durum: durumHesapla(s.sonOlay) }));

export type ButceGorunumu = Omit<YilButcesiCevabi, 'kullanilan' | 'degisebilenIlkAy'>;
export async function yilButcesi(db: Db, yil: number, surumNo?: number): Promise<ButceGorunumu> {
  const surumler = await yilinSurumleri(db, yil), z = zincir(surumler);
  const b = surumNo === undefined ? z.acik ?? z.gecerli ?? z.son : surumler.find((s) => s.surumNo === surumNo) ?? null;
  if (surumNo !== undefined && b === null) throw bulunamadi('Bütçe sürümü bulunamadı.');
  const onceki = b === null ? null : surumler.find((s) => s.id === b.oncekiId) ?? null;
  const [olaylar, hucreler, acik] = [b ? await sorgular.olaylar(db, b.id) : [], b ? await sorgular.hucreler(db, b.id) : [], await birimler(db)];
  const adlar = await kisiAdlari(db, [...olaylar.map((o) => o.kisiId), ...(b ? [b.hazirlayanId] : [])]);
  const kisi = (id: number) => ({ id, ad: adlar.get(id) ?? null });
  const acikNolar = new Set(acik.map((x) => x.no));
  const kapanan = [...new Set(hucreler.flatMap((h) => (h.birimNo === null || acikNolar.has(h.birimNo) ? [] : [h.birimNo])))];
  return {
    yil,
    butce: b && {
      id: b.id, yil: b.yil, surumNo: b.surumNo, durum: b.durum, tur: b.tur, baslangicAyi: b.baslangicAyi, surum: b.surum, hazirlayan: kisi(b.hazirlayanId), olusturma: b.olusturma,
      olaylar: olaylar.map((o) => ({ islem: o.islem, kisi: kisi(o.kisiId), zaman: o.zaman, neden: o.neden })), hucreler,
      onceki: onceki && { surumNo: onceki.surumNo, hucreler: await sorgular.hucreler(db, onceki.id) },
    },
    surumler: surumler.map((s) => ({ surumNo: s.surumNo, durum: s.durum, tur: s.tur, baslangicAyi: s.baslangicAyi })), gecerliSurumNo: z.gecerli?.surumNo ?? null,
    birimler: [...acik.map((x) => ({ ...x, kapali: false })), ...kapanan.map((no) => ({ no, ad: `Kapatılmış departman (${no})`, kapali: true }))],
    eskidenDolacak: b !== null && b.tur !== 'ilk' ? 0 : (await eskidenDolacaklar(db, b ?? { yil, baslangicAyi: null }, hucreler)).length,
  };
}

// Bütçe okuyan her ekran ve hesap buradan alır; geçerli sürümü ve eski tutarı başka yer seçmez.
export async function gecerliButce(db: Db, bugun: string): Promise<GecerliButce> {
  const yillar = await sorgular.onayliYillar(db);
  const satirlar = yillar.length === 0 ? [] : await sorgular.sirketToplamlari(db, yillar.map((y) => y.id));
  return {
    eski: eskiGecerliler(await sorgular.eskiButce(db), bugun).map((s) => ({ kategori: s.kategori, tutar: s.aylikTutar })),
    yillar: yillar.map(({ id, yil, surumNo, onay }) => ({ yil, surumNo, onay, satirlar: satirlar.filter((s) => s.butceId === id).map(({ kalem, ay, tutar }) => ({ kalem, ay, tutar })) })),
    // Onaylı yıl yokken ekranlar eski kalemlerle kıyaslar, pay sorulmaz.
    kalemPaylari: yillar.length === 0 ? [] : await kalemPaylari(db, bugun),
  };
}

export type YilinButcesi = { yil: number; surumNo: number; onay: string; birimler: { birimNo: number | null; tutar: string }[] };
async function onayliYilinBirimleri(db: Db, yil: number, kalemler: readonly YilButcesiKalemi[]): Promise<YilinButcesi | null> {
  const b = (await sorgular.onayliYillar(db)).find((y) => y.yil === yil);
  return b === undefined ? null : { yil, surumNo: b.surumNo, onay: b.onay, birimler: await sorgular.birimToplamlari(db, b.id, kalemler) };
}
// Onaylı yıl yoksa null: okuyan modül kendi eski tutarını kullanır. İki okuma ayrıdır ki personel tutarı satın almaya hiç gitmesin.
export const yilinAlimButcesi = (db: Db, yil: number): Promise<YilinButcesi | null> => onayliYilinBirimleri(db, yil, ALIM_KALEMLERI);
export const yilinPersonelButcesi = (db: Db, yil: number): Promise<YilinButcesi | null> => onayliYilinBirimleri(db, yil, ['personel']);

const BUTCE_KILIDI = 'finans-yil-butcesi-onayi';
// Bütçeden alım onaylayan işlemler sıraya girer: ikincisi kalanı birincinin tutarı düşülmüş okur. Bütçe onayı da onları bekler.
export async function alimiButceKilitle(db: Db): Promise<void> {
  await islemKilidiAl(db, 'finans-butceden-alim-onayi');
  await ortakIslemKilidiAl(db, BUTCE_KILIDI);
}
export const eskiTutarKapaliYili = async (db: Db, yildan: number): Promise<number | null> => eskiTutarKapaliYil((await sorgular.onayliYillar(db)).map((y) => y.yil), yildan);
export const eskiTutarKapali = (yil: number) => cakisma(`${yil} bütçesi onaylandı; eski bütçe tutarı değişmez. Tutar Finans > Bütçe'deki yıl bütçesinden okunur.`);
// Eski tutarı yazan her komut önce bunu çağırır: onay sürerken yazan bekler ve onaylı yılı görür, yazma sürerken onaylayan bekler.
export async function eskiTutarYazimi(db: Db, yildan: number): Promise<number | null> {
  await ortakIslemKilidiAl(db, BUTCE_KILIDI);
  return eskiTutarKapaliYili(db, yildan);
}
// Aylık eski tutar yalnız başladığı yıl onaylıysa kapalıdır; onaysız yılın ayı yazılabilir.
export async function eskiAyYazilirMi(db: Db, ay: string): Promise<void> {
  const yil = Number(ay.slice(0, 4));
  if (await eskiTutarYazimi(db, yil) === yil) throw eskiTutarKapali(yil);
}

// Onayı geri alınan bütçe düzeltilemez, tutarlarıyla yeni sürüm açılır. Bitmiş aylar en son geçerli olan sürümün tutarında kalır.
export const yilButcesiAc = (db: Db, k: Kullanici, yil: number, bugun: string): Promise<YazmaSonucu> => korumali(async () => {
  await ortakIslemKilidiAl(db, BUTCE_KILIDI);
  const { gecerli, acik, son, dayanak, yeniNo } = zincir(await yilinSurumleri(db, yil));
  if (gecerli !== null || acik !== null) throw cakisma(gecerli === null ? KISITLAR.finans_yil_butcesi_tekil : `${yil} bütçesi onaylı; tutar "Bütçeyi değiştir" ile değişir.`);
  if (son === null || dayanak === null) return (await sorgular.butceAc(db, yil, yeniNo, k.id, null))!;
  const baslangicAyi = enErkenAy(yil, bugun);
  if (baslangicAyi === null) throw gecersiz(`${yil} bitti; bitmiş yılın bütçesi değişmez.`);
  const yeni = (await sorgular.butceAc(db, yil, yeniNo, k.id, { tur: 'ilk', oncekiId: dayanak.id, baslangicAyi }))!;
  await tasi(db, dayanak.id, son.id, yeni.id, baslangicAyi);
  return yeni;
});
// Başlangıçtan önceki aylar dayanaktan, sonrası düzeltilecek sürümden gelir.
const tasi = async (db: Db, dayanakId: number, kaynakId: number, hedefId: number, baslangicAyi: number): Promise<void> => {
  if (baslangicAyi > 1) await sorgular.hucreleriKopyala(db, dayanakId, hedefId, 1, baslangicAyi - 1);
  await sorgular.hucreleriKopyala(db, kaynakId, hedefId, baslangicAyi);
  await sorgular.yazanlariKopyala(db, kaynakId, hedefId);
};

// Onaylı bütçe geçerli kalırken üstüne sürüm açılır. Aynı türden, onayı geri alınmış değişiklik varsa tutarları başlangıçtan sonrası için
// taşınır: düzeltip yeniden göndermek için baştan yazılmaz.
export const degisiklikAc = (db: Db, k: Kullanici, g: z.output<typeof yilButcesiDegisiklikGovdesi>, bugun: string): Promise<YazmaSonucu> => korumali(async () => {
  await ortakIslemKilidiAl(db, BUTCE_KILIDI);
  const z = zincir(await yilinSurumleri(db, g.yil));
  const hata = degisiklikHatasi(z, g, bugun);
  if (hata !== null) throw gecersiz(hata);
  const gecerli = z.gecerli!, geriAlinan = z.son!.id !== gecerli.id && z.son!.tur === g.tur ? z.son! : null;
  const yeni = (await sorgular.butceAc(db, g.yil, z.yeniNo, k.id, { tur: g.tur, oncekiId: gecerli.id, baslangicAyi: g.baslangicAyi }))!;
  await tasi(db, gecerli.id, (geriAlinan ?? gecerli).id, yeni.id, g.baslangicAyi);
  return yeni;
});

// Bütün yazmalar aynı kapıdan: satır kilidi, okunan sürüm, son olaydan hesaplanan durum.
async function kilitliButce(db: Db, id: number, surum: number) {
  const b = await sorgular.butceKilitle(db, id);
  if (b === null) throw bulunamadi('Bütçe bulunamadı.');
  if (b.surum !== surum) throw eskiSurum();
  return { ...b, durum: durumHesapla(await sorgular.sonOlay(db, id)) };
}
async function taslak(db: Db, id: number, surum: number) {
  const b = await kilitliButce(db, id, surum);
  if (b.durum !== 'taslak') throw gecersiz(KISITLAR.finans_yil_butcesi_kilitli);
  return b;
}
const surumArtir = async (db: Db, id: number, surum: number): Promise<YazmaSonucu> => {
  const s = await sorgular.surumArtir(db, id, surum);
  if (s === null) throw eskiSurum();
  return s;
};

export function hucreleriYaz(db: Db, k: Kullanici, id: number, g: z.output<typeof yilButcesiHucreleriGovdesi>): Promise<YazmaSonucu> {
  return korumali(async () => {
    const b = await taslak(db, id, g.surum);
    if (b.baslangicAyi !== null && g.hucreler.some((h) => h.ay < b.baslangicAyi!)) throw dogrulama(KISITLAR.finans_yil_butcesi_gecmis_ay, 'hucreler');
    const dolu = g.hucreler.flatMap((h) => (h.tutar === null ? [] : [{ ...h, tutar: h.tutar }])), bos = g.hucreler.filter((h) => h.tutar === null);
    // Kapatılmış departmanın tutarı boşaltılabilir, yenisi yazılmaz.
    if (dolu.length > 0 && g.birimNo !== null && !(await birimler(db)).some((b) => b.no === g.birimNo)) throw dogrulama('Bu departman yok ya da kapatılmış.', 'birimNo');
    if (dolu.length > 0) await sorgular.hucreleriYaz(db, id, g.birimNo, dolu, k.id);
    if (bos.length > 0 && (await sorgular.hucreleriSil(db, id, g.birimNo, bos)).length > 0) await sorgular.yazanEkle(db, id, k.id);
    return surumArtir(db, id, g.surum);
  });
}

// Tutar iki tarafta birlikte değişir. Kaynağın tamamı aktarılırsa ayı sıfır kalır, boşalmaz: bütçesi vardı, başka yere verildi.
export function aktar(db: Db, k: Kullanici, id: number, g: z.output<typeof yilButcesiAktarGovdesi>): Promise<YazmaSonucu> {
  return korumali(async () => {
    const b = await taslak(db, id, g.surum);
    if (b.tur !== 'revizyon' && b.tur !== 'aktarim') throw gecersiz('Tutar yalnız ara dönem revizyonunda ve aktarımda aktarılır.');
    if (g.aylar.some((ay) => ay < b.baslangicAyi!)) throw dogrulama(KISITLAR.finans_yil_butcesi_gecmis_ay, 'aylar');
    if (g.hedef.birimNo !== null && !(await birimler(db)).some((x) => x.no === g.hedef.birimNo)) throw dogrulama('Bu departman yok ya da kapatılmış.', 'hedef');
    const h = await sorgular.hucreler(db, id);
    const bakiye = (t: { birimNo: number | null; kalem: string }, ay: number): number => Math.round(Number(h.find((x) => x.birimNo === t.birimNo && x.kalem === t.kalem && x.ay === ay)?.tutar ?? 0) * 100);
    const paylar = aktarimiBol(g.aylar.map((ay) => ({ ay, kurus: bakiye(g.kaynak, ay) })), Math.round(Number(g.tutar) * 100));
    if (paylar === null) throw gecersiz('Kaynağın seçilen aylarında bu kadar bütçe yok.');
    const yaz = (t: typeof g.kaynak, yon: 1 | -1) => sorgular.hucreleriYaz(db, id, t.birimNo, paylar.map((p) => ({ kalem: t.kalem, ay: p.ay, tutar: ((bakiye(t, p.ay) + yon * p.kurus) / 100).toFixed(2) })), k.id);
    await yaz(g.kaynak, -1);
    await yaz(g.hedef, 1);
    return surumArtir(db, id, g.surum);
  });
}

// Eski aylık bütçe "Şirket geneli"ne yazılır; girilmiş hücrenin üstüne yazmaz.
export function eskidenDoldur(db: Db, k: Kullanici, id: number, surum: number): Promise<YazmaSonucu> {
  return korumali(async () => {
    const b = await taslak(db, id, surum);
    if (b.tur !== 'ilk') throw gecersiz('Onaylı bütçeyi değiştiren sürüm eski tutarlardan doldurulmaz.');
    const h = await eskidenDolacaklar(db, b, await sorgular.hucreler(db, id));
    if (h.length === 0) throw gecersiz('Eski bütçeden doldurulacak boş hücre yok.');
    await sorgular.hucreleriYaz(db, id, null, h, k.id);
    return surumArtir(db, id, surum);
  });
}

// Bekleyen taslağın başlangıç ayı geçtiyse geçen aylar geçerli sürümün tutarına döner, sonrası korunur.
export function baslangiciIlerlet(db: Db, id: number, surum: number, bugun: string): Promise<YazmaSonucu> {
  return korumali(async () => {
    await ortakIslemKilidiAl(db, BUTCE_KILIDI);
    const b = await taslak(db, id, surum);
    if (b.oncekiId === null || b.baslangicAyi === null) throw gecersiz('Yılın hiç onaylanmamış bütçesinin başlangıç ayı yoktur.');
    const ay = enErkenAy(b.yil, bugun);
    if (ay === null) throw gecersiz(`${b.yil} bitti; bitmiş yılın bütçesi değişmez.`);
    if (ay <= b.baslangicAyi) throw gecersiz('Başlangıç ayı geçmemiş; ilerletilecek ay yok.');
    await sorgular.baslangicYaz(db, id, ay);
    await sorgular.hucreleriKopyala(db, b.oncekiId, id, b.baslangicAyi, ay - 1);
    await sorgular.fazlaHucreleriSil(db, id, b.oncekiId, b.baslangicAyi, ay - 1);
    return surumArtir(db, id, surum);
  });
}

const hucreMetni = (h: readonly sorgular.HucreSatiri[]): string => h.map((x) => `${x.birimNo ?? ''}:${x.kalem}:${x.ay}:${x.tutar}`).join('|');
export function durumDegistir(db: Db, k: Kullanici, id: number, surum: number, islem: YilButcesiOlayi, neden: string | null, bugun: string): Promise<YazmaSonucu> {
  return korumali(async () => {
    // Geçerli bütçeyi değiştiren iki komut, eski tutar yazımlarını ve sürüm açan, gönderen komutları bekletir. Kilit satırdan önce alınır;
    // tersi iki işlemi kilitlerdi.
    await (islem === 'onayla' || islem === 'onay_geri_al' ? islemKilidiAl : ortakIslemKilidiAl)(db, BUTCE_KILIDI);
    const b = await kilitliButce(db, id, surum);
    const z = zincir(await yilinSurumleri(db, b.yil));
    // Geri almada kıyaslanan, yeniden geçerli olacak sürümdür; o yoksa yıl bütçesiz kalır, bitmiş her ay değişmiş olur.
    const kiyasId = islem === 'onay_geri_al' ? z.donulecek?.id ?? null : islem === 'gonder' || islem === 'onayla' ? b.oncekiId : null;
    const h = islem === 'gonder' || kiyasId !== null ? await sorgular.hucreler(db, id) : [], eski = kiyasId === null ? [] : await sorgular.hucreler(db, kiyasId);
    const hata = gecisHatasi({
      id, durum: b.durum, tur: b.tur, yil: b.yil, baslangicAyi: b.baslangicAyi, oncekiId: b.oncekiId, bugun, zincir: z, bitmisAyDegisir: kiyasId !== null ? bitmisAyFarkiVar(eski, h, b.yil, bugun) : islem === 'onay_geri_al' && enErkenAy(b.yil, bugun) !== 1,
      hucreSayisi: h.length, degisen: hucreMetni(h) !== hucreMetni(eski), turHatasi: turHatasi(b.tur, eski, h), gerekce: neden,
    }, islem);
    if (hata !== null) throw gecersiz(hata);
    const s = await surumArtir(db, id, surum);
    await sorgular.olayYaz(db, id, islem, k.id, islem === 'gonder' && b.tur === 'ilk' ? null : neden);
    if (islem === 'onayla') await onayIsi?.(db, b.yil, bugun);
    return s;
  });
}
