// 5736'nın ortak kurulumu: OP 20 sayılmadan OP 30 başlar, neden yazılarak parça ayrılır; OP 20 sonradan sayılır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { dagitilanIsOrtami } from './dagitilan-is-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

type Karar = 'red' | 'kabul' | 'rework' | 'hurda';
const KARARLAR: Readonly<Record<string, Karar>> = { R: 'red', K: 'kabul', W: 'rework', H: 'hurda' };
export interface Ayrilan { kayitId: number; hedefEmir: { id: number } }

// describe içinde bir kez çağrılır.
export function atlananOrtami(onek: string) {
  const t = dagitilanIsOrtami(onek);
  const ayir = async (e: Emir, op: number, adet: number): Promise<Ayrilan> => t.olur(t.istek<Ayrilan>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, {
    hurdaNedeniKodu: 'ORN-HN', adet, isEmriId: await t.isEmriNo(e.id, op), sayilmayanNedeni: 'ORN önceki operasyon sayılmadı' }));
  const kararla = async (h: Ayrilan, karar: Karar): Promise<string> => {
    const kisi = await t.kisi('yonetici');
    return (await t.tx((db) => hataliKarariVer(db, kisi, h.kayitId, { karar, not: 'ORN not', ncrKimlik: null }))).uyari ?? '';
  };
  // 35 parçanın OP 10'u sayılmış iş; partiler verilirse dağıtılmıştır.
  const basla = async (lotlu: boolean, partiler: readonly number[] = [], g: BasIsi = {}): Promise<{ e: Emir; p: Emir[] }> => {
    await t.ayarla('stok.uretim-lotu-akisi', null);
    const e = await t.ac({ baslat: 10, ...g, ...(lotlu ? { lotlu: true as const } : {}) });
    await t.yurut(e, '10+35');
    if (partiler.length === 0) return { e, p: [e] };
    await t.bitirBekleyerek(e, 10);
    return { e, p: await t.dagit(e, partiler) };
  };
  // Boşlukla ayrılan olaylar, başında partinin harfi: a30A2 OP 30'da 2 parça ayrılır; a1R partinin ilk kaydına ret (K kabul, W yeniden işleme, H hurda);
  // a20+5, a20-5, a20?35 sayım; a20h2 hurda; a20onay ve a20ret ilk parça kararı. Uyarılar döner.
  const baslayan = new Set<string>();
  const sira = async (p: readonly Emir[], olaylar: string): Promise<string[]> => {
    const kayitlar: Ayrilan[][] = p.map(() => []), uyarilar: string[] = [];
    for (const olay of olaylar.split(' ')) {
      const i = 'abc'.indexOf(olay[0]!), e = p[i]!, ayirma = /^\d\dA/.exec(olay.slice(1)), karar = /^(\d)([RKWH])$/.exec(olay.slice(1));
      if (karar !== null) { uyarilar.push(await kararla(kayitlar[i]![Number(karar[1]) - 1]!, KARARLAR[karar[2]!]!)); continue; }
      const op = Number(olay.slice(1, 3)), anahtar = `${String(e.id)}:${String(op)}`;
      if (!baslayan.has(anahtar)) await t.adimaBasla(e, op);
      baslayan.add(anahtar);
      if (ayirma !== null) kayitlar[i]!.push(await ayir(e, op, Number(olay.slice(4))));
      else uyarilar.push(...await t.yurut(e, olay.slice(1)));
    }
    return uyarilar;
  };
  // Ailenin hâldeki ayrılanı.
  const ayrili = async (l: readonly Emir[], op: number): Promise<number> => (await t.ayrilanlar(l, op)).reduce((x, y) => x + y, 0);
  const eksiYok = async (): Promise<void> => {
    assert.equal((await t.o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [t.yer.hm]))!.n, 0);
    await t.defter();
  };
  return { ...t, atlananBasla: basla, ayir, ayrili, eksiYok, kararla, sira };
}
