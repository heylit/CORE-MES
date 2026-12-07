import { describe, expect, it } from 'vitest';
import { canlidanAyri, dunBuSaat, dunleFarki, dunleGruplari, enGec, girdiAni, hayaletKisaAdi, hayaletYerleri, hazirAnEtiketi, hazirAnlar, kaymaMetni, yerelGirdi } from './dunle.ts';
import type { KokpitIsi, KokpitModeli } from './kurallar.ts';

// 4236 K4: seçim kutusu ile sunucu anı arasındaki çeviri tesis saatiyledir (Europe/Istanbul, UTC+3); an sabit verilir.
describe('dünle karşılaştır yardımcıları', () => {
  const an = Date.parse('2026-12-07T08:20:42Z'); // tesiste 07.12 11:20

  it('girdi tesis saatiyle yazılır ve geri okunur', () => {
    expect(yerelGirdi(an)).toBe('2026-12-07T11:20');
    expect(girdiAni('2026-12-07T11:20')).toBe(Date.parse('2026-12-07T08:20:00Z'));
  });

  it('geçersiz girdi null', () => {
    expect(girdiAni('')).toBeNull();
    expect(girdiAni('2026-12-07')).toBeNull();
    expect(girdiAni('2026-02-30T10:00')).toBeNull();
    expect(girdiAni('2026-12-07T24:00')).toBeNull();
  });

  it('varsayılan an dün bu saat, dakika başı; en geç an şimdi', () => {
    expect(yerelGirdi(dunBuSaat(an))).toBe('2026-12-06T11:20');
    expect(dunBuSaat(an) % 60_000).toBe(0);
    expect(enGec(an)).toBe(Date.parse('2026-12-07T08:20:00Z'));
  });
});

// Fark ve gruplar: plan saati doğrudan ISO'dan okunur (saat 0 = 2026-12-07T00:00Z); ORN- veri.
describe('dünle karşılaştır farkı', () => {
  const saat = (iso: string) => (Date.parse(iso) - Date.parse('2026-12-07T00:00:00Z')) / 3600_000;
  const iso = (h: number) => new Date(Date.parse('2026-12-07T00:00:00Z') + h * 3600_000).toISOString();
  const yer = (id: number, S: number, C: number) => ({ kaynak: { tur: 'makine' as const, id }, baslangic: iso(S), bitis: iso(C) });
  const is = (k: string, ie: number, once: ReturnType<typeof yer> | null, canli: ReturnType<typeof yer> | null) => ({ k, anahtar: k, isEmriId: ie, uretimEmriId: 1, once, canli });
  const tahta = (id: string, job: string, m: string, S: number, C: number, ek: Partial<KokpitIsi> = {}): KokpitIsi =>
    ({ id, job, ad: 'ORN adım', m, S, C, basladi: false, fason: false, kilitli: false, sira: 0, ...ek });
  const m: Pick<KokpitModeli, 'isler' | 'emirler'> = {
    isler: {
      'E1.10': tahta('E1.10', 'E1', '1', 13.5, 15),          // 3,5 sa kaydı, canlıda da öyle (canlıya alındı)
      'E1.20': tahta('E1.20', 'E1', '2', 20.1, 22),          // 6 dk: yerinde
      'E2.10': tahta('E2.10', 'E2', '2', 8, 9),              // tezgâh değişti, yalnız tahtada (canlıya alınmadı)
      'E3.10': tahta('E3.10', 'E3', '1', 30, 31),            // yeni
      'E4.10': tahta('E4.10', 'E4', '1', 40, 41),            // bölünmüş: zarf 40-50, dün 40-50
      'E4.10~2': tahta('E4.10~2', 'E4', '2', 45, 50, { adim: 'E4.10' }),
    },
    emirler: [
      { id: 'E1', no: 'ORN-001', urun: 'ORN', adet: 1, termin: 21, bitis: 22, durum: 'gec', gecikme: 1, adimlar: [] },
      { id: 'E2', no: 'ORN-002', urun: 'ORN', adet: 1, termin: 5, bitis: 9, durum: 'gec', gecikme: 4, adimlar: [] },
    ] as KokpitModeli['emirler'],
  };
  const cevap = {
    isler: [
      is('E1.10', 11, yer(1, 10, 11.5), yer(1, 13.5, 15)),
      is('E1.20', 12, yer(2, 20, 21), yer(2, 20.1, 22)),
      is('E2.10', 21, yer(1, 8, 9), yer(1, 8, 9)),
      is('E3.10', 31, null, yer(1, 30, 31)),
      is('E4.10', 41, yer(1, 40, 50), yer(1, 40, 50)),
      is('E5.10', 51, yer(1, 2, 3), null),
      is(null as unknown as string, 61, yer(1, 2, 3), null),
    ],
  };

  it('kayma, yeni, çıkan, yerinde; bölünmüş zarfla; termin yeni kaçan emir', () => {
    const f = dunleFarki(cevap, m, saat);
    expect(f.sayi).toEqual({ kaydi: 2, yeni: 1, cikti: 1, yerinde: 2 });
    expect(f.enCok?.k).toBe('E1.10');
    expect(f.enCok?.kayma).toBeCloseTo(3.5);
    // E1 dün 21'de bitiyordu (termin 21), tahtada 22: yeni kaçtı. E2 dün de terminden sonra bitiyordu: yeni değil.
    expect(f.terminKacti).toEqual(['E1']);
    const e2 = f.isler.find((x) => x.k === 'E2.10')!;
    expect(kaymaMetni(e2, (t) => `ORN-T${t}`)).toBe('ORN-T1 → ORN-T2');
    expect(kaymaMetni(f.enCok!, String)).toBe('+3,5 sa');
    expect(canlidanAyri(e2)).toBe(true);
    expect(canlidanAyri(f.enCok!)).toBe(false);
    // D4: hayalet yalnız yeri değişen işte, seçilen andaki yerinde (yeni ve çıkan işte yok).
    expect(hayaletYerleri(f)).toEqual({ 'E1.10': { m: '1', S: 10, C: 11.5 }, 'E2.10': { m: '1', S: 8, C: 9 } });
  });

  it('gruplar: canlıya alma satırlarıyla, canlıya alınmamış kayma defterle, bağlanamayan ayrı', () => {
    const f = dunleFarki(cevap, m, saat);
    const g = dunleGruplari(f, {
      canliyaAlmalar: [{
        senaryoId: 7, ad: 'ORN taslak', kisi: 'ORN Planlamacı', zaman: '2026-12-07T05:12:00.000Z', isEmriIdleri: [11, 31, 12],
        degisiklikler: [{ tur: 'makine_ariza', ozet: 'ORN-T1 arızalı', isEmriIdleri: [11] }],
      }],
      defterKesildi: true,
      defter: [{ id: 3, olay: 'uygulandi', bekleyenId: 'b1', ne: 'Rota değişti', ayrinti: '', isler: ['E2'], gerekce: null, kisi: 'ORN Kişi', zaman: '2026-12-07T07:40:00.000Z' }],
    }, (x) => x.slice(11, 16));
    expect(g.map((x) => x.tur)).toEqual(['canli', 'bekleyen', 'nedensiz']);
    expect(g[0]!.alt).toBe('ORN Planlamacı · 05:12 · “ORN taslak” · 2 iş');
    expect(g[0]!.satirlar.map((s) => [s.ne, s.isler.map((x) => x.k)])).toEqual([['Duruş: ORN-T1 arızalı', ['E1.10']], ['Canlıya almayla yeri değişen, taslakta satırı olmayan işler', ['E3.10']]]);
    expect(g[1]!.satirlar[0]!.isler.map((x) => x.k)).toEqual(['E2.10']);
    expect(g[1]!.alt).toBe("yalnız Kokpit'te · 1 iş · defterin en yeni satırları; daha eskisi gösterilmiyor");
    expect(g[2]!.satirlar[0]!.isler.map((x) => x.k)).toEqual(['E5.10']);
  });

  it('hazır anlar tesis saatiyle; takvim yoksa uydurulmaz', () => {
    const simdi = Date.parse('2026-12-07T08:20:00Z'); // tesiste 11:20
    const v = [{ bas: '08:00', bit: '16:00' }, { bas: '16:00', bit: '23:30' }, { bas: '23:30', bit: '08:00' }];
    const h = hazirAnlar(simdi, v, Date.parse('2026-12-07T05:12:30Z'));
    expect(yerelGirdi(h.dunAksam!)).toBe('2026-12-07T00:00');
    expect(yerelGirdi(hazirAnlar(simdi, v.slice(0, 2), null).dunAksam!)).toBe('2026-12-06T23:30');
    expect(yerelGirdi(h.buSabah!)).toBe('2026-12-07T08:00');
    expect(yerelGirdi(h.sonCanli!)).toBe('2026-12-07T08:11');
    expect(hazirAnEtiketi('dunAksam', h.dunAksam!)).toBe('Dün gece 00:00');
    expect(hazirAnEtiketi('dunAksam', Date.parse('2026-12-06T14:00:00Z'))).toBe('Dün akşam 17:00');
    expect(hazirAnlar(simdi, [], null)).toEqual({});
    expect(hazirAnlar(Date.parse('2026-12-07T03:00:00Z'), v, null).buSabah).toBeUndefined();
  });

  it('hayaletin kısa yazısı seçilen ana göre; elle seçilen anda tesis saatiyle tarih', () => {
    const ms = Date.parse('2026-12-06T19:30:00Z');
    expect(hayaletKisaAdi('dunAksam', ms)).toBe('dünkü yer');
    expect(hayaletKisaAdi('buSabah', ms)).toBe('sabahki yer');
    expect(hayaletKisaAdi('sonCanli', ms)).toBe('önceki yer');
    expect(hayaletKisaAdi('sec', ms)).toBe('06.12 22:30 yeri');
  });
});
