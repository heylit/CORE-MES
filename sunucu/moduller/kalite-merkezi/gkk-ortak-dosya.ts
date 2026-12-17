import { createHash } from 'node:crypto';
import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { modulDeposuTutamagi } from '../dosya/disari.ts';
import { gkkDosyaEkle, gkkKaydiYazilamadi, type GkkBelgesi } from '../ortak-dosyalar/disari.ts';
import { gkkFormuDosyaAdi, gkkFormuPdf } from './gkk-formu-pdf.ts';
import { girisKaydiOku } from './servis.ts';

// 4589 b: GKK kaydedilince ve hatalının kararı verilince dolu GKK formu Ortak Dosyalar "Giriş kontrolü (GKK) > yyyy-aa" klasörüne
// yazılır. İçerik dosya deposuna yazan kişinin yüklediği içerik olarak girer; bağ klasöre yazılamasa da kurulur (sahipsiz içerik
// temizliğine düşmesin). Ay GKK'nın ilk kayıt zamanından (tesis saati) alınır.
const formDeposu = modulDeposuTutamagi('kalite-merkezi');
const FORM_SINIRI = { turler: ['pdf'] as const, azamiBayt: 20 * 1024 * 1024 };
const kayitAnahtari = (girisId: number): string => `gkk-formu:${String(girisId)}`;

function gkkBelgesi(girisId: number, gkkNo: string, gkkZaman: string): GkkBelgesi {
  const [yil, ay] = tesisGunu(Date.parse(gkkZaman)).split('-').map(Number);
  return { girisId, gkkNo, yil: yil ?? 0, ay: ay ?? 0 };
}

export async function gkkOrtakDosyayaYaz(
  db: Db, k: Kullanici, girisId: number, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<{ kaydedildi: boolean }> {
  const c = await girisKaydiOku(db, girisId);
  const { gkkNo, gkkZaman } = c.kayit;
  if (gkkNo === null || gkkZaman === null) return { kaydedildi: false };
  const pdf = await gkkFormuPdf(db, c, false);
  const ozet = createHash('sha256').update(pdf).digest('hex');
  const ad = gkkFormuDosyaAdi(c.kayit, false);
  await formDeposu.icerikYaz(db, k.id, ozet, pdf);
  await formDeposu.dosyaBagla(db, k, { ozet, kayit: kayitAnahtari(girisId), ad, belgeTuru: null }, FORM_SINIRI);
  const sonuc = await gkkDosyaEkle(db, k, gkkBelgesi(girisId, gkkNo, gkkZaman), { ad, ozet }, denetimEki);
  return { kaydedildi: sonuc.tamam };
}

// GKK komutunun sonunda: formun üretimi ya da yazılması hata verse de GKK kaydı sürer (Uyarıyla geç). Hata ara noktada geri alınır,
// iz açılamayan listesine yazılır; Yeniden dene formu GKK kaydından yeniden üretir.
export async function gkkOrtakDosyayaYazmayiDene(
  db: Db, k: Kullanici, girisId: number, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<{ kaydedildi: boolean }> {
  let neden: string;
  try {
    const r = await kayitNoktasi(db, () => gkkOrtakDosyayaYaz(db, k, girisId, denetimEki));
    if (r.tamam) return r.deger;
    neden = r.hata.message;
  } catch (hata) {
    neden = hata instanceof Error ? hata.message : String(hata);
  }
  const c = await kayitNoktasi(db, () => girisKaydiOku(db, girisId)).catch(() => null);
  const kayit = c?.tamam ? c.deger.kayit : null;
  if (kayit?.gkkNo == null || kayit.gkkZaman === null) return { kaydedildi: false };
  await gkkKaydiYazilamadi(db, k.id, gkkBelgesi(girisId, kayit.gkkNo, kayit.gkkZaman), `GKK formu Ortak Dosyalar'a yazılamadı: ${neden}`);
  return { kaydedildi: false };
}
