import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, gecersiz } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { pdfArkasinaEkle, pdfSayfaSayisi } from '#paylasilan/pdf/pdf-ekle.ts';
import { SARTNAME_EKI_AZAMI_BAYT, SARTNAME_EKI_AZAMI_SAYFA, type SartnameEkiCevabi, type TeklifEkiYazimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { dosyaTutamagi } from '../dosya/disari.ts';

// 4441 (kullanıcı 16:09Z, referans 2b "ekli sipariş emri"): kurumun Genel Satınalma Şartnamesi PDF'i Sipariş Emri'nin arkasına eklenir.
// Tek dosya; bağ satın almanın tutamağıyla sabit kayıttadır (göç yok). Yeni yükleme eskisinin yerine geçer. Ekin okunabildiği
// bağlarken denenir: şifreli, bozuk ya da çok sayfalı PDF bağlanmaz, belge üretimi sonradan düşmez.
const tutamak = dosyaTutamagi('satin-alma');
export const SARTNAME_KAYDI = 'siparis-emri:sartname';
const SINIR = { turler: ['pdf'] as const, azamiBayt: SARTNAME_EKI_AZAMI_BAYT };
export const SARTNAME_ILETILERI = {
  okunamadi: 'Şartname PDF\'i okunamadı (şifreli ya da bozuk olabilir); şifresiz bir PDF seçin.',
  cokSayfa: `Şartname en çok ${String(SARTNAME_EKI_AZAMI_SAYFA)} sayfa olabilir.`,
  yok: 'Bu dosya şartname olarak bağlı değil.',
} as const;

async function oku(akis: AsyncIterable<Buffer>): Promise<Buffer> {
  const parcalar: Buffer[] = [];
  for await (const p of akis) parcalar.push(p);
  return Buffer.concat(parcalar);
}

async function icerik(db: Db, ozet: string): Promise<Buffer | null> {
  const akis = await tutamak.dosyaAkisi(db, SARTNAME_KAYDI, ozet);
  return akis === null ? null : oku(akis.akis(db));
}

// Bağlı şartnamenin içeriği; yoksa null (Sipariş Emri tek başına basılır).
export async function sartnameIcerigi(db: Db): Promise<Buffer | null> {
  const d = (await tutamak.bagliDosyalar(db, SARTNAME_KAYDI))[0];
  return d ? icerik(db, d.ozet) : null;
}

// 4517: bağlı şartnamenin içerik özeti (belgenin içerik anahtarına girer); yoksa null.
export async function sartnameOzeti(db: Db): Promise<string | null> {
  return (await tutamak.bagliDosyalar(db, SARTNAME_KAYDI))[0]?.ozet ?? null;
}

export async function sartnameEki(db: Db): Promise<SartnameEkiCevabi> {
  const d = (await tutamak.bagliDosyalar(db, SARTNAME_KAYDI))[0];
  if (!d) return { dosya: null };
  const pdf = await icerik(db, d.ozet);
  return { dosya: { ozet: d.ozet, ad: d.ad, boyut: d.boyut, zaman: d.zaman, sayfa: pdf ? await pdfSayfaSayisi(pdf).catch(() => 1) : 1 } };
}

export async function sartnameEkiBagla(db: Db, k: Kullanici, g: TeklifEkiYazimi): Promise<SartnameEkiCevabi> {
  await tutamak.dosyaBagla(db, k, { ozet: g.ozet, kayit: SARTNAME_KAYDI, ad: g.dosyaAdi, belgeTuru: null }, SINIR);
  const pdf = await icerik(db, g.ozet);
  const sayfa = pdf === null ? null : await pdfSayfaSayisi(pdf).catch(() => null);
  if (sayfa === null || sayfa < 1 || sayfa > SARTNAME_EKI_AZAMI_SAYFA) {
    await tutamak.bagKaldir(db, SARTNAME_KAYDI, g.ozet);
    throw gecersiz(sayfa === null || sayfa < 1 ? SARTNAME_ILETILERI.okunamadi : SARTNAME_ILETILERI.cokSayfa);
  }
  for (const b of await tutamak.bagliDosyalar(db, SARTNAME_KAYDI)) if (b.ozet !== g.ozet) await tutamak.bagKaldir(db, SARTNAME_KAYDI, b.ozet);
  return sartnameEki(db);
}

export async function sartnameEkiKaldir(db: Db, ozet: string): Promise<SartnameEkiCevabi> {
  if (!(await tutamak.bagliDosyalar(db, SARTNAME_KAYDI)).some((b) => b.ozet === ozet)) throw bulunamadi(SARTNAME_ILETILERI.yok);
  await tutamak.bagKaldir(db, SARTNAME_KAYDI, ozet);
  return sartnameEki(db);
}

export async function sartnameDosyasi(db: Db, ozet: string) {
  const akis = await tutamak.dosyaAkisi(db, SARTNAME_KAYDI, ozet);
  if (akis === null) throw bulunamadi(SARTNAME_ILETILERI.yok);
  return akis;
}

// Sipariş Emri'nin arkasına şartname (varsa).
export async function sartnameyleBirlestir(db: Db, belge: Uint8Array): Promise<Uint8Array> {
  const ek = await sartnameIcerigi(db);
  return ek === null ? belge : pdfArkasinaEkle(belge, ek);
}
