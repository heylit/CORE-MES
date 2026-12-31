import type { IadeKarariNedeni } from './sozlesme/siparis-iadesi.ts';

// 5818: müşteriden dönenin yerine açılacak emrin adedi. Pencere kişinin seçtiği karara göre gösterir, sunucu kilit altında aynı hesapla doğrular.
export interface IadeYerineHesabi {
  // Kalemin bütün iadelerinde yenisi gönderilecek adet ve siparişin göndereceği adede eklenen.
  gonderilecek: number; ek: number;
  // Sipariş adedi eksi emirlerinin ürününden giden; fazla gönderilmiş kalemde eksidir.
  bosluk: number;
  // Emrin ürünü yerine doğrudan siparişten giden.
  dogrudan: number;
  // Yerine açılmış emirlerin henüz gitmemiş adedi.
  emirdeki: number;
}
const yuvarla = (x: number): number => Math.round(x * 10_000) / 10_000;
const fark = (h: IadeYerineHesabi): number => yuvarla(Math.max(0, Math.min(h.gonderilecek, h.bosluk + h.ek) - h.dogrudan) - h.emirdeki);
export const iadeYerineEmriAdedi = (h: IadeYerineHesabi): number => Math.max(0, fark(h));
// Karar azaldığında emirlerin gerekenden çok getireceği adet; emir kendiliğinden iptal olmaz, kişiye yazılır.
export const iadeYerineEmriFazlasi = (h: IadeYerineHesabi): number => Math.max(0, -fark(h));

export interface SecilenKarar { gonderilecek: number; gonderilmeyecek: number; neden: IadeKarariNedeni | null }
const eki = (k: SecilenKarar): number => k.gonderilecek + (k.neden === 'fazla_gonderilmisti' ? k.gonderilmeyecek : 0);
// Bir iadenin kararı değişince kalemin hesabı.
export const karardanSonra = (h: IadeYerineHesabi, once: SecilenKarar, sonra: SecilenKarar): IadeYerineHesabi =>
  ({ ...h, gonderilecek: yuvarla(h.gonderilecek - once.gonderilecek + sonra.gonderilecek), ek: yuvarla(h.ek - eki(once) + eki(sonra)) });
