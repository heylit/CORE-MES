import { cikarmaOku, type CikarmaOkumasi } from '#paylasilan/plan-cikarilan.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { sureYaz as kokpitSuresi } from '../kokpit/kurallar.ts';
import { takvimMetni } from '../kokpit/plan-sirasi.ts';
import { kartAnahtari, kokCozucu } from '../kokpit/yerlestirme.ts';
import type { Bitenler } from '../motor/kurallar.ts';
import { gunYaz, saatOku } from '../siparis/kurallar.ts';
import { guncelGecikme, planDisi, type PlanVerisi, type Siparis } from '../tipler.ts';
import { emirNedenleri, type KaynakEmirleri, type Neden, type NedenGirdisi, type NedenTuru } from './nedenler.ts';

// Satış siparişleri sayfasının saf hesabı: plandaki iş emirleri satış siparişinde toplanır; satırdaki durum, termin ve bitiş siparişin en
// ağır iş emrinden gelir (üçü ayrı emirden gelse satır kendi içinde çelişirdi).
export type SiparisBaglari = NonNullable<DurumCevabi['siparisBaglari']>;
export type EmirIsaretleri = NonNullable<DurumCevabi['emirIsaretleri']>;
export type Ton = 'hata' | 'uyari' | 'tamam' | 'yok';
export type EmirHali = 'gec' | 'disi' | 'yersiz' | 'sinirda' | 'iyi' | 'terminsiz' | 'bitti';
const HAL_SIRASI: Readonly<Record<EmirHali, number>> = { gec: 0, disi: 1, yersiz: 2, sinirda: 3, iyi: 4, terminsiz: 5, bitti: 6 };
const HAL_TONU: Readonly<Record<EmirHali, Ton>> = { gec: 'hata', disi: 'uyari', yersiz: 'uyari', sinirda: 'uyari', iyi: 'tamam', terminsiz: 'yok', bitti: 'yok' };
const GUN = 24;
// "Son gününde": terminine iki günden az kalan iş (0 dahil, 48 saat hariç).
export const SON_GUN_SAATI = 48;
const GEC_ESIGI = 0.05;
const PARCA_KALMADI = 'Parça kalmadı';
export const DALDA_PARCA_KALMADI = 'Bir dalda parça kalmadı';
export const PARCA_KALMADI_NEDENI = 'Parçalar hurda ya da red oldu, sıradaki adıma parça kalmadı';
export const ROTA_BEKLIYOR_NEDENI = 'Rota bekliyor: ürünün rotası yürürlüğe girince plana alınabilir';
const SONSUZ = Number.MAX_SAFE_INTEGER;

// Kokpit'in süresinin en büyük birimi: aynı sipariş iki ekranda aynı günü gösterir.
export function sureYaz(saat: number): string {
  const [n = '', birim = ''] = kokpitSuresi(saat).split(' ');
  return birim === 'gün' ? `${n} gün` : birim === 'sa' ? `${n} saat` : 'bir saatten az';
}

export interface EmirKaydi {
  // Kök emrin kimliği; alt düğümler ("-Y1") `isler`dedir, ayrı emir sayılmaz.
  id: string; isler: string[]; no: string; urun: string; adet: number | null; termin: number | null; bitis: number | null; gec: number | null;
  // 5388: planda yeri, planlamacı emri Kokpit'te plandan çıkardığı için yok.
  cikarildi: boolean;
  hal: EmirHali; ton: Ton; durum: string; nedenler: Neden[]; takvim: string | null;
  // Emrin sıradaki adımına sağlam parça kalmadı: 'hepsi' plan ne derse desin yapılacak iş yok, 'dal' yalnız bir dal kesildi. rotaBekliyor: plana
  // almanın engeli ürünün yürürlükte rotası olmaması.
  parcaKalmadi: 'hepsi' | 'dal' | null; rotaBekliyor: boolean; terminGecti: boolean;
  // Bu ayrı açılmış alt emrin beslediği emrin numarası.
  besler: string | null;
}
export type SatirEylemi = 'kokpit' | 'emri-ac' | null;
export interface SatisKaydi {
  id: string;
  // Siparişe bağlı olmayan iş emri; bağ okunamadıysa da true'dur (bağlı değil denmez, liste "İş emirleri" adını alır).
  siparissiz: boolean; siparisId: string | null; no: string; gizli: boolean; musteri: string | null; urun: string;
  // Ana iş emirleri en ağırı başta; besleyen alt emirler ayrıdır, siparişin durumuna ve terminine girmez.
  emirler: EmirKaydi[]; besleyen: EmirKaydi[]; agir: EmirKaydi;
  // En son biten ana emrin bitişi.
  son: number | null;
}

const KOK = /^(.*?)(?:-Y\d+)+$/;
const kokEmri = (id: string): string => KOK.exec(id)?.[1] ?? id;
const ACIK_DEGIL = new Set(['tamam', 'iptal']);

export interface SatisGirdisi extends NedenGirdisi {
  emirler: KaynakEmirleri | null; bag: SiparisBaglari | null | undefined; isaret?: EmirIsaretleri | null | undefined; biten: Bitenler; emirNo: (id: string) => string;
}

function emirKur(g: SatisGirdisi, id: string, isler: readonly Siparis[], cikarma: CikarmaOkumasi): EmirKaydi {
  const D = g.c.D; const kok = isler.find((s) => s.id === id) ?? (isler[0] as Siparis);
  const acik = isler.filter((s) => !g.biten.siparis.has(s.id));
  // Bitişi kök emir belirler (alt düğümler onu besler); kök bitmiş ya da gelmemişse kalanlar.
  const ana = acik.some((s) => s.id === id) ? acik.filter((s) => s.id === id) : acik;
  const termin = saatOku(D, kok.termin);
  const plandaki = ana.map((s) => g.kayitli?.J[s.id] ?? null);
  const yerlesti = plandaki.length > 0 && plandaki.every((j) => j !== null && j.C !== null);
  const bitis = yerlesti ? Math.max(...plandaki.map((j) => j?.C ?? 0)) : null;
  const T = yerlesti ? guncelGecikme(termin, bitis, Math.max(...plandaki.map((j) => j?.T ?? 0))) : null;
  const gec = T !== null && T > GEC_ESIGI ? T : null; const pay = bitis === null || termin === null ? null : termin - bitis;
  const isaret = g.isaret?.[id]; const parcaKalmadi = isaret?.parcaKalmadi ?? null; const parcasiz = parcaKalmadi === 'hepsi';
  const terminGecti = termin !== null && termin < g.simdi;
  const hal: EmirHali = parcasiz ? 'yersiz' : kok.havuz === true ? 'disi' : acik.length === 0 ? 'bitti' : !yerlesti ? 'yersiz' : gec !== null ? 'gec' : pay === null ? 'terminsiz' : pay < SON_GUN_SAATI ? 'sinirda' : 'iyi';
  const cikarildi = hal === 'yersiz' && !parcasiz && ana.some((s) => cikarma.disarida(s.id));
  const kalani = cikarildi && Object.keys(g.kayitli?.ops ?? {}).some((x) => !cikarma.cikan(x) && ana.some((s) => x.startsWith(`${s.id}.`)));
  const planda = hal !== 'disi' && hal !== 'yersiz' && hal !== 'bitti'; const t = g.bag?.[id]?.takvim ?? null;
  const u = D.urunler.find((x) => x.id === kok.urun);
  return {
    id, isler: isler.map((s) => s.id), no: g.emirNo(id), urun: u?.ad ?? kok.ad ?? '', adet: Number.isFinite(kok.adet) ? kok.adet : null, termin, bitis: planda ? bitis : null, gec: planda ? gec : null,
    parcaKalmadi, rotaBekliyor: hal === 'disi' && isaret?.rotaBekliyor === true, terminGecti, cikarildi,
    hal, ton: parcasiz || (hal === 'disi' && terminGecti) ? 'hata' : HAL_TONU[hal],
    durum: parcasiz ? PARCA_KALMADI : hal === 'gec' ? `${sureYaz(gec ?? 0)} geç` : hal === 'disi' ? 'Plana alınmamış' : hal === 'yersiz' ? (kalani ? 'Kalanı çıkarıldı' : cikarildi ? 'Plandan çıkarıldı' : 'Planda yeri yok') : hal === 'sinirda' ? 'Son gününde' : hal === 'iyi' ? `${sureYaz(pay ?? 0)} erken` : hal === 'terminsiz' ? 'Termin yok' : 'Adımları bitti',
    nedenler: planda ? emirNedenleri(g, isler.map((s) => s.id), ana[0]?.id ?? id, gec) : [], takvim: t === null ? null : takvimMetni(t), besler: null,
  };
}

// Aynı hâlde terminine göre payı en az olan önce (geç işte en çok geciken), sonra termini yakın olan.
const pay = (e: EmirKaydi): number => (e.termin === null ? SONSUZ : e.bitis === null ? SONSUZ - 1 : e.termin - e.bitis);
const agirlik = (a: EmirKaydi, b: EmirKaydi): number => HAL_SIRASI[a.hal] - HAL_SIRASI[b.hal] || pay(a) - pay(b) || (a.termin ?? SONSUZ) - (b.termin ?? SONSUZ);

export function satisKayitlari(g: SatisGirdisi): SatisKaydi[] {
  const kaynak = new Map((g.emirler?.orders ?? []).map((o) => [o.id, o]));
  const oge = new Map<string, Siparis[]>();
  for (const s of g.c.D.siparisler) {
    const k = kokEmri(s.id);
    if (s.iptal === true || ACIK_DEGIL.has(kaynak.get(k)?.status ?? '')) continue;
    // Emirler okunamadıysa biten emir yalnız plandan anlaşılır (plandanBitenler).
    if (g.emirler === null && !planDisi(s) && g.biten.siparis.has(s.id)) continue;
    const l = oge.get(k); if (l) l.push(s); else oge.set(k, [s]);
  }
  const cikarma = cikarmaOku(g.c);
  const emirler = [...oge].map(([id, l]) => emirKur(g, id, l, cikarma));
  // Biten ve kapanan emirler de çözücüye girer: partinin kökü listede olmasa da kardeşleri aynı satırda kalır.
  const kokBul = kokCozucu([...emirler, ...(g.emirler?.orders ?? []).filter((o) => !oge.has(o.id)).map((o) => ({ id: o.id, no: g.emirNo(o.id) }))]);
  const bagi = (id: string) => g.bag?.[kokBul(id)] ?? g.bag?.[id] ?? null;
  const grup = new Map<string, { ana: EmirKaydi[]; besleyen: EmirKaydi[]; bagEmri: string }>();
  for (const e of emirler) {
    const ust = kaynak.get(e.id)?.besleme?.ust ?? null; let hedef = e.id;
    const gorulen = new Set([e.id]);
    // Ayrı açılan alt emre sipariş yazılmaz; beslediği emrin siparişinde görünür. Zincir koparsa kendi satırıdır.
    for (let u = ust; bagi(hedef) === null && u !== null && !gorulen.has(kokEmri(u)); u = kaynak.get(hedef)?.besleme?.ust ?? null) { hedef = kokEmri(u); gorulen.add(hedef); }
    const bagli = bagi(hedef) !== null; const besleyen = bagli && hedef !== e.id;
    const k = kartAnahtari(besleyen ? hedef : e.id, g.bag, kokBul);
    const x = grup.get(k) ?? { ana: [], besleyen: [], bagEmri: besleyen ? hedef : e.id };
    (besleyen ? x.besleyen : x.ana).push(ust === null ? e : { ...e, besler: g.emirNo(kokEmri(ust)) });
    grup.set(k, x);
  }
  const kayitlar = [...grup].map(([id, x]): SatisKaydi => {
    x.ana.sort(agirlik); x.besleyen.sort(agirlik);
    const l = x.ana.length > 0 ? x.ana : x.besleyen; const agir = l[0] as EmirKaydi; const b = bagi(x.bagEmri);
    const urunler = [...new Set(l.map((e) => e.urun).filter((u) => u !== ''))]; const bitisler = l.flatMap((e) => (e.bitis === null ? [] : [e.bitis]));
    return {
      id, siparissiz: b === null, siparisId: b?.siparis ?? null, no: b?.no ?? agir.no, gizli: b !== null && b.no === null, musteri: b?.musteri ?? null,
      urun: urunler.length > 2 ? `${urunler[0] ?? ''} ve ${String(urunler.length - 1)} ürün daha` : urunler.join(', '),
      emirler: x.ana, besleyen: x.besleyen, agir, son: bitisler.length > 0 ? Math.max(...bitisler) : null,
    };
  });
  return kayitlar.sort((a, b) => agirlik(a.agir, b.agir) || a.no.localeCompare(b.no, 'tr', { numeric: true }));
}

// Emir plana alınacak hâlde mi: rotası yürürlüğe girmemiş ya da parçası kalmamış emirde "plana al" denmez, yapılacak iş emrin sayfasındadır.
export const planaAlinir = (e: EmirKaydi): boolean => e.hal === 'disi' && !e.rotaBekliyor;

const GUN_NEDENLERI: ReadonlySet<NedenTuru> = new Set<NedenTuru>(['fasonda', 'fasona-gidecek']);
// Fasondan geliş günü satış siparişinin işi değildir: ilk neden buysa satırda düğme çıkmaz, gün panelde ve Malzeme ve fason'da girilir.
export function emirEylemi(e: EmirKaydi): SatirEylemi {
  if (e.hal === 'disi' || e.parcaKalmadi === 'hepsi') return 'emri-ac';
  if (e.hal === 'yersiz') return 'kokpit';
  const ilk = e.nedenler[0]?.tur;
  return ilk === undefined ? (e.hal === 'gec' ? 'kokpit' : null) : GUN_NEDENLERI.has(ilk) ? null : 'kokpit';
}
export const gunBekler = (e: EmirKaydi): boolean => e.nedenler.some((n) => GUN_NEDENLERI.has(n.tur));

// Satırdaki neden: emrin ilk nedeni, kalanın sayısı.
function planNedeni(e: EmirKaydi): string | null {
  const [ilk, ...kalan] = e.nedenler;
  if (ilk === undefined) return e.hal === 'disi' ? (e.terminGecti ? 'Termini geçti, plan bunu hesaba katmıyor' : 'Plan bunu hesaba katmıyor') : null;
  return kalan.length > 0 ? `${ilk.yazi}, +${String(kalan.length)} neden` : ilk.yazi;
}
export function nedenYazisi(e: EmirKaydi): string | null {
  if (e.parcaKalmadi === 'hepsi' || e.rotaBekliyor) return `${e.terminGecti ? 'Termini geçti. ' : ''}${e.parcaKalmadi === 'hepsi' ? PARCA_KALMADI_NEDENI : ROTA_BEKLIYOR_NEDENI}`;
  return [e.parcaKalmadi === 'dal' ? DALDA_PARCA_KALMADI : null, planNedeni(e)].filter((s) => s !== null).join('. ') || null;
}
const gunNo = (t: number): number => Math.floor(t / GUN);
export const sonraBiten = (x: SatisKaydi): number | null => (x.son !== null && x.agir.bitis !== null && gunNo(x.son) > gunNo(x.agir.bitis) ? x.son : null);

// Birden çok iş emrinin dağılımı ("1/3 iş emri geç", "1 tanesi plana alınmamış") ve besleyen emrin gecikmesi.
export function dagilim(x: SatisKaydi): string[] {
  const n = (h: EmirHali): number => x.emirler.filter((e) => e.hal === h).length; const cok = x.emirler.length > 1;
  const besleyenGec = x.besleyen.filter((e) => e.hal === 'gec').length;
  // Satırın durumu en ağır emrinkidir; onunki nedende yazar, ötekilerin kesildiği burada.
  const parcasiz = [...x.emirler, ...x.besleyen].filter((e) => e !== x.agir && e.parcaKalmadi !== null).length;
  const yersiz = x.emirler.filter((e) => e.hal === 'yersiz' && e.parcaKalmadi !== 'hepsi' && !e.cikarildi).length, cikan = x.emirler.filter((e) => e.cikarildi).length;
  return [
    cok && n('gec') > 0 ? `${String(n('gec'))}/${String(x.emirler.length)} iş emri geç` : '',
    cok && n('disi') > 0 ? `${String(n('disi'))} tanesi plana alınmamış` : '', cok && yersiz > 0 ? `${String(yersiz)} tanesinin planda yeri yok` : '', cok && cikan > 0 ? `${String(cikan)} tanesi plandan çıkarıldı` : '',
    cok && n('sinirda') > 0 && x.agir.hal !== 'sinirda' ? `${String(n('sinirda'))} tanesi son gününde` : '', besleyenGec > 0 ? `besleyen ${String(besleyenGec)} emir geç` : '',
    parcasiz > 0 ? `${String(parcasiz)} iş emrinde parça kalmadı` : '',
  ].filter((s) => s !== '');
}
export const takvimYazisi = (x: SatisKaydi): string | null => [...x.emirler, ...x.besleyen].find((e) => e.takvim !== null)?.takvim ?? null;
const buyukBas = (s: string): string => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);
export function dikkatYazisi(D: PlanVerisi, x: SatisKaydi): string {
  const son = sonraBiten(x); const d = [...dagilim(x), ...(son === null ? [] : [`son iş emri ${gunYaz(D, son).slice(0, 5)} biter`])].join(', ');
  return [d === '' ? null : buyukBas(d), nedenYazisi(x.agir), takvimYazisi(x)].filter((s): s is string => s !== null).join('. ');
}

// Müşteri bu kadar gün uzatırsa bütün iş emirleri yetişir: en çok gecikenin günü, yukarı yuvarlanır.
export function uzatmaGunu(x: SatisKaydi): number | null {
  const l = x.siparissiz ? [] : x.emirler.flatMap((e) => (e.gec === null ? [] : [e.gec]));
  return l.length > 0 ? Math.ceil(Math.max(...l) / GUN) : null;
}

export type Suzgec = 'gec' | 'sinirda' | 'disi' | 'hepsi' | 'siparissiz';
export const SUZGECLER: readonly Suzgec[] = ['gec', 'sinirda', 'disi', 'hepsi', 'siparissiz'];
// Sipariş, emirlerinden biri uyuyorsa süzgeçte görünür: durumu en ağır emrinki olsa da öteki sorunu saklanmaz. Yalnız besleyen emri
// kalan siparişin durumu o emrindir.
export function suzgeceUyar(x: SatisKaydi, s: Suzgec): boolean {
  if (s === 'siparissiz') return x.siparissiz;
  if (x.siparissiz) return false;
  if (s === 'hepsi') return true;
  const l = [x.agir, ...x.emirler];
  if (s === 'disi') return l.some((e) => e.hal === 'disi' || e.hal === 'yersiz');
  return l.some((e) => e.hal === s) || (s === 'gec' && x.besleyen.some((e) => e.hal === 'gec'));
}
export const suzgecSayisi = (l: readonly SatisKaydi[], s: Suzgec): number => l.filter((x) => suzgeceUyar(x, s)).length;
export const siparissizGec = (l: readonly SatisKaydi[]): number => l.filter((x) => x.siparissiz && x.emirler.some((e) => e.hal === 'gec')).length;
export const acilisSuzgeci = (l: readonly SatisKaydi[]): Suzgec => (suzgecSayisi(l, 'gec') > 0 ? 'gec' : l.some((x) => !x.siparissiz) ? 'hepsi' : 'siparissiz');

const sade = (s: string): string => s.toLocaleLowerCase('tr-TR');
// Arama süzgece bakmaz: süzgeç yüzünden "yok" denmez.
export function ara(l: readonly SatisKaydi[], metin: string): SatisKaydi[] {
  const q = sade(metin.trim());
  return l.filter((x) => sade([x.no, x.musteri ?? '', ...[...x.emirler, ...x.besleyen].flatMap((e) => [e.no, e.urun])].join(' ')).includes(q));
}
