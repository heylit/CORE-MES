// Kayıtlı liste görünümünün (5240) sunucuda ve ekranda aynı olan ölçüleri. Şema burada durmaz: ekran bu dosyayı zod'suz alır.
// Listenin adı: `stok:kartlar` gibi. Uymayan adla açılan listede kaydetme sunucuda reddedilir.
export const LISTE_ADI_BICIMI = /^[a-z0-9][a-z0-9:._-]{0,79}$/;
export const LISTE_GORUNUMU_LISTE_SINIRI = 12;
export const LISTE_GORUNUMU_TOPLAM_SINIRI = 300;
export const LISTE_GORUNUMU_AD_SINIRI = 40;
export const LISTE_GORUNUMU_BOYUT_SINIRI = 65_536;
export const LISTE_DOLU_ILETISI = `Bu listede en çok ${String(LISTE_GORUNUMU_LISTE_SINIRI)} görünüm saklanır, önce birini silin.`;

// Veritabanı NUL ve eşsiz vekil karakter taşıyan metni jsonb'ye yazmaz (denetim kaydına giren gövdeyi de); anahtarlar da metindir.
export function saklanabilirMi(deger: unknown): boolean {
  const sira: unknown[] = [deger];
  while (sira.length > 0) {
    const d = sira.pop();
    if (typeof d === 'string') {
      if (d.includes('\u0000') || /\p{Surrogate}/u.test(d)) return false;
    } else if (typeof d === 'object' && d !== null) {
      for (const [anahtar, alt] of Object.entries(d)) sira.push(anahtar, alt);
    }
  }
  return true;
}
