import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bozulmus } from './bozmalar.ts';
import type { Bozma } from './bozmalar.ts';
import { kayitliDiziler } from './diziler.ts';
import type { DunyaAdi, KayitliDizi } from './diziler.ts';
import { dunyaIslemleri, dunyaListesi } from './dunyalar.ts';
import type { Dunyalar } from './dunyalar.ts';
import { havuzda } from './havuz.ts';
import { kesintiKos } from './kesinti.ts';
import type { KesintiTuru } from './kesinti.ts';
import type { KopyaVt } from './kopya.ts';
import { bitirilirMi, diziKos, ortamAc } from './kosucu.ts';
import type { Ihlal, Sinanan } from './kosucu.ts';
import { ureticiAc } from './uretici.ts';

export interface BozmaSonucu {
  bozma: Bozma;
  sonuc: 'yakalandi' | 'kacti' | 'denenmedi';
  // Yakalayan tohum ve kayıt; kaçtıysa başka kuralın gördüğü ihlal varsa o.
  kanit: string;
  denenenTohum: number;
  sureMs: number;
}

// Koşudan önce sabit tohumlar. Kalan (tohum % 3) dizinin hangi işlemleri karıştırdığını belirler (`tohumunIslemleri`): bozma, beklenen kuralın
// susmadığı ve gereken işlemin geçtiği dizilerde aranır. Eksiye bakan kural erken sayım ister, geri almaya bakan elle stok işlemi.
const TOHUM_SAYISI = 8;
const KALANI: Readonly<Record<string, number>> = { K1: 1, K16: 0 };
export const sinavTohumlari = (kural: string): readonly number[] => Array.from({ length: TOHUM_SAYISI }, (_, i) => 486_300 + (KALANI[kural] ?? 2) + i * 3);
const SINAV_KESINTILERI: readonly KesintiTuru[] = ['cevap-kayboldu', 'ayni-anda', 'ayni-anda-ters'];
const git = (kok: string, ...arg: string[]): string => execFileSync('git', ['-C', kok, ...arg], { encoding: 'utf8' }).trim();

// Bozulan kod ayrı bir çalışma ağacındadır: dalı yoktur, işlenmez, sınav bitince silinir; hiçbir dala itilemez.
export function bozukAgacAc(kok: string): { yol: string; boz(b: Bozma): (() => void) | null; sil(): void } {
  const yol = mkdtempSync(join(tmpdir(), 'tmiv2-sinav-'));
  rmSync(yol, { recursive: true });
  git(kok, 'worktree', 'add', '--detach', '--quiet', yol, 'HEAD');
  symlinkSync(join(kok, 'node_modules'), join(yol, 'node_modules'));
  for (const p of existsSync(join(kok, 'paketler')) ? readdirSync(join(kok, 'paketler')) : []) {
    const nm = join(kok, 'paketler', p, 'node_modules');
    if (existsSync(nm) && !existsSync(join(yol, 'paketler', p, 'node_modules'))) symlinkSync(nm, join(yol, 'paketler', p, 'node_modules'));
  }
  return {
    yol,
    boz(b) {
      const dosya = join(yol, b.dosya);
      const asil = readFileSync(dosya, 'utf8');
      const yeni = bozulmus(asil, b);
      if (yeni === null) return null;
      writeFileSync(dosya, yeni);
      return () => { writeFileSync(dosya, asil); };
    },
    sil() { git(kok, 'worktree', 'remove', '--force', yol); },
  };
}

const anahtar = (i: Ihlal): string => `${i.kural} | ${i.yer}`;
interface Deneme { ad: string; tohum: number; tur: KesintiTuru | null; dizi: KayitliDizi | null; dunya: DunyaAdi }
// Önce bu bozma için kurulmuş dizi, sonra tohumlar.
export const denemeler = (b: Bozma, kayitli: readonly KayitliDizi[] = kayitliDiziler()): Deneme[] => [
  ...kayitli.filter((d) => d.sinar === b.no).map((d) => ({ ad: `dizi ${d.ad}`, tohum: d.tohum, tur: d.ayniAnda ? 'ayni-anda' as const : b.yol === 'kesinti' ? 'cevap-kayboldu' as const : null, dizi: d, dunya: d.dunya })),
  ...sinavTohumlari(b.kural).flatMap((tohum) => (b.yol === 'dizi' ? [null] : SINAV_KESINTILERI).map((tur) => ({ ad: `${b.dunya === undefined ? '' : `${b.dunya} `}tohum ${String(tohum)}${tur === null ? '' : ` ${tur}`}`, tohum, tur, dizi: null, dunya: b.dunya ?? 'uretim' }))),
];

async function dene(s: Sinanan, kopya: KopyaVt, ad: string, d: Deneme, adimSayisi: number): Promise<Ihlal[]> {
  if (d.tur !== null) return (await kesintiKos({ sinanan: s, kopya, ad, tur: d.tur, tohum: d.tohum, ...(d.dizi === null ? {} : { dizi: d.dizi.dizi }), ...(d.dizi === null && d.dunya === 'uretim' ? {} : { islemler: dunyaListesi(d.dunya) }) })).ihlaller;
  const o = await ortamAc(s, kopya, ad);
  try { return (await diziKos(o, d.dizi !== null ? { dizi: d.dizi.dizi, bitir: d.dizi.bitir, islemler: dunyaListesi(d.dunya) } : { uretici: ureticiAc(d.tohum, dunyaIslemleri(d.dunya, d.tohum)), adimSayisi, bitir: d.dunya === 'uretim' && bitirilirMi(d.tohum) })).ihlaller; } finally { await o.kapat(); }
}

// Bozma, beklenen kural sağlam kodda aynı denemede vermediği bir ihlali verirse yakalanmıştır. Sağlam kodun kendi ihlalleri önce ölçülür.
export async function sinavKos(a: { sinanan: Sinanan; dunyalar: Dunyalar; kopya: KopyaVt; bozmalar: readonly Bozma[]; isci: number; adimSayisi: number; sonMs: number; bildir?: (s: BozmaSonucu) => void }): Promise<BozmaSonucu[]> {
  const olcu = new Map<string, Promise<Set<string>>>();
  const saglam = (d: Deneme, isci: number): Promise<Set<string>> => {
    let o = olcu.get(d.ad);
    if (o === undefined) { o = a.dunyalar.al(d.dunya).then((s) => dene(s, a.kopya, `sinav_o${String(isci)}`, d, a.adimSayisi)).then((l) => new Set(l.map(anahtar))); olcu.set(d.ad, o); }
    return o;
  };
  const agaclar = Array.from({ length: Math.min(a.isci, a.bozmalar.length) }, () => bozukAgacAc(a.sinanan.kok));
  try {
    return await havuzda(a.bozmalar, a.isci, async (b, isci) => {
      const bas = Date.now();
      const s: BozmaSonucu = { bozma: b, sonuc: 'kacti', kanit: '', denenenTohum: 0, sureMs: 0 };
      const bitir = (sonuc: BozmaSonucu['sonuc'], kanit: string): BozmaSonucu => { s.sonuc = sonuc; s.kanit = kanit; s.sureMs = Date.now() - bas; a.bildir?.(s); return s; };
      const agac = agaclar[isci];
      if (agac === undefined || Date.now() > a.sonMs) return bitir('denenmedi', 'süre doldu');
      const onar = agac.boz(b);
      if (onar === null) return bitir('denenmedi', `bozulacak yer bulunamadı: ${b.dosya}`);
      let baska = '';
      try {
        for (const d of denemeler(b)) {
          if (Date.now() > a.sonMs) return bitir('denenmedi', 'süre doldu');
          const bozuk = await dene({ ...await a.dunyalar.al(d.dunya), kok: agac.yol, kapaliTetikler: b.kapaliTetikler ?? [] }, a.kopya, `sinav_${String(isci)}`, d, a.adimSayisi);
          s.denenenTohum += 1;
          if (bozuk.length === 0) continue;
          const once = await saglam(d, isci);
          const yeni = bozuk.filter((i) => !once.has(anahtar(i)));
          const bulgu = yeni.find((i) => i.kural === b.kural);
          if (bulgu !== undefined) return bitir('yakalandi', `${d.ad}: ${bulgu.yer}, beklenen ${bulgu.beklenen}, gelen ${bulgu.gelen}`);
          if (baska === '' && yeni[0] !== undefined) baska = `beklenen ${b.kural} yerine ${anahtar(yeni[0])}, gelen ${yeni[0].gelen}`;
        }
        return bitir('kacti', baska);
      } catch (hata) {
        // Açılmayan ya da çöken bozuk kod yakalanmış sayılmaz.
        return bitir('denenmedi', `koşmadı: ${hata instanceof Error ? hata.message.slice(0, 300) : String(hata)}`);
      } finally {
        onar();
      }
    });
  } finally {
    for (const x of agaclar) x.sil();
  }
}
