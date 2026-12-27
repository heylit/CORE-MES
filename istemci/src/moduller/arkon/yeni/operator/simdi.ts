import { gorevSec, ISI_BITIR, type GorevTuru } from './kurallar.ts';
import type { Gorev, IlkParcaDurumu, Is, KontrolTakvimi } from './tipler.ts';
import { sinirYazisi } from '../../../../ortak/cizim/kurallar.ts';
import { sayi } from '../cekirdek/bicim.ts';

// "Şimdi" satırı: işin bekleyen bütün görevleri, öncelik sırasıyla. Görevlerin kuralları kurallar.ts'tedir (gorevSec); burada yalnız sıra ve
// o kuralların görmediği üç kaynak vardır: sınır dışı ölçü, malzeme, hazırlık maddesi. Satır ilkini yazar, kalanı "+N" ile açılır.
export type SimdiTuru = GorevTuru | 'sinirDisi' | 'malzeme' | 'talimat' | 'madde' | 'hedef';
export interface SimdiGorevi extends Gorev { tur: SimdiTuru; sira?: number }

// Bekleyiş (numune kalitede, karar bekleniyor) operatörün yapacağı bir işi örtmez; yapılacak görevlerden sonra gelir.
const ONCELIK: Readonly<Record<SimdiTuru, number>> = {
  bos: 0, bitti: 0, ret: 1, durus: 2, devam: 2, sinirDisi: 3, takim: 4, malzeme: 5,
  firin: 6, kit: 6, lot: 6, talimat: 6, madde: 6, hazirlik: 7, basla: 7, ilkOnay: 7, ilkGonder: 8, ilkSay: 8, olc: 9, numune: 9, hedef: 10,
  numunede: 11, kararda: 11, sonraki: 12, surer: 13,
};
// Görev söylenince onunla çelişen görevler listeye girmez: ilk parça sayılmadan numune gönderilmez, hazırlıktaki işte üretim ölçüsü istenmez.
const ORTER: Readonly<Partial<Record<GorevTuru, readonly GorevTuru[]>>> = {
  hazirlik: ['olc', 'numune', 'ilkGonder', 'ilkOnay', 'kararda'], ilkSay: ['olc', 'numune', 'kararda'], numunede: ['numune', 'kararda'],
};

// Malzeme işin durumuna göre yer değiştirir: başlamamış işte talimattan önce sorulur; üretim başladıysa ölçümün ve ilk parçanın önüne geçmez.
// Biten parça hedef dolunca ya da iş bitince gönderilir; o zamana kadar adımdaki sayıdır.
const MALZEME_SIRASI = 9.5, GONDER_SIRASI = 10.5, BITMIS_ISTE_GONDER = -1;

export interface SimdiEki {
  // Sınır dışı ölçülmüş, parçası ayrılmamış ve yeniden uygun ölçülmemiş noktalar (ölçü numarası sırasıyla yazılır).
  sinirDisi?: readonly { id: number; ad: string; deger: string; an?: number }[];
  // Parça bu ekrandan ayrılabiliyor mu; ayrılamıyorsa satır yeniden ölçtürür.
  ayrilir?: boolean;
  // Başlatmanın malzeme cümlesi; okunamadıysa ya da yeterliyse null ("hazır" yazılmaz).
  malzeme?: { metin: string } | null;
  // Bekleyen malzeme işleri (stoğun `useIsim`i); okunmadıysa ya da yetki yoksa null. yetkili: malzeme düğmesi çıkar mı.
  malzemeIsleri?: readonly { eylem: 'al' | 'cek' | 'iste' | 'gonder'; n: number; metin: string }[] | null;
  malzemeYetkisi?: boolean;
  // Okunmamış zorunlu talimat adımı sayısı ve işaretlenmemiş hazırlık maddeleri (liste sırasıyla).
  talimat?: number;
  maddeler?: readonly { id: string; ad: string }[];
  hedefDolu?: boolean;
  hedefYazisi?: string;
  ertelendi?: (anahtar: string) => boolean;
}

export function simdiGorevleri(
  o: Is | null | undefined, D: KontrolTakvimi, siradaki: Is | null | undefined, ilk: IlkParcaDurumu | undefined, simdi: number, ek: SimdiEki = {},
): SimdiGorevi[] {
  if (!o) return [];
  const atla = new Set<GorevTuru>();
  const l: SimdiGorevi[] = [];
  for (let s = gorevSec(o, D, siradaki, ilk, simdi, atla); s !== null; s = gorevSec(o, D, siradaki, ilk, simdi, atla)) {
    const [tur, g] = s;
    l.push({ ...g, tur });
    if (tur === 'surer') break;
    atla.add(tur);
    for (const x of ORTER[tur] ?? []) atla.add(x);
  }
  const acik = !o.empty && o.state !== 'done';
  if (!o.empty) l.push(...malzemeGorevleri(o, ek));
  if (acik) l.push(...ekGorevler(o, ek));
  const kalan = l.filter((g) => !(g.key !== undefined && ek.ertelendi?.(g.key) === true));
  const isler = kalan.filter((g) => g.tur !== 'surer');
  return (isler.length ? isler : kalan).sort((a, b) => (a.sira ?? ONCELIK[a.tur]) - (b.sira ?? ONCELIK[b.tur]));
}

const MALZEME_GOREVI = {
  al: { t: 'Malzeme geldi', btn: 'Teslim al' }, cek: { t: 'Malzeme hazır', btn: 'Teslim al' }, iste: { t: 'Malzeme eksik', btn: 'İste' }, gonder: { t: 'Biten parçayı teslim et', btn: 'Teslim et' },
} as const;
function malzemeGorevleri(o: Is, ek: SimdiEki): SimdiGorevi[] {
  const baslamadi = o.state === 'queued', bitti = o.state === 'done';
  const isler = (ek.malzemeIsleri ?? []).filter((x) => (x.eylem === 'gonder' ? bitti || ek.hedefDolu === true : !bitti));
  const l = isler.map((x): SimdiGorevi => ({
    tur: 'malzeme', tone: x.eylem === 'gonder' ? 'done' : 'hold', icon: 'box', act: 'malzeme', toolId: x.eylem,
    t: MALZEME_GOREVI[x.eylem].t, d: x.metin, btn: x.n > 1 ? `${MALZEME_GOREVI[x.eylem].btn} (${sayi(x.n)})` : MALZEME_GOREVI[x.eylem].btn,
    ...(x.eylem === 'gonder' ? { sira: bitti ? BITMIS_ISTE_GONDER : GONDER_SIRASI } : baslamadi ? {} : { sira: MALZEME_SIRASI }),
  }));
  const m = ek.malzeme;
  if (!m || (o.state !== 'queued' && o.state !== 'setup')) return l;
  // Başlatmanın cümlesi eksiği söyler; eksiği isteyen görev varsa onun açıklamasıdır, yoksa kendi satırıdır ve görünümü açar.
  const iste = l.find((g) => g.toolId === 'iste');
  if (iste) { iste.t = 'Malzeme'; iste.d = m.metin; return l; }
  if (l.some((g) => g.toolId === 'al' || g.toolId === 'cek')) return l;
  return [{ tur: 'malzeme', tone: 'hold', icon: 'box', t: 'Malzeme', d: m.metin, ...(ek.malzemeYetkisi === false ? {} : { act: 'malzeme' as const, btn: 'Gör' }), ...(baslamadi ? {} : { sira: MALZEME_SIRASI }) }, ...l];
}

function ekGorevler(o: Is, ek: SimdiEki): SimdiGorevi[] {
  const l: SimdiGorevi[] = [];
  const baslamadi = o.state === 'queued' || o.state === 'setup';
  for (const x of [...(ek.sinirDisi ?? [])].sort((a, b) => a.id - b.id)) {
    l.push({
      tur: 'sinirDisi', tone: 'stop', icon: 'alert', t: `Ölçü sınır dışı · ${x.ad}`, id: x.id, key: `sinir:${String(x.id)}:${String(x.an ?? 0)}`,
      ...(ek.ayrilir === false ? { d: `${x.deger} ölçüldü · yeniden ölç`, act: 'measure' as const, btn: 'Ölç', dismiss: true }
        : { d: `${x.deger} ölçüldü · parçayı ayır ya da yeniden ölç`, act: 'ayir' as const, btn: 'Parçayı ayır' }),
    });
  }
  if (baslamadi && (ek.talimat ?? 0) > 0) {
    l.push({ tur: 'talimat', tone: 'hazard', icon: 'flag', t: 'Talimatı oku', d: `${sayi(ek.talimat!)} zorunlu adım onaylanmadı`, act: 'talimat', btn: 'Aç' });
  }
  if (baslamadi) for (const m of ek.maddeler ?? []) l.push({ tur: 'madde', tone: 'hazard', icon: 'wrench', t: m.ad, d: 'Hazırlık maddesi', act: 'madde', btn: 'Yapıldı', toolId: m.id });
  if (ek.hedefDolu === true && o.state === 'running') {
    l.push({ tur: 'hedef', tone: 'done', icon: 'flag', t: 'Hedef doldu', d: `${ek.hedefYazisi ?? `${sayi(o.good)} / ${sayi(o.target)}`} · işi bitir`, act: 'finish', btn: ISI_BITIR });
  }
  return l;
}


// Sınır dışı ölçü üç yolla kapanır: parçası ayrılınca (iz), uygun yeniden ölçümde (ölçümün kendisi değişir), sonradan gelen kalite kararında.
export interface SinirDisiOlcu { id: number; ad: string; v: number | string; at: number; cnt: number; sinir: string | null }
export function acikSinirDisiOlculer(o: Pick<Is, 'pkg' | 'meas' | 'olcuIzleri' | 'lastDecision'>): SinirDisiOlcu[] {
  const izler = Object.values(o.olcuIzleri ?? {});
  const karar = o.lastDecision?.at ?? 0;
  return Object.entries(o.meas ?? {}).flatMap(([k, m]) => {
    const id = Number(k);
    const at = m.at ?? 0;
    if (m.ok || m.who !== 'op' || m.dev === true || karar > at || izler.some((z) => z.neden === 'ayrildi' && z.olcu === id && z.at >= at)) return [];
    const b = o.pkg?.plan.find((p) => p.id === id);
    return b ? [{ id, ad: b.nom, v: m.v, at, cnt: m.cnt ?? 0, sinir: b.gauge ? null : sinirYazisi(b) || null }] : [];
  });
}
// Ayrılan parça seçilen ölçünün parçasıdır; aynı sayıda ölçülenler aynı parçadandır. Ölçü seçilmeden ayrılan parça hiçbirini kapatmaz:
// başka nedenle ayrılmış olabilir, ölçüsü bozuk parça sağlamların içinde kalırdı.
export function ayrilanParcaninOlculeri(acik: readonly SinirDisiOlcu[], id: number | null): SinirDisiOlcu[] {
  const esas = acik.find((x) => x.id === id);
  return esas === undefined ? [] : acik.filter((x) => x.cnt === esas.cnt);
}

export const gorevKimligi = (g: Gorev): string => [g.t, g.act ?? '', g.key ?? '', g.toolId ?? ''].join('|');
// Bekletme bütün başlatan görevleri aynı cümleye çevirir; bir kez yazılır.
export const tekilGorevler = (l: readonly Gorev[]): Gorev[] => l.filter((g, i) => l.findIndex((x) => gorevKimligi(x) === gorevKimligi(g)) === i);
