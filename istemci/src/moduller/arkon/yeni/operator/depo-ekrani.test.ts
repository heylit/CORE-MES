import { describe, expect, it } from 'vitest';
import { depoEkraniDuzeni, type DepoDuzenGirdisi } from './depo-ekrani.ts';
import type { TekTusOgesi } from './kurallar.ts';

const TUR = {
  fason: { basla: 'Kabulü başlat', pencereli: false, yan: false, toplu: true, eksi: true, hedefDolu: false, fazla: true, sonraki: true },
  satinAlma: { basla: 'Kabulü başlat', pencereli: true, yan: false, toplu: true, eksi: true, hedefDolu: false, fazla: false, sonraki: true },
  yukleme: { basla: 'Yüklemeyi başlat', pencereli: false, yan: true, toplu: false, eksi: false, hedefDolu: false, fazla: false, sonraki: true },
} satisfies Record<string, Omit<DepoDuzenGirdisi, 'durum'>>;
const ad = (x: TekTusOgesi | null) => (x === null ? null : x.tur === 'durum' ? `${x.d.etiket}${x.d.tut ? '*' : ''}` : x.tur);
const ozet = (g: DepoDuzenGirdisi) => { const d = depoEkraniDuzeni(g); return [ad(d.buyuk), d.sik.map(ad).join(','), d.bitir ? `${d.bitir.etiket}${d.bitir.tut ? '*' : ''}` : null, d.toplu, d.duzelt]; };

// Yıldız: basılı tutulur.
describe('depo işinin tuş düzeni', () => {
  it.each([
    ['fason', 'queued', ['Kabulü başlat', '', null, false, false]],
    ['fason', 'running', ['iyi', 'Durdur', 'İşi bitir*', true, true]],
    ['fason', 'stopped', ['Devam et', '', 'İşi bitir*', false, false]],
    ['fason', 'paused', ['Devam et', '', 'İşi bitir*', false, false]],
    ['fason', 'done', ['Sıradaki işi aç', '', null, false, false]],
    ['satinAlma', 'queued', ['Kabulü başlat', '', null, false, false]],
    ['satinAlma', 'running', ['iyi', 'Durdur', null, false, false]],
    ['satinAlma', 'stopped', ['Devam et', '', null, false, false]],
    ['satinAlma', 'paused', ['Devam et', '', null, false, false]],
    ['satinAlma', 'done', ['Sıradaki işi aç', '', null, false, false]],
    ['yukleme', 'queued', ['Yüklemeyi başlat', '', null, false, false]],
    ['yukleme', 'running', ['iyi', 'hurda,Durdur', 'İşi bitir*', false, false]],
    ['yukleme', 'stopped', ['Devam et', '', 'İşi bitir*', false, false]],
    ['yukleme', 'paused', ['Devam et', '', 'İşi bitir*', false, false]],
    ['yukleme', 'done', ['Sıradaki işi aç', '', null, false, false]],
  ] as const)('%s, %s', (tur, durum, beklenen) => { expect(ozet({ ...TUR[tur], durum })).toEqual(beklenen); });

  it('hedef dolunca büyük tuş basılı tutularak bitirir; fasonda fazlası Düzelt\'ten sayılır', () => {
    expect(ozet({ ...TUR.fason, durum: 'running', hedefDolu: true })).toEqual(['Hedef doldu, işi bitir*', 'Durdur', null, true, true]);
    expect(depoEkraniDuzeni({ ...TUR.fason, durum: 'running', hedefDolu: true }).fazla).toBe(true);
    expect(ozet({ ...TUR.yukleme, durum: 'running', hedefDolu: true })).toEqual(['İşi bitir*', 'Durdur', null, false, false]);
  });
  it('biten işten sonra açık iş yoksa tuş çizilmez', () => {
    expect(ozet({ ...TUR.fason, durum: 'done', sonraki: false })).toEqual([null, '', null, false, false]);
  });
});
