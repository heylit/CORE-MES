// Sevkiyat aracının İdari İşler'deki karşılığı (5104 D6): serviste, görevde ya da pasif araca yeni iş verilmez; belge ve bakım uyarıdır.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import type { AraclarCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { aracSecenekleri, aracUygunluklari, type AracUygunlugu } from '../idari-isler/disari.ts';
import * as sorgu from './sorgular.ts';

export interface IdariDurum { engel: string | null; uyarilar: string[] }
type Bagli = Pick<sorgu.AracSatiri, 'id' | 'ad' | 'idariAracId'>;

const ENGEL_METNI = { pasif: "İdari İşler'de pasif", serviste: "İdari İşler'de serviste", gorevde: "İdari İşler'de o gün görevde" } as const;
const BELGE = { muayene: 'Muayenesi', sigorta: 'Sigortası' } as const;
export function idariDurum(u: AracUygunlugu): IdariDurum {
  return {
    engel: u.engel === null ? null : ENGEL_METNI[u.engel],
    uyarilar: u.uyarilar.map((x) => (x.tur === 'bakim'
      ? x.gecti ? 'Bakım kilometresi geçmiş' : `Bakımına ${String(x.kalanKm)} km kaldı`
      : x.gecti ? `${BELGE[x.tur]} geçmiş` : x.kalanGun === 0 ? `${BELGE[x.tur]} o gün bitiyor` : `${BELGE[x.tur]} ${String(x.kalanGun)} gün sonra bitiyor`)),
  };
}

// Eşlenmemiş araç haritada yoktur ve eskisi gibi seçilir.
export async function idariDurumlar(db: Db, araclar: readonly Bagli[], gun: string): Promise<Map<number, IdariDurum>> {
  const idler = araclar.flatMap((a) => (a.idariAracId === null ? [] : [a.idariAracId]));
  if (idler.length === 0) return new Map();
  const uygunluk = await aracUygunluklari(db, idler, gun, await sorgu.bugun(db));
  return new Map(araclar.flatMap((a) => { const u = uygunluk.get(a.idariAracId ?? 0); return u === undefined ? [] : [[a.id, idariDurum(u)] as const]; }));
}

export const aracKapaliIletisi = (ad: string, engel: string): string => `${ad} seçilemez: ${engel}.`;
export function aracAcikOlmali(arac: Bagli, durumlar: ReadonlyMap<number, IdariDurum>): void {
  const engel = durumlar.get(arac.id)?.engel ?? null;
  if (engel !== null) throw gecersiz(aracKapaliIletisi(arac.ad, engel));
}

export const idariAraclar = async (db: Db): Promise<NonNullable<AraclarCevabi['idariAraclar']>> => aracSecenekleri(db);

export async function bagDenetle(db: Db, idariAracId: number, kendiId: number | null): Promise<void> {
  const secilen = (await aracSecenekleri(db)).find((a) => a.id === idariAracId);
  if (secilen === undefined) throw dogrulama("İdari İşler'de böyle bir araç yok.", 'idariAracId');
  const tutan = await sorgu.idariAraciTutan(db, idariAracId, kendiId);
  if (tutan !== null) throw cakisma(`İdari İşler'deki ${secilen.plaka} zaten “${tutan}” aracına bağlı.`);
}
