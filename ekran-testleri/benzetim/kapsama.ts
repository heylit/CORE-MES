import { yazmaUcuMu } from './harita-uclari.ts';
import type { HaritaUcu } from './harita-uclari.ts';

// Koşunun neye dokunmadığı. Ölçü başarılı istektir (2xx): reddedilen istek, ör. yetki denemesi, ucun işini yaptırmamıştır.

const DEGER = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

// Aynı uca ayrı kayıtlarla giden istekler tek satıra iner; dosya kayıt sayısıyla büyümez.
export const istekIzi = (yontem: string, yol: string): string =>
  `${yontem} ${(yol.split('?')[0] ?? yol).split('/').map((p) => (DEGER.test(p) ? '1' : p)).join('/')}`;

const kalip = (yol: string): RegExp => new RegExp(`^/api${yol.split('/').map((p) => (p.startsWith(':') ? '[^/]+' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/')}$`);
const parametreSayisi = (yol: string): number => yol.split('/').filter((p) => p.startsWith(':')).length;

export interface ModulKapsami { modul: string; okuma: [denenen: number, hepsi: number]; yazma: [denenen: number, hepsi: number]; denenmeyenYazma: string[] }

export function denenenUclar(uclar: readonly HaritaUcu[], izler: Iterable<string>): Set<HaritaUcu> {
  // Sabit adlı uç parametreli kardeşinden önce gelir: `/x/ozet` isteği `/x/:id` sayılmaz.
  const sirali = uclar.map((u) => ({ u, k: kalip(u.yol) })).sort((a, b) => parametreSayisi(a.u.yol) - parametreSayisi(b.u.yol));
  const denenen = new Set<HaritaUcu>();
  for (const iz of izler) {
    const [yontem, yol = ''] = iz.split(' ');
    const bulunan = sirali.find((s) => s.u.yontem === yontem && s.k.test(yol));
    if (bulunan !== undefined) denenen.add(bulunan.u);
  }
  return denenen;
}

export function kapsamaHesapla(uclar: readonly HaritaUcu[], izler: Iterable<string>): ModulKapsami[] {
  const denenen = denenenUclar(uclar, izler);
  return [...new Set(uclar.map((u) => u.modul))].sort((a, b) => a.localeCompare(b, 'tr')).map((modul) => {
    const say = (l: readonly HaritaUcu[]): [number, number] => [l.filter((u) => denenen.has(u)).length, l.length];
    const bu = uclar.filter((u) => u.modul === modul);
    const yazma = bu.filter(yazmaUcuMu);
    return { modul, okuma: say(bu.filter((u) => !yazmaUcuMu(u))), yazma: say(yazma), denenmeyenYazma: yazma.filter((u) => !denenen.has(u)).map((u) => `${u.yontem} ${u.yol}`) };
  });
}

const kesir = ([a, b]: [number, number]): string => (b === 0 ? '-' : `${String(a)} / ${String(b)}`);

export function kapsamaTablosu(l: readonly ModulKapsami[]): string {
  const topla = (alan: 'okuma' | 'yazma'): [number, number] => [l.reduce((t, m) => t + m[alan][0], 0), l.reduce((t, m) => t + m[alan][1], 0)];
  const hic = l.filter((m) => m.okuma[0] + m.yazma[0] === 0).map((m) => m.modul);
  const yazilmayan = l.filter((m) => m.yazma[1] > 0 && m.yazma[0] === 0 && !hic.includes(m.modul)).map((m) => m.modul);
  return [
    '### Kapsama', '', `Başarıyla çağrılan yazma ucu ${kesir(topla('yazma'))}, okuma ucu ${kesir(topla('okuma'))}.`, '',
    `Hiç dokunulmayan modül (${String(hic.length)}): ${hic.join(', ') || 'yok'}.`, '',
    `Yalnız okunan, hiç yazılmayan modül (${String(yazilmayan.length)}): ${yazilmayan.join(', ') || 'yok'}.`, '',
    '<details><summary>Modül modül</summary>', '', '| Modül | Yazma | Okuma |', '| --- | --- | --- |',
    ...l.map((m) => `| ${m.modul} | ${kesir(m.yazma)} | ${kesir(m.okuma)} |`), '', '</details>', '',
    '<details><summary>Denenmeyen yazma uçları</summary>', '',
    ...l.filter((m) => m.denenmeyenYazma.length > 0).map((m) => `- ${m.modul}: ${m.denenmeyenYazma.map((y) => `\`${y}\``).join(', ')}`), '', '</details>', '',
  ].join('\n');
}
