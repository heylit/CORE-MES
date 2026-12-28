import { birimliMiktar, miktarMetni } from './gorunum.ts';
import type { MalzemeIsi, Parca } from './isim-kurallar.ts';
import { kaliteAdi } from './ortak.tsx';
import { isMetni } from './kontrol-kurallar.ts';
import { adetMetni } from './parca-adedi.ts';
import { alanlarMetni } from './sevkiyat-alani-metni.ts';
import { sonrakiYokIletisi } from './sepet-satirlari.tsx';

// İşim satırının yazıları. Düğmesi olmayan her satır nedenini söyler.
export function parcaAdi({ kaynak: k }: Parca): string {
  if (k.tur === 'teslim') return k.t.malzemeAd ?? k.t.no;
  return k.tur === 'girdi' || k.tur === 'kabul' || k.tur === 'artan' ? k.m.ad ?? k.m.kod ?? `Malzeme #${String(k.m.malzemeId)}` : [k.x.ad ?? k.x.kod ?? `Malzeme #${String(k.x.malzemeId)}`, k.x.kaliteDurumu === 'sartli' ? kaliteAdi('sartli') : null].filter(Boolean).join(' · ');
}
// Parçanın üstündeki etiketle karşılaştırılan numara; etiketi olmayan satırda null.
export const parcaEtiketi = ({ kaynak: k }: Parca): string | null => (k.tur === 'teslim' ? k.t.no : k.tur === 'onceki' || k.tur === 'sepet' ? k.x.partiEtiketi : null);
// Adetle izlenen satırın birimi kaydında gelmez; burada her satır birimiyle yazılır.
export function parcaMiktari({ kaynak: k, miktar }: Parca): string {
  if (k.tur === 'girdi' || k.tur === 'kabul' || k.tur === 'artan') return birimliMiktar(miktar, k.m.birim);
  const x = k.tur === 'teslim' ? k.t : k.x;
  return adetMetni(miktar, { ...x, birim: x.birim ?? 'adet' });
}
// Görev satırının cümlesi: tek satırda ne, kaç ve nereye; çok satırda kaç satır.
export function malzemeIsiMetni({ eylem, parcalar }: MalzemeIsi): string {
  const p = parcalar[0]!;
  if (parcalar.length > 1) return `${parcaAdi(p)}, ${parcaMiktari(p)} ve ${String(parcalar.length - 1)} satır daha`;
  const hedef = eylem === 'gonder' && p.kaynak.tur === 'sepet' ? p.kaynak.x.sonraki?.ad ?? null : null;
  return `${parcaAdi(p)}, ${parcaMiktari(p)}${hedef === null ? '' : ` · ${hedef}`}`;
}
export function parcaIsi({ kaynak: k }: Parca, baslik: string | null): string | null {
  const x = k.tur === 'teslim' ? k.t : k.tur === 'girdi' || k.tur === 'kabul' || k.tur === 'artan' ? k.is : k.x;
  return isMetni({ urunAd: x.urunAd === baslik ? null : x.urunAd, emirNo: x.emirNo });
}
export function parcaNotu(p: Parca): string {
  const k = p.kaynak;
  if (k.tur === 'artan') return k.bildirildi ? 'Bitmiş işten arttı; onaylanınca bu işe geçer' : 'Bitmiş işten arttı; kullanmak için Planlama onayı gerekir';
  if (k.tur === 'kabul') return `Fasondan döndü, ${k.konum}`;
  if (k.tur === 'onceki') return `${k.x.kaynak.ad} bitirdi, orada duruyor`;
  if (k.tur === 'teslim') {
    if (p.eylem === 'al') return `${k.t.kaynak.ad ?? k.t.kaynak.kod} gönderdi`;
    const hedef = k.t.hedef.ad ?? k.t.hedef.kod;
    if (p.eylem === 'geri-al') return `Yeri: ${hedef}`;
    return k.t.durum === 'red' ? `${hedef} almadı${k.t.redNedeni ? `: ${k.t.redNedeni}` : ''}` : `${hedef} henüz almadı`;
  }
  if (k.tur === 'girdi') {
    if (p.durum === 'Yolda') return 'Bu istasyona geliyor';
    if (p.durum === 'İstendi') return `${k.m.istek?.no ?? 'İstek'} açık, depo hazırlıyor`;
    if (p.durum === 'Eksik' && p.eylem === null) return 'Önce önceki istasyondakini al; kalanı sonra istenir';
    if (p.durum === 'Önceki adımda') return 'Önceki istasyon bitirince gelir';
    const yerler = k.m.yerler.slice(0, 2).map((y) => `${y.konum}: ${miktarMetni(y.miktar)}`).join(', ');
    return yerler === '' ? 'Stokta görünmüyor' : yerler;
  }
  const { x } = k;
  if (p.eylem === 'geri') return x.uretimEmriId === null ? 'Hiçbir işe bağlı değil' : 'İşi bitti';
  if (x.kaliteDurumu === 'red') return 'Kalite ayırdı, teslim edilmez';
  if (p.durum === 'Karar bekliyor') return 'Kalite karar verince teslim edilir';
  if (p.durum === 'Yolda') return 'Sonraki yer alınca düşer';
  const yolda = Number(x.yolda) > 0 ? `; ${adetMetni(x.yolda, x)} yolda` : '';
  const alan = p.eylem === 'fason-alana' ? ` Siz götürürseniz: ${alanlarMetni(x.sonrakiAdim?.fason?.alanlar ?? [])}` : '';
  return `${x.sonraki ? `Sonraki: ${x.sonraki.ad}` : sonrakiYokIletisi(x) ?? 'Rotada yeri yok; Okut ekranındaki Başka yere teslim et ile gider'}${alan}${yolda}`;
}
