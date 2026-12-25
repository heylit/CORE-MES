import { kisitIhlali } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type {
  DurusNedeni, DurusNedeniGuncelleGovdesi, DurusNedeniOlusturGovdesi, DurusNedenleriCevabi,
  HurdaNedeni, HurdaNedeniGuncelleGovdesi, HurdaNedeniOlusturGovdesi, HurdaNedenleriCevabi,
} from '#paylasilan/sozlesme/durus-nedenleri.ts';
import {
  DURUS_ONEKI, HURDA_ONEKI, adDenetlenirMi, ayniAdEngeli, cagriyiDuzenle, kodOner, sabitKodEngeli, topluDurusuDuzenle, topluHatayiDuzenle, yeniSira,
} from './kurallar.ts';
import type { AdliNeden, TasimaYonu, TopluDurusGirdisi, TopluHataGirdisi } from './kurallar.ts';
import {
  durusKodlariniOku, durusKoduylaKimlikOku, durusNedeniEkle, durusNedeniTopluEkle, durusTablosunuKilitle, durusNedeniVarMi, durusNedeniniGuncelle, durusNedeniniOku, durusNedenleriniOku, durusSirasiniYaz,
  hurdaKodlariniOku, hurdaKoduylaKimlikOku, hurdaNedeniEkle, hurdaNedeniTopluEkle, hurdaTablosunuKilitle, hurdaNedeniVarMi, hurdaNedeniniGuncelle, hurdaNedeniniOku, hurdaNedenleriniOku, hurdaSirasiniYaz,
} from './sorgular.ts';

const KOD_CAKISMASI = 'Bu kod başka bir nedende kullanılıyor.';
const NEDEN_YOK = 'Neden bulunamadı.';
const KODLAR = ['durus_nedeni_kod_benzersiz', 'hurda_nedeni_kod_benzersiz'];

// Benzersiz kod çakışması kullanıcının düzeltebileceği durumdur; iletiyi kısıt adından seçeriz.
async function kodCakismasiniCevir<T>(is: () => Promise<T>): Promise<T> {
  try {
    return await is();
  } catch (hata) {
    const ihlal = kisitIhlali(hata);
    if (ihlal !== null && ihlal.iz.pgKodu === '23505' && ihlal.iz.kisit !== null && KODLAR.includes(ihlal.iz.kisit)) {
      throw cakisma(KOD_CAKISMASI);
    }
    throw hata;
  }
}

function varOlan<T>(kayit: T | null): T {
  if (kayit === null) throw bulunamadi(NEDEN_YOK);
  return kayit;
}

// Tablo kilidi altında çağrılır: iki kişi aynı anda aynı adı açarsa ikincisi birincinin kaydını görür.
function adiDenetle(yeni: { id: number | null; ad: string; aktif: boolean }, nedenler: readonly AdliNeden[]): void {
  const eski = nedenler.find((n) => n.id === yeni.id);
  if (eski !== undefined && !adDenetlenirMi(eski, yeni)) return;
  const engel = ayniAdEngeli(yeni, nedenler);
  if (engel !== null) throw cakisma(engel);
}

export function durusNedenleriniListele(db: Db, { yalnizAktif }: { yalnizAktif: boolean }): Promise<DurusNedeni[]> {
  return durusNedenleriniOku(db, yalnizAktif);
}

export function durusNedeniGetir(db: Db, id: number): Promise<DurusNedeni | null> {
  return durusNedeniniOku(db, id);
}

// Açan da düzenleyen de değişiklik defterindendir; defter üst kattadır, okuyucuyu kablolama bağlar. Deftere bağlanmadan önce açılan
// nedende açan bilinmez.
export type NedenIziOkuyucusu = (db: Db, idler: readonly number[]) => Promise<KayitIzi[]>;
let nedenIziOkuyucusu: NedenIziOkuyucusu | undefined;
export function nedenIziOkuyucusuKaydet(oku: NedenIziOkuyucusu): void { nedenIziOkuyucusu = oku; }

// Kişi adı yalnız neden yönetim ekranına gider; terminal ve vardiya nedeni seçerken görmez.
export async function durusNedenleriCevabi(db: Db, yalnizAktif: boolean, izli: boolean): Promise<DurusNedenleriCevabi> {
  const nedenler = await durusNedenleriniOku(db, yalnizAktif);
  const izler = izli && nedenIziOkuyucusu !== undefined ? await nedenIziOkuyucusu(db, nedenler.map((n) => n.id)) : [];
  return {
    nedenler: nedenler.map((n, i) => ({ ...n, iz: izler[i] })),
    onerilenKod: kodOner(DURUS_ONEKI, await durusKodlariniOku(db)),
  };
}

function cagriyiCoz(govde: DurusNedeniOlusturGovdesi) {
  const sonuc = cagriyiDuzenle({
    kategori: govde.kategori, cagriEkibi: govde.cagriEkibi ?? null, cagriGecikmeDk: govde.cagriGecikmeDk ?? null,
  });
  if ('hata' in sonuc) throw dogrulama(sonuc.hata, 'cagriEkibi');
  return sonuc;
}

function durusYazimi(govde: DurusNedeniOlusturGovdesi) {
  return {
    kod: govde.kod, ad: govde.ad, simge: govde.simge ?? null, kategori: govde.kategori, ...cagriyiCoz(govde),
  };
}

export async function durusNedeniOlustur(db: Db, govde: DurusNedeniOlusturGovdesi): Promise<DurusNedeni> {
  const yazim = durusYazimi(govde);
  await durusTablosunuKilitle(db);
  adiDenetle({ id: null, ad: yazim.ad, aktif: true }, await durusNedenleriniOku(db, true));
  return varOlan(await kodCakismasiniCevir(() => durusNedeniEkle(db, yazim)));
}

export async function durusNedeniTasi(db: Db, id: number, yon: TasimaYonu): Promise<DurusNedenleriCevabi> {
  await durusTablosunuKilitle(db);
  varOlan(await durusNedeniniOku(db, id));
  const sira = yeniSira(await durusNedenleriniOku(db, false), id, yon);
  if (sira !== null) await durusSirasiniYaz(db, sira);
  return durusNedenleriCevabi(db, false, true);
}

export async function durusNedeniGuncelle(db: Db, id: number, govde: DurusNedeniGuncelleGovdesi): Promise<DurusNedeni> {
  await durusTablosunuKilitle(db);
  adiDenetle({ id, ad: govde.ad, aktif: govde.aktif }, await durusNedenleriniOku(db, false));
  return kodCakismasiniCevir(() => surumluGuncelle({
    guncelle: () => durusNedeniniGuncelle(db, id, { ...durusYazimi(govde), aktif: govde.aktif, surum: govde.surum }),
    varMi: () => durusNedeniVarMi(db, id),
    bulunamadiIletisi: NEDEN_YOK,
  }));
}

export function hurdaNedenleriniListele(db: Db, { yalnizAktif }: { yalnizAktif: boolean }): Promise<HurdaNedeni[]> {
  return hurdaNedenleriniOku(db, yalnizAktif);
}

export function hurdaNedeniGetir(db: Db, id: number): Promise<HurdaNedeni | null> {
  return hurdaNedeniniOku(db, id);
}

export async function hurdaNedenleriCevabi(db: Db, yalnizAktif: boolean): Promise<HurdaNedenleriCevabi> {
  return {
    nedenler: await hurdaNedenleriniOku(db, yalnizAktif),
    onerilenKod: kodOner(HURDA_ONEKI, await hurdaKodlariniOku(db)),
  };
}

export async function hurdaNedeniOlustur(db: Db, govde: HurdaNedeniOlusturGovdesi): Promise<HurdaNedeni> {
  await hurdaTablosunuKilitle(db);
  adiDenetle({ id: null, ad: govde.ad, aktif: true }, await hurdaNedenleriniOku(db, true));
  return varOlan(await kodCakismasiniCevir(() => hurdaNedeniEkle(db, govde.kod, govde.ad)));
}

export async function hurdaNedeniTasi(db: Db, id: number, yon: TasimaYonu): Promise<HurdaNedenleriCevabi> {
  await hurdaTablosunuKilitle(db);
  varOlan(await hurdaNedeniniOku(db, id));
  const sira = yeniSira(await hurdaNedenleriniOku(db, false), id, yon);
  if (sira !== null) await hurdaSirasiniYaz(db, sira);
  return hurdaNedenleriCevabi(db, false);
}

export async function hurdaNedeniGuncelle(db: Db, id: number, govde: HurdaNedeniGuncelleGovdesi): Promise<HurdaNedeni> {
  const eski = await hurdaNedeniniOku(db, id);
  const engel = eski === null ? null : sabitKodEngeli(eski.kod, govde.kod);
  if (engel !== null) throw cakisma(engel);
  await hurdaTablosunuKilitle(db);
  adiDenetle({ id, ad: govde.ad, aktif: govde.aktif }, await hurdaNedenleriniOku(db, false));
  return kodCakismasiniCevir(() => surumluGuncelle({
    guncelle: () => hurdaNedeniniGuncelle(db, id, govde),
    varMi: () => hurdaNedeniVarMi(db, id),
    bulunamadiIletisi: NEDEN_YOK,
  }));
}

// Çağıranın transaction'ında çalışır. Denetim kaydını çağıranın ucu yazar (denetim üst katmandır, buradan ithal edilmez; sinir g);
// `kisiId` imzada çağıranla uyum için durur ve tabloya yazılmaz (tabloda ekleyen sütunu yok).
// Aynı kod varsa satıra dokunmadan var olanın id'sini verir. Dönüş girdi sırasındadır.
export async function durusNedenleriEkle(db: Db, _kisiId: number, girdiler: readonly TopluDurusGirdisi[]): Promise<number[]> {
  const duzen = topluDurusuDuzenle(girdiler);
  if ('hata' in duzen) throw gecersiz(duzen.hata);
  if (duzen.satirlar.length === 0) return [];
  await durusTablosunuKilitle(db);
  const idler: number[] = [];
  for (const s of duzen.satirlar) {
    const mevcut = await durusKoduylaKimlikOku(db, s.kod);
    if (mevcut !== null) { idler.push(mevcut); continue; }
    idler.push(await durusNedeniTopluEkle(db, s.kod, s.ad, s.kategori, s.aktif));
  }
  return idler;
}

export async function hataNedenleriEkle(db: Db, _kisiId: number, girdiler: readonly TopluHataGirdisi[]): Promise<number[]> {
  const duzen = topluHatayiDuzenle(girdiler);
  if ('hata' in duzen) throw gecersiz(duzen.hata);
  if (duzen.satirlar.length === 0) return [];
  await hurdaTablosunuKilitle(db);
  const idler: number[] = [];
  for (const s of duzen.satirlar) {
    const mevcut = await hurdaKoduylaKimlikOku(db, s.kod);
    if (mevcut !== null) { idler.push(mevcut); continue; }
    idler.push(await hurdaNedeniTopluEkle(db, s.kod, s.ad, s.aktif));
  }
  return idler;
}
