import { sayiCoz, type FormOzetSatiri } from '../../../../ortak/arayuz/index.ts';
import { okunmuyor } from '../ortak/sayi-kutusu.ts';
import type { Izin } from '../tipler.ts';
import { sayi, sayiYaz, SONUCLANMIS, YILLIK_IZIN } from './kurallar.ts';

// İzin ve devam formlarının sayı kutuları ve özeti. Gün ve saat metin kutusudur: "2,5" okunur, harf ve iki anlamlı nokta sorulur.

/** `metin` boşsa `gidecek` hesaplanan gündür; ikisi de yoksa gün yazılmaz. */
export function gunHatasi(metin: string, gidecek: number | null): string | null {
  const h = okunmuyor(metin, '2,5');
  if (h !== null) return h;
  return gidecek !== null && gidecek <= 0 ? 'Gün sıfırdan büyük olmalı.' : null;
}

/** Süre boş bırakılabilir; sıfır yazılmış sayılır. */
export const saatHatasi = (metin: string): string | null => okunmuyor(metin, '2,5') ?? ((sayiCoz(metin) ?? 0) < 0 ? 'Süre eksi olamaz.' : null);

/** Bu kayıttan sonra kalan yıllık izin. Onaylı izin bakiyeden zaten düşmüştür: günü önce geri eklenir. Bakiyeyi değiştirmeyen kayıtta null. */
export function kayittanSonraKalan(k: Izin, onceki: Izin | null, kalan: number): number | null {
  if (k.tur !== YILLIK_IZIN) return null;
  const dusmus = onceki?.durum === 'Onaylandı' && onceki.tur === YILLIK_IZIN;
  if (SONUCLANMIS.includes(k.durum ?? '')) return dusmus ? kalan + sayi(onceki.gun) : null;
  return kalan + (dusmus ? sayi(onceki.gun) : 0) - sayi(k.gun);
}

interface Ozet { sonuc: string; satirlar: FormOzetSatiri[] }
type Hatalar = Readonly<Record<string, string>>;
const alanSatiri = (h: Hatalar, ad: string, git: string, deger: string | undefined): FormOzetSatiri => ({ ad, git, zorunlu: true, deger: deger && h[git] === undefined ? deger : null });

export function izinOzeti(k: Izin, h: Hatalar, o: { calisan: string | null; tarih: (t: string | undefined) => string; kalan: number | null; sonra: number | null }): Ozet {
  const aralik = k.baslangic && k.bitis ? (k.baslangic === k.bitis ? o.tarih(k.bitis) : `${o.tarih(k.baslangic)} – ${o.tarih(k.bitis)}`) : undefined;
  const gun = h['gun'] === undefined && k.gun !== undefined ? `${sayiYaz(sayi(k.gun))} gün` : null;
  return {
    sonuc: gun ?? (h['gun'] === undefined ? 'Tarih seçilmedi' : 'Gün okunamadı'),
    satirlar: [
      alanSatiri(h, 'Çalışan', 'empId', o.calisan ?? undefined), alanSatiri(h, 'İzin türü', 'tur', k.tur),
      alanSatiri(h, 'Tarih', h['baslangic'] !== undefined || !k.baslangic ? 'baslangic' : 'bitis', aralik),
      { ad: 'Gün', git: 'gun', deger: gun, zorunlu: h['gun'] !== undefined }, { ad: 'Durum', git: 'durum', deger: k.durum ?? null },
      ...(k.tur === YILLIK_IZIN && o.kalan !== null ? [{ ad: 'Kalan', deger: `${sayiYaz(o.kalan)} gün`, yon: 'ayni' as const }] : []),
      ...(o.sonra === null || gun === null ? [] : [{ ad: 'Sonra kalan', deger: `${sayiYaz(o.sonra)} gün`, yon: o.sonra < 0 ? 'artis' as const : 'ayni' as const }]),
    ],
  };
}

export function devamOzetSatirlari(d: { tarih: string; tur: string; saat: string; onay: string }, h: Hatalar, calisan: string | null, tarih: (t: string) => string): Ozet {
  const n = h['saat'] === undefined ? sayiCoz(d.saat) : null;
  const saat = n === null ? null : `${sayiYaz(n)} saat`;
  return {
    sonuc: saat ?? (h['saat'] === undefined ? 'Süre yazılmadı' : 'Süre okunamadı'),
    satirlar: [
      alanSatiri(h, 'Çalışan', 'empId', calisan ?? undefined), alanSatiri(h, 'Tarih', 'tarih', d.tarih && tarih(d.tarih)), alanSatiri(h, 'Kayıt türü', 'tur', d.tur),
      { ad: 'Süre', git: 'saat', deger: saat, zorunlu: h['saat'] !== undefined }, { ad: 'Onay', git: 'onay', deger: d.onay || null },
    ],
  };
}
