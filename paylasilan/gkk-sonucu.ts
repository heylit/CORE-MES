import type { KmGirisKaydi, KmGkkKontrolu, KmGkkOlcumAleti, KmIadeKarari, KmIadeKararSatiri } from './sozlesme/kalite-merkezi.ts';

// GKK kaydından okunan sonuç ve ölçü metinleri; ekran ve PDF aynısını yazar.

type IadeSonucSatiri = Pick<KmIadeKararSatiri, 'karar' | 'miktar' | 'saglam'>;
// Listenin ve karar özetinin satırı aynı sonucu verir.
export type SonucGirdisi = Pick<KmGirisKaydi, 'kabulMiktar' | 'hataliMiktar' | 'karar'> & { iadeKarari?: KmGirisKaydi['iadeKarari'] | { ozet: string | null; satirlar: readonly IadeSonucSatiri[] } | null };
// 4892: adetli kararda stoktan çıkan (hurda, geri gönderme) ve depoda kalan ayrı ayrı bakılır; biri ötekini gizlemesin.
function iadeSonucu(kabul: string | null, l: readonly IadeSonucSatiri[]): GkkSonucu {
  const adet = (k: readonly KmIadeKarari[]): number => l.reduce((t, s) => t + (s.karar !== null && k.includes(s.karar) ? Number(s.miktar) : 0), 0);
  if (adet(['sartli_kabul']) > 0) return 'sartli';
  if (adet(['hurda', 'geri_gonder']) === 0) return 'kabul';
  return Number(kabul ?? 0) + adet(['kabul']) + l.reduce((t, s) => t + Number(s.saglam ?? 0), 0) > 0 ? 'kismi' : 'ret';
}

// Dört sonuç ayrı tutulmaz; kabul ve hatalı miktarıyla hatalının kararından çıkar (1251 a, 1252, 1253 a).
export type GkkSonucu = 'kabul' | 'kismi' | 'sartli' | 'ret';
export const SONUC_ADI: Record<GkkSonucu, string> = { kabul: 'Kabul', kismi: 'Kısmi kabul', sartli: 'Şartlı kabul', ret: 'Ret' };
export function gkkSonucu(k: SonucGirdisi): GkkSonucu | null {
  if (k.hataliMiktar === null) return null;
  if (Number(k.hataliMiktar) <= 0) return 'kabul';
  if (k.karar !== null && k.iadeKarari && k.iadeKarari.satirlar.length > 0) return iadeSonucu(k.kabulMiktar, k.iadeKarari.satirlar);
  if (k.karar === 'sartli_kabul') return 'sartli';
  if (k.karar === 'red') return Number(k.kabulMiktar ?? 0) > 0 ? 'kismi' : 'ret';
  if (k.karar === 'kabul') return 'kabul';
  return null;
}

// 4645: ölçüm satırının sınırdan sonucu. Ölçülen ve en az bir sınır sayıysa sınır dahil uygun, dışı uygun değil; biri sayı değilse
// null (kişi elle seçer). Virgül ondalık ayıracı kabul edilir.
const ondalik = (m: string | null | undefined): number | null => {
  const t = (m ?? '').trim().replace(',', '.');
  return /^[-+]?\d+(?:\.\d+)?$/.test(t) ? Number(t) : null;
};
export function olcumSinirSonucu(o: { alt: string; ust: string; olculen: string }): 'uygun' | 'uygun_degil' | null {
  const v = ondalik(o.olculen);
  const a = ondalik(o.alt);
  const u = ondalik(o.ust);
  if (v === null || (a === null && u === null)) return null;
  return (a !== null && v < a) || (u !== null && v > u) ? 'uygun_degil' : 'uygun';
}
// Alt sınır üst sınırdan büyükse satır yazılmaz (ters girilmiş sınır her ölçümü "uygun değil" yapardı).
export function olcumSinirHatasi(o: { alt: string; ust: string }): string | null {
  const a = ondalik(o.alt);
  const u = ondalik(o.ust);
  if ((o.alt.trim() !== '' && a === null) || (o.ust.trim() !== '' && u === null)) return 'Sınır sayı olmalı.';
  return a !== null && u !== null && a > u ? 'Alt sınır üst sınırdan büyük.' : null;
}

// Element adı büyük küçük harften bağımsız karşılaştırılır; "SI" Türkçe küçültmeyle "sı" olduğundan noktasız ı da birleşir.
export const elementAnahtari = (ad: string): string => ad.trim().toLocaleLowerCase('tr').replaceAll('ı', 'i');

export const KALIBRASYON_UYARISI: Record<KmGkkOlcumAleti['kalibrasyon'], string | null> = { gecerli: null, gecmis: 'Kalibrasyonu geçmiş', bilinmiyor: 'Kalibrasyon kaydı yok' };
export const aletAdi = (a: KmGkkOlcumAleti): string => `${a.kod} ${a.ad}`.trim();
export const numunePlaniMetni = (p: NonNullable<KmGkkKontrolu['numunePlani']>): string => [
  p.planAdet === null ? null : `Muayene seviyesi ${p.seviye} · ${p.aql === '%100' ? '%100 muayene' : `AQL ${p.aql.replace('.', ',')}`} · plan ${String(p.planAdet)} adet`, p.olculenAdet === null ? null : `${String(p.olculenAdet)} adet ölçüldü`,
].filter((x) => x !== null).join(' · ');
