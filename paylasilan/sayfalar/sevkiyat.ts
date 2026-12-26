import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const SEVKIYAT_SAYFALARI = [
  { yol: '/sevkiyat', islem: 'sayfa.sevkiyat', baslik: 'Sevkiyat', simge: 'route', grup: 'Planlama', sira: 50 },
] as const satisfies readonly SayfaTanimi[];

// 4085 a: satın alma ve mal kabulle aynı kalıp; planlama (talep, plan, onay) ile depo (yükleme) ayrı gruptadır. Planlama bölümleri
// sayfayı gören herkese açıktır (okuyan da görür); yazma uçta ayrıca sevkiyat işlemlerini ister. Yükleme depo çıkışı ister.
// 5104: şeritte her gün açılan üç sayfa durur; seyrek açılanlar (gizli) sayfadaki "Diğer" menüsündedir.
export const SEVKIYAT_IKINCI_MENU = {
  kok: '/sevkiyat',
  baslik: 'Sevkiyat',
  simge: 'route',
  gruplar: [
    { baslik: 'Planlama', maddeler: [
      { anahtar: 'tum-isler', baslik: 'Sevkiyat işleri', yol: '/sevkiyat/tum-isler', simge: 'layers', islem: 'sayfa.sevkiyat' },
      { anahtar: 'gunluk', baslik: 'Hafta', yol: '/sevkiyat/hafta', simge: 'calendar', islem: 'sayfa.sevkiyat' },
      { anahtar: 'tek-rota', baslik: 'Rota hesapla', yol: '/sevkiyat/tek-rota', simge: 'target', islem: 'sayfa.sevkiyat', gizli: true },
    ] },
    { baslik: 'Depo', maddeler: [
      { anahtar: 'yukleme', baslik: 'Yükleme', yol: '/sevkiyat/yukleme', simge: 'upload', islem: 'stok.cikis' },
    ] },
    { baslik: 'Tanımlar', maddeler: [
      { anahtar: 'noktalar', baslik: 'Noktalar', yol: '/sevkiyat/noktalar', simge: 'flag', islem: 'sayfa.sevkiyat', gizli: true },
      { anahtar: 'araclar', baslik: 'Araçlar', yol: '/sevkiyat/araclar', simge: 'truck', islem: 'sayfa.sevkiyat', gizli: true },
      { anahtar: 'kontrol-listesi', baslik: 'Kontrol listesi', yol: '/sevkiyat/kontrol-listesi', simge: 'clipboard-check', islem: 'sayfa.sevkiyat', gizli: true },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
