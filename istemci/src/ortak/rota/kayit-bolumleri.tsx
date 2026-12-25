import { Suspense, type ComponentType } from 'react';
import { islemMi, type Islem } from '#paylasilan/islemler.ts';
import { acikModulDosyalari } from '#paylasilan/sayfalar.ts';
import type { KayitBaglami } from '#paylasilan/sozlesme/formlar.ts';
import { useYetki } from '../veri/yetki.ts';

// Kaydın sayfasına alttan üste konan bölüm (istemci/src/moduller/<ad>/kayit-bolumu.tsx). Sayfanın modülü bölümü veren modülden alt
// kattaysa onu ithal edemez (ADR 0006); sayfa yalnız yeri ve kaydın kimliğini verir, içerik ve yetki bölümün modülünündür.
// `sayfadaKal`: sayfa kaydedilmemiş düzenleme taşıyabilir; bölüm başka sayfaya götürmez.
export interface KayitBolumuOzellikleri { baglam: KayitBaglami; sayfadaKal?: boolean }
export interface KayitBolumu {
  // Tekil; küçük harf, rakam, tire.
  anahtar: string;
  // Küçük üstte.
  sira: number;
  islem: Islem;
  bolum: ComponentType<KayitBolumuOzellikleri>;
}

const ANAHTAR_BICIMI = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// dosyalar: glob çıktısı (dosya yolu -> modül). Hata açılışta, dosyayı söyleyerek: yanlış bildirilen bölüm sessizce düşmesin.
export function kayitBolumleriTopla(dosyalar: Record<string, unknown>): KayitBolumu[] {
  const sahip = new Map<string, string>();
  const toplam: KayitBolumu[] = [];
  for (const dosya of Object.keys(dosyalar).sort()) {
    const { kayitBolumu: b } = dosyalar[dosya] as { kayitBolumu?: KayitBolumu };
    if (b === undefined) throw new Error(`Modül kayıt bölümü vermiyor (export const kayitBolumu): ${dosya}`);
    if (!ANAHTAR_BICIMI.test(b.anahtar) || !Number.isFinite(b.sira)) throw new Error(`Kayıt bölümünün anahtarı ya da sırası biçime uymuyor: "${b.anahtar}" (${dosya})`);
    if (!islemMi(b.islem)) throw new Error(`Kayıt bölümünün işlemi kayıtlı değil: ${String(b.islem)} (${b.anahtar}, ${dosya})`);
    const onceki = sahip.get(b.anahtar);
    if (onceki !== undefined) throw new Error(`Aynı anahtarla iki kayıt bölümü verildi: ${b.anahtar} (${onceki}, ${dosya})`);
    sahip.set(b.anahtar, dosya);
    toplam.push(b);
  }
  return toplam.sort((a, b) => a.sira - b.sira || a.anahtar.localeCompare(b.anahtar));
}

const bolumler = kayitBolumleriTopla(acikModulDosyalari(import.meta.glob('../../moduller/*/kayit-bolumu.tsx', { eager: true })));

export function KayitBolumleri(ozellikler: KayitBolumuOzellikleri) {
  const yetki = useYetki();
  return <Suspense fallback={null}>{bolumler.filter((b) => yetki.var(b.islem)).map((b) => <b.bolum key={b.anahtar} {...ozellikler} />)}</Suspense>;
}
