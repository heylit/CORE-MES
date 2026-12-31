import type { Islem } from './islemler.ts';
import { numaraAnahtari } from './sozlesme/yonetim-belgesi-sabitleri.ts';
import { KAPANAN_KALITE_FORMLARI } from './kapanan-kalite-formlari.ts';

// 5680: sistemin kendi ekranında doldurulan formlar. Formlar Merkezi bunları şirketin dosyalarıyla aynı listede gösterir ve kodlarını yeni belgeye
// vermez. Şirketin kendi dosyası `anahtar` ile bağlanır; bağlı form ve dosyası tek satırdır. Kodsuz form kendi kodunu bağlanan dosyadan alır.
export interface SistemFormu { anahtar: string; kod: string | null; ad: string; bolum: 'kalite' | 'satin-alma' | 'satis'; yer: string; yol: `/${string}`; islem: Islem }

const GKK = { bolum: 'kalite', yer: 'Kalite Merkezi, Giriş kontrolü', yol: '/kalite-merkezi/giris-kontrolu', islem: 'kalite-merkezi.onayla' } as const;
const FORMLAR = { bolum: 'kalite', yer: 'Kalite Merkezi, Kayıtlar', yol: '/kalite-merkezi/formlar', islem: 'kalite-merkezi.oku' } as const;
const kalite = (yer: string, yol: `/kalite-merkezi/${string}`) => ({ bolum: 'kalite', yer: `Kalite Merkezi, ${yer}`, yol, islem: 'kalite-merkezi.oku' }) as const;
const kapanan = (kod: keyof typeof KAPANAN_KALITE_FORMLARI) => { const k = KAPANAN_KALITE_FORMLARI[kod]; return { bolum: 'kalite', yer: k.yer, yol: k.yol, islem: k.islem } as const; };

export const SISTEM_FORMLARI = [
  { anahtar: 'GKK-01', kod: 'GKK-01', ad: 'Hammadde giriş kontrolü', ...GKK },
  { anahtar: 'GKK-02', kod: 'GKK-02', ad: 'Yarı mamul giriş kontrolü', ...GKK },
  { anahtar: 'GKK-03', kod: 'GKK-03', ad: 'Mamul ve satın alınan parça giriş kontrolü', ...GKK },
  { anahtar: 'GKK-04', kod: 'GKK-04', ad: 'Sarf ve yardımcı malzeme giriş kontrolü', ...GKK },
  { anahtar: 'KF-01', kod: 'KF-01', ad: 'Uygunsuzluk raporu (NCR)', ...kalite('Uygunsuzluk', '/kalite-merkezi/uygunsuzluklar') },
  { anahtar: 'KF-02', kod: 'KF-02', ad: '8D düzeltici faaliyet raporu', ...kalite('Uygunsuzluk', '/kalite-merkezi/dof') },
  { anahtar: 'KF-03', kod: 'KF-03', ad: 'Giriş muayene raporu', ...kalite('Kayıtlar', '/kalite-merkezi/biten-muayeneler') },
  { anahtar: 'KF-04', kod: 'KF-04', ad: 'İlk parça muayene raporu (FAI)', ...kalite('Kayıtlar', '/kalite-merkezi/biten-muayeneler') },
  { anahtar: 'KF-05', kod: 'KF-05', ad: 'Proses / final muayene raporu', ...kalite('Kayıtlar', '/kalite-merkezi/biten-muayeneler') },
  { anahtar: 'KF-06', kod: 'KF-06', ad: 'Cihaz kayıt ve kalibrasyon kartı', ...kalite('Ölçü aletleri', '/kalite-merkezi/cihazlar') },
  { anahtar: 'KF-07', kod: 'KF-07', ad: 'Tedarikçi değerlendirme kartı', ...kalite('Göstergeler', '/kalite-merkezi/tedarikciler') },
  { anahtar: 'KF-08', kod: 'KF-08', ad: 'FOD kontrol listesi', ...FORMLAR },
  { anahtar: 'KF-09', kod: 'KF-09', ad: 'Sahte parça önleme kontrol listesi', ...FORMLAR },
  { anahtar: 'KF-10', kod: 'KF-10', ad: 'Konfigürasyon değişiklik talebi (ECR)', ...kapanan('KF-10') },
  { anahtar: 'KF-12', kod: 'KF-12', ad: 'Numune alma planı ve lot kabul kaydı', ...kalite('Lot kabul (AQL)', '/kalite-merkezi/lot-kabul') },
  { anahtar: 'KF-13', kod: 'KF-13', ad: 'MRB karar formu', ...kapanan('KF-13') },
  { anahtar: 'KF-14', kod: 'KF-14', ad: 'Sapma / feragat talebi', ...FORMLAR },
  { anahtar: 'KF-15', kod: 'KF-15', ad: 'Müşteri şikâyeti formu', ...FORMLAR },
  { anahtar: 'KF-16', kod: 'KF-16', ad: 'Proses denetim kontrol listesi', ...FORMLAR },
  { anahtar: 'KF-17', kod: 'KF-17', ad: 'Tedarikçi denetim kontrol listesi', ...FORMLAR },
  { anahtar: 'KF-19', kod: 'KF-19', ad: 'Ürün durum etiketi', ...kapanan('KF-19') },
  { anahtar: 'KF-20', kod: 'KF-20', ad: 'Uygunluk sertifikası (CoC)', ...kapanan('KF-20') },
  { anahtar: 'KF-21', kod: 'KF-21', ad: 'Kontrol planı', ...kapanan('KF-21') },
  { anahtar: 'teklif-talep', kod: null, ad: 'Teklif talep formu', bolum: 'satin-alma', yer: 'Satın Alma, Talepler', yol: '/satin-alma/talepler', islem: 'sayfa.satin-alma' },
  { anahtar: 'siparis-emri', kod: null, ad: 'Satın alma sipariş emri', bolum: 'satin-alma', yer: 'Satın Alma, Siparişler', yol: '/satin-alma/siparisler', islem: 'sayfa.satin-alma' },
  { anahtar: 'satis-teklifi', kod: null, ad: 'Satış teklifi', bolum: 'satis', yer: 'Satış siparişleri', yol: '/siparisler', islem: 'sayfa.siparisler' },
] as const satisfies readonly SistemFormu[];
export type SistemFormuAnahtari = (typeof SISTEM_FORMLARI)[number]['anahtar'];
export const SISTEM_FORMU_ANAHTARLARI = SISTEM_FORMLARI.map((f) => f.anahtar) as [SistemFormuAnahtari, ...SistemFormuAnahtari[]];

const KODLAR: ReadonlySet<string> = new Set(SISTEM_FORMLARI.flatMap((f) => (f.kod === null ? [] : [numaraAnahtari(f.kod)])));
export const sistemKoduMu = (numara: string): boolean => KODLAR.has(numaraAnahtari(numara));

// Giriş kontrol formunun boş hâlini sunucu PDF olarak çizer (5677); ötekiler Kalite Merkezi'nin Kayıtlar sayfasında basılır.
// Oraya taşınmış (kapanan) formun ve ticari belgelerin boş hâli yoktur.
const gkkBosFormAdresi = (kod: string): string => `/api/kalite-merkezi/giris/bos-form/${encodeURIComponent(kod)}`;
export const bosFormYolu = (f: SistemFormu): string | null => {
  if (f.bolum !== 'kalite' || f.kod === null || Object.hasOwn(KAPANAN_KALITE_FORMLARI, f.kod)) return null;
  return f.yol === GKK.yol ? gkkBosFormAdresi(f.kod) : `/kalite-merkezi/kayitlar?form-ara=${encodeURIComponent(f.kod)}`;
};
