import type { FormDuzeni } from './KayitFormu.tsx';

// İşe alım, eğitim ve performans formlarının kartları (5502): üstte kaydı açmaya yeten alanlar, kalanı kendi bölümünün bölmesinde.

export const PERFORMANS_DUZENI: FormDuzeni = {
  simge: 'gauge',
  kartlar: [{ simge: 'gauge', baslik: 'Değerlendirme', alanlar: ['empId', 'donem', 'degerlendirenId', 'tarih', 'skorlar'] }],
  bolmeAdi: { '': 'Hedefler ve notlar' },
  ozet: ['empId', 'donem', 'degerlendirenId', 'skorlar'],
  sonuc: (m) => m('empId') ?? 'Çalışan seçilmedi',
};

export const EGITIM_DUZENI: FormDuzeni = {
  simge: 'calendar',
  kartlar: [{ simge: 'calendar', baslik: 'Eğitim', alanlar: ['ad', 'tur', 'tarih', 'durum', 'kurum', 'katilimcilar'] }],
  bolmeAdi: { '': 'Süre, maliyet ve belge' },
  ozet: ['ad', 'tur', 'tarih', 'durum', 'katilimcilar'],
  sonuc: (m) => m('ad') ?? 'Eğitim adı yazılmadı',
};

export const POZISYON_DUZENI: FormDuzeni = {
  simge: 'id-card',
  kartlar: [{ simge: 'id-card', baslik: 'Kadro', alanlar: ['baslik', 'isMerkeziId', 'departmanId', 'adet', 'gerekce', 'durum', 'sonBasvuru'] }],
  bolmeAdi: { Kadro: 'Kadro ayrıntısı' },
  ozet: ['baslik', 'isMerkeziId', 'departmanId', 'adet', 'durum', 'sonBasvuru'],
  sonuc: (m) => m('baslik') ?? 'Pozisyon adı yazılmadı',
};

const adSoyad = (m: (k: string) => string | null): string => [m('ad'), m('soyad')].filter((x) => x !== null).join(' ') || 'Ad yazılmadı';
export const ADAY_DUZENI: FormDuzeni = {
  simge: 'user-plus',
  kartlar: [{ simge: 'user', baslik: 'Aday', alanlar: ['ad', 'soyad', 'jobId', 'eposta', 'telefon', 'kaynak', 'asama', 'kvkk'] }],
  bolmeAdi: { Aday: 'Başvuru ayrıntısı' },
  ozet: ['ad', 'soyad', 'jobId', 'asama', 'kvkk'],
  sonuc: adSoyad,
};

export const GORUSME_DUZENI: FormDuzeni = {
  simge: 'calendar',
  kartlar: [{ simge: 'calendar', baslik: 'Görüşme', alanlar: ['candId', 'tur', 'tarih', 'saat', 'sure', 'sekil', 'durum', 'yer'] }],
  bolmeAdi: { Planlama: 'Kimler görüşecek' },
  ucte: ['tarih', 'saat', 'sure'],
  ozet: ['candId', 'tur', 'tarih', 'saat', 'gorusmeciler'],
  sonuc: (m) => [m('tarih'), m('saat')].filter((x) => x !== null).join(', ') || 'Tarih seçilmedi',
};
