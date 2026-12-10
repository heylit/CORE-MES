import { describe, expect, it } from 'vitest';
import { komsuCubuklar, odakCizilir, odakCubugu, odakHizasi, odakOkuMu } from './odak-hiza.ts';
import { adimBaglari, type KokpitEmri, type KokpitIsi } from './kurallar.ts';

const is = (id: string, S: number, C: number, ek: Partial<KokpitIsi> = {}): KokpitIsi => ({ id, job: id.split('.')[0] ?? '', ad: `Adım ${id}`, m: 'T1', S, C, basladi: false, fason: false, kilitli: false, sira: 0, ...ek });
// 1.1 -> 1.2 (bitince) -> 1.3 (örtüşmeli); 1.2 iki paya bölünmüş (1.2~1, 1.2~2).
const emir: KokpitEmri = {
  id: '1', no: 'ORN-1', urun: 'Deneme', adet: 10, termin: 100, bitis: null, durum: 'iyi', gecikme: null,
  adimlar: [
    { id: '1.1', ad: 'Torna', adaylar: ['T1'] },
    { id: '1.2', ad: 'Freze', adaylar: ['T1'], onculler: [['1.1', 'b']] },
    { id: '1.3', ad: 'Taşlama', adaylar: ['T1'], onculler: [['1.2', 'o']] },
  ],
};
const isler: Record<string, KokpitIsi> = Object.fromEntries([
  is('1.1', 8, 10), is('1.2', 12, 14, { pay: { no: 1, n: 2, asil: '1.2', adet: 5 } }), is('1.2~2', 15, 16, { adim: '1.2', pay: { no: 2, n: 2, asil: '1.2', adet: 5 } }), is('1.3', 13, 20),
].map((x) => [x.id, x]));
// Gün 10.12, saat t (yalnız biçim için).
const zaman = (t: number): string => `${String(10 + Math.floor(t / 24)).padStart(2, '0')}.12 Per ${String(Math.floor(t % 24)).padStart(2, '0')}:${String(Math.round((t % 1) * 60)).padStart(2, '0')}`;

describe('Kokpit adım odağı (4344)', () => {
  it('odak: üstüne gelinen çubuk, yoksa seçili adımın basılan payı, yoksa seçili adım; taşırken yok', () => {
    expect(odakCubugu(isler, '1.3', '1.1', null, false)).toBe('1.3');
    expect(odakCubugu(isler, null, '1.2', '1.2~2', false)).toBe('1.2~2');
    // Basılan pay başka adımınsa seçili adımın kendisi.
    expect(odakCubugu(isler, null, '1.1', '1.2~2', false)).toBe('1.1');
    expect(odakCubugu(isler, null, null, null, false)).toBeNull();
    expect(odakCubugu(isler, '1.3', '1.1', null, true)).toBeNull();
    // Planda yeri olmayan kimlik odak olmaz.
    expect(odakCubugu(isler, 'yok', 'yok', null, false)).toBeNull();
  });

  it('eksen yazısı: başlangıç tam tarih ve saat; bitiş aynı gündeyse yalnız saat, başka gündeyse tam', () => {
    expect(odakHizasi(isler['1.1'], zaman)).toEqual({ id: '1.1', S: 8, C: 10, bas: '10.12 Per 08:00', bit: '10:00' });
    expect(odakHizasi(is('2.1', 20, 30), zaman)?.bit).toBe('11.12 Per 06:00');
    // Süresi sıfır adım: iki hiza aynı saatte.
    expect(odakHizasi(is('2.2', 9, 9), zaman)).toMatchObject({ S: 9, C: 9 });
    expect(odakHizasi(undefined, zaman)).toBeNull();
    expect(odakHizasi(is('2.3', 9, 8), zaman)).toBeNull();
  });

  it('komşular: oku odağa gelen önceki, odaktan giden sonraki; kardeş pay komşu değil', () => {
    const b = adimBaglari([emir], isler);
    expect([...komsuCubuklar(b, isler, '1.2~2')]).toEqual(expect.arrayContaining([['1.1', 'onceki'], ['1.3', 'sonraki']]));
    expect(komsuCubuklar(b, isler, '1.2~2').has('1.2')).toBe(false);
    expect([...komsuCubuklar(b, isler, '1.1')]).toEqual([['1.2', 'sonraki'], ['1.2~2', 'sonraki']]);
    expect(komsuCubuklar(b, isler, null).size).toBe(0);
    // Tek adımlı emirde bağ yoktur.
    expect(komsuCubuklar([], isler, '1.1').size).toBe(0);
  });

  it('ok odağın adımına değiyorsa öne çıkar (sipariş kipinde öteki oklar sade kalır)', () => {
    const b = adimBaglari([emir], isler);
    expect(b.filter((x) => odakOkuMu(x, isler, '1.3')).map((x) => `${x.kimden}>${x.kime}`).sort()).toEqual(['1.2>1.3', '1.2~2>1.3']);
    expect(b.some((x) => odakOkuMu(x, isler, null))).toBe(false);
  });

  it('odak yalnız saatli ölçekte ve adım kademesinde: Ay/Yıl, önce/sonra, bölme önizlemesi ve sipariş/emir kademesinde yok', () => {
    const yakin = { once: false, uzak: false, yukHucresi: false, bolmeOnizlemesi: false, kademe: 'adim' };
    expect(odakCizilir(yakin)).toBe(true);
    for (const d of [{ once: true }, { uzak: true }, { yukHucresi: true }, { bolmeOnizlemesi: true }, { kademe: 'emir' }, { kademe: 'siparis' }]) expect(odakCizilir({ ...yakin, ...d })).toBe(false);
  });

  it('ters bağ (sonraki adım öncülün bitişinden önce başlıyor): ok yine odağındır, komşu işaretlidir', () => {
    const ters: Record<string, KokpitIsi> = { '1.1': is('1.1', 8, 10), '1.2': is('1.2', 9, 14), '1.3': is('1.3', 13, 20) };
    const b = adimBaglari([emir], ters).filter((x) => x.kimden === '1.1' && x.kime === '1.2');
    expect(b[0]?.ters).toBe(true);
    expect(odakOkuMu(b[0]!, ters, '1.2')).toBe(true);
    expect(komsuCubuklar(b, ters, '1.2').get('1.1')).toBe('onceki');
  });
});
