// Sevkiyat: bekleme listesindeki kaydın formsuz işe çevrilme gövdesi. İstemcinin Hazırla adımı ve sunucunun "plana al" komutu (4316)
// aynı kuralı kullanır: noktası belli kayıt işe çevrilir (yük bilinmez ve boş kalır; paleti planlayıcı durakta girer); noktasız kayıt çevrilmez.
import type { Bekleyen, IsGovdesi } from './sozlesme/sevkiyat.ts';

// 5681: tek istekte basılan sevk formuna giren en çok kalem (sözleşme ve tablodaki toplu düğme).
export const SEVK_FORMU_KALEM_EN_COK = 100;

const ONDALIK = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
export const sayiMetni = (deger: number | string): string => ONDALIK.format(Number(deger));
// Kalemin miktarı kartın birimiyle (30 kg); birimi bilinmeyen kalem adet sayılır.
export const miktarMetni = (adet: number | string, birim: string | null): string => `${sayiMetni(adet)} ${birim?.trim() || 'adet'}`;
export const bekleyenBasligi = (b: Bekleyen): string => b.malzemeAd ?? b.aciklama ?? (b.malzemeNo === null ? 'Malzeme' : `Malzeme ${String(b.malzemeNo)}`);

export function hizliIsGovdesi(b: Bekleyen, tarih: string): IsGovdesi | null {
  if (b.noktaId === null) return null;
  const gidis = b.yon === 'gidis';
  return {
    tarih, tur: gidis ? 'teslimat' : 'alim', alisNoktasiId: gidis ? null : b.noktaId, birakisNoktasiId: gidis ? b.noktaId : null,
    agirlikKilogram: null, paletSayisi: null, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null,
    belgeNo: null, aciklama: [bekleyenBasligi(b), b.adet === null ? null : miktarMetni(b.adet, b.birim), b.emirNo ?? b.talepNo].filter(Boolean).join(' · ') || null, sabitAracId: null,
  };
}
