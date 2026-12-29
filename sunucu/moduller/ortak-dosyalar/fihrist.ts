import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { FIHRIST_DOSYA_SINIRI, FIHRIST_KLASOR_DOSYA_SINIRI, FIHRIST_SAYFA_BOYU, fihristKelimeleri } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import type {
  FihristBicimi, FihristCevabi, FihristDosyalarCevabi, FihristDosyasi, FihristListeCevabi, FihristSirasi,
} from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { bicimSuzgeci, fihristSayilari, kelimeKlasorleri } from './kurallar.ts';
import type { FihristKlasoru } from './kurallar.ts';
import { gorunumKur } from './servis.ts';
import * as s from './sorgular.ts';

// Fihrist (kart 5362, ADR 0030): bütün klasörler ve dosyalar tek sayfada. Görünen klasörler sorgudan önce bulunur ve her sorguya girer;
// sonucu sonradan süzmek yoktur, yoksa toplam, sayfa ve süre görünmeyen dosyaya göre değişirdi.
interface Sorgu { ara?: string | undefined; bicim?: FihristBicimi | undefined }
interface Hazir { gorunen: FihristKlasoru[]; kelimeler: string[]; suzgec: s.FihristSuzgeci }

async function hazirla(db: Db, kullanici: Kullanici, sorgu: Sorgu): Promise<Hazir> {
  const g = await gorunumKur(db, kullanici);
  const gorunen = [...g.klasorler.values()].filter((k) => g.gorunur(k.id));
  const kelimeler = fihristKelimeleri(sorgu.ara ?? '');
  return {
    gorunen, kelimeler,
    suzgec: {
      gorunen: gorunen.map((k) => k.id), kelimeler: kelimeKlasorleri(gorunen, kelimeler), bicim: sorgu.bicim === undefined ? null : bicimSuzgeci(sorgu.bicim),
    },
  };
}

async function satirlariKur(db: Db, satirlar: readonly s.FihristDosyaSatiri[]): Promise<FihristDosyasi[]> {
  const adlar = await kisiAdlari(db, satirlar.map((d) => d.yukleyenId));
  return satirlar.map((d) => ({
    id: d.id, klasorId: d.klasorId, ad: d.ad, surumSirasi: d.surumSirasi, boyut: d.boyut, yukleyenAd: adlar.get(d.yukleyenId) ?? null, zaman: d.zaman,
  }));
}

export async function fihrist(db: Db, kullanici: Kullanici, sorgu: Sorgu): Promise<FihristCevabi> {
  const h = await hazirla(db, kullanici, sorgu);
  const sayim = new Map((await s.fihristSayimi(db, h.suzgec)).map((k) => [k.klasorId, k]));
  const klasorler = fihristSayilari(h.gorunen, sayim, { kelimeler: h.kelimeler, bicim: sorgu.bicim !== undefined });
  return { klasorler, toplam: klasorler.reduce((t, k) => t + k.kendi, 0) };
}

export async function fihristDosyalari(db: Db, kullanici: Kullanici, sorgu: Sorgu & { klasorler: number[] }): Promise<FihristDosyalarCevabi> {
  const h = await hazirla(db, kullanici, sorgu);
  const gorunen = new Set(h.suzgec.gorunen);
  const istenen = sorgu.klasorler.filter((id) => gorunen.has(id));
  const satirlar = await s.fihristDosyalari(db, h.suzgec, istenen, { klasor: FIHRIST_KLASOR_DOSYA_SINIRI, toplam: FIHRIST_DOSYA_SINIRI });
  const toplamlar = new Map(satirlar.map((d) => [d.klasorId, d.toplam]));
  const gruplar = new Map<number, FihristDosyasi[]>(istenen.map((id) => [id, []]));
  for (const d of await satirlariKur(db, satirlar)) gruplar.get(d.klasorId)?.push(d);
  return { klasorler: [...gruplar].map(([id, dosyalar]) => ({ id, dosyalar, kalan: (toplamlar.get(id) ?? 0) - dosyalar.length })) };
}

export async function fihristListesi(
  db: Db, kullanici: Kullanici, sorgu: Sorgu & { sira: FihristSirasi; yon: 'artan' | 'azalan'; sayfa: number },
): Promise<FihristListeCevabi> {
  const { suzgec } = await hazirla(db, kullanici, sorgu);
  const toplam = await s.fihristToplami(db, suzgec);
  const sayfa = Math.min(sorgu.sayfa, Math.max(1, Math.ceil(toplam / FIHRIST_SAYFA_BOYU)));
  const satirlar = await s.fihristListesi(
    db, suzgec, { alan: sorgu.sira, azalan: sorgu.yon === 'azalan' }, { atla: (sayfa - 1) * FIHRIST_SAYFA_BOYU, al: FIHRIST_SAYFA_BOYU },
  );
  return { dosyalar: await satirlariKur(db, satirlar), toplam, sayfa };
}
