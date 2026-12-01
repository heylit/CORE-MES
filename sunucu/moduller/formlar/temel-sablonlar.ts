import { sablonIcerigiSemasi, type SablonIcerigi } from '#paylasilan/sozlesme/formlar.ts';

// 4102-4: yeni form boş kâğıt yerine bir form ailesinin iskeletinden başlayabilir. Aileler şirket formlarındaki
// sık düzenlerdir (tutanak, talep, kontrol listesi, değerlendirme, takip çizelgesi, ölçüm raporu, toplantı kararı, talimat).
// İçerik örnektir: yalnız başlık ve öğe düzeni verir, gerçek ad ya da veri taşımaz. Doğrulama yükleme anında yapılır.
export interface TemelSablon { anahtar: string; ad: string; aciklama: string; yon: 'dikey' | 'yatay'; icerik: SablonIcerigi }

const ham = [
  {
    anahtar: 'tutanak', ad: 'Tutanak', aciklama: 'Olay, tespit ve imzalar', yon: 'dikey',
    icerik: { ogeler: [
      { anahtar: 'tarih', baslik: 'Tarih', tur: 'alan', tip: 'tarih', zorunlu: true, yarim: true },
      { anahtar: 'yer', baslik: 'Yer', tur: 'alan', tip: 'metin', yarim: true },
      { anahtar: 'konu', baslik: 'Konu', tur: 'alan', tip: 'metin', zorunlu: true },
      { anahtar: 'tespit', baslik: 'Tespitler', tur: 'alan', tip: 'cok-satir', zorunlu: true },
      { anahtar: 'ekler', baslik: 'Ekler', tur: 'ek' },
      { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: ['Tutanağı tutan', 'Tanık', 'Bölüm sorumlusu'] },
    ] },
  },
  {
    anahtar: 'talep', ad: 'Talep formu', aciklama: 'Talep eden, gerekçe ve onay', yon: 'dikey',
    icerik: { ogeler: [
      { anahtar: 'talep-bilgisi', baslik: 'Talep bilgisi', tur: 'bolum-basligi' },
      { anahtar: 'tarih', baslik: 'Talep tarihi', tur: 'alan', tip: 'tarih', zorunlu: true, yarim: true },
      { anahtar: 'talep-eden', baslik: 'Talep eden', tur: 'bagli-alan', kaynak: 'kisi', zorunlu: true, yarim: true },
      { anahtar: 'konu', baslik: 'Talep konusu', tur: 'alan', tip: 'metin', zorunlu: true },
      { anahtar: 'gerekce', baslik: 'Gerekçe', tur: 'alan', tip: 'cok-satir', zorunlu: true },
      { anahtar: 'degerlendirme', baslik: 'Değerlendirme', tur: 'bolum-basligi' },
      { anahtar: 'karar', baslik: 'Karar', tur: 'alan', tip: 'secim', secenekler: ['Uygun', 'Uygun değil', 'Ertelendi'] },
      { anahtar: 'aciklama', baslik: 'Açıklama', tur: 'alan', tip: 'cok-satir' },
      { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: ['Talep eden', 'Birim yöneticisi', 'Onaylayan'] },
    ] },
  },
  {
    anahtar: 'kontrol-listesi', ad: 'Kontrol listesi', aciklama: 'Uygun / uygun değil maddeleri', yon: 'dikey',
    icerik: { ogeler: [
      { anahtar: 'tarih', baslik: 'Kontrol tarihi', tur: 'alan', tip: 'tarih', zorunlu: true, yarim: true },
      { anahtar: 'kontrol-eden', baslik: 'Kontrol eden', tur: 'bagli-alan', kaynak: 'kisi', zorunlu: true, yarim: true },
      { anahtar: 'maddeler', baslik: 'Kontrol maddeleri', tur: 'kontrol-maddeleri', maddeler: ['ORN-Madde 1', 'ORN-Madde 2', 'ORN-Madde 3'], udVar: true },
      { anahtar: 'notlar', baslik: 'Notlar', tur: 'alan', tip: 'cok-satir' },
      { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: ['Kontrol eden', 'Onaylayan'] },
    ] },
  },
  {
    anahtar: 'degerlendirme', ad: 'Değerlendirme formu', aciklama: 'Ağırlıklı puan tablosu', yon: 'dikey',
    icerik: { ogeler: [
      { anahtar: 'donem', baslik: 'Değerlendirme dönemi', tur: 'alan', tip: 'metin', zorunlu: true, yarim: true },
      { anahtar: 'tarih', baslik: 'Tarih', tur: 'alan', tip: 'tarih', zorunlu: true, yarim: true },
      { anahtar: 'puan', baslik: 'Puanlama', tur: 'puan-tablosu', olcek: 5, esik: 3, olcutler: [
        { ad: 'ORN-Ölçüt 1', agirlik: 3 }, { ad: 'ORN-Ölçüt 2', agirlik: 2 }, { ad: 'ORN-Ölçüt 3', agirlik: 1 },
      ] },
      { anahtar: 'gorus', baslik: 'Değerlendiren görüşü', tur: 'alan', tip: 'cok-satir' },
      { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: ['Değerlendiren', 'Onaylayan'] },
    ] },
  },
  {
    anahtar: 'takip-cizelgesi', ad: 'Takip çizelgesi', aciklama: 'Yatay sayfada satır satır kayıt', yon: 'yatay',
    icerik: { ogeler: [
      { anahtar: 'donem', baslik: 'Dönem', tur: 'alan', tip: 'metin', yarim: true },
      { anahtar: 'sorumlu', baslik: 'Sorumlu', tur: 'bagli-alan', kaynak: 'kisi', yarim: true },
      { anahtar: 'cizelge', baslik: 'Çizelge', tur: 'tablo', satirEnCok: 31, sutunlar: [
        { ad: 'Tarih', tur: 'tarih' }, { ad: 'Saat', tur: 'metin' }, { ad: 'Değer', tur: 'sayi' }, { ad: 'Açıklama', tur: 'metin' }, { ad: 'Paraf', tur: 'metin' },
      ] },
    ] },
  },
  {
    anahtar: 'olcum-raporu', ad: 'Muayene / ölçüm raporu', aciklama: 'Nominal, tolerans ve ölçülen değer', yon: 'dikey',
    icerik: { ogeler: [
      { anahtar: 'malzeme', baslik: 'Malzeme', tur: 'bagli-alan', kaynak: 'malzeme', zorunlu: true, yarim: true },
      { anahtar: 'miktar', baslik: 'Kontrol edilen miktar', tur: 'alan', tip: 'sayi', birim: 'adet', yarim: true },
      { anahtar: 'olcum', baslik: 'Ölçüm sonuçları', tur: 'tablo', satirEnCok: 50, sutunlar: [
        { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt tol.', tur: 'alt-tolerans' }, { ad: 'Üst tol.', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
      ] },
      { anahtar: 'sonuc', baslik: 'Sonuç', tur: 'alan', tip: 'secim', zorunlu: true, secenekler: ['Kabul', 'Şartlı kabul', 'Red'] },
      { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: ['Ölçen', 'Kalite onayı'] },
    ] },
  },
  {
    anahtar: 'toplanti-karari', ad: 'Toplantı / karar formu', aciklama: 'Gündem, kararlar ve faaliyetler', yon: 'dikey',
    icerik: { ogeler: [
      { anahtar: 'tarih', baslik: 'Toplantı tarihi', tur: 'alan', tip: 'tarih', zorunlu: true, yarim: true },
      { anahtar: 'yer', baslik: 'Yer', tur: 'alan', tip: 'metin', yarim: true },
      { anahtar: 'katilimcilar', baslik: 'Katılımcılar', tur: 'alan', tip: 'cok-satir' },
      { anahtar: 'gundem', baslik: 'Gündem', tur: 'alan', tip: 'cok-satir', zorunlu: true },
      { anahtar: 'karar', baslik: 'Karar', tur: 'alan', tip: 'secim', secenekler: ['Devam', 'Devam etme', 'Koşullu devam'] },
      { anahtar: 'faaliyetler', baslik: 'Faaliyetler', tur: 'faaliyet-tablosu' },
      { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: ['Toplantı sorumlusu', 'Onaylayan'] },
    ] },
  },
  {
    anahtar: 'talimat', ad: 'Talimat / beyan', aciklama: 'Sabit metin ve okudum-anladım imzası', yon: 'dikey',
    icerik: { ogeler: [
      { anahtar: 'amac', baslik: 'Amaç', tur: 'sabit-metin', metin: 'ORN-Bu talimatın amacı ve kapsamı buraya yazılır.' },
      { anahtar: 'uygulama', baslik: 'Uygulama', tur: 'sabit-metin', metin: 'ORN-Adımlar ve sorumluluklar buraya yazılır.' },
      { anahtar: 'okuyan', baslik: 'Okuyan', tur: 'bagli-alan', kaynak: 'kisi', zorunlu: true, yarim: true },
      { anahtar: 'tarih', baslik: 'Tarih', tur: 'alan', tip: 'tarih', zorunlu: true, yarim: true },
      { anahtar: 'imzalar', baslik: 'İmzalar', tur: 'imza-kutulari', roller: ['Okudum, anladım', 'Bölüm sorumlusu'] },
    ] },
  },
] as const;

export const TEMEL_SABLONLAR: readonly TemelSablon[] = ham.map((t) => ({ ...t, icerik: sablonIcerigiSemasi.parse(t.icerik) }));

export const temelSablon = (anahtar: string): TemelSablon | null => TEMEL_SABLONLAR.find((t) => t.anahtar === anahtar) ?? null;
