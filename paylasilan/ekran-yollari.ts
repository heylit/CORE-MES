import { IKINCI_MENULER, SAYFALAR, menudeGorunur } from './sayfalar.ts';
import type { IkinciMenuTanimi } from './sayfa-tanimi.ts';

// Ekranların yol kalıpları (kart 5110): hata kaydına adres değil kalıp girer, adresteki kimlik ve ad girmez. Menüdeki ve ikinci
// menüdeki ekranlar kendi tanımlarından gelir; burada yalnız menüde olmayan rotalar durur. Rotaların hepsinin burada bulunduğunu
// `istemci/src/ortak/rota/ekran-yollari.test.ts` denetler.
const MENUDE_OLMAYAN_YOLLAR: readonly string[] = [
  '/adim-durumu/kartsiz-izin/:id',
  '/akis/:id',
  '/arkon/:sayfa', '/arkon/:sayfa/:kimlik', '/arkon/anomali', '/arkon/bakim', '/arkon/eski', '/arkon/eski/:sayfa', '/arkon/eski/:sayfa/:kimlik',
  '/arkon/hazirlik-matrisi', '/arkon/kalite', '/arkon/pano', '/arkon/planlama', '/arkon/tmi-yansimalari',
  '/ayarlar/bildirim-yonetimi', '/ayarlar/sayfa-yetkileri', '/ayarlar/yetkiler',
  '/bildirim-merkezi/arsiv', '/bildirim-merkezi/cihaz', '/bildirim-merkezi/eposta', '/bildirim-merkezi/gecikenlerim', '/bildirim-merkezi/hazirla',
  '/bildirim-merkezi/kademeli-uyari', '/bildirim-merkezi/tercihler',
  '/cizimler/3b-model', '/cizimler/arsiv', '/cizimler/belge/:id', '/cizimler/belge/:id/duzenle/:revizyonId', '/cizimler/diger', '/cizimler/digerleri',
  '/cizimler/fotograf', '/cizimler/irsaliye', '/cizimler/kroki', '/cizimler/makine', '/cizimler/rapor', '/cizimler/sertifika', '/cizimler/teknik-resim',
  '/cnc-kurulum/aktar', '/cnc-kurulum/yeni', '/cnc-kurulum/yeni/:gorunum',
  '/degisiklik-yonetimi/degisiklikler/emirler/:id', '/degisiklik-yonetimi/degisiklikler/emirsiz/:id', '/degisiklik-yonetimi/degisiklikler/talepler/:id',
  '/degisiklik-yonetimi/emirler/:id', '/degisiklik-yonetimi/izlenebilirlik', '/degisiklik-yonetimi/konfigurasyon/:malzemeId',
  '/degisiklik-yonetimi/raporlar', '/degisiklik-yonetimi/talepler/:id',
  '/denetim-hazirlik/yeni', '/denetim-hazirlik/yeni/:gorunum',
  '/etiket-merkezi/bas', '/etiket-merkezi/baskilar', '/etiket-merkezi/deneme', '/etiket-merkezi/etiketler', '/etiket-merkezi/otomatik', '/etiket-merkezi/sablonlar',
  '/finans/kayitlar/fatura-eslemesi/:belgeId', '/finans/yeni', '/finans/yeni/:bolum',
  '/formlar/:id', '/formlar/belge/:id', '/formlar/kayitlar/:id', '/formlar/mevzuat/:id', '/formlar/tasarim/:id', '/formlar/yeni', '/formlar/yukle',
  '/geometri/:calisma',
  '/guvenlik', '/guvenlik/alarmlar', '/guvenlik/baglantilar', '/guvenlik/girisler', '/guvenlik/koruma', '/guvenlik/kurallar', '/guvenlik/oturumlar',
  '/guvenlik/reddedilen', '/guvenlik/yonetici-islemleri',
  '/ik-islemlerim/:gorunum', '/ik-islemlerim/:gorunum/:kimlik', '/ik-islemlerim/yeni', '/ik-islemlerim/yeni/:gorunum',
  '/ik-islemlerim/yeni/:gorunum/:kimlik',
  '/ik/:gorunum', '/ik/:gorunum/:kimlik', '/ik/pano', '/ik/yapilacaklar', '/ik/yeni', '/ik/yeni/:gorunum', '/ik/yeni/:gorunum/:kimlik',
  '/istasyonlar/:bolum',
  '/kalibrasyon', '/kalibrasyon/turler',
  '/kalite-merkezi/:gorunum',
  '/kuyruk/eski',
  '/logo-irsaliyeleri/:firma/:donem/:kayitNo',
  '/malzeme-izi/:id',
  '/malzemeler/:bolum', '/malzemeler/kart/:kimlik',
  '/musteri-tedarikci/fason', '/musteri-tedarikci/musteriler', '/musteri-tedarikci/tedarikciler',
  '/nizamiye/habersiz',
  '/ortak-dosyalar/hazir/:liste',
  '/plan/:gorunum', '/plan/analiz', '/plan/motor-ayarlari', '/plan/mrp', '/plan/plan-sagligi', '/plan/veri-sagligi',
  '/profil/bildirimler', '/profil/bildirimler/arsiv', '/profil/bildirimler/hazirla', '/profil/bildirimler/tercihler', '/profil/bildirimler/yayinlar',
  '/profil/gelenler', '/profil/mini-pano', '/profil/tanitim', '/profil/toplantilarim', '/profil/toplantilarim/:id',
  '/proje-gorevlerim/:gorevId', '/proje-gorevlerim/hazirlik-maddeleri',
  '/projeler/:id', '/projeler/:id/gorev-dagit', '/projeler/hazirlik-kademe', '/projeler/hazirlik-maddeleri', '/projeler/logodan-al',
  '/projeler/sablonlar',
  '/proses/kesme-degerleri', '/proses/operasyon-kurallari', '/proses/parca', '/proses/pfmea/yazdir', '/proses/sartnameler',
  '/proses/tanimlar/kesme-degerleri', '/proses/tanimlar/sartnameler',
  '/recete-rota/ayarlar', '/recete-rota/denge', '/recete-rota/fasonplan', '/recete-rota/giderler', '/recete-rota/items', '/recete-rota/kanban',
  '/recete-rota/kapanis', '/recete-rota/kapasite', '/recete-rota/kokpit', '/recete-rota/maliyet', '/recete-rota/malzplan', '/recete-rota/mesaiplan',
  '/recete-rota/ops', '/recete-rota/plan', '/recete-rota/planlama-yeni', '/recete-rota/planlama-yeni/:gorunum', '/recete-rota/planlanabilirlik',
  '/recete-rota/res', '/recete-rota/sartnameler', '/recete-rota/sevkiyat', '/recete-rota/stock', '/recete-rota/studio', '/recete-rota/terminler',
  '/recete-rota/ufuk', '/recete-rota/veri', '/recete-rota/yillik', '/recete-rota/ysiparis',
  '/rota/:urunId', '/rota/emirler', '/rota/kanban', '/rota/operator', '/rota/plan', '/rota/plan-studyosu',
  '/satin-alma/analiz', '/satin-alma/kg-fiyatlari', '/satin-alma/talepler/logodan-al', '/satin-alma/tedarik-terminleri',
  '/siparisler/:id', '/siparisler/:id/duzenle', '/siparisler/:id/yeni-surum', '/siparisler/logo/:logoKayitNo', '/siparisler/logodan-al',
  '/siparisler/rfq/:id', '/siparisler/rfq/:id/duzenle', '/siparisler/rfq/yeni', '/siparisler/teklifler/:id', '/siparisler/teklifler/:id/duzenle',
  '/siparisler/teklifler/:id/teklif-ver', '/siparisler/teklifler/logo/:logoKayitNo', '/siparisler/teklifler/yeni', '/siparisler/toplu-yukleme',
  '/siparisler/yeni',
  '/smartes/devreye-alma/:uretimEmriId',
  '/stok/acilis-sayimi', '/stok/aparatlar', '/stok/ayarlar', '/stok/baslangic-stogu', '/stok/defter-farklari', '/stok/depo-sevk',
  '/stok/depo/konumlar/:id', '/stok/depo/raflar/:id', '/stok/fisler/:id', '/stok/hareketler', '/stok/hazirlik', '/stok/hazirlik/:id',
  '/stok/istekler', '/stok/kesici-takimlar', '/stok/kimyasallar', '/stok/komut-karti', '/stok/kontrol', '/stok/konumlar', '/stok/konumlar/:id',
  '/stok/mal-kabul', '/stok/mal-kabul/:id', '/stok/malzeme-fisleri', '/stok/malzeme-fisleri/:id', '/stok/malzemeler/:id',
  '/stok/malzemeler/aparatlar', '/stok/malzemeler/kesici-takimlar', '/stok/malzemeler/kimyasallar', '/stok/okut', '/stok/okutarak-sayim',
  '/stok/raflar', '/stok/raflar/:id', '/stok/refakat-kartlari', '/stok/sahipsiz-statulu', '/stok/sayim-duzeltme', '/stok/sayim-onaylari',
  '/stok/sepet', '/stok/seri-listeler', '/stok/toplama', '/stok/toplama/:id', '/stok/yerlesim',
  '/takimhane/baslangic', '/takimhane/cikis-iade',
  '/toplantilar/:id', '/toplantilar/yeni',
  '/uretim-emirleri/:id',
  '/uretim-terminali/eski',
];

export const BILINMEYEN_EKRAN = 'bilinmeyen ekran';

const maddeler = (IKINCI_MENULER as readonly IkinciMenuTanimi[]).flatMap((m) => m.gruplar.flatMap((g) => g.maddeler))
  .flatMap((m) => [{ yol: m.yol as string, baslik: m.baslik }, ...(m.bolumler ?? []).map((b) => ({ yol: b.yol as string, baslik: b.baslik }))]);

const ADLAR = new Map<string, string>([
  ...maddeler.map((m) => [m.yol, m.baslik] as const),
  // Aynı yol hem ana menüde hem ikinci menüdeyse sayfanın kendi adı kalır.
  ...SAYFALAR.map((s) => [s.yol as string, s.baslik as string] as const),
  ['/', 'Ana sayfa'],
]);

const parcala = (yol: string): string[] => yol.split('/').filter((p) => p !== '');
const parametreMi = (parca: string): boolean => parca.startsWith(':');

interface Kalip { yol: string; parcalar: readonly string[] }
// İlk parçaya göre dizilir: ilk parça hiçbir rotada parametre değildir (kesif.ts YOL_BICIMI).
const kaliplar = new Map<string, Kalip[]>();
for (const yol of new Set([...ADLAR.keys(), ...MENUDE_OLMAYAN_YOLLAR])) {
  const parcalar = parcala(yol);
  const kok = parcalar[0] ?? '';
  kaliplar.set(kok, [...(kaliplar.get(kok) ?? []), { yol, parcalar }]);
}

// Sabit parça parametreden önce gelir: /siparisler/yeni, /siparisler/:id sayılmaz.
function dahaBelirli(a: Kalip, b: Kalip): number {
  for (const [i, p] of a.parcalar.entries()) {
    const fark = Number(parametreMi(p)) - Number(parametreMi(b.parcalar[i] ?? ''));
    if (fark !== 0) return fark;
  }
  return 0;
}

// Adresin ya da kalıbın bilinen kalıbı; tanınmayan adres içeriğiyle geçmez.
export function ekranKalibi(adres: string): string {
  const parcalar = parcala(adres.split(/[?#]/, 1)[0] ?? '');
  const uyan = (kaliplar.get(parcalar[0] ?? '') ?? [])
    .filter((k) => k.parcalar.length === parcalar.length && k.parcalar.every((p, i) => parametreMi(p) || p === parcalar[i]));
  return uyan.sort(dahaBelirli)[0]?.yol ?? BILINMEYEN_EKRAN;
}

// Ekranın adı; kendi adı yoksa en yakın üst sayfanınki.
export function ekranAdi(kalip: string): string {
  const parcalar = parcala(kalip);
  for (let n = parcalar.length; n > 0; n -= 1) {
    const ad = ADLAR.get(`/${parcalar.slice(0, n).join('/')}`);
    if (ad !== undefined) return ad;
  }
  return ADLAR.get(kalip) ?? 'Bilinmeyen ekran';
}

export interface MenuSayfasi { yol: string; ad: string; yer: string; ana: boolean }

// Kişinin menüden ya da sekmeden ulaştığı ekranlar, menü sırasıyla. Menüde gizli sayfa ve onun menüsü girmez: bağlantısı yoktur. Adresi
// yalnız sorguyla ayrılan sekme de girmez: açılış kaydı sorguyu tutmadığı için açılıp açılmadığı bilinemez.
export const MENU_SAYFALARI: readonly MenuSayfasi[] = (() => {
  const sonuc = new Map<string, MenuSayfasi>();
  const ekle = (s: MenuSayfasi): void => { if (!s.yol.includes('?') && !sonuc.has(s.yol)) sonuc.set(s.yol, s); };
  for (const s of SAYFALAR.filter(menudeGorunur)) {
    ekle({ yol: s.yol, ad: s.baslik, yer: s.grup, ana: true });
    for (const m of (IKINCI_MENULER as readonly IkinciMenuTanimi[]).filter((t) => t.kok === s.yol).flatMap((t) => t.gruplar.flatMap((g) => g.maddeler))) {
      ekle({ yol: m.yol, ad: m.baslik, yer: s.baslik, ana: false });
      for (const b of m.bolumler ?? []) ekle({ yol: b.yol, ad: b.baslik, yer: `${s.baslik} > ${m.baslik}`, ana: false });
    }
  }
  return [...sonuc.values()];
})();
