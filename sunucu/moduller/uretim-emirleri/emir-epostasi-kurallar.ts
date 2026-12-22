import { epostaGunu, epostaMiktari } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import type { EpostaEki } from '../bildirim/disari.ts';

// UE-EP-1 (4686): üretim emri açıldı ve tamamlandı e-postasının ayrıntısı. Müşteri adı ve tutar verilmez, sipariş numarası verilir. Emrin
// kendi teslimi yoksa bağlı sipariş kaleminin termini geçer; ikisi de yoksa tarih yazılmaz.
type Ayrinti = NonNullable<EpostaEki['ayrinti']>;
export interface EmirEpostaBilgisi { parcaNo: string; parcaAd: string; adet: number; teslim: string | null; siparisNo: string | null; siparisTermini: string | null; yapan: string | null }

const ortak = (e: EmirEpostaBilgisi) => ({ bagliKayit: e.siparisNo, sonTarih: e.teslim ?? e.siparisTermini, islemYapan: e.yapan });
const adet = (n: number): string => epostaMiktari(String(n), 'adet');
export const acilanEmirEpostasi = (e: EmirEpostaBilgisi): Ayrinti => ({
  ...ortak(e), kalemler: { basliklar: ['Parça', 'Miktar', 'Teslim'], satirlar: [{ kod: e.parcaNo, ad: e.parcaAd, hucreler: [adet(e.adet), epostaGunu(e.teslim ?? e.siparisTermini)] }] },
});
export const tamamlananEmirEpostasi = (e: EmirEpostaBilgisi, saglam: number): Ayrinti => ({
  ...ortak(e), kalemler: { basliklar: ['Parça', 'İstenen', 'Sağlam'], satirlar: [{ kod: e.parcaNo, ad: e.parcaAd, hucreler: [adet(e.adet), adet(saglam)] }] },
});
