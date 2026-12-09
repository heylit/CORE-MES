import { afterEach, describe, expect, it, vi } from 'vitest';
import { AKStep, type OcctSonucu } from './cekirdek.ts';
import { aktarilacaklar, modelHesapla, type HesapIstegi } from './model-hesap.ts';

// 4244 E3 (4214 KOK-NEDEN Dilim 3): model ve resim hesabı çalışanda koşar; çıktı ana iş parçacığındakiyle aynıdır, çalışan yoksa ya da
// çökerse hesap ana iş parçacığında yapılır, hesabın kendi hatası olduğu gibi döner. Model sentetik bir simittir.

function simit(nu: number, nv: number, R: number, r: number): OcctSonucu {
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u = (2 * Math.PI * i) / nu, v = (2 * Math.PI * j) / nv;
    pos.push((R + r * Math.cos(v)) * Math.cos(u), (R + r * Math.cos(v)) * Math.sin(u), r * Math.sin(v));
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * nv + j, b = ((i + 1) % nu) * nv + j, c = ((i + 1) % nu) * nv + ((j + 1) % nv), d = i * nv + ((j + 1) % nv);
    idx.push(a, b, c, a, c, d);
  }
  return { success: true, meshes: [{ attributes: { position: { array: new Float32Array(pos) } }, index: { array: new Uint32Array(idx) } }] };
}
const ISTEK: HesapIstegi = { r: simit(24, 12, 50, 10), isStl: false, resim: { name: 'ORN-SIMIT', hidden: true, dims: true } };

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('4244 E3 modelHesapla', () => {
  it('eski çekirdeğin buildModel + makeDrawing sonucunu verir; resimsiz istekte ön eksen frontAxis', () => {
    const s = modelHesapla(ISTEK);
    const M = AKStep.buildModel(ISTEK.r, { regionGrow: false });
    const D = AKStep.makeDrawing(M, ISTEK.resim!);
    expect(s.D?.svg).toBe(D.svg);
    expect(s.fa).toBe('XYZ'.indexOf(D.info.frontAxis));
    expect(s.V.diag).toBe(M.diag);
    expect(s.V.meshes[0]?.i.length).toBe(24 * 12 * 6);
    const uc = modelHesapla({ ...ISTEK, resim: null });
    expect(uc.D).toBeNull();
    expect(uc.fa).toBe(AKStep.frontAxis(M));
    expect(aktarilacaklar(s)).toContain(s.V.ep.buffer);
  });
});

// Sahte çalışan: gerçek çalışan dosyasını (model.calisan.ts) aynı kapsamda yükler; iletiler eşzamansız gider.
// ters: ilk istek geç biter (sonuçlar istek sırasının tersiyle döner); kurucu: çalışan açılamaz (new Worker hata verir).
async function sahteCalisanKur(davranis: 'calis' | 'coker' | 'ters' | 'kurucu') {
  const olusan: { iletiler: unknown[] }[] = [];
  let deneme = 0;
  let gelen = 0;
  const kapsam = globalThis as unknown as { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (m: unknown) => void };
  const eskiOnmessage = kapsam.onmessage, eskiPost = kapsam.postMessage;
  class SahteCalisan {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    kayit = { iletiler: [] as unknown[] };
    constructor() { deneme++; if (davranis === 'kurucu') throw new Error('ORN çalışan açılamadı'); olusan.push(this.kayit); }
    postMessage(m: unknown) {
      const gecikme = davranis === 'ters' && gelen++ === 0 ? 80 : 0;
      setTimeout(() => {
        if (davranis === 'coker') { this.onerror?.(); return; }
        kapsam.postMessage = (c: unknown) => { this.kayit.iletiler.push(c); setTimeout(() => this.onmessage?.({ data: c }), 0); };
        void import('./model.calisan.ts').then(() => kapsam.onmessage?.({ data: m }));
      }, gecikme);
    }
    terminate() {}
  }
  vi.stubGlobal('Worker', SahteCalisan);
  return { olusan, deneme: () => deneme, geriAl: () => { kapsam.onmessage = eskiOnmessage; kapsam.postMessage = eskiPost; } };
}

describe('4244 E3 hesapla (çalışan)', () => {
  it('çalışan varsa hesap onda yapılır: ara adımı gelir, sonuç ana iş parçacığındakiyle aynı', async () => {
    const k = await sahteCalisanKur('calis');
    const { hesapla } = await import('./model.ts');
    const ara = vi.fn();
    const s = await hesapla(ISTEK, ara);
    k.geriAl();
    expect(k.olusan).toHaveLength(1);
    expect(k.olusan[0]?.iletiler.map((m) => (m as { tur: string }).tur)).toEqual(['ara', 'sonuc']);
    expect(ara).toHaveBeenCalledTimes(1);
    expect(s.D?.svg).toBe(modelHesapla(ISTEK).D?.svg);
  });

  it('çalışan çökerse hesap ana iş parçacığında yapılır ve sonraki istek çalışanı yeniden denemez', async () => {
    const k = await sahteCalisanKur('coker');
    const { hesapla } = await import('./model.ts');
    const s = await hesapla(ISTEK, () => undefined);
    expect(s.D?.svg).toBe(modelHesapla(ISTEK).D?.svg);
    await hesapla(ISTEK, () => undefined);
    k.geriAl();
    expect(k.olusan).toHaveLength(1);
  });

  it('hesabın kendi hatası (bozuk model) çağırana olduğu gibi döner; ana iş parçacığında yeniden denenmez', async () => {
    const k = await sahteCalisanKur('calis');
    const { AKStep: cekirdek } = await import('./cekirdek.ts');
    const kur = vi.spyOn(cekirdek, 'buildModel').mockImplementation(() => { throw new Error('ORN bozuk model'); });
    const { hesapla } = await import('./model.ts');
    await expect(hesapla(ISTEK, () => undefined)).rejects.toThrow('ORN bozuk model');
    k.geriAl();
    expect(kur).toHaveBeenCalledTimes(1);
    expect(k.olusan[0]?.iletiler.map((m) => (m as { tur: string }).tur)).toEqual(['hata']);
  });

  // İki ayrı model: sonuçlar ters sırayla dönse de her çağrı kendi sonucunu alır (Test 1, Arayüz notu: arka arkaya iki dosya).
  const IKINCI: HesapIstegi = { r: simit(30, 10, 80, 5), isStl: false, resim: null };
  it('Test 1: eşzamanlı iki hesapta sonuçlar kimlikle eşleşir; ters sırayla dönse de karışmaz', async () => {
    const k = await sahteCalisanKur('ters');
    const { hesapla } = await import('./model.ts');
    const [a, b] = await Promise.all([hesapla(ISTEK, () => undefined), hesapla(IKINCI, () => undefined)]);
    k.geriAl();
    expect(a.D?.svg).toBe(modelHesapla(ISTEK).D?.svg);
    expect(b.D).toBeNull();
    expect(b.V.diag).toBe(modelHesapla(IKINCI).V.diag);
    expect(k.olusan).toHaveLength(1);
  });

  it('Test 2: çalışan iki istek beklerken çökerse ikisi de ana iş parçacığında kendi sonucunu alır', async () => {
    const k = await sahteCalisanKur('coker');
    const { hesapla } = await import('./model.ts');
    const [a, b] = await Promise.all([hesapla(ISTEK, () => undefined), hesapla(IKINCI, () => undefined)]);
    k.geriAl();
    expect(a.D?.svg).toBe(modelHesapla(ISTEK).D?.svg);
    expect(b.V.diag).toBe(modelHesapla(IKINCI).V.diag);
    expect(k.olusan).toHaveLength(1);
  });

  it('Test 3: çalışan açılamazsa (kurucu hata verir) hesap ana iş parçacığında yapılır; sonraki istek yeniden denemez', async () => {
    const k = await sahteCalisanKur('kurucu');
    const { hesapla } = await import('./model.ts');
    expect((await hesapla(ISTEK, () => undefined)).D?.svg).toBe(modelHesapla(ISTEK).D?.svg);
    await hesapla(IKINCI, () => undefined);
    k.geriAl();
    expect(k.deneme()).toBe(1);
  });
});
