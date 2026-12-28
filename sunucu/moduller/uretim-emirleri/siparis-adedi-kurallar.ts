import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// 4895: emri açılmış kalemin sipariş adedi değişince emirlerin ne olacağı. Saf hesap: aynı durum aynı kararı verir; onay penceresi ve
// yazma bu hesabı ayrı ayrı koşar, karar değiştiyse yeniden sorulur.
export interface AdetPartisi { partiId: number | null; emirTuru: EmirTuru; eski: number; yeni: number }
export interface AdetTakvimi { takvimId: number; sira: number; eski: number; yeni: number }
export interface AdetEmri {
  id: number; no: string; partiId: number | null; emirTuru: EmirTuru; adet: number;
  // Emrin bağlı olduğu teslim takvimi satırı.
  takvimId?: number | null | undefined;
  // Adedi neden değişmez (4474'ün koşulu); değişebilirse null.
  engel: string | null;
  smartes: boolean;
  // Siparişten açılmış, taslak, satın alma siparişi ve stok bağı yok (UE-SA-03): adedi 0'a inerse iptal edilebilir.
  dokunulmamis: boolean;
}
// İkinci emrin neden açılmayacağı; açılabiliyorsa null.
export type AcilmamaNedeni = 'ayar-kapali' | 'uretilmez' | 'proje-kapali';
export interface AdetGirdisi {
  partiler: readonly AdetPartisi[];
  takvim?: readonly AdetTakvimi[] | undefined;
  // Kaleme bağlı, iptal olmayan, telafi ve rework dışı bütün emirler (gelir payının kümesi, 4370); sıra açılış sırasıdır.
  emirler: readonly AdetEmri[];
  acilmaz: AcilmamaNedeni | null;
}
export type EmirKarari =
  | { islem: 'buyur' | 'kuculur' | 'iptal'; emirId: number; no: string; eski: number; yeni: number }
  | { islem: 'yeni'; partiId: number | null; takvimId: number | null; emirTuru: EmirTuru; yeni: number };
export type EksikNedeni = AcilmamaNedeni | 'rework' | 'emir-yok' | 'kesirli' | 'smartes';
export interface AdetKarari {
  emirler: EmirKarari[];
  // Artıştan emre yazılamayan adet ve nedeni.
  eksikler: { adet: number; neden: EksikNedeni }[];
  // Azalıştan emirlerde kalan fazla; emirler: olduğu gibi kalan emirler ve nedenleri.
  fazlalar: { adet: number; emirler: { emirId: number; no: string; adet: number; neden: string }[] }[];
}

const yuvarla = (n: number): number => Math.round(n * 1000) / 1000;
const toplam = <T>(l: readonly T[], f: (x: T) => number): number => yuvarla(l.reduce((t, x) => t + f(x), 0));
export const SMARTES_ADEDI = 'adedi SmartES\'te değişir';
export const DOKUNULMUS_EMIR = 'planlanmış ya da satın alma ve stok bağı var';

interface Parca extends AdetPartisi { takvimId: number | null }
interface Kova { partiler: readonly Parca[]; emirler: readonly AdetEmri[] }
// Emri teslim satırlarına dağıtılmış partisiz kalemde hesabın parçası teslim satırıdır; dağıtılmamışta kalemin bütünüdür.
const takvimleMi = (g: AdetGirdisi): boolean => g.partiler.length <= 1 && g.emirler.some((e) => e.adet > 0 && (g.takvim ?? []).some((t) => t.takvimId === e.takvimId));
const uyar = (e: AdetEmri, p: Parca): boolean => e.emirTuru === p.emirTuru
  && (p.takvimId === null ? e.partiId === p.partiId || e.partiId === null : e.takvimId === p.takvimId || (e.takvimId ?? null) === null);
// Partisiz emir kalemin bütününü karşılar: böyle emri olan partili kalemde partiler ayrı ayrı sayılsaydı emirsiz görünüp baştan açılırdı.
// Bölünen emrin üst kaydı 0 adetlidir; adedi partilerindedir, hesaba girmez.
function kovalar(g: AdetGirdisi): Kova[] {
  const emirler = g.emirler.filter((e) => e.adet > 0);
  const tek = g.partiler[0];
  const parcalar: Parca[] = takvimleMi(g)
    ? (g.takvim ?? []).map((t) => ({ partiId: tek?.partiId ?? null, emirTuru: tek?.emirTuru ?? 'seri', takvimId: t.takvimId, eski: t.eski, yeni: t.yeni }))
    : g.partiler.map((p) => ({ ...p, takvimId: null }));
  const kendi = (e: AdetEmri, p: Parca): boolean => (p.takvimId === null ? e.partiId === p.partiId : e.takvimId === p.takvimId);
  if (parcalar.length <= 1 || emirler.some((e) => !parcalar.some((p) => kendi(e, p)))) return [{ partiler: parcalar, emirler }];
  return parcalar.map((p) => ({ partiler: [p], emirler: emirler.filter((e) => kendi(e, p)) }));
}

export function siparisAdediKarari(g: AdetGirdisi): AdetKarari {
  const sonuc: AdetKarari = { emirler: [], eksikler: [], fazlalar: [] };
  const kovaListesi = kovalar(g);
  // Teslimler arasında adet kaydırmak toplam üretimi değiştirmez: satırların artışı ve azalışı kalemin toplam farkını aşmaz.
  let [ekTavani, fazlaTavani] = [Infinity, Infinity];
  if (takvimleMi(g)) {
    const parcalar = kovaListesi.flatMap((k) => k.partiler);
    const [eski, yeni, emirli] = [toplam(parcalar, (p) => p.eski), toplam(parcalar, (p) => p.yeni), toplam(kovaListesi.flatMap((k) => k.emirler), (e) => e.adet)];
    ekTavani = Math.max(0, Math.min(yeni - eski, yeni - emirli));
    fazlaTavani = Math.max(0, Math.min(eski - yeni, emirli - yeni));
  }
  for (const k of kovaListesi) {
    const m0 = toplam(k.partiler, (p) => p.eski);
    const m1 = toplam(k.partiler, (p) => p.yeni);
    const t = toplam(k.emirler, (e) => e.adet);
    // İkisinin küçüğü: plancının önceden büyüttüğü emir ikinci kez büyümez, bilerek yedekle açılmış emir yedeğini korur.
    const ek = yuvarla(Math.max(0, Math.min(m1 - m0, m1 - t, ekTavani)));
    const fazla = yuvarla(Math.max(0, Math.min(m0 - m1, t - m1, fazlaTavani)));
    ekTavani -= ek;
    fazlaTavani -= fazla;
    if (ek > 0) artir(k, ek, g.acilmaz, sonuc);
    else if (fazla > 0) azalt(k, fazla, sonuc);
  }
  return sonuc;
}

function artir(k: Kova, ek: number, acilmaz: AcilmamaNedeni | null, sonuc: AdetKarari): void {
  if (k.emirler.length === 0) { sonuc.eksikler.push({ adet: ek, neden: 'emir-yok' }); return; }
  if (!Number.isInteger(ek)) { sonuc.eksikler.push({ adet: ek, neden: 'kesirli' }); return; }
  let kalan = ek;
  const artan = k.partiler.filter((p) => p.yeni > p.eski);
  for (const [i, p] of artan.entries()) {
    const pay = i === artan.length - 1 ? kalan : Math.min(kalan, Math.trunc(p.yeni - p.eski));
    if (pay <= 0) continue;
    kalan -= pay;
    const hedef = k.emirler.findLast((e) => e.engel === null && !e.smartes && uyar(e, p));
    if (hedef !== undefined) {
      const once = sonuc.emirler.find((x) => x.islem === 'buyur' && x.emirId === hedef.id);
      if (once !== undefined) once.yeni += pay;
      else sonuc.emirler.push({ islem: 'buyur', emirId: hedef.id, no: hedef.no, eski: hedef.adet, yeni: hedef.adet + pay });
    } else if (k.emirler.some((e) => e.smartes)) sonuc.eksikler.push({ adet: pay, neden: 'smartes' });
    else if (p.emirTuru === 'rework') sonuc.eksikler.push({ adet: pay, neden: 'rework' });
    else if (acilmaz !== null) sonuc.eksikler.push({ adet: pay, neden: acilmaz });
    else sonuc.emirler.push({ islem: 'yeni', partiId: p.partiId, takvimId: p.takvimId, emirTuru: p.emirTuru, yeni: pay });
  }
}

function azalt(k: Kova, fazla: number, sonuc: AdetKarari): void {
  let kalan = fazla;
  const kalanlar: AdetKarari['fazlalar'][number]['emirler'] = [];
  const azalan = k.partiler.filter((p) => p.yeni < p.eski);
  for (const e of k.emirler.toReversed()) {
    if (kalan <= 0) break;
    if (!azalan.some((p) => uyar(e, p))) continue;
    const oldugu = (neden: string) => { kalanlar.push({ emirId: e.id, no: e.no, adet: e.adet, neden }); };
    if (e.smartes) { oldugu(SMARTES_ADEDI); continue; }
    if (e.engel !== null) { oldugu(e.engel); continue; }
    const dus = Math.min(e.adet, Math.trunc(kalan));
    if (dus <= 0) { oldugu('fark tam sayı değil'); continue; }
    if (dus === e.adet && !e.dokunulmamis) { oldugu(DOKUNULMUS_EMIR); continue; }
    sonuc.emirler.push({ islem: dus === e.adet ? 'iptal' : 'kuculur', emirId: e.id, no: e.no, eski: e.adet, yeni: e.adet - dus });
    kalan = yuvarla(kalan - dus);
  }
  if (kalan > 0) sonuc.fazlalar.push({ adet: kalan, emirler: kalanlar.toReversed() });
}

// UE-SA-05 (4895 K4): onay geri alınınca kalemden çözülmeyecek dokunulmamış emirler. Aynı partiyi (ya da partisiz olarak kalemin bütününü)
// karşılayan, dokunulmuş ve iptal olmayan emir varsa parti yeniden onayda açık sayılır; çözülen ikinci emir sahipsiz kalır ya da aynı
// malzemeli başka kaleme bağlanırdı. İptal emir partiyi karşılamaz.
export interface KalanEmir { id: number; siparisSatiriId: number | null; siparisPartiId: number | null; durum: string }
export function kalemdeKalanlar(emirler: readonly KalanEmir[], dokunulmamis: ReadonlySet<number>): Set<number> {
  const duran = emirler.filter((e) => e.siparisSatiriId !== null && e.durum !== 'iptal' && !dokunulmamis.has(e.id));
  return new Set(emirler.filter((e) => dokunulmamis.has(e.id) && e.siparisSatiriId !== null
    && duran.some((x) => x.siparisSatiriId === e.siparisSatiriId && (x.siparisPartiId === e.siparisPartiId || x.siparisPartiId === null))).map((e) => e.id));
}

// Satırlar arasında kayan adet emirlere yazılmaz; kişi hangi teslimin emrinin farklı kaldığını görür.
export function takvimFarklari(g: AdetGirdisi, karar: AdetKarari): string[] {
  if (!takvimleMi(g) || karar.eksikler.length > 0 || karar.fazlalar.length > 0) return [];
  return (g.takvim ?? []).flatMap((t) => {
    const emirli = toplam(g.emirler.filter((e) => e.takvimId === t.takvimId), (e) => karar.emirler.find((k) => k.islem !== 'yeni' && k.emirId === e.id)?.yeni ?? e.adet)
      + toplam(karar.emirler.filter((k) => k.islem === 'yeni' && k.takvimId === t.takvimId), (k) => k.yeni);
    return t.yeni === t.eski || emirli === t.yeni ? [] : [`${String(t.sira)}. teslim ${yazi(t.yeni)} adet, emirleri ${yazi(emirli)} adette kaldı; toplam üretim yeter.`];
  });
}

const yazi = (n: number): string => String(yuvarla(n)).replace('.', ',');
const EKSIK_NEDENI: Readonly<Record<EksikNedeni, string>> = {
  'ayar-kapali': 'Sipariş onayında emir açma ayarı kapalı; emri elle açın.',
  uretilmez: 'Malzeme kartı üretilebilir değil; emir açılmadı.',
  'proje-kapali': 'Kalemin projesi kapalı ya da siparişe bağlı değil; emir açılmadı.',
  rework: '"Rework" türünde yeni emir açılmaz.',
  'emir-yok': 'Kalemin açık ya da bitmiş emri yok; emir açılmadı.',
  kesirli: 'Fark tam sayı değil; emri elle düzenleyin.',
  smartes: 'Emir SmartES\'ten geliyor; adedi orada değişir.',
};
export const eksikYazisi = (e: AdetKarari['eksikler'][number]): string => `${yazi(e.adet)} adet için emir yok. ${EKSIK_NEDENI[e.neden]}`;
export function fazlaYazisi(f: AdetKarari['fazlalar'][number]): string {
  const kalan = f.emirler.map((e) => `${e.no} ${yazi(e.adet)} kalır (${e.neden.replace(/[.\s]+$/u, '')})`).join('; ');
  return `${yazi(f.adet)} adet fazla üretilecek${kalan === '' ? '.' : `: ${kalan}.`}`;
}

// Kararın yanında kişinin bilmesi gereken, adedi değiştirmeyen durumlar.
export interface AdetNotuGirdisi {
  eski: number; yeni: number;
  emirler: readonly { no: string; emirTuru: EmirTuru; adet: number; saglam: number | null; bitti: boolean; telafi: number }[];
  partiTurleri: readonly EmirTuru[];
  uretilen: number;
  altParcalar: readonly { no: string; adet: number }[];
  turAdi: (t: EmirTuru) => string;
}
export function siparisAdediNotlari(g: AdetNotuGirdisi): string[] {
  const sonuc: string[] = [];
  for (const e of g.emirler) if (!g.partiTurleri.includes(e.emirTuru)) sonuc.push(`${e.no}: ${g.turAdi(e.emirTuru)} emrinin ${yazi(e.adet)} adedi toplama dahil, değişmez.`);
  const emirli = toplam(g.emirler, (e) => e.adet);
  if (g.yeni < g.eski && g.emirler.length > 0 && emirli < g.eski) {
    sonuc.push(`Siparişin ${yazi(g.eski - emirli)} adedi emirsizdi. Stoktan verilecekse emri "Adedi değiştir" ile düşürün.`);
  }
  if (g.uretilen > g.yeni) sonuc.push(`${yazi(g.uretilen - g.yeni)} adet fazla üretildi, stokta kalır.`);
  for (const e of g.emirler) {
    const eksik = e.bitti && e.saglam !== null ? e.adet - e.saglam - e.telafi : 0;
    if (eksik > 0) sonuc.push(`${e.no} ${yazi(eksik)} eksikle kapandı; eksik bu değişiklikle açılmaz, telafi emri açın.`);
  }
  for (const a of g.altParcalar) sonuc.push(`Alt parça emri ${a.no} ${yazi(a.adet)} adette kaldı.`);
  return sonuc;
}
