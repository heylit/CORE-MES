import type { Db } from '#cekirdek/db.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { TEKLIF_EKI_AZAMI_BAYT } from '#paylasilan/sozlesme/satin-alma.ts';
import { modulDeposuTutamagi } from '../dosya/disari.ts';
import { satinAlmaDosyasiGuncelMi, satinAlmaTalebineDosyaEkle } from '../ortak-dosyalar/disari.ts';
import { satinAlmaBelgesi, type SatinAlmaBelgesiIstegi } from './belge-pdf.ts';
import { tedarikciliBelgeAdi } from './kurallar.ts';
import { talepOku } from './servis.ts';

// 4517 a: sunucuda üretilen satın alma belgesi talebin Ortak Dosyalar "Satın alma" klasörüne yazılır. İçerik dosya deposuna yazan
// kişinin yüklediği içerik olarak girer (Ortak Dosyalar bağlayanın yükleyen olmasını ister); belge ve fiyat kuralı belge-pdf.ts'tedir.
// Aynı belge (aynı içerik anahtarı) yeniden üretilince PDF baytları değişse de yeni sürüm açılmaz: anahtara bağlanan PDF özetleri
// eşdeğer sayılır. Klasöre yazılamazsa ara noktaya dönülür (açılamayan listesi), çağıranın işi sürer.
const belgeDeposu = modulDeposuTutamagi('satin-alma');
const BELGE_SINIRI = { turler: ['pdf'] as const, azamiBayt: TEKLIF_EKI_AZAMI_BAYT };
const esdegerKaydi = (talepId: string, tur: string, firmaId: number, anahtar: string): string =>
  `ortak-belge:${talepId}:${tur}:${String(firmaId)}:${anahtar.slice(0, 32)}`;

export async function belgeyiOrtakDosyayaYaz(
  db: Db, k: Kullanici, istek: SatinAlmaBelgesiIstegi, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<{ kaydedildi: boolean }> {
  const b = await satinAlmaBelgesi(db, k, istek);
  const t = await talepOku(db, b.talepId);
  if (t === null) return { kaydedildi: false };
  const ad = tedarikciliBelgeAdi(b.dosyaAdi, b.degerler.tedarikci);
  const kayit = esdegerKaydi(t.id, b.tur, b.firmaId, b.icerikAnahtari);
  const esdegerler = (await belgeDeposu.bagliDosyalar(db, kayit)).map((d) => d.ozet);
  if (await satinAlmaDosyasiGuncelMi(db, t.id, ad, esdegerler)) return { kaydedildi: true };
  await belgeDeposu.icerikYaz(db, k.id, b.sha256, b.pdf);
  const sonuc = await satinAlmaTalebineDosyaEkle(db, k, { id: t.id, no: t.no }, { ad, ozet: b.sha256 }, denetimEki);
  if (sonuc.tamam) await belgeDeposu.dosyaBagla(db, k, { ozet: b.sha256, kayit, ad, belgeTuru: null }, BELGE_SINIRI);
  return { kaydedildi: sonuc.tamam };
}
