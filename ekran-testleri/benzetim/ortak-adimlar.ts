import type { SenaryoBaglami } from './senaryo.ts';
import type { Hesap } from '../hesaplar.ts';

// Birden çok senaryonun attığı adımlar.
const KALITE: Hesap = 'ornek.kalite';

type Kayit = Record<string, unknown>;
const nesne = (d: unknown): Kayit | null => (typeof d === 'object' && d !== null && !Array.isArray(d) ? d as Kayit : null);

export function gkkBekleyenleri(govde: unknown, malKabulNo: string): { satirId: number; miktar: string }[] {
  const kayitlar = nesne(govde)?.['kayitlar'];
  if (!Array.isArray(kayitlar)) throw new Error('Giriş kontrol cevabında kayitlar listesi yok');
  return kayitlar.map(nesne).filter((k): k is Kayit => k !== null && k['malKabulNo'] === malKabulNo).map((k) => {
    if (typeof k['malKabulSatirId'] !== 'number' || typeof k['miktar'] !== 'string') throw new Error('Giriş kontrol kaydında satır kimliği ya da miktar yok');
    return { satirId: k['malKabulSatirId'], miktar: k['miktar'] };
  });
}

// Giriş kontrolü isteyen kart karantinaya girer ve kalite kabul edene kadar kullanılamaz (1246); istemeyen kartta bekleyen satır yoktur.
export async function girisKontroluKabul(b: SenaryoBaglami, malKabul: unknown): Promise<boolean> {
  const no = nesne(nesne(malKabul)?.['belge'])?.['no'];
  if (typeof no !== 'string') throw new Error('Mal kabul cevabında belge.no yok');
  const g = await b.bekle(KALITE, 'giriş kontrol bekleyenleri oku', 'GET', '/api/kalite-merkezi/giris/bekleyenler', 200);
  if (g === null) return false;
  for (const s of gkkBekleyenleri(g, no)) {
    if (await b.bekle(KALITE, 'giriş kontrolünde kabul et', 'POST', `/api/kalite-merkezi/giris/${String(s.satirId)}/gkk`, 200,
      { kabul: s.miktar, hatali: '0' }) === null) return false;
  }
  return true;
}
