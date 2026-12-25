import { kisitIhlali } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import { bagimliKayit, bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type {
  Alet, AletAyrintiCevabi, AletGuncelleGovdesi, AletOlusturGovdesi, KalibrasyonGovdesi, ListeCevabi, OzetCevabi, Sonuc, Tur,
} from '#paylasilan/sozlesme/kalibrasyon.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import { kisiAdlari, kisileriListele } from '../kisiler/disari.ts';
import {
  SON_KAYIT_SAYISI, TAKVIM_ALET_DURUMU, VARSAYILAN_PERIYOT_GUN, aramayaUyar, belirleyenKayit, cokEskiTarihMi, gelecekTarihMi, kalibrasyonEtkisi, ozetSay,
  olcumdeKullanilabilirMi, takvimdeMi, turdeGecerliAletVarMi, turet, vadeyeGoreSirala, yenidenKullanilabilirMi,
} from './kurallar.ts';
import {
  aktifTurleriGetir, aletEkle, aletGuncelle, aletSil, aletSurumunuArtir, aletVarMi, aletiKilitle, aletinTuru, aletleriGetir, bugunuGetir,
  iptalEdilenUygunsuzVarMi, iptalEkle, kaydinAletiniKilitle, kayitBul, kayitEkle, kayitSayisi, kayitSiralari, kullanimDisiMi, kullanimDurumuYaz, sonKayitlarHepsi, sonKayitlariGetir, turBul, turEkle, turGuncelle, turleriGetir, uygunsuzKayitlariGetir,
} from './sorgular.ts';
import type { AletAlanlari, AletSatiri, UygunsuzKayit } from './sorgular.ts';

const ALET_YOK = 'Ölçü aleti bulunamadı.';
const GELECEK_TARIH = 'Kalibrasyon tarihi bugünden sonra olamaz.';
const ESKI_TARIH = 'Kalibrasyon tarihi 10 yıldan eski olamaz.';
const NO_KULLANILIYOR = 'Bu alet numarası kullanılıyor.';
const TUR_ADI_KULLANILIYOR = 'Bu tür adı kullanılıyor.';

export function aleteCevir(s: AletSatiri): Alet {
  const t = turet({
    kullanimDisi: s.kullanim_disi, sonUygunTarih: s.son_uygun, periyotGun: s.periyot_gun, bugun: s.bugun,
  });
  return {
    id: s.id,
    no: s.no,
    turId: s.tur_id,
    tur: s.tur,
    ad: s.ad,
    olcmeAraligi: s.olcme_araligi,
    yer: s.yer,
    periyotGun: s.periyot_gun,
    kullanimDisi: s.kullanim_disi,
    kullanimDisiNedeni: s.kullanim_disi_nedeni,
    sonKalibrasyon: s.son_uygun,
    ...t,
    surum: s.surum,
  };
}

// Açan da düzenleyen de değişiklik defterindendir; defter aynı kattadır, okuyucuyu kablolama bağlar. Deftere bağlanmadan önce açılan
// kayıtta açan bilinmez.
export type AletIziOkuyucusu = (db: Db, tablo: 'olcu_aleti' | 'olcu_aleti_turu', idler: readonly number[]) => Promise<KayitIzi[]>;
let aletIziOkuyucusu: AletIziOkuyucusu | undefined;
export function aletIziOkuyucusuKaydet(oku: AletIziOkuyucusu): void { aletIziOkuyucusu = oku; }
async function izliListe<T extends { id: number }>(
  db: Db, tablo: 'olcu_aleti' | 'olcu_aleti_turu', liste: readonly T[],
): Promise<(T & { iz: KayitIzi | undefined })[]> {
  const izler = aletIziOkuyucusu === undefined ? [] : await aletIziOkuyucusu(db, tablo, liste.map((s) => s.id));
  return liste.map((s, i) => ({ ...s, iz: izler[i] }));
}

export async function aletleriListele(db: Db, ara: string | undefined): Promise<ListeCevabi> {
  const hepsi = (await aletleriGetir(db)).map(aleteCevir);
  // Sayılar süzgeçten bağımsızdır: arama listeyi daraltır, atölyenin durumunu değiştirmez.
  return { aletler: await izliListe(db, 'olcu_aleti', vadeyeGoreSirala(hepsi.filter((a) => aramayaUyar(a, ara)))), ozet: ozetSay(hepsi) };
}

// Liste ucunun özetiyle aynı hesap; ana sayfa kartı listeyi taşımaz.
export async function aletOzeti(db: Db): Promise<OzetCevabi> {
  return ozetSay((await aletleriGetir(db)).map(aleteCevir));
}

async function yenidenKullanilabilir(db: Db, s: AletSatiri): Promise<boolean> {
  if (!s.kullanim_disi) return false;
  return yenidenKullanilabilirMi({
    kullanimDisi: s.kullanim_disi, neden: s.kullanim_disi_nedeni, iptalEdilenUygunsuzVar: await iptalEdilenUygunsuzVarMi(db, s.id),
    belirleyenSonuc: belirleyenKayit(await kayitSiralari(db, s.id))?.sonuc ?? null,
    sonUygunTarih: s.son_uygun, periyotGun: s.periyot_gun, bugun: s.bugun,
  });
}

export async function aletAyrintisi(db: Db, id: number): Promise<AletAyrintiCevabi> {
  const [satir] = await aletleriGetir(db, { id });
  if (satir === undefined) throw bulunamadi(ALET_YOK);
  const kayitlar = await sonKayitlariGetir(db, id, SON_KAYIT_SAYISI);
  const adlar = kayitlar.length === 0 ? new Map<number, string>() : new Map((await kisileriListele(db)).map((k) => [k.id, k.ad]));
  // Yabancı anahtar kişiyi tutar; ad bulunamıyorsa uydurulmaz.
  const ad = (kisiId: number, kayitId: number): string => {
    const bulunan = adlar.get(kisiId);
    if (bulunan === undefined) throw new Error(`Kalibrasyon kaydının kişisi bulunamadı: ${kayitId}`);
    return bulunan;
  };
  return {
    ...aleteCevir(satir),
    yenidenKullanilabilir: await yenidenKullanilabilir(db, satir),
    sonKayitlar: kayitlar.map((k) => ({
      id: k.id, tarih: k.tarih, sonuc: k.sonuc, sertifikaNo: k.sertifika_no, aciklama: k.aciklama, kisiAd: ad(k.kisi_id, k.id),
      iptal: k.iptal_nedeni === null || k.iptal_kisi_id === null ? null : { neden: k.iptal_nedeni, kisiAd: ad(k.iptal_kisi_id, k.id) },
    })),
    kayitSayisi: await kayitSayisi(db, id),
  };
}

// Pasif tür yeni alete seçilemez; aletin var olan türü pasifleşse de alet o türde kalabilir.
async function turuDenetle(db: Db, turId: number, mevcutTur: number | null): Promise<void> {
  const tur = await turBul(db, turId);
  if (tur === null) throw dogrulama('Alet türü bulunamadı.', 'turId');
  if (!tur.aktif && turId !== mevcutTur) throw dogrulama('Bu tür kullanımdan kaldırıldı; başka bir tür seçin.', 'turId');
}

async function cakismayiCevir<T>(is: () => Promise<T>, ileti: string): Promise<T> {
  try {
    return await is();
  } catch (hata) {
    if (kisitIhlali(hata)?.hata.kod === 'CAKISMA') throw cakisma(ileti);
    throw hata;
  }
}

function alanlar(g: Omit<AletGuncelleGovdesi, 'surum'>): AletAlanlari {
  return {
    no: g.no, turId: g.turId, ad: g.ad ?? null, olcmeAraligi: g.olcmeAraligi ?? null, yer: g.yer ?? null,
    periyotGun: g.periyotGun,
  };
}

// `bugun` verilmezse veritabanının bugünüdür; testler saati buradan verir.
async function kayitYaz(db: Db, kisiId: number, aletId: number, govde: KalibrasyonGovdesi, bugun?: string): Promise<void> {
  if (govde.tarih !== undefined) {
    const gun = bugun ?? await bugunuGetir(db);
    if (gelecekTarihMi(govde.tarih, gun)) throw dogrulama(GELECEK_TARIH, 'tarih');
    if (cokEskiTarihMi(govde.tarih, gun)) throw dogrulama(ESKI_TARIH, 'tarih');
  }
  const id = await kayitEkle(db, {
    aletId, tarih: govde.tarih ?? null, kisiId, sonuc: govde.sonuc, sertifikaNo: govde.sertifikaNo ?? null, aciklama: govde.aciklama ?? null,
  });
  // Geriye dönük kayıt deftere girer ama daha yeni tarihli kaydın belirlediği kullanım durumunu değiştirmez.
  if (belirleyenKayit(await kayitSiralari(db, aletId))?.id !== id) return;
  const etki = kalibrasyonEtkisi(govde.sonuc);
  await kullanimDurumuYaz(db, aletId, etki.kullanimDisi, etki.neden);
}

export async function aletOlustur(db: Db, kisiId: number, govde: AletOlusturGovdesi, bugun?: string): Promise<AletAyrintiCevabi> {
  const alan = alanlar({ ...govde, periyotGun: govde.periyotGun ?? VARSAYILAN_PERIYOT_GUN });
  await turuDenetle(db, alan.turId, null);
  const id = await cakismayiCevir(() => aletEkle(db, alan), NO_KULLANILIYOR);
  if (govde.ilkKalibrasyon !== undefined) await kayitYaz(db, kisiId, id, govde.ilkKalibrasyon, bugun);
  return aletAyrintisi(db, id);
}

export async function aletDuzenle(db: Db, id: number, govde: AletGuncelleGovdesi): Promise<AletAyrintiCevabi> {
  const alan = alanlar(govde);
  const mevcut = await aletinTuru(db, id);
  if (mevcut === null) throw bulunamadi(ALET_YOK);
  await turuDenetle(db, alan.turId, mevcut);
  await cakismayiCevir(() => surumluGuncelle({
    guncelle: () => aletGuncelle(db, id, alan, govde.surum),
    varMi: () => aletVarMi(db, id),
    bulunamadiIletisi: ALET_YOK,
  }), NO_KULLANILIYOR);
  return aletAyrintisi(db, id);
}

export async function kalibrasyonKaydet(
  db: Db, kisiId: number, aletId: number, govde: KalibrasyonGovdesi, bugun?: string,
): Promise<AletAyrintiCevabi> {
  // Eşzamanlı iki kayıt sırayla işlenir: ikincisi birincinin kaydını görerek belirleyen kaydı seçer.
  if (!(await aletiKilitle(db, aletId))) throw bulunamadi(ALET_YOK);
  await kayitYaz(db, kisiId, aletId, govde, bugun);
  return aletAyrintisi(db, aletId);
}

// Yanlış kayıt silinmez, iptal kaydıyla geçersiz sayılır (KAL-1). İptal kullanım durumunu değiştirmez: uygunsuz kaydın
// iptali aleti kendiliğinden kullanıma döndürmez, doğru kayıt ayrıca girilir. Vade ve durum iptal edilmemiş kayıtlardan türer.
export async function kayitIptalEt(db: Db, kisiId: number, aletId: number, kayitId: number, neden: string): Promise<AletAyrintiCevabi> {
  if (!(await aletiKilitle(db, aletId))) throw bulunamadi(ALET_YOK);
  const kayit = await kayitBul(db, aletId, kayitId);
  if (kayit === null) throw bulunamadi('Kalibrasyon kaydı bulunamadı.');
  if (kayit.iptal) throw cakisma('Bu kayıt zaten iptal edilmiş.');
  await iptalEkle(db, kayitId, kisiId, neden);
  await aletSurumunuArtir(db, aletId);
  return aletAyrintisi(db, aletId);
}

// 4977: koşul kilit altında yeniden okunur; o arada girilen uygunsuz kayıt ya da elle kapatma varken alet açılmaz.
export async function yenidenKullanimaAl(db: Db, id: number): Promise<AletAyrintiCevabi> {
  if (!(await aletiKilitle(db, id))) throw bulunamadi(ALET_YOK);
  const [satir] = await aletleriGetir(db, { id });
  if (satir === undefined) throw bulunamadi(ALET_YOK);
  if (!satir.kullanim_disi) throw cakisma('Alet zaten kullanımda.');
  if (!(await yenidenKullanilabilir(db, satir))) throw cakisma('Alet bu yoldan açılamaz: geçerli uygun kaydı yok ya da başka nedenle kapatılmış. Yeni bir uygun kalibrasyon kaydı girin.');
  await kullanimDurumuYaz(db, id, false, null);
  return aletAyrintisi(db, id);
}

export async function kullanimDisiBirak(db: Db, id: number, neden: string): Promise<AletAyrintiCevabi> {
  if (!(await aletiKilitle(db, id))) throw bulunamadi(ALET_YOK);
  if ((await kullanimDisiMi(db, id)) === true) throw cakisma('Alet zaten kullanım dışı.');
  await kullanimDurumuYaz(db, id, true, neden);
  return aletAyrintisi(db, id);
}

export async function aletiSil(db: Db, id: number): Promise<void> {
  if (!(await aletiKilitle(db, id))) throw bulunamadi(ALET_YOK);
  if ((await kayitSayisi(db, id)) > 0) {
    throw bagimliKayit('Kalibrasyon kaydı olan alet silinemez; kullanım dışı bırakın.');
  }
  await aletSil(db, id);
}

export async function turleriListele(db: Db): Promise<Tur[]> {
  return izliListe(db, 'olcu_aleti_turu', (await turleriGetir(db)).map((t) => ({ id: t.id, ad: t.ad, aktif: t.aktif, aletSayisi: t.alet_sayisi, surum: t.surum })));
}

export async function turOlustur(db: Db, ad: string): Promise<Tur[]> {
  await cakismayiCevir(() => turEkle(db, ad), TUR_ADI_KULLANILIYOR);
  return turleriListele(db);
}

export async function turDuzenle(db: Db, id: number, ad: string, aktif: boolean, surum: number): Promise<Tur[]> {
  await cakismayiCevir(() => surumluGuncelle({
    guncelle: () => turGuncelle(db, id, ad, aktif, surum),
    varMi: async () => (await turBul(db, id)) !== null,
    bulunamadiIletisi: 'Alet türü bulunamadı.',
  }), TUR_ADI_KULLANILIYOR);
  return turleriListele(db);
}

export function aktifTurler(db: Db): Promise<{ id: number; ad: string }[]> {
  return aktifTurleriGetir(db);
}

export async function gecerliAletVarMi(db: Db, turId: number): Promise<boolean | null> {
  const durumlar = (await aletleriGetir(db, { turId })).map((s) => aleteCevir(s).durum);
  return turdeGecerliAletVarMi(durumlar);
}

// KLB-17: ölçüme bağlanacak alet (kimliğiyle) bugün kullanılabilir mi; olmayan alet kullanılamaz.
export async function olcumAletiGecerliMi(db: Db, id: number): Promise<boolean> {
  const [satir] = await aletleriGetir(db, { id });
  return satir !== undefined && olcumdeKullanilabilirMi(aleteCevir(satir).durum);
}

export const uygunsuzKayitlar = (db: Db, kayitId: number | null = null): Promise<UygunsuzKayit[]> => uygunsuzKayitlariGetir(db, kayitId);
export const uygunsuzKaydiKilitle = (db: Db, kayitId: number): Promise<void> => kaydinAletiniKilitle(db, kayitId);

export interface AletKimligi { id: number; no: string; turId: number; tur: string; vade: string | null; durum: Alet['durum'] }

function kimlik(s: AletSatiri): AletKimligi {
  const a = aleteCevir(s);
  return { id: a.id, no: a.no, turId: a.turId, tur: a.tur, vade: a.vade, durum: a.durum };
}

// Malzeme kartı aleti numarasıyla anar (885 a); numara tabloda büyük harf ve kırpılmış tutulur.
export async function aletNoIleGetir(db: Db, no: string): Promise<AletKimligi | null> {
  const n = no.trim().toUpperCase();
  if (n === '') return null;
  const [satir] = await aletleriGetir(db, { no: n });
  return satir === undefined ? null : kimlik(satir);
}

// Malzeme kartının alet seçicisi; kullanım dışı aletler de gelir ki kart bağlı aletin durumunu göstersin.
export async function aletKimlikleri(db: Db): Promise<AletKimligi[]> {
  return (await aletleriGetir(db)).map(kimlik).sort((a, b) => a.no.localeCompare(b.no));
}

// KAL-A7 (#518): ölçü aletlerinin tek kaynağı bu modüldür; Arkon alet listesini ve kalibrasyon geçmişini buradan okur.
// Kayıtlar eskiden yeniye, alet başına en çok `kayitAdedi`.
export interface AletKaydi { tarih: string; sonuc: Sonuc; sertifikaNo: string | null; aciklama: string | null; kisiAd: string | null }
export async function aletlerVeKayitlari(db: Db, kayitAdedi: number): Promise<(Alet & { kayitlar: AletKaydi[] })[]> {
  const aletler = (await aletleriGetir(db)).map(aleteCevir);
  const kayitlar = await sonKayitlarHepsi(db, kayitAdedi);
  const adlar = await kisiAdlari(db, [...new Set(kayitlar.map((k) => k.kisi_id))]);
  const aletBasina = new Map<number, typeof kayitlar>();
  for (const k of kayitlar) aletBasina.set(k.alet_id, [...(aletBasina.get(k.alet_id) ?? []), k]);
  return vadeyeGoreSirala(aletler).map((a) => ({
    ...a,
    kayitlar: (aletBasina.get(a.id) ?? []).map((k) => ({
      tarih: k.tarih, sonuc: k.sonuc, sertifikaNo: k.sertifika_no, aciklama: k.aciklama, kisiAd: adlar.get(k.kisi_id) ?? null,
    })),
  }));
}

// Takvim (891): vadesi [baslangic, bitis] içindeki kullanımdaki aletler. Yetki denetlemez; çağıran kalibrasyon.oku'yu denetler.
export async function takvimKayitlari(db: Db, baslangic: string, bitis: string): Promise<TakvimKaydi[]> {
  return vadeyeGoreSirala((await aletleriGetir(db)).map(aleteCevir).filter((a) => takvimdeMi(a, baslangic, bitis)))
    .flatMap((a): TakvimKaydi[] => {
      if (a.vade === null || a.durum === 'kullanim-disi' || a.durum === 'kayit-yok') return [];
      return [{
        kaynak: 'kalibrasyon', kimlik: String(a.id), tarih: a.vade, no: a.no, baslik: `Kalibrasyon ${a.no}`,
        ilgili: a.ad ?? a.tur, durum: TAKVIM_ALET_DURUMU[a.durum], bitti: false,
      }];
    });
}
