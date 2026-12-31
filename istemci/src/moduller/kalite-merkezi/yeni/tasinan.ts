import type { Islem } from '#paylasilan/islemler.ts';
import { KOK_YOL, OLCU_ALETLERI_YOLU } from './sekmeler.ts';
import { YENI_KAYIT, type KmGecis, type KmGorunum } from './tipler.ts';

const ALET_KIMLIGI = /^kal-(\d+)$/;
const YETKILER = '/personel/sistem-yetkileri';
export const KALITE_KAYITLARI_YOLU = '/denetim/kalite-kayitlari';
export const FORM_BASLIGI_AYARI = '/ayarlar?bolum=kalite&konu=kalite-ortak-baslik';

// Kalite Merkezi'nden çıkan sayfaların eski adresi (5364): yer imi ve bağlantı yeni yerini açar. Bilinmeyen adreste undefined.
export function eskiAdresinYeri(gorunum: string | undefined, sorgu: string, gorur: (islem: Islem) => boolean): string | undefined {
  if (gorunum === 'kullanicilar') return gorur('kisiler.rol-yonet') ? YETKILER : KOK_YOL;
  if (gorunum === 'ayarlar') return gorur('ayarlar.yaz') ? FORM_BASLIGI_AYARI : KOK_YOL;
  if (gorunum === 'arsiv') return KOK_YOL;
  if (gorunum !== 'degisiklik-izi') return undefined;
  const ara = new URLSearchParams(sorgu).get('ara');
  return ara ? `${KALITE_KAYITLARI_YOLU}?ara=${encodeURIComponent(ara)}` : KALITE_KAYITLARI_YOLU;
}

// Kaydı başka adreste açılan görünümün oradaki yeri (4877); eski adres ve bağlantılar aynı kaydı açar. O yeri açamayan kişi yönlenmez,
// buradaki salt okunur görünümü kullanır. Ölçü aletinin ekranı kaydı `ac` ile değil kendi adres alanlarıyla açar (5679); aletle
// eşleşmeyen eski cihazın kaydı görünümün kendisindedir.
export function tasinanYer(gorunum: KmGorunum, gecis: KmGecis | null, gorur: (islem: Islem) => boolean): string | null {
  if (gorunum !== 'cihazlar' || !gorur('sayfa.kalibrasyon') || gecis?.ac === undefined) return null;
  if (gecis.ac === YENI_KAYIT) return `${OLCU_ALETLERI_YOLU}?yeni=1`;
  const alet = ALET_KIMLIGI.exec(gecis.ac)?.[1];
  return alet === undefined ? null : `${OLCU_ALETLERI_YOLU}?alet=${alet}`;
}
