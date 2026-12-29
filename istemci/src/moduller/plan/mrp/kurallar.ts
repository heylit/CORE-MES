import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';

// Malzeme ihtiyacı (MRP) ekranının saf yardımcıları (1560, 1564 a).

export type MrpSatiri = MrpIhtiyaciCevabi['satirlar'][number];
export type MrpSuzgeci = 'tum' | 'eksik' | 'agac';

// Katalog türünün ekrandaki adı; listede olmayan tür olduğu gibi yazılır.
const TUR_ADI: Readonly<Record<string, string>> = {
  hammadde: 'Hammadde', yarimamul: 'Yarı mamul', mamul: 'Mamul', sarf: 'Sarf', demirbas: 'Demirbaş', hizmet: 'Hizmet', ticari_mal: 'Ticari mal',
};
export const turAdi = (tur: string | null) => (tur === null ? null : TUR_ADI[tur] ?? tur);

// Miktar sunucuda dört haneye yuvarlanmıştır; ekran fazlasını yazmaz.
export const sayiMetni = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 4 });

// Gün (YYYY-AA-GG) tesis günüdür: saat dilimine çevrilmeden yazılır.
export const gunMetni = (gun: string | null) => (gun === null ? null : `${gun.slice(8, 10)}.${gun.slice(5, 7)}.${gun.slice(0, 4)}`);

export const zamanMetni = (iso: string) =>
  new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// 1545 a: net ve eksik günü ancak stok da satın alma da görünürken bilinir.
export const netGorunur = (c: Pick<MrpIhtiyaciCevabi, 'stokGorunur' | 'satinAlmaGorunur'>) => c.stokGorunur && c.satinAlmaGorunur;

// 4620 D7d1 (8 a, Risk 4): mamul ve yarı mamulde serbest stoğun revizyon notu. Farklı revizyon sayılmadığını, revizyonu bilinmeyen eski
// stok sayıldığını açıkça söyler; sıfırda satır yoktur.
export function revizyonNotlari(s: Pick<MrpSatiri, 'revizyon'>): string[] {
  const r = s.revizyon;
  if (r === null || r.yururlukte === null) return [];
  const l: string[] = [];
  if (r.farkli !== 0) l.push(`Rev farklı${r.farkliRevizyonlar.length > 0 ? ` (${r.farkliRevizyonlar.join(', ')})` : ''} ${sayiMetni(r.farkli)}, sayılmadı`);
  if (r.bilinmiyor !== 0) l.push(`Rev bilinmiyor ${sayiMetni(r.bilinmiyor)}, sayıldı`);
  return l;
}

// 4889: serbestin altındaki notlar: işlerin adıyla fasonda duran miktar serbestte yoktur ama ihtiyacı karşılar.
export function serbestNotlari(s: Pick<MrpSatiri, 'revizyon' | 'disarida' | 'musterinin' | 'malzeme'>): string[] {
  return [...(s.disarida === null || s.disarida === 0 ? [] : [`Ayrıca fasonda ${sayiMetni(s.disarida)}`]),
    ...(s.musterinin === undefined ? [] : [`${sayiMetni(s.musterinin)} ${s.malzeme.birim ?? ''}`.trim() + ' müşterinin malı, yalnız onun işine']), ...revizyonNotlari(s)];
}

// 5221: çıktısı fasondan dönecek üretim ihtiyacı günü sorulmadan kapatır; satır bunu açıkça söyler ki gecikme görülsün.
const fasondanMi = (s: Pick<MrpSatiri, 'fasondan'>) => s.fasondan !== null && s.fasondan > 0;
export function fasondanNotlari(s: Pick<MrpSatiri, 'fasondan' | 'malzeme'>): string[] {
  return fasondanMi(s) ? [`${sayiMetni(s.fasondan!)} ${s.malzeme.birim ?? ''}`.trim() + ' fasondan gelecek, günü belirsiz'] : [];
}

// MRP sayısının altındaki kısa not; ek (emir no) ayrı satırda kırılmadan durur.
export interface MrpNotu { metin: string; ek: string | null }

// 4620 D7d2a (9 a): emre atanan sahipsiz üretim lotu. Düşülen lot "OP20'de 40 adet hazır, brütten düşüldü; Planlama onayı bekliyor"; şartlı, belirsiz ve dal içindeki lot
// görünür, düşülmez. Emir no ekte (dar ekranda ayrı satır). D7d2b: emri olmayan, ağaçta düşen lotta ek "ağaçta (YM kodu)"; düğüm satırın kendisiyse
// kod yazılmaz (kendine atıf).
export function lotNotlari(s: Pick<MrpSatiri, 'hazirLotlar'> & { malzeme?: { id: number } }): MrpNotu[] {
  return s.hazirLotlar.map((h) => {
    const kod = h.dugum?.id === s.malzeme?.id ? null : h.dugum?.kod;
    const ek = h.emirNo ?? `ağaçta${kod ? ` (${kod})` : ''}`;
    if (h.neden === 'belirsiz') return { metin: `${h.lotNo} ${sayiMetni(h.adet)} adet, son adımı belirsiz, düşülmedi`, ek };
    const op = h.opNo === null ? '' : `OP${String(h.opNo)}'de `;
    if (h.neden === 'dalda') return { metin: `${h.lotNo} ${op}${sayiMetni(h.adet)} adet, bir dalın içinde, düşülmedi`, ek };
    if (h.neden === 'sartli') return { metin: `${h.lotNo} ${op}${sayiMetni(h.adet)} adet şartlı, düşülmedi`, ek };
    return { metin: `${h.lotNo} ${op}${sayiMetni(h.dusulen)} adet hazır, brütten düşüldü; Planlama onayı bekliyor`, ek };
  });
}

// Satın alınacak eksik: ağaçla açılan yarı mamulün kalanı üretilir, eksik sayılmaz.
const eksikMi = (s: MrpSatiri) => s.net !== null && s.net > 0 && !s.acildi;

export interface MrpOzeti {
  malzeme: number;
  // Görmeyene null (kart "Veri yok" der).
  eksik: number | null;
  // İhtiyacı günü belirsiz fason dönüşüyle kapanan malzeme; eksik sayılmaz. Görmeyene null.
  fasondan: number | null;
  // Görmeyene null; görüp eksiği olmayana 'yok'; eksik var ama hiçbirinin tüketim günü bilinmiyorsa 'bilinmiyor' (1786 PLN-3: "Eksik yok" denmez).
  ilkEksikGunu: string | 'yok' | 'bilinmiyor' | null;
}

export function mrpOzeti(c: MrpIhtiyaciCevabi): MrpOzeti {
  if (!netGorunur(c)) return { malzeme: c.satirlar.length, eksik: null, fasondan: null, ilkEksikGunu: null };
  const eksikler = c.satirlar.filter(eksikMi);
  const gunler = eksikler.flatMap((s) => (s.eksikTarihi === null ? [] : [s.eksikTarihi])).sort();
  return { malzeme: c.satirlar.length, eksik: eksikler.length, fasondan: c.satirlar.filter(fasondanMi).length, ilkEksikGunu: gunler[0] ?? (eksikler.length ? 'bilinmiyor' : 'yok') };
}

// Görünmeyen alanların notu; hepsi görünürse null.
export function yetkiNotu(c: Pick<MrpIhtiyaciCevabi, 'stokGorunur' | 'satinAlmaGorunur'>): { baslik: string; metin: string } | null {
  if (netGorunur(c)) return null;
  const gizli = [!c.stokGorunur && 'stok', !c.satinAlmaGorunur && 'satın alma'].filter((x): x is string => x !== false).join(' ve ');
  const alanlar = [!c.stokGorunur && 'Serbest stok ve emniyet payı', !c.satinAlmaGorunur && (c.stokGorunur ? 'Açık sipariş' : 'açık sipariş')]
    .filter((x): x is string => x !== false).join(', ');
  return {
    baslik: `${gizli.charAt(0).toLocaleUpperCase('tr-TR')}${gizli.slice(1)} okuma yetkiniz yok.`,
    metin: `${alanlar}, net ihtiyaç ve eksik günü gösterilmez; brüt ihtiyaç ve günleri tam.`,
  };
}

export function suz(satirlar: readonly MrpSatiri[], suzgec: MrpSuzgeci, ara: string): MrpSatiri[] {
  const aranan = ara.trim().toLocaleLowerCase('tr-TR');
  return satirlar.filter((s) => (suzgec !== 'eksik' || (s.net !== null && s.net > 0) || fasondanMi(s))
    && (suzgec !== 'agac' || s.acildi || s.acilanlar.length > 0)
    && (aranan === '' || `${s.malzeme.kod ?? ''} ${s.malzeme.ad ?? ''}`.toLocaleLowerCase('tr-TR').includes(aranan)));
}
