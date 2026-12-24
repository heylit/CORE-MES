import type { HazirlikMaddesi, OPERASYONA_OZGU_MADDELER } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { HazirlikSatiri } from '../operator/HazirlikListesi.tsx';

// 3816 (B): Hazırlık tablosunda emir başına tek satır, altında açılır operasyon satırları. Her sütun bir ya da birkaç hazırlık maddesidir;
// hücre o maddelerin en kötü hâlini gösterir. Emir satırı açık operasyonlarının en kötüsünü ve kaç operasyonda sorun olduğunu söyler.
// Hâli sahibi modül verir (hazırlık özeti); burada yalnız toplanır, yeni hesap yoktur.
export type SutunGrubu = 'Rota' | 'Plan' | 'Malzeme' | 'Takım' | 'Kalite' | 'Terminal';
// 3962: 3948'in operasyona özgü maddeleri birer sütundur; varsayılanda gizli (çoğu işte "Gerekmez").
export type OzelMadde = (typeof OPERASYONA_OZGU_MADDELER)[number];
export type OzelSutun = `op:${OzelMadde}`;
const ozelSutun = (m: OzelMadde): OzelSutun => `op:${m}`;
export const ozelSutunMu = (a: string): a is OzelSutun => a.startsWith('op:');
// Grup ve sütun başlığı (sözleşmedeki kısa ad; Kontrol planı var olan sütunla çakışmasın diye tam ad). Kayıt tipi yeni maddeyi
// eksik bırakırsa derleme durur.
const OZEL: Readonly<Record<OzelMadde, { grup: SutunGrubu; baslik: string }>> = {
  ayna: { grup: 'Takım', baslik: 'Bağlama' }, 'sifir-noktasi': { grup: 'Takım', baslik: 'Sıfır' }, 'el-aleti': { grup: 'Takım', baslik: 'El aleti' },
  'kaynak-sarf': { grup: 'Malzeme', baslik: 'Tel / gaz' }, banyo: { grup: 'Malzeme', baslik: 'Banyo' }, sertifika: { grup: 'Malzeme', baslik: 'Sertifika' },
  'depo-yeri': { grup: 'Malzeme', baslik: 'Depo yeri' }, ambalaj: { grup: 'Malzeme', baslik: 'Ambalaj' },
  wps: { grup: 'Kalite', baslik: 'WPS' }, 'kontrol-plani': { grup: 'Kalite', baslik: 'Kontrol planı hazır' }, 'kenar-sarti': { grup: 'Kalite', baslik: 'Kenar şartı' },
  irsaliye: { grup: 'Terminal', baslik: 'İrsaliye' }, 'markalama-icerik': { grup: 'Terminal', baslik: 'Markalama içeriği' },
  'markalama-program': { grup: 'Terminal', baslik: 'Markalama prog.' }, 'paket-etiketi': { grup: 'Terminal', baslik: 'Paket etiketi' },
};
const OZEL_MADDELER = Object.keys(OZEL) as OzelMadde[];
export interface MaddeSutunu { anahtar: string; baslik: string; grup: SutunGrubu; maddeler: readonly HazirlikMaddesi[] }
export const MADDE_SUTUNLARI: readonly MaddeSutunu[] = [
  { anahtar: 'rota', baslik: 'Rota', grup: 'Rota', maddeler: ['rota'] },
  { anahtar: 'cizim', baslik: 'Çizim rev', grup: 'Rota', maddeler: ['cizim'] },
  { anahtar: 'makine', baslik: 'Makine', grup: 'Plan', maddeler: ['makine'] },
  { anahtar: 'malzeme', baslik: 'Girdi stoğu', grup: 'Malzeme', maddeler: ['malzeme'] },
  { anahtar: 'nc', baslik: 'NC', grup: 'Takım', maddeler: ['cnc'] },
  { anahtar: 'takim', baslik: 'Takım', grup: 'Takım', maddeler: ['takim-omru', 'takim-hazirla'] },
  { anahtar: 'aparat', baslik: 'Aparat', grup: 'Takım', maddeler: ['aparat'] },
  { anahtar: 'olcu', baslik: 'Ölçü aleti', grup: 'Kalite', maddeler: ['olcu-aleti'] },
  { anahtar: 'talimat', baslik: 'Talimat', grup: 'Terminal', maddeler: ['talimat', 'ek-madde'] },
  ...OZEL_MADDELER.map((m) => ({ anahtar: ozelSutun(m), baslik: OZEL[m].baslik, grup: OZEL[m].grup, maddeler: [m] })),
];

// Maddenin düzeltildiği paket sekmesi. Üretim tablosu (4714) paketi `?sekme=` ile açar ve dönüşü adresin yanında taşır.
export const PAKET_SEKMELERI = ['steps', 'pub'] as const;
export type PaketSekmesi = (typeof PAKET_SEKMELERI)[number];
export const maddeSekmesi = (m: HazirlikMaddesi | null): PaketSekmesi => (m === 'talimat' ? 'steps' : 'pub');
export const SEKME_PARAMETRESI = 'sekme';
export const sekmeParametresiOku = (deger: string | null): PaketSekmesi | null => PAKET_SEKMELERI.find((x) => x === deger) ?? null;
export const TABLODAN = { tablodan: true } as const;
export const tablodanMi = (durum: unknown): boolean => typeof durum === 'object' && durum !== null && 'tablodan' in durum && durum.tablodan === true;

// okunmadi: hazırlık özeti okunamadı (Atanmadı ya da Eksik ile karışmasın); yok: bu işte madde gelmedi.
export type HucreDurumu = 'durur' | 'uyari' | 'muaf' | 'bilinmiyor' | 'tamam' | 'gerekmez' | 'okunmadi' | 'yok';
const AGIRLIK: Readonly<Record<HucreDurumu, number>> = { durur: 7, uyari: 6, okunmadi: 5, muaf: 4, bilinmiyor: 3, tamam: 2, gerekmez: 1, yok: 0 };
export const sorunluMu = (d: HucreDurumu): boolean => d === 'durur' || d === 'uyari';
export const HUCRE_GORUNUMU: Readonly<Record<HucreDurumu, { simge: SimgeAdi | null; metin: string; ton: 'stop' | 'hold' | 'idle' | 'run' }>> = {
  durur: { simge: 'x', metin: 'Eksik', ton: 'stop' },
  uyari: { simge: 'alert', metin: 'Uyarı', ton: 'hold' },
  okunmadi: { simge: 'help', metin: 'Okunmadı', ton: 'idle' },
  muaf: { simge: 'lock', metin: 'Muaf', ton: 'hold' },
  bilinmiyor: { simge: 'help', metin: 'Bilinmiyor', ton: 'idle' },
  tamam: { simge: 'check', metin: 'Tamam', ton: 'run' },
  gerekmez: { simge: null, metin: 'Gerekmez', ton: 'idle' },
  yok: { simge: null, metin: '', ton: 'idle' },
};

export interface HucreOzeti { durum: HucreDurumu; madde: HazirlikMaddesi | null; emirDuzeyi: boolean }
const satirDurumu = (x: HazirlikSatiri): HucreDurumu => (x.hal === 'eksik' ? (x.uyarir ? 'uyari' : 'durur') : x.hal);

// Tek operasyonun hücresi. satirlar null: özet okunamadı (okundu ise "Okunmadı", okunuyorsa "yok" ve yer tutucu çizilir).
// emirDuzeyi: sütunun maddelerinin hepsi emir genelidir; operasyon satırında "emirle aynı" yazılır.
export function hucreOzeti(satirlar: readonly HazirlikSatiri[] | null, s: MaddeSutunu, okundu: boolean): HucreOzeti {
  if (!satirlar) return { durum: okundu ? 'okunmadi' : 'yok', madde: null, emirDuzeyi: false };
  const l = satirlar.filter((x) => s.maddeler.includes(x.madde));
  if (!l.length) return { durum: 'yok', madde: null, emirDuzeyi: false };
  let en = l[0]!;
  for (const x of l) if (AGIRLIK[satirDurumu(x)] > AGIRLIK[satirDurumu(en)]) en = x;
  return { durum: satirDurumu(en), madde: en.madde, emirDuzeyi: l.every((x) => !x.isEmriDuzeyi) };
}

// Emir satırı: açık operasyonların en kötüsü ve sorunlu (eksik ya da uyarılı) operasyon sayısı. ilk: ilk sorunlu operasyonun sırası.
export interface EmirHucresi { durum: HucreDurumu; madde: HazirlikMaddesi | null; sorunlu: number; ilk: number | null }
export function emirHucresi(oplar: readonly HucreOzeti[]): EmirHucresi {
  let en: HucreOzeti | null = null;
  let sorunlu = 0;
  let ilk: number | null = null;
  oplar.forEach((o, i) => {
    if (sorunluMu(o.durum)) { sorunlu += 1; if (ilk === null) ilk = i; }
    if (!en || AGIRLIK[o.durum] > AGIRLIK[en.durum]) en = o;
  });
  const e = en as HucreOzeti | null;
  return { durum: e ? e.durum : 'yok', madde: e ? e.madde : null, sorunlu, ilk };
}

// 3820: tablonun bütün sütunları (Durum hep görünür, sağda sabit). Gizlenebilir; varsayılanda gizli olanlar Arayüz ön bakışının listesidir.
// Madde sütunları hazırlık özetinden, öteki sütunlar paketin sunucunun yazdığı alanlarından okunur (tmi.plan, tmi.planSaati, tmi.ilkParca).
export type SutunAnahtari =
  | 'rota' | 'cizim' | 'makine' | 'kisi' | 'planBas' | 'malzeme' | 'fason' | 'nc' | 'takim' | 'aparat' | 'olcu' | 'ilkParca' | 'kontrolPlani'
  | 'talimat' | 'paket' | 'uretim' | OzelSutun;
export interface SutunSecenegi { anahtar: SutunAnahtari; baslik: string; grup: SutunGrubu; varsayilan: boolean }
// 4386: işin ayrıntısı (makine, kişi, adet) emirden hemen sonra gelir ki 1280'de yana kaydırmadan görünsün; hazırlık maddeleri ardından.
export const SUTUNLAR: readonly SutunSecenegi[] = [
  { anahtar: 'makine', baslik: 'Makine', grup: 'Plan', varsayilan: true },
  { anahtar: 'kisi', baslik: 'Kişi', grup: 'Plan', varsayilan: false },
  { anahtar: 'uretim', baslik: 'Üretim', grup: 'Terminal', varsayilan: false },
  { anahtar: 'rota', baslik: 'Rota', grup: 'Rota', varsayilan: false },
  { anahtar: 'cizim', baslik: 'Çizim rev', grup: 'Rota', varsayilan: false },
  { anahtar: 'planBas', baslik: 'Plan başlangıcı', grup: 'Plan', varsayilan: false },
  { anahtar: 'malzeme', baslik: 'Girdi stoğu', grup: 'Malzeme', varsayilan: false },
  { anahtar: 'fason', baslik: 'Fason', grup: 'Malzeme', varsayilan: false },
  { anahtar: 'nc', baslik: 'NC', grup: 'Takım', varsayilan: false },
  { anahtar: 'takim', baslik: 'Takım', grup: 'Takım', varsayilan: false },
  { anahtar: 'aparat', baslik: 'Aparat', grup: 'Takım', varsayilan: false },
  { anahtar: 'olcu', baslik: 'Ölçü aleti', grup: 'Kalite', varsayilan: false },
  { anahtar: 'ilkParca', baslik: 'İlk parça', grup: 'Kalite', varsayilan: false },
  { anahtar: 'kontrolPlani', baslik: 'Kontrol planı', grup: 'Kalite', varsayilan: false },
  { anahtar: 'talimat', baslik: 'Talimat', grup: 'Terminal', varsayilan: false },
  { anahtar: 'paket', baslik: 'Paket', grup: 'Terminal', varsayilan: false },
  ...OZEL_MADDELER.map((m): SutunSecenegi => ({ anahtar: ozelSutun(m), baslik: OZEL[m].baslik, grup: OZEL[m].grup, varsayilan: false })),
];
const SUTUN_ANAHTARLARI = new Set<string>(SUTUNLAR.map((s) => s.anahtar));
export const varsayilanGizli = (): ReadonlySet<SutunAnahtari> => new Set(SUTUNLAR.filter((s) => !s.varsayilan).map((s) => s.anahtar));
// Saklanan seçim okunamazsa ya da bozuksa varsayılan; bilinmeyen anahtar atılır.
// 3962 öncesi saklanan seçimde operasyona özgü sütunlar yoktur; işaret yoksa onlar gizli sayılır ki eski seçim 15 yeni sütunu açmasın.
export const GIZLI_SURUM = '~3962';
export function gizliOku(ham: string | null): ReadonlySet<SutunAnahtari> {
  if (ham === null) return varsayilanGizli();
  try {
    const l: unknown = JSON.parse(ham);
    if (!Array.isArray(l)) return varsayilanGizli();
    const g = new Set(l.filter((x): x is SutunAnahtari => typeof x === 'string' && SUTUN_ANAHTARLARI.has(x)));
    if (!l.includes(GIZLI_SURUM)) for (const m of OZEL_MADDELER) g.add(ozelSutun(m));
    return g;
  } catch { return varsayilanGizli(); }
}
export const gizliYazi = (g: ReadonlySet<SutunAnahtari>): string => JSON.stringify([GIZLI_SURUM, ...g]);

// Plan bilgisi: kişi kaynağında kişinin adı, canlı plandaki başlangıç ve bitiş. Termin riski: plan bitişi terminin günü bittikten sonra.
interface PlanAlanlari { due?: string; tmi?: { plan?: { canli?: boolean; kaynak?: { tur?: string; ad?: string } | null } | null; planSaati?: { baslangic?: unknown; bitis?: unknown } | null } | null }
export interface PlanBilgisi { kisi: string | null; kisiPlani: boolean; baslangic: number | null; bitis: number | null; terminRiski: boolean }
export function planBilgisi(p: PlanAlanlari): PlanBilgisi {
  const plan = p.tmi?.plan;
  const kisiPlani = plan?.kaynak?.tur === 'kisi';
  const kisi = kisiPlani && typeof plan?.kaynak?.ad === 'string' && plan.kaynak.ad ? plan.kaynak.ad : null;
  const s = p.tmi?.planSaati;
  const zaman = (v: unknown) => { const t = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
  const baslangic = zaman(s?.baslangic), bitis = zaman(s?.bitis);
  const termin = /^\d{4}-\d{2}-\d{2}$/.test(p.due ?? '') ? new Date(`${p.due!}T23:59:59`).getTime() : null;
  return { kisi, kisiPlani, baslangic, bitis, terminRiski: bitis !== null && termin !== null && bitis > termin };
}

// İlk parça: kararı Kalite Merkezi'nin (tmi.ilkParca); karar yoksa ve istasyon istiyorsa "Bekliyor". Ret üretimi durdurmaz (559 2), uyarıdır.
export type IlkParcaDurumu = 'onay' | 'ret' | 'bekliyor' | null;
export function ilkParcaDurumu(p: { tmi?: unknown }, karar: 'onay' | 'ret' | null): IlkParcaDurumu {
  if (karar) return karar;
  const t = p.tmi && typeof p.tmi === 'object' ? (p.tmi as { ilkParcaGerekli?: unknown }) : null;
  return t?.ilkParcaGerekli === true ? 'bekliyor' : null;
}
const ILK_PARCA_AGIRLIK: Readonly<Record<Exclude<IlkParcaDurumu, null>, number>> = { ret: 3, bekliyor: 2, onay: 1 };
export const enKotuIlkParca = (l: readonly IlkParcaDurumu[]): IlkParcaDurumu =>
  l.reduce<IlkParcaDurumu>((a, b) => (b !== null && (a === null || ILK_PARCA_AGIRLIK[b] > ILK_PARCA_AGIRLIK[a]) ? b : a), null);

// 4386: makinenin adı. Sunucu planın makinesini pakete `mc` diye yazar; yoksa istasyonun adı, o da yoksa kod.
interface TesisAdlari { sts: readonly { id: string; name: string }[]; mcs: readonly { id: string; name: string }[] }
export interface MakineEtiketi { ad: string | null; kod: string }
export function makineEtiketi(p: { machine?: string | null; mc?: string | null }, tesis: TesisAdlari): MakineEtiketi {
  const mc = p.mc ? tesis.mcs.find((m) => m.id === p.mc) : undefined;
  if (mc?.name) return { ad: mc.name, kod: mc.id };
  const st = p.machine ? tesis.sts.find((s) => s.id === p.machine) : undefined;
  if (st?.name) return { ad: st.name, kod: st.id };
  return { ad: null, kod: p.mc || p.machine || '' };
}
export const makineMetni = (m: MakineEtiketi): string => (m.ad ? `${m.ad} ${m.kod}`.trim() : m.kod);

// 4386: terminalde paketin son hareketini yazan kişi (durum kaydı). Aynı pakette en geç kayıt kazanır. Yeni kayıtlar öncekine eklenir
// (ekran yalnız son okumadan sonrakileri ister); hiçbir paket değişmezse önceki harita aynen döner, tablo yeniden çizilmez.
export interface SonKisi { ad: string; at: number }
export function sonKisiler(
  kayitlar: readonly { pkgId?: string | null; userName?: string | null; at: number }[], onceki: ReadonlyMap<string, SonKisi> = new Map(),
): ReadonlyMap<string, SonKisi> {
  let m: Map<string, SonKisi> | null = null;
  for (const k of kayitlar) {
    if (!k.pkgId || !k.userName) continue;
    const o = (m ?? onceki).get(k.pkgId);
    if (o && k.at <= o.at) continue;
    m ??= new Map(onceki);
    m.set(k.pkgId, { ad: k.userName, at: k.at });
  }
  return m ?? onceki;
}
// Açılışta son 14 gün; sonra yalnız son okumadan bu yana (saat farkı ve geç yazılan kayıt için 5 dk geri payla; aynı kayıt yeniden
// gelirse etkisizdir).
export function sonKisiSorgusu(sonOkuma: number | null, simdi: number): { from: number; limit: number } {
  return sonOkuma === null ? { from: simdi - 14 * 864e5, limit: 20000 } : { from: sonOkuma - 5 * 60_000, limit: 2000 };
}
// Kişi sırası: canlı plandaki kişi, işin atandığı kişi (iş emri ya da saha ataması; sunucu tmi.yer'e adıyla yazar), terminalde son
// hareketi yazan kişi. Hiçbiri yoksa null.
export type KisiBilgisi = { ad: string; kaynak: 'plan' | 'atama' } | { ad: string; kaynak: 'terminal'; at: number } | null;
export function kisiBilgisi(p: { tmi?: unknown }, plan: Pick<PlanBilgisi, 'kisi'>, son: SonKisi | undefined): KisiBilgisi {
  if (plan.kisi) return { ad: plan.kisi, kaynak: 'plan' };
  const yer = (p.tmi as { yer?: { tur?: unknown; ad?: unknown } | null } | null | undefined)?.yer;
  if (yer?.tur === 'kisi' && typeof yer.ad === 'string' && yer.ad) return { ad: yer.ad, kaynak: 'atama' };
  return son ? { ad: son.ad, kaynak: 'terminal', at: son.at } : null;
}

// 4386: emrin adedi ve biten adet. Adet paketlerin hedefidir (CORE emrinde her operasyon aynı hedefi taşır; farklıysa en büyüğü).
// Biten: son paketli operasyonun sağlamı (parça son operasyondan geçince biter); önceki operasyonlar sayılmaz. Hiçbir operasyonda
// sonuç yoksa null (sıfır uydurulmaz); başka operasyon başladıysa ve sonuncusu başlamadıysa 0. Satırlar rota sırasındadır.
export interface EmirAdedi { hedef: number | null; biten: number | null; hurda: number }
export function emirAdedi(oplar: readonly { paket: { target?: number | null } | null; sonuc: { good: number; scrap: number } | null }[]): EmirAdedi {
  const paketli = oplar.filter((x) => x.paket);
  const hedefler = paketli.flatMap((x) => (typeof x.paket!.target === 'number' && x.paket!.target > 0 ? [x.paket!.target] : []));
  const son = paketli[paketli.length - 1];
  const sonucVar = paketli.some((x) => x.sonuc);
  return {
    hedef: hedefler.length ? Math.max(...hedefler) : null,
    biten: !sonucVar ? null : son?.sonuc ? son.sonuc.good : 0,
    hurda: paketli.reduce((a, x) => a + (x.sonuc?.scrap ?? 0), 0),
  };
}
