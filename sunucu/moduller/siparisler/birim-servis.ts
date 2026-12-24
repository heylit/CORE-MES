import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type {
  SiparisBirimi, SiparisBirimiEkleVerisi, SiparisBirimiGuncelleVerisi, SiparisBirimleriCevabi, SiparisSatiri,
} from '#paylasilan/sozlesme/siparisler.ts';
import { malzemeOzetleri, satisBirimleri } from '../malzemeler/disari.ts';
import {
  BIRIM_TUTARI_SAPAR, REVIZYONDA_BIRIM_DEGISMEZ, REVIZYONDA_YENI_KALEM_BIRIMSIZ, SIPARIS_BIRIMI_ADI_VAR, birimTutarSapmasi, TEMEL_BIRIM_YOK, siparisBirimiCevir, siparisBirimiDegisiklikReddi, siparisBirimiFiyati,
  siparisBirimiReddi, type SiparisBirimiTanimi,
} from './kurallar.ts';
import { izleriEkle } from '../kisiler/disari.ts';
import * as sorgular from './sorgular.ts';
import type { KalemAlanlari, KalemSatiri, SiparisBirimiSatiri, TalepSatiri } from './sorgular.ts';

// 3996 a: sipariş birimi tanımları (Sistem Ayarları > Siparişler) ve kalemin girilen birimden kartın birimine çevrilmesi.

const BIRIM_YOK = 'Sipariş birimi bulunamadı.';
const KISITLAR = {
  siparisler_siparis_birimi_ad_tek: { ileti: SIPARIS_BIRIMI_ADI_VAR, alan: 'ad' },
  siparisler_siparis_birimi_temel: { ileti: TEMEL_BIRIM_YOK, alan: 'temelBirim' },
} as const;

const birimCevir = (b: SiparisBirimiSatiri): SiparisBirimi => ({
  id: b.id, ad: b.ad, katsayi: b.katsayi, temelBirim: b.temel_birim, aktif: b.aktif, kalemSayisi: b.kalem_sayisi, surum: b.surum,
});
const tanim = (b: SiparisBirimiSatiri): SiparisBirimiTanimi => ({ id: b.id, ad: b.ad, katsayi: b.katsayi, temelBirim: b.temel_birim, aktif: b.aktif });

export async function siparisBirimleri(db: Db): Promise<SiparisBirimleriCevabi> {
  const birimler = await sorgular.siparisBirimleri(db);
  const temel = await satisBirimleri(db);
  return { birimler: await izleriEkle(db, birimler.map(birimCevir), await sorgular.siparisBirimiIzleri(db)), temelBirimler: temel.map((b) => b.kod) };
}

async function temelBirimiDenetle(db: Db, temelBirim: string, mevcut: string | null): Promise<void> {
  if (temelBirim === mevcut) return;
  if (!(await satisBirimleri(db)).some((b) => b.kod === temelBirim)) throw dogrulama(TEMEL_BIRIM_YOK, 'temelBirim');
}

export async function siparisBirimiEkle(db: Db, kullanici: Kullanici, g: SiparisBirimiEkleVerisi): Promise<SiparisBirimleriCevabi> {
  await temelBirimiDenetle(db, g.temelBirim, null);
  await kisitKorumali(KISITLAR, () => sorgular.siparisBirimiEkle(db, g, kullanici.id));
  return siparisBirimleri(db);
}

export async function siparisBirimiGuncelle(
  db: Db, kullanici: Kullanici, id: number, g: SiparisBirimiGuncelleVerisi,
): Promise<SiparisBirimleriCevabi> {
  const mevcut = await sorgular.siparisBirimiGetir(db, id);
  if (mevcut === null) throw bulunamadi(BIRIM_YOK);
  const ret = siparisBirimiDegisiklikReddi({ katsayi: mevcut.katsayi, temelBirim: mevcut.temel_birim }, g, mevcut.kalem_sayisi);
  if (ret !== null) throw dogrulama(ret, 'katsayi');
  await temelBirimiDenetle(db, g.temelBirim, mevcut.temel_birim);
  await kisitKorumali(KISITLAR, () => surumluGuncelle({
    guncelle: () => sorgular.siparisBirimiGuncelle(db, id, g, g.surum, kullanici.id),
    varMi: () => sorgular.siparisBirimiVarMi(db, id),
    bulunamadiIletisi: BIRIM_YOK,
  }));
  return siparisBirimleri(db);
}

// 4341 D5: tekliften gelen kalemin satış birimi. Miktar ve fiyat kalemin birimindedir (teklifte çevrildi); katsayı teklif satırındaki
// kopyadır (tanım sonradan pasife alınmış ya da yeni katsayılı olsa da). birimFiyat: satış birimindeki fiyat, bilinmiyorsa null.
export type TeklifBirimi = { id: number; katsayi: string; miktar: string; birimFiyat: string | null };
type GirilenSatir = {
  malzemeNo: number; miktar: string; birimFiyat: string | null; siparisBirimiId?: number | null | undefined; teklifBirimi?: TeklifBirimi | null | undefined;
};

// Taslak kayıt (ekle, güncelle): sipariş birimi seçilen kalemin miktarı ve fiyatı kartın birimine çevrilir, girilen hal birimGirdisi'nde
// kalır. `kayitliBirimler`: siparişte zaten kullanılan birimler; pasife alınmış olsalar da o siparişte kalabilir.
export async function kalemBirimleriniUygula<T extends GirilenSatir>(
  db: Db, satirlar: readonly T[], kayitliBirimler: ReadonlySet<number> = new Set(),
): Promise<(T & Pick<KalemAlanlari, 'birimGirdisi'>)[]> {
  const idler = [...new Set(satirlar.flatMap((s) => {
    const id = s.teklifBirimi?.id ?? s.siparisBirimiId;
    return id == null ? [] : [id];
  }))];
  if (idler.length === 0) return satirlar.map((s) => ({ ...s, birimGirdisi: null }));
  const birimler = new Map((await sorgular.siparisBirimleriGetir(db, idler)).map((b) => [b.id, tanim(b)]));
  const kartlar = await malzemeOzetleri(db, satirlar.map((s) => s.malzemeNo));
  return satirlar.map((s, i) => {
    const tb = s.teklifBirimi;
    if (tb != null) {
      // Kart teklifte sonradan bağlandıysa birimi satış biriminin temel birimine uymayabilir: sipariş kalemin biriminde açılır (uyarıyla geç).
      const uymaz = siparisBirimiReddi(birimler.get(tb.id), kartlar.get(s.malzemeNo)?.birim ?? null, true) !== null;
      return { ...s, birimGirdisi: uymaz ? null : { siparisBirimiId: tb.id, miktar: tb.miktar, katsayi: tb.katsayi, birimFiyat: tb.birimFiyat } };
    }
    if (s.siparisBirimiId == null) return { ...s, birimGirdisi: null };
    const birim = birimler.get(s.siparisBirimiId);
    const ret = siparisBirimiReddi(birim, kartlar.get(s.malzemeNo)?.birim ?? null, kayitliBirimler.has(s.siparisBirimiId));
    if (ret !== null || birim === undefined) throw dogrulama(ret ?? BIRIM_YOK, `satirlar.${i}.siparisBirimiId`);
    const c = siparisBirimiCevir(s.miktar, s.birimFiyat, birim.katsayi);
    if ('ret' in c) throw dogrulama(c.ret, `satirlar.${i}.${c.alan}`);
    return {
      ...s, miktar: c.miktar, birimFiyat: c.birimFiyat,
      birimGirdisi: { siparisBirimiId: birim.id, miktar: s.miktar, katsayi: birim.katsayi, birimFiyat: s.birimFiyat },
    };
  });
}

// Fiyatı görmeyen düzenlediğinde kayıtlı fiyat kartın biriminde korunur (fiyatlariKoru); girilen fiyat aynı kalemden (aynı kart, birim
// ve kayıtlı fiyat) alınır, bulunamazsa geri hesaplanır.
export function korunanBirimFiyatlari<T extends { malzemeNo: number; miktar: string; birimFiyat: string | null } & Pick<KalemAlanlari, 'birimGirdisi'>>(
  kayitlilar: readonly KalemSatiri[], satirlar: readonly T[],
): T[] {
  return satirlar.map((s, i) => {
    const g = s.birimGirdisi;
    if (g == null) return s;
    if (s.birimFiyat === null) return { ...s, birimGirdisi: { ...g, birimFiyat: null } };
    const ayni = kayitlilar.find((k) => k.malzeme_no === s.malzemeNo && k.siparis_birimi_id === g.siparisBirimiId
      && k.birim_fiyat !== null && Number(k.birim_fiyat) === Number(s.birimFiyat) && k.birim_fiyati !== null);
    const girilen = ayni?.birim_fiyati ?? siparisBirimiFiyati(s.birimFiyat, g.katsayi);
    if (birimTutarSapmasi(s.miktar, s.birimFiyat, g.miktar, girilen) !== null) throw dogrulama(BIRIM_TUTARI_SAPAR, `satirlar.${i}.miktar`);
    return { ...s, birimGirdisi: { ...g, birimFiyat: girilen } };
  });
}

// Onaylı siparişin yeni sürümü (SIP-40): kalem yerinde kalır, birimi değişmez. Gövdedeki miktar ve fiyat kalemin kayıtlı birimindedir;
// kayıtlı katsayıyla kartın birimine çevrilir. birimFiyati: yazılacak girilen fiyat (birimsiz kalemde null).
export function revizyonBirimleriniUygula<T extends GirilenSatir & { id?: number | undefined }>(
  kayitlilar: readonly KalemSatiri[], satirlar: readonly T[], fiyatYazar: boolean,
): (T & { birimFiyati: string | null })[] {
  const kayitli = new Map(kayitlilar.map((k) => [k.id, k]));
  return satirlar.map((s, i) => {
    const k = s.id === undefined ? undefined : kayitli.get(s.id);
    const kayitliBirim = k?.siparis_birimi_id ?? null;
    if ((s.siparisBirimiId ?? null) !== kayitliBirim) {
      throw dogrulama(k === undefined ? REVIZYONDA_YENI_KALEM_BIRIMSIZ : REVIZYONDA_BIRIM_DEGISMEZ, `satirlar.${i}.siparisBirimiId`);
    }
    if (k === undefined || kayitliBirim === null || k.birim_katsayisi === null) return { ...s, birimFiyati: null };
    const c = siparisBirimiCevir(s.miktar, fiyatYazar ? s.birimFiyat : null, k.birim_katsayisi);
    if ('ret' in c) throw dogrulama(c.ret, `satirlar.${i}.${c.alan}`);
    if (!fiyatYazar && k.birim_fiyat !== null && k.birim_fiyati !== null
      && birimTutarSapmasi(c.miktar, k.birim_fiyat, s.miktar, k.birim_fiyati) !== null) throw dogrulama(BIRIM_TUTARI_SAPAR, `satirlar.${i}.miktar`);
    return fiyatYazar
      ? { ...s, miktar: c.miktar, birimFiyat: c.birimFiyat, birimFiyati: s.birimFiyat }
      : { ...s, miktar: c.miktar, birimFiyati: k.birim_fiyati };
  });
}

export const kalemSiparisBirimi = (k: KalemSatiri): SiparisSatiri['siparisBirimi'] =>
  k.siparis_birimi_id === null || k.birim_miktari === null || k.birim_katsayisi === null ? null : {
    id: k.siparis_birimi_id, ad: k.siparis_birimi_adi ?? '', katsayi: k.birim_katsayisi, miktar: k.birim_miktari, birimFiyat: k.birim_fiyati,
  };

// 4341: teklif kaleminde satış birimi. Miktar satış biriminde gelir, kalemin birimine (kartlıda kartın, kartsızda seçilen birimin)
// çevrilir; girilen miktar ve katsayının kopyası kalemde kalır. Pasif birim yalnız bu teklifte zaten kullanılıyorsa kalır.
type TeklifGirilenSatir = { malzemeNo: number | null; birim: string | null; miktar: string; siparisBirimiId: number | null };
export type TeklifBirimGirdisi = { siparisBirimiId: number; miktar: string; katsayi: string };

export async function teklifBirimleriniUygula<T extends TeklifGirilenSatir>(
  db: Db, satirlar: readonly T[], kayitliBirimler: ReadonlySet<number> = new Set(),
): Promise<(T & { birimGirdisi: TeklifBirimGirdisi | null })[]> {
  const idler = [...new Set(satirlar.flatMap((s) => (s.siparisBirimiId === null ? [] : [s.siparisBirimiId])))];
  if (idler.length === 0) return satirlar.map((s) => ({ ...s, birimGirdisi: null }));
  const birimler = new Map((await sorgular.siparisBirimleriGetir(db, idler)).map((b) => [b.id, tanim(b)]));
  const kartlar = await malzemeOzetleri(db, satirlar.flatMap((s) => (s.malzemeNo === null ? [] : [s.malzemeNo])));
  return satirlar.map((s, i) => {
    if (s.siparisBirimiId === null) return { ...s, birimGirdisi: null };
    const birim = birimler.get(s.siparisBirimiId);
    const kalemBirimi = s.malzemeNo === null ? s.birim : (kartlar.get(s.malzemeNo)?.birim ?? null);
    const ret = siparisBirimiReddi(birim, kalemBirimi, kayitliBirimler.has(s.siparisBirimiId));
    if (ret !== null || birim === undefined) throw dogrulama(ret ?? BIRIM_YOK, `satirlar.${i}.siparisBirimiId`);
    const c = siparisBirimiCevir(s.miktar, null, birim.katsayi);
    if ('ret' in c) throw dogrulama(c.ret, `satirlar.${i}.miktar`);
    return { ...s, miktar: c.miktar, birimGirdisi: { siparisBirimiId: birim.id, miktar: s.miktar, katsayi: birim.katsayi } };
  });
}

// Sürüm fiyatı: satış birimli satırda gelen fiyat satış birimindedir; kayıtlı katsayı kopyasıyla kalemin birimine çevrilir. Tam bölünmeyen
// fiyat kalem tutarını saptıracağı için reddedilir (3996-2 a). birimFiyati: girilen hal (birimsiz satırda null).
export function teklifFiyatBirimleri(
  talep: readonly Pick<TalepSatiri, 'id' | 'birim_miktari' | 'birim_katsayisi'>[], fiyatlar: readonly { satirId: number; birimFiyat: string }[],
  alan: (i: number) => string = (i) => `fiyatlar.${i}.birimFiyat`,
): { satirId: number; birimFiyat: string; birimFiyati: string | null }[] {
  const satirlar = new Map(talep.map((t) => [t.id, t]));
  return fiyatlar.map((f, i) => {
    const t = satirlar.get(f.satirId);
    if (t === undefined || t.birim_miktari === null || t.birim_katsayisi === null) return { ...f, birimFiyati: null };
    const c = siparisBirimiCevir(t.birim_miktari, f.birimFiyat, t.birim_katsayisi);
    if ('ret' in c) throw dogrulama(c.ret, alan(i));
    return { satirId: f.satirId, birimFiyat: c.birimFiyat ?? f.birimFiyat, birimFiyati: f.birimFiyat };
  });
}

export const talepSatisBirimi = (t: TalepSatiri): { id: number; ad: string; katsayi: string; miktar: string } | null =>
  t.siparis_birimi_id === null || t.birim_miktari === null || t.birim_katsayisi === null ? null : {
    id: t.siparis_birimi_id, ad: t.siparis_birimi_adi ?? '', katsayi: t.birim_katsayisi, miktar: t.birim_miktari,
  };
