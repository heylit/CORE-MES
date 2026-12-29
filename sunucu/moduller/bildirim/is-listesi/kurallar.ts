import type { BildirimOnemi, BildirimSinifi } from '#paylasilan/sozlesme/bildirim.ts';
import type { IsBolumu } from '#paylasilan/sozlesme/bildirim-is.ts';
import { KADEME_KAYNAK_ANAHTARLARI, kademeTuru, kaynakKademeleri, type KademeKaynagi } from '#paylasilan/sozlesme/kademe-sabitleri.ts';

// Bekleyen iş listesinin saf kuralları (4875 a). Aynı işin görevi, hatırlatması ve kademe uyarıları ayrı bildirimlerdir; iş kimliği
// onları tek satırda toplar.

type KimlikKurali = (kaynakKimlik: string) => string;
const aynen = (is: string): KimlikKurali => (k) => `${is}:${k}`;
// Kimliğin ilk parçası kaydın kendisidir; kalanı dönemi (gönderim anı, onay no) taşır.
const kayitla = (is: string): KimlikKurali => (k) => `${is}:${k.split(':', 1)[0] ?? k}`;

const TALEP_ONAYI_EKI = ':talep-onayi';
const satinAlmaOnayi: KimlikKurali = (k) => {
  if (k.endsWith(TALEP_ONAYI_EKI)) return `satin-alma.talep-onayi:${k.slice(0, -TALEP_ONAYI_EKI.length)}`;
  // Aynı talebin sipariş ve sipariş değişikliği onayı ayrı işlerdir; kimlikleri eklidir, karar onayınınki yalın.
  return `satin-alma.karar-onayi:${k}`;
};

// Kademe kaynağı ile aynı işin görevi eşleniyorsa kademe de görevin kimliğini alır; ötekilerde iş, kademe kaydının kendisidir.
const KADEME_ISI: Partial<Record<KademeKaynagi, KimlikKurali>> = {
  'satin-alma.talep-onay': kayitla('satin-alma.karar-onayi'),
  'satin-alma.siparis-verilmedi': kayitla('satin-alma.siparis-ver'),
  'siparisler.onay': kayitla('siparisler.onay'),
};
const kademeIsi = (kaynak: KademeKaynagi, kayit: string): string => (KADEME_ISI[kaynak] ?? aynen(kaynak))(kayit);

// Aynı işi anlatan türler adıyla yazılır; burada olmayan tür gruplanmaz (yolu ortak olan ayrı işler birleşmesin).
const TUR_ISI: Readonly<Record<string, KimlikKurali>> = {
  'satin-alma.planlama-onayi-bekliyor': kayitla('satin-alma.planlama-onayi'),
  'satin-alma.hatirlatma-planlama-onayi': kayitla('satin-alma.planlama-onayi'),
  'satin-alma.talep-onay-bekliyor': satinAlmaOnayi,
  'satin-alma.hatirlatma-taslak-bekliyor': kayitla('satin-alma.talep-onayi'),
  'satin-alma.hatirlatma-onay-bekliyor': kayitla('satin-alma.karar-onayi'),
  'satin-alma.siparis-bekliyor': kayitla('satin-alma.siparis-ver'),
  'satin-alma.hatirlatma-siparis-bekliyor': kayitla('satin-alma.siparis-ver'),
  'satin-alma.hatirlatma-teklif-cevapsiz': aynen('satin-alma.teklif-cevapsiz'),
  'satin-alma.hatirlatma-teslim-yaklasiyor': aynen('satin-alma.teslim'),
  'satin-alma.hatirlatma-teslim-gecikti': aynen('satin-alma.teslim'),
  'satin-alma.hatirlatma-teslim-gecikti-yonetici': aynen('satin-alma.teslim'),
  'siparisler.onay-bekliyor': aynen('siparisler.onay'),
  'toplantilar.aksiyon': aynen('toplantilar.aksiyon'),
  'toplantilar.aksiyon-yaklasti': aynen('toplantilar.aksiyon'),
  'toplantilar.aksiyon-gecikti': aynen('toplantilar.aksiyon'),
};

const KADEMELER: ReadonlyMap<string, { kaynak: KademeKaynagi; kademe: number }> = new Map(
  KADEME_KAYNAK_ANAHTARLARI.flatMap((kaynak) => kaynakKademeleri(kaynak).map((kademe) => [kademeTuru(kaynak, kademe), { kaynak, kademe }] as const)),
);
// Kademesiz hatırlatmanın anlattığı durum; kademe uyarısıyla aynı bölüme düşsün.
const TUR_BOLUMU: Readonly<Record<string, 'gecikti' | 'yaklasiyor'>> = {
  'satin-alma.hatirlatma-teslim-gecikti': 'gecikti',
  'satin-alma.hatirlatma-teslim-gecikti-yonetici': 'gecikti',
  'toplantilar.aksiyon-gecikti': 'gecikti',
  'satin-alma.hatirlatma-ihtiyac-yaklasiyor': 'yaklasiyor',
  'satin-alma.hatirlatma-teklif-gecerlilik': 'yaklasiyor',
  'satin-alma.hatirlatma-teslim-yaklasiyor': 'yaklasiyor',
  'toplantilar.aksiyon-yaklasti': 'yaklasiyor',
};

export interface IsBildirimi {
  id: number;
  tur: string;
  sinif: BildirimSinifi;
  onem: BildirimOnemi;
  baslik: string;
  metin: string | null;
  yol: string | null;
  kaynakModul: string;
  olusturuldu: string;
  okundu: string | null;
  yapildi: string | null;
  onayBekler: boolean;
  tekilAnahtar: string | null;
}

export interface IsTakibi { kaynak: KademeKaynagi; kayit: string; baslik: string; yol: string; kademe: number; gecikmeGun: number | null; sonGun: string | null }

// Yapılmış görev ya da haber yalnız "Okudum, anladım" beklediği için listededir; başka bildirimle birleşmez.
const acikIsMi = (b: IsBildirimi): boolean => b.sinif !== 'bilgi' && b.yapildi === null;

export function isAnahtari(b: Pick<IsBildirimi, 'id' | 'tur' | 'sinif' | 'yapildi' | 'tekilAnahtar'>): string {
  const onek = `${b.tur}:`;
  if (b.sinif === 'bilgi' || b.yapildi !== null || b.tekilAnahtar === null || !b.tekilAnahtar.startsWith(onek)) return `bildirim:${String(b.id)}`;
  // Alıcı kuralının satırı (3478-3) aynı olayın kişiye özel metnidir.
  const kimlik = b.tekilAnahtar.slice(onek.length).replace(/#kural-\d+$/, '');
  const k = KADEMELER.get(b.tur);
  if (k !== undefined) return kademeIsi(k.kaynak, kimlik.replace(/:k[2-5]$/, ''));
  return (TUR_ISI[b.tur] ?? aynen(b.tur))(kimlik);
}

export interface IsGrubu<B extends IsBildirimi = IsBildirimi, T extends IsTakibi = IsTakibi> {
  anahtar: string;
  bolum: IsBolumu;
  baslik: string;
  metin: string | null;
  yol: string | null;
  kaynakModul: string;
  onem: BildirimOnemi;
  sinif: BildirimSinifi;
  kademe: number | null;
  son: string | null;
  okunmamis: boolean;
  onayBekleyen: number[];
  takip: T | null;
  olaylar: B[];
}

const ONEM_SIRASI: Record<BildirimOnemi, number> = { bilgi: 0, uyari: 1, acil: 2 };
const BOLUM_SIRASI: Record<IsBolumu, number> = { gecikti: 0, yaklasiyor: 1, onay: 2, diger: 3 };
const turKademesi = (tur: string): number => KADEMELER.get(tur)?.kademe ?? 0;

function bolumu(kademe: number, olaylar: readonly IsBildirimi[]): IsBolumu {
  if (kademe >= 3) return 'gecikti';
  if (kademe === 2) return 'yaklasiyor';
  if (!olaylar.some(acikIsMi)) return 'onay';
  const bolumler = olaylar.map((b) => TUR_BOLUMU[b.tur]);
  return bolumler.includes('gecikti') ? 'gecikti' : bolumler.includes('yaklasiyor') ? 'yaklasiyor' : 'diger';
}

function grupKur<B extends IsBildirimi, T extends IsTakibi>(anahtar: string, gelen: readonly B[], takip: T | null): IsGrubu<B, T> | null {
  const olaylar = [...gelen].sort((a, b) => b.olusturuldu.localeCompare(a.olusturuldu) || b.id - a.id);
  const ilk = olaylar[0];
  // Bildirimi olmayan ya da kişinin arşive kaldırdığı gecikme de iş bitene dek görünür; yaklaşan kayıt yalnız bildirimiyle gelir.
  if (ilk === undefined && (takip === null || takip.kademe < 3)) return null;
  // Kademe bildirimleri ters sırada da okunabilir: satır en ağır kademeyi, kademe yoksa en yeniyi anlatır.
  const temsil = olaylar.reduce<B | undefined>((s, b) => (s === undefined || turKademesi(b.tur) > turKademesi(s.tur) ? b : s), undefined);
  // Takip bugünkü kademedir; termin ileri alınınca eski bildirimin kademesi geçmez.
  const kademe = takip?.kademe ?? Math.max(0, ...olaylar.map((b) => turKademesi(b.tur)));
  // Kaydı açan yol aynı ekranın genel listesinden uzundur.
  const yol = [...olaylar.map((b) => b.yol), takip?.yol ?? null].reduce((s, y) => ((y?.length ?? 0) > (s?.length ?? 0) ? y : s), null);
  return {
    anahtar, bolum: bolumu(kademe, olaylar), baslik: temsil?.baslik ?? takip?.baslik ?? '', metin: temsil?.metin ?? null, yol,
    kaynakModul: ilk?.kaynakModul ?? (takip === null ? '' : takip.kaynak.slice(0, takip.kaynak.indexOf('.'))),
    onem: olaylar.reduce<BildirimOnemi>((s, b) => (ONEM_SIRASI[b.onem] > ONEM_SIRASI[s] ? b.onem : s), kademe >= 3 ? 'uyari' : 'bilgi'),
    sinif: olaylar.some((b) => b.sinif === 'gorev') ? 'gorev' : ilk?.sinif ?? 'hatirlatma',
    kademe: kademe >= 2 ? kademe : null, son: ilk?.olusturuldu ?? null, okunmamis: olaylar.some((b) => b.okundu === null),
    onayBekleyen: olaylar.filter((b) => b.onayBekler).map((b) => b.id), takip, olaylar,
  };
}

const azalan = (a: string | null, b: string | null): number => (b ?? '').localeCompare(a ?? '');
function karsilastir(a: IsGrubu, b: IsGrubu): number {
  if (a.bolum !== b.bolum) return BOLUM_SIRASI[a.bolum] - BOLUM_SIRASI[b.bolum];
  if (a.bolum === 'gecikti') {
    const gun = (b.takip?.gecikmeGun ?? 0) - (a.takip?.gecikmeGun ?? 0) || (b.kademe ?? 0) - (a.kademe ?? 0);
    if (gun !== 0) return gun;
  }
  if (a.bolum === 'yaklasiyor') {
    const gun = (a.takip?.sonGun ?? '9999').localeCompare(b.takip?.sonGun ?? '9999');
    if (gun !== 0) return gun;
  }
  return ONEM_SIRASI[b.onem] - ONEM_SIRASI[a.onem] || azalan(a.son, b.son) || a.anahtar.localeCompare(b.anahtar);
}

// Açık bildirimler ile kişinin takipteki kayıtlarından iş satırları: gecikti, yaklaşan, okunacak, kalan.
export function isleriKur<B extends IsBildirimi, T extends IsTakibi>(bildirimler: readonly B[], takipler: readonly T[]): IsGrubu<B, T>[] {
  const gruplar = new Map<string, B[]>();
  for (const b of bildirimler) {
    const a = isAnahtari(b);
    const l = gruplar.get(a);
    if (l === undefined) gruplar.set(a, [b]); else l.push(b);
  }
  const takipte = new Map<string, T>();
  for (const t of takipler) {
    const a = kademeIsi(t.kaynak, t.kayit);
    if ((takipte.get(a)?.kademe ?? 0) < t.kademe) takipte.set(a, t);
  }
  return [...new Set([...gruplar.keys(), ...takipte.keys()])]
    .flatMap((a) => grupKur(a, gruplar.get(a) ?? [], takipte.get(a) ?? null) ?? [])
    .sort(karsilastir);
}

export const isAcilMi = (g: Pick<IsGrubu, 'bolum' | 'onem'>): boolean => g.bolum === 'gecikti' || g.onem === 'acil';
