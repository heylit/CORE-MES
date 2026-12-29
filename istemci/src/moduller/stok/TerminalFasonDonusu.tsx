import type { AcikSiparisSatiri, FasonIsleriCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';

// 3388 a: depo terminalinde fason dönüşünün kuralları. Kural sunucudadır (stok servis/giris.ts fasonIsi, dis-akis.ts fasonIsindenDonus):
// dönen kart rotadaki seçimdir, parça karantinaya karar bekliyor girer ve GKK'ya düşer. Firmada kalandan çok dönen adet
// yazmadan önce sorulur (FasonFazlasiPenceresi).

export type FasonIsi = FasonIsleriCevabi['isler'][number];
export type FasonSecimi = 'dondu' | 'donmedi' | null;

// 5526: firmada muayenesi olan işte dönebilecek parça karara bağlanmış olandır.
export const firmadaKalan = (x: Pick<FasonIsi, 'gonderilen' | 'donen' | 'hurda' | 'muayene'>): number => (x.muayene ? x.muayene.kabul + x.muayene.ret : Math.max(0, x.gonderilen - x.donen - x.hurda));

export function fasonDonusGovdesi(satir: Pick<AcikSiparisSatiri, 'id' | 'malzemeId' | 'kalanMiktar'>, secim: 'dondu' | 'donmedi', is: FasonIsi | null, adet: string, farkliKartOnayi = false): MalKabulGovdesi {
  // Sunucudan gelen kalan miktar noktalı ondalıktır; elle girilen miktar gibi çözülmez.
  if (secim === 'donmedi') {
    return { tur: 'satin_alma', satirlar: [{ malzemeId: satir.malzemeId!, miktar: satir.kalanMiktar, siparisSatirId: satir.id }] };
  }
  return { tur: 'satin_alma', satirlar: [{ malzemeId: is!.donenKart.malzemeId, miktar: adet, parti: null, siparisSatirId: satir.id, fasonIsi: { isEmriId: is!.isEmriId }, ambalaj: null, ...(farkliKartOnayi ? { farkliKartOnayi: true } : {}) }] };
}
