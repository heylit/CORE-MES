import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Kalite Merkezi tek sayfadır (Kalite grubunda); görünümleri /kalite-merkezi/<görünüm> adresindedir.
// Şeritte altı bölüm görünür (4877, 5682). Bölümün öteki görünümleri gizli maddedir: adresi, yetkisi, aramadaki ve Yardım'daki yeri kalır; sayfa
// onları bölümün sekmesi olarak çizer (istemci/src/moduller/kalite-merkezi/yeni/sekmeler.ts). Grup başlığı bölümün adıdır.
// Ölçü aletlerini gören ama Kalite Merkezi'ni görmeyen kişiye sayfa yalnız o bölümle açılır (5679).
export const KALITE_MERKEZI_SAYFALARI = [
  { yol: '/kalite-merkezi', islem: 'sayfa.kalite-merkezi', veya: ['sayfa.kalibrasyon'], baslik: 'Kalite Merkezi', simge: 'check', grup: 'Kalite', sira: 5 },
] as const satisfies readonly SayfaTanimi[];

export const KALITE_MERKEZI_IKINCI_MENU = {
  kok: '/kalite-merkezi',
  baslik: 'Kalite Merkezi',
  simge: 'check',
  cerceveli: true,
  gruplar: [
    { baslik: 'İşler', maddeler: [
      { anahtar: 'today', baslik: 'İşler', yol: '/kalite-merkezi', simge: 'check', islem: 'kalite-merkezi.oku' },
      // 3117: GKK listesi GKK uçlarının işlemiyle görünür (yeni işlem açılmaz).
      { anahtar: 'gkk', baslik: 'Giriş kontrolü (GKK)', yol: '/kalite-merkezi/giris-kontrolu', simge: 'clipboard-check', islem: 'kalite-merkezi.onayla', gizli: true },
      { anahtar: 'hatali', baslik: 'Hatalı parçalar', yol: '/kalite-merkezi/hatali-parcalar', simge: 'alert', islem: 'kalite-merkezi.onayla', gizli: true },
      // 5515: sekme yalnız bakılacak iş varken ya da liste hesaplanamamışken çizilir.
      { anahtar: 'bakilacak', baslik: 'Bakılacak işler', yol: '/kalite-merkezi/bakilacak-isler', simge: 'alert', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'aql', baslik: 'Lot kabul (AQL)', yol: '/kalite-merkezi/lot-kabul', simge: 'scan', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'insp', baslik: 'Bekleyen muayeneler', yol: '/kalite-merkezi/muayeneler', simge: 'eye', islem: 'kalite-merkezi.oku', gizli: true },
    ] },
    // 5682: emrin kontrol planı, numune planı, ölçümü ve lot kararı tek yerdedir.
    { baslik: 'Üretim emirleri', maddeler: [
      { anahtar: 'emir', baslik: 'Üretim emirleri', yol: '/kalite-merkezi/is-emirleri', simge: 'list', islem: 'kalite-merkezi.oku' },
    ] },
    { baslik: 'Parça ve resim', maddeler: [
      { anahtar: 'parts', baslik: 'Parça ve resim', yol: '/kalite-merkezi/parcalar', simge: 'box', islem: 'kalite-merkezi.oku' },
      { anahtar: 'draw', baslik: 'Resim ve modeller', yol: '/kalite-merkezi/resimler', simge: 'cube', islem: 'kalite-merkezi.oku', gizli: true },
      // 3975-1: parça revizyonu başına PPAP dosyası (1 b Klasör, 2 a).
      { anahtar: 'ppap', baslik: 'PPAP dosyaları', yol: '/kalite-merkezi/ppap', simge: 'file', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'kutup', baslik: 'Teknik kütüphane', yol: '/kalite-merkezi/kutuphane', simge: 'layers', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'spc', baslik: 'Ölçüm analizi', yol: '/kalite-merkezi/olcum-analizi', simge: 'chart', islem: 'kalite-merkezi.oku', gizli: true },
    ] },
    { baslik: 'Uygunsuzluk', maddeler: [
      { anahtar: 'ncr', baslik: 'Uygunsuzluk', yol: '/kalite-merkezi/uygunsuzluklar', simge: 'alert', islem: 'kalite-merkezi.oku' },
      { anahtar: 'capa', baslik: 'DÖF / 8D', yol: '/kalite-merkezi/dof', simge: 'wrench', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'vir', baslik: 'VIR (müşteri onayı)', yol: '/kalite-merkezi/vir', simge: 'mail', islem: 'kalite-merkezi.oku', gizli: true },
    ] },
    // Kayıt kalibrasyon modülünündür: `sayfa.kalibrasyon` taşıyan onun ekranını, taşımayan salt okunur listeyi görür.
    { baslik: 'Ölçü aletleri', maddeler: [
      { anahtar: 'dev', baslik: 'Ölçü aletleri', yol: '/kalite-merkezi/cihazlar', simge: 'ruler', islem: 'kalite-merkezi.oku', veya: ['sayfa.kalibrasyon'] },
      { anahtar: 'dev-tur', baslik: 'Alet türleri', yol: '/kalite-merkezi/alet-turleri', simge: 'list', islem: 'sayfa.kalibrasyon', gizli: true },
    ] },
    { baslik: 'Kayıtlar ve raporlar', maddeler: [
      { anahtar: 'biten', baslik: 'Kayıtlar ve raporlar', yol: '/kalite-merkezi/biten-muayeneler', simge: 'file', islem: 'kalite-merkezi.oku' },
      { anahtar: 'belge', baslik: 'Belgeler', yol: '/kalite-merkezi/belgeler', simge: 'tag', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'forms', baslik: 'Formlar', yol: '/kalite-merkezi/formlar', simge: 'edit', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'sup', baslik: 'Tedarikçiler', yol: '/kalite-merkezi/tedarikciler', simge: 'truck', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'dash', baslik: 'Kalite göstergeleri', yol: '/kalite-merkezi/gostergeler', simge: 'gauge', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'iz', baslik: 'Değişiklik izi', yol: '/kalite-merkezi/degisiklik-izi', simge: 'eye', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'arsiv', baslik: 'Arşiv', yol: '/kalite-merkezi/arsiv', simge: 'down', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'users', baslik: 'Kullanıcılar', yol: '/kalite-merkezi/kullanicilar', simge: 'user', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'terim', baslik: 'Terimler', yol: '/kalite-merkezi/terimler', simge: 'search', islem: 'kalite-merkezi.oku', gizli: true },
      { anahtar: 'ayarlar', baslik: 'Ayarlar ve yedek', yol: '/kalite-merkezi/ayarlar', simge: 'gear', islem: 'kalite-merkezi.oku', gizli: true },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
