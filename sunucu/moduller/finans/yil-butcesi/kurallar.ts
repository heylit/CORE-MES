import { YIL_BUTCESI_KALEMLERI, type YilButcesiDurumu, type YilButcesiKalemi, type YilButcesiOlayi } from '#paylasilan/sozlesme/yil-butcesi.ts';

// Durum yazılmaz, son olaydan hesaplanır: onay ve geri alma eklenen kayıttır, sürümün satırını değiştirmez.
export const durumHesapla = (sonOlay: YilButcesiOlayi | null): YilButcesiDurumu => (sonOlay === 'gonder' ? 'onayda' : 'taslak');

export function gecisHatasi(durum: YilButcesiDurumu, islem: YilButcesiOlayi, hucreSayisi: number): string | null {
  if (islem === 'gonder') {
    if (durum !== 'taslak') return 'Bütçe zaten onayda.';
    return hucreSayisi === 0 ? 'Tutar girilmemiş bütçe onaya gönderilmez.' : null;
  }
  return durum === 'onayda' ? null : 'Bütçe onayda değil.';
}

// Eski aylık bütçenin kalemleri (finans_butce). Eğitim, bakım ve yatırım eski kalemlerde ayrı değildir; kişi elle ayırır.
const ESKI_KALEM: Record<string, YilButcesiKalemi> = {
  satis_hedefi: 'gelir', mal_alimi: 'uretim_maliyeti', personel: 'personel', sgk_stopaj: 'personel', kira: 'genel_yonetim', enerji: 'genel_yonetim',
  lojistik: 'genel_yonetim', pazarlama: 'genel_yonetim', faiz: 'genel_yonetim', diger_gider: 'genel_yonetim', kur_farki_gideri: 'genel_yonetim',
};
export interface EskiButceSatiri { kategori: string; baslangicAyi: string; aylikTutar: string }
export interface ButceHucresi { kalem: YilButcesiKalemi; ay: number; tutar: string }
const kurus = (t: string): number => Math.round(Number(t) * 100);

// Eski satır "bu aydan itibaren" geçerlidir: her ay için kategorinin o ayda geçerli son tutarı alınır, kaleme toplanır. Hiç satırı
// olmayan ay boş kalır, sıfır yazılmaz.
export function eskidenHucreler(yil: number, satirlar: readonly EskiButceSatiri[]): ButceHucresi[] {
  const sonuc: ButceHucresi[] = [];
  for (let ay = 1; ay <= 12; ay += 1) {
    const gun = `${yil}-${String(ay).padStart(2, '0')}-01`;
    const gecerli = new Map<string, EskiButceSatiri>();
    for (const s of satirlar) {
      const onceki = gecerli.get(s.kategori);
      if (s.baslangicAyi <= gun && (onceki === undefined || onceki.baslangicAyi < s.baslangicAyi)) gecerli.set(s.kategori, s);
    }
    const toplam = new Map<YilButcesiKalemi, number>();
    for (const s of gecerli.values()) {
      const kalem = ESKI_KALEM[s.kategori];
      if (kalem !== undefined) toplam.set(kalem, (toplam.get(kalem) ?? 0) + kurus(s.aylikTutar));
    }
    for (const kalem of YIL_BUTCESI_KALEMLERI) {
      const t = toplam.get(kalem);
      if (t !== undefined) sonuc.push({ kalem, ay, tutar: (t / 100).toFixed(2) });
    }
  }
  return sonuc;
}
