import { firmaSiparisleri } from '../kokpit/kurallar.ts';
import { ayristir, type Derleme, type OkunanPlan } from '../motor/kurallar.ts';
import { darbogaz, fasonDurumu, fasonSatirlari, gunYaz, saatOku, tarihGirdisi, type FasonSatiri, type KayitliPlan } from '../siparis/kurallar.ts';
import { adimAdi, siparisRotasi, type PlanVerisi, type PlanlamaCalismasi } from '../tipler.ts';

// Satış siparişleri: iş emrinin neden geciktiği ya da neyi beklediği. Hesap plan ekranlarının kural dosyalarındadır; burada yalnız hangi
// nedenin önce söyleneceği seçilir.

// Kaynağın emirleri (durum.emirler); kural yalnız okuduğu alanları ister.
export interface KaynakEmirleri {
  orders: readonly {
    id: string; itemId?: string; status: string; besleme?: { ust: string } | undefined;
    dugumler?: readonly { dugum: string; itemId: string; adimlar: readonly { opNo?: number; kaynakOpNo: number; durum: string }[] }[] | undefined;
  }[];
  opStatus: Readonly<Record<string, string>>;
}
export type KaynakRotalari = Readonly<Record<string, { steps: readonly { seq: number; opNo?: number | undefined }[] }>>;

export type NedenTuru = 'malzeme' | 'fason-gecti' | 'fason-gec' | 'bekleme' | 'fasonda' | 'fasona-gidecek';
export interface Neden { tur: NedenTuru; yazi: string }
// Fasondan geliş günü: satın alma siparişindeki firma tarihi, yoksa elle girilen; plan da bu sırayla kullanır (motor/kancalar.js tFason).
export interface FasonGunu { f: FasonSatiri; gun: string | null; siparisten: boolean; gitti: boolean }

// Fasona ilk gidiş adımı başlatır (uretim-emirleri fasonGidisiKaydet): "çalışıyor" olan fason adımının parçası, bir kısmı da olsa, firmadadır.
export function fasonaGiden(c: PlanlamaCalismasi, emirler: KaynakEmirleri | null, rotalar: KaynakRotalari | null): ReadonlySet<string> {
  const y = new Set<string>();
  if (emirler === null) return y;
  const urun = new Map(c.D.urunler.map((u) => [u.id, u]));
  const emir = new Map(emirler.orders.map((o) => [o.id, o]));
  for (const s of c.D.siparisler) {
    const rota = urun.get(s.urun)?.rota ?? [];
    if (typeof s['dugum'] !== 'string') {
      rota.forEach((a, i) => { if (emirler.opStatus[`${s.id}|root|${String(i + 1)}`] === 'calisiyor') y.add(`${s.id}.${a.k}`); });
      continue;
    }
    // Alt düğümün adımı ürününün rotasında op numarasıyla bulunur; plandaki rota aynı sıradadır (girdi.js rotaAdimlari). Eski rotalı emrin
    // kaydında (asil) numara adımın kendisindedir: ürünün okunan rotası başka revizyondur (5528).
    const d = emir.get(s.id.split('-Y')[0] ?? '')?.dugumler?.find((x) => x.dugum === s['dugum']);
    const adimlar = [...(rotalar?.[d?.itemId ?? '']?.steps ?? [])].sort((p, q) => p.seq - q.seq);
    const eski = urun.get(s.urun)?.asil !== undefined;
    const adimi = (no: number) => (eski ? rota.find((a) => a.opNo === no) : rota[adimlar.findIndex((t) => ((t.opNo ?? 0) > 0 ? t.opNo : t.seq) === no)]);
    for (const x of d?.adimlar ?? []) {
      const k = x.durum === 'calisiyor' ? adimi(x.kaynakOpNo)?.k : undefined;
      if (k !== undefined) y.add(`${s.id}.${k}`);
    }
  }
  return y;
}

export function fasonGunleri(c: PlanlamaCalismasi, p: KayitliPlan | null, emirler: KaynakEmirleri | null, rotalar: KaynakRotalari | null): FasonGunu[] {
  if (p === null) return [];
  const firma = firmaSiparisleri(c, emirler); const giden = fasonaGiden(c, emirler, rotalar);
  return fasonSatirlari(c, p).map((f) => {
    const s = firma[f.id]?.tarih ?? null; const elle = f.T === null ? null : tarihGirdisi(c.D, f.T);
    return { f, gun: s ?? elle, siparisten: s !== null, gitti: giden.has(f.id) };
  });
}

// Firma tarihi plana o günün 08:00'i olarak girer (motor/girdi.js FASON_DONUS_SAATI); FasonSatiri yalnız elle girileni taşır.
export const etkinFason = (D: PlanVerisi, x: FasonGunu): FasonSatiri => (x.siparisten ? { ...x.f, T: saatOku(D, `${x.gun ?? ''} 08:00`) } : x.f);

// Gecikme fasondan mı: siparişin zincirinde fasonda geçen süre çıkınca iş yetişirdi ve hiçbir bekleme tek başına bunu sağlamazdı.
// Ayırt edilemiyorsa hayır denir: satırda Kokpit düğmesi fazladan durur, eksik kalmaz.
export function gecikmeFasondanMi(p: OkunanPlan | null, cx: Derleme | null, job: string, gec: number): boolean {
  const a = p === null || cx === null ? null : ayristir(p, cx, job);
  if (a === null || a === 'eksik' || (a.seg.fason ?? 0) < gec) return false;
  const yer = new Map<string, number>();
  for (const [, ad, v] of a.kaynak) yer.set(ad, (yer.get(ad) ?? 0) + v);
  return Math.max(0, ...yer.values()) < gec;
}

export interface NedenGirdisi {
  c: PlanlamaCalismasi; kayitli: KayitliPlan | null; plan: OkunanPlan | null; cx: Derleme | null; simdi: number;
  // Tesisin günü (GGGG-AA-GG).
  bugun: string;
  fason: readonly FasonGunu[];
  // Sipariş -> eksik malzemenin ekrandaki kodu; malzeme planı okunamadıysa ya da okunuyorsa boş.
  eksik: ReadonlyMap<string, string>;
  yer: (m: string) => string;
}
const gunAy = (t: string): string => `${t.slice(8, 10)}.${t.slice(5, 7)}`;

// Emrin nedenleri, söylenecek sırayla. isler: emrin plandaki siparişleri (kök ve alt düğümleri); ana: bitişi belirleyen (kök).
export function emirNedenleri(g: NedenGirdisi, isler: readonly string[], ana: string, gec: number | null): Neden[] {
  const l: Neden[] = []; const gecMi = gec !== null;
  const mal = isler.map((j) => g.eksik.get(j)).find((x) => x !== undefined);
  if (mal !== undefined) l.push({ tur: 'malzeme', yazi: `${mal} eksik` });
  const f = g.fason.filter((x) => isler.includes(x.f.r.job)); const gunlu = f.filter((x) => x.gun !== null);
  const gecti = gunlu.filter((x) => (x.gun as string) < g.bugun).sort((a, b) => (a.gun as string).localeCompare(b.gun as string))[0];
  if (gecti !== undefined) l.push({ tur: 'fason-gecti', yazi: `Fasondan geliş günü geçti, ${gunAy(gecti.gun as string)}` });
  const fasondan = gecMi && gecikmeFasondanMi(g.plan, g.cx, ana, gec);
  const geciktirir = gunlu.some((x) => fasonDurumu(etkinFason(g.c.D, x))[0] === 'Siparişi geciktirir');
  const gunsuz = f.filter((x) => x.gun === null);
  // Girilen gün plana henüz işlenmemişken sipariş zamanında görünür; geciktirdiği yine de söylenir.
  if (geciktirir || (fasondan && gunlu.length > 0 && gunsuz.length === 0)) l.push({ tur: 'fason-gec', yazi: 'Fasondan geç geliyor' });
  const dar = gecMi && !fasondan && g.kayitli !== null && l.length === 0 ? darbogaz(g.c.D, g.kayitli, ana, g.simdi) : null;
  if (dar !== null) {
    const s = g.c.D.siparisler.find((x) => x.id === ana); const rota = siparisRotasi(s, g.c.D.urunler.find((u) => u.id === s?.urun));
    const i = rota.findIndex((x) => x.k === dar.k);
    l.push({ tur: 'bekleme', yazi: `En çok ${g.yer(dar.m)} sırasında bekliyor${i < 0 ? '' : ` (${adimAdi(rota, i)})`}` });
  }
  // Zamanında bitecek işte gidişi uzak olan fason söylenmez: "termini zorunlu" süresi planlamacının fason ayarıdır (terminAyari esik).
  if (gunsuz.some((x) => x.gitti)) l.push({ tur: 'fasonda', yazi: 'Parça fasonda, geliş günü girilmemiş' });
  if (gunsuz.some((x) => !x.gitti && (gecMi || x.f.yakin))) l.push({ tur: 'fasona-gidecek', yazi: 'Fasona gidecek, geliş günü girilmemiş' });
  return l;
}

export const fasonGunYazisi = (D: PlanlamaCalismasi['D'], x: FasonGunu): string => (x.gun === null ? 'girilmemiş' : gunYaz(D, saatOku(D, x.gun)));
