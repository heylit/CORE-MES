import { gorevSec, type GorevTuru } from './kurallar.ts';
import type { Gorev, IlkParcaDurumu, Is, KontrolTakvimi } from './tipler.ts';
import { sayi } from '../cekirdek/bicim.ts';

// "Şimdi" satırı: işin bekleyen bütün görevleri, öncelik sırasıyla. Görevlerin kuralları kurallar.ts'tedir (gorevSec); burada yalnız sıra ve
// o kuralların görmediği üç kaynak vardır: sınır dışı ölçü, malzeme, hazırlık maddesi. Satır ilkini yazar, kalanı "+N" ile açılır.
export type SimdiTuru = GorevTuru | 'sinirDisi' | 'malzeme' | 'talimat' | 'madde' | 'hedef';
export interface SimdiGorevi extends Gorev { tur: SimdiTuru }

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

export interface SimdiEki {
  // Sınır dışı ölçülmüş, parçası ayrılmamış ve yeniden uygun ölçülmemiş noktalar (ölçü numarası sırasıyla yazılır).
  sinirDisi?: readonly { id: number; ad: string; deger: string }[];
  // Başlatmanın malzeme cümlesi; okunamadıysa ya da yeterliyse null ("hazır" yazılmaz). iste: eksik var ve istenmemiş.
  malzeme?: { metin: string; iste: boolean } | null;
  // Okunmamış zorunlu talimat adımı sayısı ve işaretlenmemiş hazırlık maddeleri (liste sırasıyla).
  talimat?: number;
  maddeler?: readonly { id: string; ad: string }[];
  hedefDolu?: boolean;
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
  if (acik) l.push(...ekGorevler(o, ek));
  const kalan = l.filter((g) => !(g.key !== undefined && ek.ertelendi?.(g.key) === true));
  const isler = kalan.filter((g) => g.tur !== 'surer');
  return (isler.length ? isler : kalan).sort((a, b) => ONCELIK[a.tur] - ONCELIK[b.tur]);
}

function ekGorevler(o: Is, ek: SimdiEki): SimdiGorevi[] {
  const l: SimdiGorevi[] = [];
  const baslamadi = o.state === 'queued' || o.state === 'setup';
  for (const x of [...(ek.sinirDisi ?? [])].sort((a, b) => a.id - b.id)) {
    l.push({ tur: 'sinirDisi', tone: 'stop', icon: 'alert', t: `Ölçü sınır dışı · ${x.ad}`, d: `${x.deger} ölçüldü · parçayı ayır ya da yeniden ölç`, act: 'ayir', btn: 'Parçayı ayır', id: x.id });
  }
  if (baslamadi && ek.malzeme) {
    l.push({ tur: 'malzeme', tone: 'hold', icon: 'box', t: 'Malzeme', d: ek.malzeme.metin, act: 'malzeme', btn: ek.malzeme.iste ? 'İste' : 'Gör' });
  }
  if (baslamadi && (ek.talimat ?? 0) > 0) {
    l.push({ tur: 'talimat', tone: 'hazard', icon: 'flag', t: 'Talimatı oku', d: `${sayi(ek.talimat!)} zorunlu adım onaylanmadı`, act: 'talimat', btn: 'Aç' });
  }
  if (baslamadi) for (const m of ek.maddeler ?? []) l.push({ tur: 'madde', tone: 'hazard', icon: 'check', t: m.ad, d: 'Hazırlık maddesi', act: 'madde', btn: 'Yapıldı', toolId: m.id });
  if (ek.hedefDolu === true && o.state === 'running') {
    l.push({ tur: 'hedef', tone: 'done', icon: 'flag', t: 'Hedef doldu', d: `${sayi(o.good)} / ${sayi(o.target)} · işi bitir`, act: 'finish', btn: 'Bitir' });
  }
  return l;
}

