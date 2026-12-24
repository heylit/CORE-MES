import { kategoriKalemi } from '#paylasilan/finans-motor/donustur.ts';
import { YIL_BUTCESI_KALEMLERI, type YilButcesiDurumu, type YilButcesiKalemi, type YilButcesiOlayi } from '#paylasilan/sozlesme/yil-butcesi.ts';

// Durum yazılmaz, son olaydan hesaplanır: onay ve geri alma eklenen kayıttır, sürümün satırını değiştirmez.
const OLAY_DURUMU: Record<YilButcesiOlayi, YilButcesiDurumu> = { gonder: 'onayda', geri_cek: 'taslak', geri_gonder: 'taslak', onayla: 'onayli', onay_geri_al: 'geri_alindi' };
export const durumHesapla = (sonOlay: YilButcesiOlayi | null): YilButcesiDurumu => (sonOlay === null ? 'taslak' : OLAY_DURUMU[sonOlay]);

// Onay ve geri alma komutu bütün okuyucular tek bütçeye geçince açılır; o güne dek yalnız bu üç geçiş vardır.
export type AcikGecis = Exclude<YilButcesiOlayi, 'onayla' | 'onay_geri_al'>;
export function gecisHatasi(durum: YilButcesiDurumu, islem: AcikGecis, hucreSayisi: number): string | null {
  if (islem === 'gonder') {
    if (durum !== 'taslak') return durum === 'onayda' ? 'Bütçe zaten onayda.' : 'Onaylanmış bütçe yeniden gönderilmez.';
    return hucreSayisi === 0 ? 'Tutar girilmemiş bütçe onaya gönderilmez.' : null;
  }
  return durum === 'onayda' ? null : 'Bütçe onayda değil.';
}

// Eski aylık bütçenin kalemleri (finans_butce) gider kategorileridir, gelirinki satış hedefidir.
const eskiKalem = (kategori: string): YilButcesiKalemi | null => (kategori === 'satis_hedefi' ? 'gelir' : kategoriKalemi(kategori));
export interface EskiButceSatiri { kategori: string; baslangicAyi: string; aylikTutar: string }
export interface ButceHucresi { kalem: YilButcesiKalemi; ay: number; tutar: string }
const kurus = (t: string): number => Math.round(Number(t) * 100);

// Eski satır "bu aydan itibaren" geçerlidir: o gün kategorinin son başlamış tutarı alınır.
export function eskiGecerliler<S extends EskiButceSatiri>(satirlar: readonly S[], gun: string): S[] {
  const gecerli = new Map<string, S>();
  for (const s of satirlar) {
    const onceki = gecerli.get(s.kategori);
    if (s.baslangicAyi <= gun && (onceki === undefined || onceki.baslangicAyi < s.baslangicAyi)) gecerli.set(s.kategori, s);
  }
  return [...gecerli.values()];
}
// Her ay için kategorilerin o ayda geçerli tutarı kaleme toplanır. Hiç satırı
// olmayan ay boş kalır, sıfır yazılmaz.
export function eskidenHucreler(yil: number, satirlar: readonly EskiButceSatiri[]): ButceHucresi[] {
  const sonuc: ButceHucresi[] = [];
  for (let ay = 1; ay <= 12; ay += 1) {
    const gun = `${yil}-${String(ay).padStart(2, '0')}-01`;
    const toplam = new Map<YilButcesiKalemi, number>();
    for (const s of eskiGecerliler(satirlar, gun)) {
      const kalem = eskiKalem(s.kategori);
      if (kalem !== null) toplam.set(kalem, (toplam.get(kalem) ?? 0) + kurus(s.aylikTutar));
    }
    for (const kalem of YIL_BUTCESI_KALEMLERI) {
      const t = toplam.get(kalem);
      if (t !== undefined) sonuc.push({ kalem, ay, tutar: (t / 100).toFixed(2) });
    }
  }
  return sonuc;
}
