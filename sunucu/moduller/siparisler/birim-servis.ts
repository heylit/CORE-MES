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
import * as sorgular from './sorgular.ts';
import type { KalemAlanlari, KalemSatiri, SiparisBirimiSatiri } from './sorgular.ts';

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
  return { birimler: birimler.map(birimCevir), temelBirimler: temel.map((b) => b.kod) };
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

type GirilenSatir = { malzemeNo: number; miktar: string; birimFiyat: string | null; siparisBirimiId?: number | null | undefined };

// Taslak kayıt (ekle, güncelle): sipariş birimi seçilen kalemin miktarı ve fiyatı kartın birimine çevrilir, girilen hal birimGirdisi'nde
// kalır. `kayitliBirimler`: siparişte zaten kullanılan birimler; pasife alınmış olsalar da o siparişte kalabilir.
export async function kalemBirimleriniUygula<T extends GirilenSatir>(
  db: Db, satirlar: readonly T[], kayitliBirimler: ReadonlySet<number> = new Set(),
): Promise<(T & Pick<KalemAlanlari, 'birimGirdisi'>)[]> {
  const idler = [...new Set(satirlar.flatMap((s) => (s.siparisBirimiId == null ? [] : [s.siparisBirimiId])))];
  if (idler.length === 0) return satirlar.map((s) => ({ ...s, birimGirdisi: null }));
  const birimler = new Map((await sorgular.siparisBirimleriGetir(db, idler)).map((b) => [b.id, tanim(b)]));
  const kartlar = await malzemeOzetleri(db, satirlar.map((s) => s.malzemeNo));
  return satirlar.map((s, i) => {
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
