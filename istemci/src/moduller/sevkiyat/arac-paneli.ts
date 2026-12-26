// Sevkiyat işleri sayfasının harita ve araç bölümü (5104 D2): saf hesaplar. Plan, rota ve saatler sunucudandır.
import { duraklaraAyir } from '#paylasilan/sevk-duragi.ts';
import type { AracaVerGovdesi, GunPlaniCevabi, Harita as HaritaVerisi, SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { HaritaCizgisi, HaritaIsareti, Konum } from '../../ortak/harita/Harita.tsx';
import { sayiMetni, yukuBilinmeyenMetni } from './bicim.ts';
import { adayMi, bitti, gunAdi, noktasiz, yeriIsaretlenecek, serbestKapaliNedeni } from './isler.ts';
import { yukTepesi } from './rota-duzeni.ts';

const RENK_SAYISI = 6;
export const aracRenkleri = (plan: Pick<GunPlaniCevabi, 'araclar'> | undefined): ReadonlyMap<number, number> => new Map((plan?.araclar ?? []).map((a, i) => [a.id, (i % RENK_SAYISI) + 1]));

// İşin araca verilememe nedeni; verilebiliyorsa null. Son söz sunucudadır, burada düğme ve pencere için sorulur.
export function aracaVerilmez(r: SevkiyatIsi, isYaz: boolean): string | null {
  if (bitti(r) || r.is?.durum === 'tamamlandi') return 'Tamamlanmış';
  if (r.is?.durum === 'yolda') return 'Aracı onaylı';
  if (r.tasima === 'firma') return 'Firma taşıyor';
  if (r.is !== null) return null;
  if (r.asama === 'bekliyor') return 'Henüz hazır değil';
  if (r.asama === 'depoda') return 'Depo işlemi bekliyor';
  const kapali = serbestKapaliNedeni(r);
  if (kapali !== null) return kapali;
  if (yeriIsaretlenecek(r)) return 'Haritada yeri yok; önce satırındaki "Yerini işaretle" ile işaretlenir';
  if (noktasiz(r) || r.yer === null) return 'Haritada yeri yok; önce Noktalar sayfasında tanımlanır';
  return isYaz ? null : 'Önce sevke gönderilir';
}
// Araçta duran iş de başka araca verilebilir; dağıtma ve "araç bekliyor" sayısı yalnız araçsızları alır.
export const aracBekler = (r: SevkiyatIsi, isYaz: boolean): boolean => r.arac === null && aracaVerilmez(r, isYaz) === null && (r.is !== null || r.asama === 'havuzda' || adayMi(r));

export function aracaVerGovdesi(satirlar: readonly SevkiyatIsi[], aracId: number | null, plan: Pick<GunPlaniCevabi, 'amac' | 'surum'>): AracaVerGovdesi {
  return {
    anahtarlar: satirlar.filter((r) => r.is === null).map((r) => r.anahtar), isIdleri: [...new Set(satirlar.flatMap((r) => (r.is === null ? [] : [r.is.id])))],
    aracId, amac: plan.amac, surum: plan.surum,
  };
}

export interface AracOzeti { is: number; durak: number; kilogram: number; bilinmeyen: number; asiyor: boolean; uyari: number; engel: boolean }
export function aracOzeti(plan: GunPlaniCevabi, aracId: number): AracOzeti {
  const rota = plan.rotalar.find((r) => r.aracId === aracId), arac = plan.araclar.find((a) => a.id === aracId), isler = new Map(plan.isler.map((i) => [i.id, i]));
  const ogeler = rota?.ogeler ?? [], y = yukTepesi(ogeler, (id) => isler.get(id)), h = rota?.hesap ?? null;
  return {
    is: new Set(ogeler.flatMap((o) => ('isId' in o ? [o.isId] : []))).size, durak: duraklaraAyir(ogeler, isler).length,
    kilogram: y.kilogram, bilinmeyen: Math.max(y.bilinmeyenKilogram, 0), asiyor: arac !== undefined && y.kilogram > Number(arac.kapasiteKilogram),
    uyari: h === null ? 0 : h.uyarilar.length + h.duraklar.filter((d) => d.uyarilar.length > 0).length,
    // Tahmini yolun saat uyarısı onayı durdurmaz, engel sayılmaz.
    engel: h !== null && !h.kurallaraUygun,
  };
}
export const aracYukMetni = (o: AracOzeti, kapasite: string): string =>
  `${o.bilinmeyen > 0 && o.kilogram > 0 ? 'en az ' : ''}${o.kilogram === 0 && o.bilinmeyen > 0 ? 'Ağırlık bilinmiyor' : `${sayiMetni(o.kilogram)} / ${sayiMetni(kapasite)} kg`}${o.bilinmeyen > 0 && o.kilogram > 0 ? ` · ${String(o.bilinmeyen)} işin yükü bilinmiyor` : ''}`;
// Aracın adının yanında: ilk seferde yazmaz, yalnız ikinciden sonra "2. sefer".
export const seferMetni = (seferNo: number | undefined): string | null => (seferNo !== undefined && seferNo > 1 ? `${String(seferNo)}. sefer` : null);
export const durakMetni = (arac: { seferNo: number; sira: number }): string => [seferMetni(arac.seferNo), `${String(arac.sira)}. durak`].filter(Boolean).join(' · ');
type OnayBilgisi = Pick<GunPlaniCevabi, 'rotalar' | 'onaylandi'>;
export const aracOnayliMi = (plan: OnayBilgisi, aracId: number): boolean => plan.onaylandi !== null || plan.rotalar.some((r) => r.aracId === aracId && r.onaylandi !== null);
export const onaysizDolular = (plan: OnayBilgisi): GunPlaniCevabi['rotalar'] => plan.rotalar.filter((r) => r.ogeler.length > 0 && !aracOnayliMi(plan, r.aracId));
// Gidecek bütün araçlar onaylı; boş araca o gün hâlâ iş verilebilir.
export const hepsiOnayliMi = (plan: OnayBilgisi): boolean => plan.onaylandi !== null || (plan.rotalar.some((r) => r.ogeler.length > 0) && onaysizDolular(plan).length === 0);
export const yoldakiVar = (plan: Pick<GunPlaniCevabi, 'rotalar'>): boolean => plan.rotalar.some((r) => r.yolaCikis !== null);
// İdari İşler'e bağlı aracın o günkü engeli ("İdari İşler'de serviste"); bağsız ya da açık araçta null.
export const idariEngel = (plan: Pick<GunPlaniCevabi, 'rotalar'>, aracId: number): string | null => plan.rotalar.find((r) => r.aracId === aracId)?.idari?.engel ?? null;
export const kisaEngel = (engel: string): string => engel.replace(/^İdari İşler'de /, '');
export const ilkHarfiBuyuk = (metin: string): string => metin.charAt(0).toLocaleUpperCase('tr') + metin.slice(1);
export const kapaliAraclar = (plan: Pick<GunPlaniCevabi, 'rotalar'>): ReadonlyMap<number, string> =>
  new Map(plan.rotalar.flatMap((r) => { const e = r.idari?.engel ?? null; return e === null ? [] : [[r.aracId, kisaEngel(e)] as const]; }));
export const YOLDAKI_VAR = 'Yola çıkmış araç var; yanlış basıldıysa önce onun yola çıkışı geri alınır';
// Araç kartının tek satırı: kaç işin yükünün bilinmediği ipucuda durur.
export const aracYukKisa = (o: AracOzeti, kapasite: string): string =>
  (o.kilogram === 0 && o.bilinmeyen > 0 ? 'yük bilinmiyor' : `${o.bilinmeyen > 0 ? 'en az ' : ''}${sayiMetni(o.kilogram)} / ${sayiMetni(kapasite)} kg`);
export { yukuBilinmeyenMetni };

export function gununAraclari(tarih: string, bugun: string): string {
  const gun = gunAdi(tarih, bugun);
  return gun === 'Bugün' ? 'Bugünün araçları' : gun === 'Yarın' ? 'Yarının araçları' : `${gun} araçları`;
}

// Pencerenin açılacağı gün: ileri günün aracındaki iş o günde verilir; sunucu onu daha erken güne almaz.
export const verilecekGun = (satirlar: readonly SevkiyatIsi[], gun: string): string => satirlar.reduce((g, r) => (r.arac !== null && r.is !== null && r.is.tarih > g ? r.is.tarih : g), gun);

// Kendiliğinden dağıtmanın kapalı olma nedeni. Sunucu fabrikasız günde harita paketini açmaz (haritaVar false); asıl eksik o gün fabrikadır.
export const dagitmaKapali = (plan: Pick<GunPlaniCevabi, 'fabrika' | 'haritaVar'>): string | null =>
  (plan.fabrika === null ? 'Fabrikanın konumu girilmemiş' : plan.haritaVar ? null : 'Harita paketi yüklü değil');

// Haritanın katmanları: aynı yerin aynı araçtaki işleri tek işarettir. Araçtaki işaret durak sırasını, araçsız işaret iş sayısını yazar.
// Ok durak listesindeki gibidir: ↑ araca yüklenir (alış), ↓ araçtan iner (bırakış).
export const isaretAnahtari = (noktaId: number, aracId: number | null): string => `${String(noktaId)}|${String(aracId ?? 0)}`;
export function haritaKatmani(satirlar: readonly SevkiyatIsi[], plan: GunPlaniCevabi, secim: { aracId: number | null; noktaId: number | null }): { isaretler: HaritaIsareti[]; cizgiler: HaritaCizgisi[] } {
  const renkler = aracRenkleri(plan), noktalar = new Map(plan.noktalar.map((n) => [n.id, n])), gruplar = new Map<string, SevkiyatIsi[]>();
  for (const r of satirlar) {
    if (r.yer === null || r.tasima === 'firma') continue;
    const k = isaretAnahtari(r.yer.noktaId, r.is?.tarih === plan.tarih ? r.arac?.id ?? null : null);
    gruplar.set(k, [...(gruplar.get(k) ?? []), r]);
  }
  const isaretler = [...gruplar].flatMap(([anahtar, l]): HaritaIsareti[] => {
    const [noktaId, aracId] = anahtar.split('|').map(Number) as [number, number], n = noktalar.get(noktaId);
    if (n === undefined) return [];
    const yonler = new Set(l.map((r) => r.yon));
    return [{
      boylam: n.boylam, enlem: n.enlem, etiket: aracId > 0 ? String(Math.min(...l.map((r) => r.arac!.sira))) : String(l.length), renk: renkler.get(aracId) ?? 0, sekil: 'yuvarlak', bos: aracId === 0, anahtar,
      ...(yonler.size === 1 ? { ok: yonler.has('gelis') ? '↑' as const : '↓' as const } : {}),
      soluk: (secim.aracId !== null && aracId !== secim.aracId) || l.every(bitti), vurgu: noktaId === secim.noktaId,
    }];
  });
  const cizgiler = plan.rotalar.flatMap((r): HaritaCizgisi[] => (r.hesap === null ? [] : [{ renk: renkler.get(r.aracId) ?? 1, cizgi: r.hesap.cizgi, soluk: secim.aracId !== null && secim.aracId !== r.aracId }]));
  return { isaretler, cizgiler };
}
// Paketin dışındaki (il dışı) nokta görünümü boş araziye açmasın diye sığdırmaya girmez.
export const paketteki = (noktalar: readonly Konum[], sinir: HaritaVerisi['sinir'] | undefined): Konum[] =>
  (sinir === undefined ? [] : noktalar.filter(([b, e]) => b >= sinir[0] && e >= sinir[1] && b <= sinir[2] && e <= sinir[3]));
