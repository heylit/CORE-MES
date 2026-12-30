import { eksikNotu, type FormOzeti, type FormOzetSatiri } from '../../../../ortak/arayuz/index.ts';
import { sayi, tarih } from '../bicim.ts';
import type { BolmeDurumu } from './Bolme.tsx';

// Yeni üretim emri formunun denetimi ve özeti (5691). Alan başına hata; gönderilip gönderilmeyeceğine form bunlarla karar verir.
export type YeniEmirAlani = 'urun' | 'proje' | 'satir' | 'miktar' | 'baslangic' | 'teslim';
export type YeniEmirHatalari = Partial<Record<YeniEmirAlani, string>>;

const GUN = /^\d{4}-\d{2}-\d{2}$/;

export function yeniEmirHatalari(x: {
  urun: string; projeEksik: boolean; satirEksik: boolean; miktar: string; adet: number | null; baslangic: string; teslim: string;
}): YeniEmirHatalari {
  const h: YeniEmirHatalari = {};
  if (x.urun === '') h.urun = 'Ürün seçin.';
  if (x.projeEksik) h.proje = 'Proje seçin.';
  if (x.satirEksik) h.satir = 'Sipariş satırını seçin.';
  if (x.miktar.trim() === '') h.miktar = 'Miktarı girin.';
  else if (x.adet === null || !(x.adet > 0)) h.miktar = 'Miktar sıfırdan büyük olmalı.';
  // Emir adedi parça sayısıdır (2565): kesirli adet gönderilmez.
  else if (!Number.isInteger(x.adet)) h.miktar = 'Miktar tam sayı olmalı.';
  if (!GUN.test(x.baslangic)) h.baslangic = 'Başlangıç tarihini girin.';
  if (!GUN.test(x.teslim)) h.teslim = 'Teslim tarihini girin.';
  return h;
}

// Kapalı bölümün başlığında ve özette yazan: bölüm kapatılınca da ne gideceği görünür.
export function bolmeMetni(cokKatmanli: boolean, b: Pick<BolmeDurumu, 'tur' | 'partiler'>): string {
  if (cokKatmanli) return 'Çok katmanlı';
  if (b.tur === 'kol') return 'Kol ayrılır';
  if (b.tur !== 'parti') return 'Tek emir';
  const dolu = b.partiler.filter((p) => p.trim() !== '').length;
  return dolu === 0 ? 'Partilere bölünür' : `${String(dolu)} parti`;
}

// `kaynagi`: değeri kişi yazmadıysa nereden geldiği; tik almaz, yanında yazar.
interface Gelen { kaynagi: string | null }
export interface YeniEmirOzetBilgisi {
  urunKodu: string | null;
  tur: string;
  turKaynagi: string | null;
  // null olan satır çizilmez: bu emirde sorulmaz.
  rota: ({ metin: string } & Gelen) | null;
  // `zorunlu` değilken istenip istenmediği daha bilinmiyor: ürün seçilmedi, seçenekler okunuyor ya da okunamadı.
  proje: ({ kod: string | null; zorunlu: boolean } & Gelen) | null;
  satir: ({ metin: string | null } & Gelen) | null;
  miktar: string;
  adet: number | null;
  miktarKaynagi: string | null;
  baslangic: string;
  baslangicKaynagi: string | null;
  teslim: string;
  teslimKaynagi: string | null;
  // `metin` null: bölme seçildi ama adetleri ya da adımları tamam değil.
  bolme: ({ metin: string | null } & Gelen) | null;
  hatalar: YeniEmirHatalari;
  denendi: boolean;
  // Emir açılamaz; ayrıntısı formun kartında yazar.
  kapaliNedeni: string | null;
}

const kaynak = (metin: string | null): Pick<FormOzetSatiri, 'varsayilan'> => (metin === null ? {} : { varsayilan: metin });

export function yeniEmirOzeti(x: YeniEmirOzetBilgisi): FormOzeti {
  const miktar = x.miktar.trim() === '' ? null : x.adet === null ? x.miktar.trim() : sayi(x.adet);
  // Dolu ama yanlış değer eksik sayılmaz, tik de almaz.
  const miktarHatali = miktar !== null && x.hatalar.miktar !== undefined;
  const gun = (d: string) => (GUN.test(d) ? tarih(d) : null);
  const satirlar: FormOzetSatiri[] = [
    { ad: 'Ürün', deger: x.urunKodu, zorunlu: true, git: 'urun' },
    { ad: 'Emir türü', deger: x.tur, git: 'tur', ...kaynak(x.turKaynagi) },
    ...(x.rota === null ? [] : [{ ad: 'Rota', deger: x.rota.metin, git: 'rota', ...kaynak(x.rota.kaynagi) }]),
    ...(x.proje === null ? [] : [{ ad: 'Proje', deger: x.proje.kod, zorunlu: x.proje.zorunlu, git: 'proje', ...kaynak(x.proje.kaynagi) }]),
    ...(x.satir === null ? [] : [{ ad: 'Sipariş satırı', deger: x.satir.metin, zorunlu: true, git: 'satir', ...kaynak(x.satir.kaynagi) }]),
    { ad: 'Miktar', deger: miktar, zorunlu: true, git: 'miktar', ...kaynak(miktarHatali ? 'hatalı' : x.miktarKaynagi) },
    { ad: 'Başlangıç', deger: gun(x.baslangic), zorunlu: true, git: 'baslangic', ...kaynak(x.baslangicKaynagi) },
    { ad: 'Teslim', deger: gun(x.teslim), zorunlu: true, git: 'teslim', ...kaynak(x.teslimKaynagi) },
    ...(x.bolme === null ? [] : [{ ad: 'Bölme', deger: x.bolme.metin, zorunlu: true, git: 'bolme', ...kaynak(x.bolme.kaynagi) }]),
  ];
  const adetMetni = miktar === null || miktarHatali ? null : `${miktar} adet`;
  return {
    baslik: 'Açılacak emir',
    sonuc: [x.urunKodu, adetMetni].filter((p) => p !== null).join(' · ') || 'Henüz boş',
    satirlar,
    ...(x.kapaliNedeni === null ? eksikNotu(satirlar, x.denendi) : { not: x.kapaliNedeni }),
  };
}
