import { sistemAyariOku } from '../ayarlar/disari.ts';
import type { KopruIstemcisi, OkumaSonucu } from './kopru.ts';
import type { KopruSonucu } from './kurallar.ts';
import {
  degisebilirligiAyikla, siparisDegisirYolu, siparisGovdesi, siparisIptalYolu, siparisYolu, teklifDegisirYolu, teklifDurumYolu, TEKLIF_DURUMLARI, teklifGovdesi,
  teklifYolu,
} from './satis-degisiklik-sozlesmesi.ts';
import type { Degisebilirlik, SiparisDegisikligi, TeklifDegisikligi, TeklifDurumu } from './satis-degisiklik-sozlesmesi.ts';
import type { TxAcan } from './servis.ts';

// 4172-4 (EK 1 madde 3): Logo'ya gitmiş satış teklifi ve siparişinde değişiklik, teklif durumu ve sipariş iptali. Silme yoktur; iptal başlıkta
// CANCELLED, eksik sipariş satırı kapatılır. Her gönderim "Logo bağlantısı", "Logo: satış gönderimi" ve kendi anahtarıyla açılır; hepsi kapalı
// gelir. Yazmayı yardımcı Logo Objects ile yapar ve SQL ile geri okur; geri okuma tutmazsa yardımcı reddeder. Siparişler modülünün bu işlevleri
// çağırması (ekrandaki değişiklik, iptal, teklif reddi) ayrı iştir; o gelene kadar akışlar 'baglanmadi'.
export const SATIS_DEGISIKLIK_AYARI = 'logo.satis-degisiklik-gonderimi';
export const TEKLIF_KAPATMA_AYARI = 'logo.teklif-kapatma-gonderimi';
export const SATIS_IPTAL_AYARI = 'logo.satis-siparisi-iptal-gonderimi';
type Anahtar = typeof SATIS_DEGISIKLIK_AYARI | typeof TEKLIF_KAPATMA_AYARI | typeof SATIS_IPTAL_AYARI;

export type SatisGonderimKapali = { tur: 'kapali' | 'ortam-degiskeni-yok'; ileti: string };

const KAPALI_ILETISI: Record<Anahtar, string> = {
  [SATIS_DEGISIKLIK_AYARI]: 'Logo\'ya satış teklifi ve siparişi değişiklik gönderimi Sistem Ayarları\'nda kapalı.',
  [TEKLIF_KAPATMA_AYARI]: 'Logo\'ya satış teklifi kapatma gönderimi Sistem Ayarları\'nda kapalı.',
  [SATIS_IPTAL_AYARI]: 'Logo\'ya satış siparişi iptal gönderimi Sistem Ayarları\'nda kapalı.',
};

async function kapi(vt: TxAcan, kopru: KopruIstemcisi | null, anahtar: Anahtar): Promise<KopruIstemcisi | SatisGonderimKapali> {
  const acik = await vt.tx(async (db) => (await sistemAyariOku(db, 'logo.baglanti')) === true
    && (await sistemAyariOku(db, 'logo.satis-gonderimi')) === true && (await sistemAyariOku(db, anahtar)) === true);
  if (!acik) return { tur: 'kapali', ileti: KAPALI_ILETISI[anahtar] };
  if (kopru === null) return { tur: 'ortam-degiskeni-yok', ileti: 'Logo bağlantı bilgileri sunucuda tanımlı değil; sistem yöneticisine haber verin.' };
  return kopru;
}

// Onaylanmadı (2) teklifi kapatmaktır: teklif-kapatma anahtarıyla. Öteki durumlar değişiklik anahtarıyla.
export async function teklifDurumuGonder(vt: TxAcan, kopru: KopruIstemcisi | null, logoRef: number, durum: TeklifDurumu): Promise<KopruSonucu | SatisGonderimKapali> {
  const k = await kapi(vt, kopru, durum === 'onaylanmadi' ? TEKLIF_KAPATMA_AYARI : SATIS_DEGISIKLIK_AYARI);
  if ('tur' in k) return k;
  return (await k.ekYaz('POST', teklifDurumYolu(logoRef), { status: TEKLIF_DURUMLARI[durum] })).sonuc;
}

// Kayıt Logo'da yoksa veri null.
export async function teklifDegisebilirligiOku(vt: TxAcan, kopru: KopruIstemcisi | null, logoRef: number): Promise<OkumaSonucu<Degisebilirlik | null> | SatisGonderimKapali> {
  const k = await kapi(vt, kopru, SATIS_DEGISIKLIK_AYARI);
  if ('tur' in k) return k;
  return k.ekOku<Degisebilirlik | null>(teklifDegisirYolu(logoRef), degisebilirligiAyikla, null);
}

export async function siparisDegisebilirligiOku(vt: TxAcan, kopru: KopruIstemcisi | null, logoRef: number): Promise<OkumaSonucu<Degisebilirlik | null> | SatisGonderimKapali> {
  const k = await kapi(vt, kopru, SATIS_DEGISIKLIK_AYARI);
  if ('tur' in k) return k;
  return k.ekOku<Degisebilirlik | null>(siparisDegisirYolu(logoRef), degisebilirligiAyikla, null);
}

export async function teklifDegisikligiGonder(vt: TxAcan, kopru: KopruIstemcisi | null, logoRef: number, d: TeklifDegisikligi): Promise<KopruSonucu | SatisGonderimKapali> {
  const k = await kapi(vt, kopru, SATIS_DEGISIKLIK_AYARI);
  if ('tur' in k) return k;
  return (await k.ekYaz('PUT', teklifYolu(logoRef), teklifGovdesi(d))).sonuc;
}

export async function siparisDegisikligiGonder(vt: TxAcan, kopru: KopruIstemcisi | null, logoRef: number, d: SiparisDegisikligi): Promise<KopruSonucu | SatisGonderimKapali> {
  const k = await kapi(vt, kopru, SATIS_DEGISIKLIK_AYARI);
  if ('tur' in k) return k;
  return (await k.ekYaz('PUT', siparisYolu(logoRef), siparisGovdesi(d))).sonuc;
}

// Sevk ya da faturası olan sipariş iptal edilmez (yardımcı reddeder); kalan satırlar değişiklikle kapatılır.
export async function siparisIptaliGonder(vt: TxAcan, kopru: KopruIstemcisi | null, logoRef: number): Promise<KopruSonucu | SatisGonderimKapali> {
  const k = await kapi(vt, kopru, SATIS_IPTAL_AYARI);
  if ('tur' in k) return k;
  return (await k.ekYaz('POST', siparisIptalYolu(logoRef), {})).sonuc;
}
