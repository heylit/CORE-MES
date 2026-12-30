// 4560 (karar tur 1, kullanıcı yazısı 17.12): Üretim akışında fason adımı da satırda yazılır; gidiş (Giden) ve dönüş (Sağlam = dönen,
// Hurda = firmada hasarlı) tek satırda, tek Kaydet. Saf kurallar; asıl sınır sunucudadır (gidiş: gönderilebilir, dönüş: firmada kalan, fazlası onayla bildirilir).
export interface FasonSayaci { gonderilebilir: number; gonderilen: number; donen: number }
export interface FasonAdetleri { giden: number; saglam: number; hurda: number }
type Alan = keyof FasonAdetleri;

const sayi = (m: string): number | null => (m.trim() === '' ? 0 : /^\d{1,9}$/.test(m.trim()) ? Number(m.trim()) : null);

// Firmada kalan: gönderilen - dönen sağlam (dönen hurda sayacı seçeneklerde yok; asıl sayıyı sunucu bilir).
export const firmada = (f: FasonSayaci): number => Math.max(f.gonderilen - f.donen, 0);
// Gönderilebilecek kalan: önceki adımın verdiği - gönderilen; fazlası önceki adımda sayılmamış parçadır.
export const gidisKalani = (f: FasonSayaci): number => Math.max(f.gonderilebilir - f.gonderilen, 0);

export function fasonAdetleri(d: Readonly<Record<Alan, string>>): FasonAdetleri | null {
  const giden = sayi(d.giden), saglam = sayi(d.saglam), hurda = sayi(d.hurda);
  return giden === null || saglam === null || hurda === null ? null : { giden, saglam, hurda };
}

// Firmada kalandan çok dönen sağlam burada hata değildir (4827): sunucu yazmadan sorar, fazlası bildirilir. Hasarlı adet firmada kalanı
// aşamaz. Gönderilebilir adedi aşan Giden burada hata değildir (4560 D2): sunucu Uyarıyla geç'te onay ister ("Onaylayıp yaz"), Durdur'da reddeder.
// gidisAcik false ise "Fasona giden" kutusu kapalıdır; hata, imlecin gidebileceği dönüş kutusuna yazılır.
export function fasonSatiriHatalari(d: Readonly<Record<Alan, string>>, f: FasonSayaci, gidisAcik = true): Partial<Record<Alan, string>> {
  const h: Partial<Record<Alan, string>> = {};
  for (const a of ['giden', 'saglam', 'hurda'] as const) if (sayi(d[a]) === null) h[a] = 'Tam sayı girin';
  const n = fasonAdetleri(d);
  if (n === null) return h;
  if (n.giden + n.saglam + n.hurda === 0) return gidisAcik ? { giden: 'Giden ya da dönen girin' } : { saglam: 'Dönen adedi girin' };
  const donebilir = firmada(f) + n.giden;
  if (donebilir === 0 && n.saglam > 0) h.saglam = 'Firmada dönecek parça yok';
  if (n.hurda > donebilir) h.hurda = `Hurda en çok ${String(donebilir)} (firmada ${String(firmada(f))}${n.giden > 0 ? ` + giden ${String(n.giden)}` : ''})`;
  return h;
}

// 4668 D1: firması seçilmemiş fason adımında satırda seçilen firma. fason false ise firma işaretsiz tedarikçidir; isaretle onayı olmadan gidiş yazılmaz.
export interface FasonFirmaSecimi { id: string; ad: string; fason: boolean; isaretle: boolean }
export interface FasonSiparisi { no: string | null; firmaId: number | null; tedarikciAdi: string | null }

// Siparişin tedarikçisi kayıtlı firma değilse satır adıyla söyler; kayıtlıysa öneri olarak seçili gelir (not yok).
export function siparisFirmaNotu(s: FasonSiparisi | null): string | null {
  if (s === null || s.firmaId !== null) return null;
  const no = s.no ?? 'Sipariş';
  return s.tedarikciAdi === null ? `${no} tedarikçisi kayıtlı firma değil.` : `${no} tedarikçisi '${s.tedarikciAdi}' kayıtlı firma değil.`;
}

// Gidiş yazılacaksa firma gerekir; işaretsiz firmada onay kutusu işaretli olmalıdır. Gidişsiz (yalnız dönüş) satırda firma sorulmaz.
export function fasonFirmaHatasi(giden: number, secim: FasonFirmaSecimi | null): string | null {
  if (giden === 0) return null;
  if (secim === null) return 'Firma seçin';
  return secim.fason || secim.isaretle ? null : 'Fason olarak işaretleme onayı gerekir';
}
