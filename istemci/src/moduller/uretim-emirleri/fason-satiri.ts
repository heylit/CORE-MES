// 4560 (karar tur 1, kullanıcı yazısı 17.12): Üretim akışında fason adımı da satırda yazılır; gidiş (Giden) ve dönüş (Sağlam = dönen,
// Hurda = firmada hasarlı) tek satırda, tek Kaydet. Saf kurallar; asıl sınır sunucudadır (gidiş: gönderilebilir, dönüş: firmada kalan).
export interface FasonSayaci { gonderilebilir: number; gonderilen: number; donen: number }
export interface FasonAdetleri { giden: number; saglam: number; hurda: number }
type Alan = keyof FasonAdetleri;

const sayi = (m: string): number | null => (m.trim() === '' ? 0 : /^\d{1,9}$/.test(m.trim()) ? Number(m.trim()) : null);

// Firmada kalan: gönderilen - dönen sağlam (dönen hurda sayacı seçeneklerde yok; sunucu dönüşü firmada kalana indirir).
export const firmada = (f: FasonSayaci): number => Math.max(f.gonderilen - f.donen, 0);
// Gönderilebilecek kalan: önceki adımın verdiği - gönderilen; fazlası önceki adımda sayılmamış parçadır.
export const gidisKalani = (f: FasonSayaci): number => Math.max(f.gonderilebilir - f.gonderilen, 0);

export function fasonAdetleri(d: Readonly<Record<Alan, string>>): FasonAdetleri | null {
  const giden = sayi(d.giden), saglam = sayi(d.saglam), hurda = sayi(d.hurda);
  return giden === null || saglam === null || hurda === null ? null : { giden, saglam, hurda };
}

// Toplam korunur: dönen (sağlam + hurda), daha önce giden ile bu satırda gidenin toplamından dönmüş olanı aşamaz. Gönderilebilir adedi
// aşan Giden burada hata değildir (4560 D2): sunucu Uyarıyla geç'te onay ister ("Onaylayıp yaz"), Durdur'da reddeder.
export function fasonSatiriHatalari(d: Readonly<Record<Alan, string>>, f: FasonSayaci): Partial<Record<Alan, string>> {
  const h: Partial<Record<Alan, string>> = {};
  for (const a of ['giden', 'saglam', 'hurda'] as const) if (sayi(d[a]) === null) h[a] = 'Tam sayı girin';
  const n = fasonAdetleri(d);
  if (n === null) return h;
  if (n.giden + n.saglam + n.hurda === 0) return { giden: 'Giden ya da dönen girin' };
  const donebilir = firmada(f) + n.giden;
  if (n.saglam + n.hurda > donebilir) h.saglam = `Dönen en çok ${String(donebilir)} (firmada ${String(firmada(f))}${n.giden > 0 ? ` + giden ${String(n.giden)}` : ''})`;
  return h;
}
