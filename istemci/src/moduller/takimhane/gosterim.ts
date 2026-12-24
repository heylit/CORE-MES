import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import type { APARAT_ASAMALARI, APARAT_DURUMLARI, APARAT_UYUM_DURUMLARI, IADE_DURUMLARI, IADE_SONUCLARI, LISTE_DURUMLARI, TAKIM_KONUMLARI, TAKIM_SINIFLARI, TASIMA_HEDEFLERI, TASIMA_KAYNAKLARI, EmirTakimDurumu, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';

export type IadeDurumu = (typeof IADE_DURUMLARI)[number];
export const IADE_SIRASI = ['saglam', 'asinmis', 'kirik'] as const satisfies readonly IadeDurumu[];
export type Konum = (typeof TAKIM_KONUMLARI)[number];

export const KONUM_ADI: Record<Konum, string> = {
  raf: 'Rafta', tezgah: 'Tezgâhta', kisi: 'Kişide', bekler: 'Bileme bekliyor', bileme: 'Bilemede', ara: 'Ara alan', hurda: 'Hurda',
};
export const KONUM_SIMGESI: Record<Konum, SimgeAdi> = {
  raf: 'box', tezgah: 'cpu', kisi: 'user', bekler: 'clock', bileme: 'rotate', ara: 'alert', hurda: 'trash',
};
// Aparat bilemeye değil bakıma gider; yer aynıdır, yalnız adı değişir.
export const konumAdi = (k: Konum, aparat: boolean): string => (aparat && k === 'bekler' ? 'Bakım bekliyor' : aparat && k === 'bileme' ? 'Bakımda' : KONUM_ADI[k]);
export type TasimaHedefi = (typeof TASIMA_HEDEFLERI)[number];
export const tasimaAdi = (h: TasimaHedefi, aparat: boolean): string =>
  ({ bekler: aparat ? 'Bakım bekleyene al' : 'Bileme bekleyene al', bileme: aparat ? 'Bakıma gönder' : 'Bilemeye gönder', raf: 'Rafa al', hurda: 'Hurdaya ayır' })[h];
// İlk hedef o yerden beklenen sonraki iştir; ötekiler yanlış seçimi düzeltmeye de yarar.
export const tasimaHedefleri = (yer: (typeof TASIMA_KAYNAKLARI)[number]): readonly [TasimaHedefi, TasimaHedefi, ...TasimaHedefi[]] =>
  yer === 'bekler' ? ['bileme', 'raf', 'hurda'] : yer === 'bileme' ? ['raf', 'bekler', 'hurda'] : yer === 'ara' ? ['bileme', 'raf', 'hurda', 'bekler'] : ['bekler', 'raf', 'bileme'];
export const SINIF_ADI: Record<(typeof TAKIM_SINIFLARI)[number], string> = {
  'kesici-uc': 'Kesici uç', freze: 'Freze', matkap: 'Matkap', rayba: 'Rayba', tutucu: 'Tutucu', 'olcu-ucu': 'Ölçü ucu', diger: 'Diğer',
};
export const IADE_ADI: Record<IadeDurumu, string> = { saglam: 'Sağlam', asinmis: 'Aşınmış', kirik: 'Kırık' };
export const IADE_ACIKLAMASI: Record<IadeDurumu, string> = {
  saglam: 'Rafa döner', asinmis: 'Neden ve sonuç seçilir', kirik: 'Neden ve sonuç seçilir',
};
export type IadeSonucu = (typeof IADE_SONUCLARI)[number];
export const iadeSonucuAdi = (s: IadeSonucu, aparat = false): string => (s === 'hurda' ? 'Hurda' : aparat ? 'Bakıma ayrılacak' : 'Bilenecek');
export const iadeSonucuAciklamasi = (s: IadeSonucu, aparat = false): string => (s === 'hurda' ? 'Hurdaya gider' : `${konumAdi('bekler', aparat)} yerine gider`);
// İlk seçili sonuç; iade eden değiştirebilir. Yeniden bilenmez takımda aşınmışın sonucu kişiye sorulur.
export const ilkSonuc = (d: IadeDurumu, bilenir: boolean): IadeSonucu | null => (d === 'kirik' ? 'hurda' : d === 'asinmis' && bilenir ? 'bileme' : null);
export const IADE_NEDENLERI = ['Normal aşınma', 'Çarpma', 'Yanlış kesme değeri', 'Malzeme sertliği'] as const;
export const LISTE_DURUMU_ADI: Record<(typeof LISTE_DURUMLARI)[number], string> = {
  rafta: 'Rafta', ayrildi: 'Ayrıldı', yolda: 'Yolda', tezgahta: 'Tezgâhta', eksik: 'Eksik',
};
export const LISTE_DURUMU_TONU: Record<(typeof LISTE_DURUMLARI)[number], RozetTonu> = {
  rafta: 'bilgi', ayrildi: 'uyari', yolda: 'bilgi', tezgahta: 'tamam', eksik: 'hata',
};

export const EMIR_DURUMU_ADI: Record<EmirTakimDurumu, string> = {
  'liste-yok': 'Liste girilmemiş', eksik: 'Takımı eksik', toplanacak: 'Hazırlanacak', hazirlandi: 'Hazırlandı', yolda: 'Yolda', tezgahta: 'Tezgâhta',
};
export const EMIR_DURUMU_TONU: Record<EmirTakimDurumu, RozetTonu> = {
  'liste-yok': 'pasif', eksik: 'hata', toplanacak: 'uyari', hazirlandi: 'bilgi', yolda: 'bilgi', tezgahta: 'tamam',
};

export type StokDurumu = 'sifir' | 'kritik' | 'yeterli' | 'esiksiz';

// Sunucudaki kuralın aynısı: eşik raftan hemen alınabilecek adetle karşılaştırılır, tezgâhtaki takım başka işe verilemez. Eşik yoksa durum uydurulmaz.
export function stokDurumu(t: Pick<TakimSatiri, 'saglam' | 'kullanilabilir' | 'kritikSeviye'>): StokDurumu {
  if (t.saglam <= 0) return 'sifir';
  if (t.kritikSeviye === null) return 'esiksiz';
  return t.kullanilabilir <= t.kritikSeviye ? 'kritik' : 'yeterli';
}
export const STOK_DURUMU_ADI: Record<StokDurumu, string> = { sifir: 'Stok yok', kritik: 'Kritik', yeterli: 'Yeterli', esiksiz: 'Eşik yok' };
export const STOK_DURUMU_TONU: Record<StokDurumu, RozetTonu> = { sifir: 'hata', kritik: 'uyari', yeterli: 'tamam', esiksiz: 'pasif' };

// "Rafta 0 / eşik 4": uyarının neye baktığı yanında yazar.
export const esikMetni = (t: Pick<TakimSatiri, 'kullanilabilir' | 'kritikSeviye'>): string =>
  t.kritikSeviye === null ? `Rafta ${String(t.kullanilabilir)}` : `Rafta ${String(t.kullanilabilir)} / eşik ${String(t.kritikSeviye)}`;
export const adetMetni = (n: number | null) => (n === null ? '—' : n.toLocaleString('tr-TR'));

// Aparat (3651): çipler Takımhane'nin emir listesiyle birebir aynı adı taşır (Ayrıldı, Tezgâhta, Eksik); yalnız aparata özgü olanlar eklenir.
export type AparatDurumu = (typeof APARAT_DURUMLARI)[number];
export const APARAT_DURUMU_ADI: Record<AparatDurumu, string> = {
  'plan-bekliyor': 'Plan bekliyor', ayrildi: LISTE_DURUMU_ADI.ayrildi, yolda: LISTE_DURUMU_ADI.yolda, tezgahta: LISTE_DURUMU_ADI.tezgahta, kisi: 'Kişide', eksik: LISTE_DURUMU_ADI.eksik,
};
export const APARAT_DURUMU_TONU: Record<AparatDurumu, RozetTonu> = {
  'plan-bekliyor': 'pasif', ayrildi: LISTE_DURUMU_TONU.ayrildi, yolda: LISTE_DURUMU_TONU.yolda, tezgahta: LISTE_DURUMU_TONU.tezgahta, kisi: 'bilgi', eksik: LISTE_DURUMU_TONU.eksik,
};
export const APARAT_ASAMA_ADI: Record<(typeof APARAT_ASAMALARI)[number], string> = { ayar_isleme: 'Ayar ve işleme', isleme: 'İşleme' };
export const APARAT_UYUMU_ADI: Record<(typeof APARAT_UYUM_DURUMLARI)[number], string> = { uyumlu: 'Uyumlu', 'plan-fazla': 'Plan stoktan fazla', bakimda: 'Bakımda var' };
export const APARAT_UYUMU_TONU: Record<(typeof APARAT_UYUM_DURUMLARI)[number], RozetTonu> = { uyumlu: 'tamam', 'plan-fazla': 'uyari', bakimda: 'uyari' };

// "26.11 08:00 - 14:00"; plan yerleştirmediyse null gelir ve çizgi yazılır (sıfır ya da tarih uydurulmaz).
const parcalar = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
function gunSaat(iso: string): { gun: string; saat: string } {
  const p = Object.fromEntries(parcalar.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { gun: `${p['day'] ?? ''}.${p['month'] ?? ''}`, saat: `${p['hour'] ?? ''}:${p['minute'] ?? ''}` };
}
export function pencereMetni(baslangic: string | null, bitis: string | null): string {
  if (baslangic === null || bitis === null) return '—';
  const b = gunSaat(baslangic);
  const e = gunSaat(bitis);
  return `${b.gun} ${b.saat} - ${e.gun === b.gun ? '' : `${e.gun} `}${e.saat}`;
}
