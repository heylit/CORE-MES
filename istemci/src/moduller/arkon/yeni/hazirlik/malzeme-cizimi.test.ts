import { describe, expect, it } from 'vitest';
import { cizimBekliyor, cizimliPaket, cizimOnizlemesi, cizimsizMetni, gonderimIcinCizimle, tekSeferlikAlici } from './malzeme-cizimi.ts';
import { CIZIMSIZ_GITTI, isHali } from './kurallar.ts';
import { topluGonderilebilir } from './toplu.ts';
import type { Pkg, PkgFile } from './tipler.ts';

// 4526: malzemenin yayındaki çizimi pakete tek yolla girer. Adlar uydurmadır (ORN-).

const ONERI = [{ belgeId: 1, ad: 'ORN resim', tip: 'pdf' as const }, { belgeId: 2, ad: 'ORN model', tip: 'model' as const }];
const paket = (ek: Partial<Pkg> = {}): Pkg => ({
  id: 'tmi-ie-1', no: 'ORN-UE', opType: 'cnc', st: {}, partNo: '', part: 'ORN', rev: 'A', op: 'Op 20', machine: 'ORN-IST', target: 1, cycle: 1, due: '', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [{ id: 1, nom: '10', min: 9, max: 11 }], steps: [], status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2,
  by: 'ORN', from: 'tmi', malzemeCizimleri: ONERI, ...ek,
} as Pkg);
const dosya = (belgeId: number): PkgFile => ({ kind: belgeId === 1 ? 'pdf' : 'model', name: belgeId === 1 ? 'orn-resim.pdf' : 'orn-model.step', merkez: belgeId });

describe('4526 malzeme çizimi', () => {
  it('yalnız dosyasız, önerili CORE paketi bekler; dosyası olan (şablondan) öneri almaz', () => {
    expect(cizimBekliyor(paket())).toBe(true);
    expect(cizimBekliyor(paket({ files: [dosya(1)] }))).toBe(false);
    expect(cizimBekliyor(paket({ malzemeCizimleri: [] }))).toBe(false);
    expect(cizimBekliyor(paket({ from: undefined }))).toBe(false);
    expect(cizimOnizlemesi(paket({ files: [dosya(1)] })).files).toEqual([dosya(1)]);
  });

  it('PDF birincil olur, öneri düşer; bağsız plan düşer, Kalite Merkezi bağlı plan kalır', () => {
    const c = cizimliPaket(paket(), [dosya(2), dosya(1)]);
    expect(c.files.map((f) => f.merkez)).toEqual([2, 1]);
    expect(c.primary).toBe('orn-resim.pdf');
    expect(c.partNo).toBe('orn-model');
    expect('malzemeCizimleri' in c).toBe(false);
    expect(c.plan).toEqual([]);
    expect(cizimliPaket(paket({ kmResim: { id: 5, surum: 1 } }), [dosya(1)]).plan).toHaveLength(1);
  });

  it('aynı belge bir toplu işte bir kez alınır; istekler sırayla gider', async () => {
    const alinan: number[] = [];
    let ayni = 0, enCok = 0;
    const al = tekSeferlikAlici(async (id) => {
      ayni++; enCok = Math.max(enCok, ayni); alinan.push(id);
      await new Promise((r) => setTimeout(r, 5));
      ayni--;
      return dosya(id);
    });
    const sonuclar = await Promise.all([1, 2, 3].map(() => gonderimIcinCizimle(paket(), al)));
    expect(alinan).toEqual([1, 2]);
    expect(enCok).toBe(1);
    expect(sonuclar.every((s) => 'paket' in s && s.paket.files.length === 2)).toBe(true);
  });

  it('farklı belgelerde ikinci istek ilki bitmeden başlamaz', async () => {
    const basla: number[] = [];
    let bitir1: (f: PkgFile) => void = () => undefined;
    const al = tekSeferlikAlici((id) => { basla.push(id); return id === 1 ? new Promise<PkgFile>((r) => { bitir1 = r; }) : Promise.resolve(dosya(id)); });
    const a = al(1), b = al(2);
    await new Promise((r) => setTimeout(r, 10));
    expect(basla).toEqual([1]);
    bitir1(dosya(1));
    await Promise.all([a, b]);
    expect(basla).toEqual([1, 2]);
  });

  it('bir dosya alınamazsa paket dosyasız ya da yarım gitmez', async () => {
    const al = tekSeferlikAlici(async (id) => { if (id === 2) throw new Error('yok'); return dosya(id); });
    expect(await gonderimIcinCizimle(paket(), al)).toEqual({ alinamayan: ['ORN model'] });
    const dolu = paket({ files: [dosya(1)], primary: 'orn-resim.pdf' });
    expect(await gonderimIcinCizimle(dolu, al)).toEqual({ paket: dolu });
  });

  it('sonuç iletisi atlanan işleri adıyla söyler, uzun listede kalanı sayar', () => {
    expect(cizimsizMetni([])).toBe('');
    expect(cizimsizMetni(['A', 'B'])).toBe('2 iş atlandı: çizim alınamadı (A, B)');
    expect(cizimsizMetni(['1', '2', '3', '4', '5', '6', '7'])).toBe('7 iş atlandı: çizim alınamadı (1, 2, 3, 4, 5 ve 2 iş daha)');
  });

  it('çizimsiz terminale gitmiş paket yeniden gönderilebilir ve takipte nedeni yazar; çizimli gönderilmiş paket değişmez', () => {
    const giden = paket({ status: 'published', dirty: false, version: 1 });
    expect(topluGonderilebilir(giden, { state: 'queued' })).toBe(true);
    expect(topluGonderilebilir(giden, { state: 'done' })).toBe(false);
    expect(topluGonderilebilir(paket({ status: 'published', dirty: false, files: [dosya(1)] }), null)).toBe(false);
    const ac = (p: Pkg) => isHali({ paket: p, durum: 'published', bitti: false, sonuc: null }, null, (m) => m).aciklama;
    expect(ac(giden)).toBe(CIZIMSIZ_GITTI);
    expect(ac(paket({ status: 'published', dirty: false, files: [dosya(1)] }))).toBe('Terminalde; operatör başlatmadı.');
  });
});
