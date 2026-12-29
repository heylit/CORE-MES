import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { bosIs } from './kurallar.ts';
import { DurumDugmeleri, GorevKarti, IsKuyrugu, IsAlanlari, IsOzeti, Konfeti, NumuneSeridi, SayacKadrani, durumAdi, type CevrimOlcer } from './Parcalar.tsx';
import { YerelAdimlar } from './Adimlar.tsx';
import type { Gorev } from './tipler.ts';

// Eski kadranın dönen çevrim ışığı ve iş bitince konfeti (283.19 geri getirme).

afterEach(() => { cleanup(); });

const olcer = (gecen: number): CevrimOlcer => ({ gecen: () => gecen, son: () => 0, sayac: () => 0, sureler: () => [] });
const is = (ek: Partial<ReturnType<typeof bosIs>>) => ({ ...bosIs({ l: 'Deneme' }), target: 10, good: 2, cycle: 30, ...ek });

describe('Sayaç kadranı çevrim ışığı', () => {
  it('çalışan işte döner, çevrim süresi değişkenle verilir', () => {
    const { container } = render(<SayacKadrani is={is({ state: 'running' })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={olcer(5000)} />);
    expect(container.querySelector('.tc-ay1-kadran')?.hasAttribute('data-calisiyor')).toBe(true);
    const yay = container.querySelector<SVGElement>('.tc-ay1-cevrim-yay');
    expect(yay?.style.getPropertyValue('--tc-ay1-cevrim-sure')).toBe('30s');
    expect(yay?.style.getPropertyValue('--tc-ay1-cevrim-baslangic')).toBe('-5s');
    expect(yay?.hasAttribute('data-gec')).toBe(false);
  });
  it('süre aşılınca gecikme işareti alır; duraklayınca dönmez', () => {
    const gec = render(<SayacKadrani is={is({ state: 'running' })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={olcer(40000)} />);
    expect(gec.container.querySelector('.tc-ay1-cevrim-yay')?.hasAttribute('data-gec')).toBe(true);
    cleanup();
    const dur = render(<SayacKadrani is={is({ state: 'paused' })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={olcer(5000)} />);
    expect(dur.container.querySelector('.tc-ay1-kadran')?.hasAttribute('data-calisiyor')).toBe(false);
  });
  it('çevrim süresi yoksa ışık çizilmez', () => {
    const { container } = render(<SayacKadrani is={is({ state: 'running', cycle: 0 })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(container.querySelector('.tc-ay1-cevrim')).toBeNull();
  });
});

describe('Konfeti', () => {
  it('70 parça, her biri kendi yeri ve süresiyle sayfanın üstüne düşer', () => {
    render(<Konfeti />);
    const parcalar = document.body.querySelectorAll<HTMLElement>('.tc-ay1-konfeti > i');
    expect(parcalar.length).toBe(70);
    expect(parcalar[0]?.style.getPropertyValue('--x')).toMatch(/%$/);
    expect(parcalar[0]?.style.getPropertyValue('--sure')).toMatch(/s$/);
  });
});

// T2 ve T5 (526): kalan yalnız sağlamla düşer; işi olmayan istasyonda hedef ve kalan yoktur, durum düğmeleri kapalıdır.
describe('Sayaç kadranı kalan ve boş istasyon', () => {
  it('kalan hedef eksi sağlamdır; hurda kalanı düşürmez', () => {
    const { container } = render(<SayacKadrani is={is({ empty: false, target: 40, good: 38, scrap: 2, cycle: 0 })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(container.querySelector('.tc-ay1-kadran-yuzde')?.textContent).toBe('%95 · 2 kaldı');
  });
  it('CORE işinde (1188) yan sayı Hatalı: sunucu toplamı, iyi ve kalanı değiştirmez; bilinmiyorsa tire', () => {
    const { container } = render(<SayacKadrani is={is({ empty: false, target: 40, good: 38, scrap: 0, cycle: 0 })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={olcer(0)} hatali={4} />);
    expect(container.querySelector('.tc-ay1-kadran-etiket')?.textContent).toBe('Hatalı4');
    expect(container.querySelector('.tc-ay1-kadran-yuzde')?.textContent).toBe('%95 · 2 kaldı');
    cleanup();
    const bos = render(<SayacKadrani is={is({ empty: false, target: 40, good: 38, scrap: 0, cycle: 0 })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={olcer(0)} hatali={null} />);
    expect(bos.container.querySelector('.tc-ay1-kadran-etiket')?.textContent).toBe('Hatalı—');
  });
  it('işi olmayan istasyonda hedef ve kalan "—" görünür', () => {
    const { container } = render(<SayacKadrani is={bosIs({ l: 'Boş' })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={olcer(0)} />);
    expect(container.querySelector('.tc-ay1-kadran-hedef')?.textContent).toBe('/ — adet');
    expect(container.querySelector('.tc-ay1-kadran-yuzde')?.textContent).toBe('—');
    expect(container.textContent).not.toContain('kaldı');
  });
  it('pasifken durum düğmeleri kapalıdır ve eylem çağrılmaz', () => {
    const eylemler: string[] = [];
    const { container } = render(<DurumDugmeleri durum="idle" pasif eylem={(d) => eylemler.push(d.key)} erken={() => {}} />);
    const dugmeler = [...container.querySelectorAll('button')];
    expect(dugmeler.length).toBeGreaterThan(0);
    dugmeler.forEach((b) => { expect(b.disabled).toBe(true); fireEvent.click(b); });
    expect(eylemler).toEqual([]);
  });
  it('iş atanmışken durum düğmeleri açıktır ve eylemi çağırır', () => {
    const eylemler: string[] = [];
    const { container } = render(<DurumDugmeleri durum="idle" eylem={(d) => eylemler.push(d.key)} erken={() => {}} />);
    const b = container.querySelector('button');
    expect(b?.disabled).toBe(false);
    fireEvent.click(b!);
    expect(eylemler.length).toBe(1);
  });
  it('3583: üç sabit yuva her durumda çizilir; olmayan düğme pasif ve yerinde kalır; Resim bu satırda yok', () => {
    const adlar = (durum: string) => { const r = render(<DurumDugmeleri durum={durum} eylem={() => {}} erken={() => {}} />); const l = r.getAllByRole('button').map((x) => `${x.querySelector('.tc-orb-etiket')?.textContent ?? ''}${(x as HTMLButtonElement).disabled ? '*' : ''}`); cleanup(); return l; };
    expect(adlar('queued')).toEqual(['İşi Başlat', 'Hazırlık', 'İşi bitir*']);
    // 4649 a: Duraklat yok; ara yuva yerinde kalır, kapalı Hazırlık.
    expect(adlar('running')).toEqual(['Durdur', 'Hazırlık*', 'İşi bitir']);
    expect(adlar('paused')).toEqual(['Devam Et', 'Hazırlık*', 'İşi bitir']);
    expect(adlar('stopped')).toEqual(['Yeniden Başlat', 'Hazırlık*', 'İşi bitir']);
    expect(adlar('done')).toEqual(['Sıradaki İş', 'Hazırlık*', 'İşi bitir*']);
  });
  it('4637 F2 a: genişte Durdur Bitir gibi basılı tutulur; kısa dokunuş durdurmaz, basılı tutma iletisi verir', () => {
    const eylemler: string[] = [];
    const erken: string[] = [];
    const calisan = render(<DurumDugmeleri durum="running" eylem={(d) => eylemler.push(d.eylem)} erken={(e) => erken.push(e)} />);
    const durdur = calisan.getByRole('button', { name: 'Durdur, basılı tutun' });
    fireEvent.pointerDown(durdur);
    fireEvent.pointerUp(durdur);
    fireEvent.click(durdur, { detail: 1 });
    expect(eylemler).toEqual([]);
    expect(erken).toEqual(['Durdur']);
    expect(calisan.queryByRole('button', { name: /Duraklat/ })).toBeNull();
    cleanup();
    expect(render(<DurumDugmeleri durum="paused" eylem={() => {}} erken={() => {}} />).queryByRole('button', { name: /Durdur/ })).toBeNull();
  });
});

describe('Numune planı şeridi (566)', () => {
  const kurallar = [
    { id: 'ilk', etiket: 'İlk parça', olcen: 'Kalite', ilk: true, olculer: [1] },
    { id: 'her', etiket: 'Her 50 parça', olcen: 'Operatör', ilk: false, olculer: [2, 3] },
  ];
  it('kural başına bir satır; durum metinle ve renk adıyla yazılır', () => {
    const { container, getByRole } = render(<NumuneSeridi girdi={{ kurallar, meas: { 2: { ok: true } }, bekleyen: [1], zamani: [], siradaki: { olcu: 2, v: 30, u: 'parça' }, ilkKarar: null }} />);
    expect(getByRole('list', { name: 'Numune planı' })).toBeTruthy();
    const satirlar = Array.from(container.querySelectorAll('.tc-ay1-numune-serit-parca'));
    expect(satirlar.map((x) => x.getAttribute('data-durum'))).toEqual(['bitti', 'sirada']);
    expect(satirlar[0]?.textContent).toContain('Numune kalitede');
    expect(satirlar[1]?.textContent).toContain('Operatör · 1/2 ölçü');
    expect(satirlar[1]?.textContent).toContain('30 parça sonra');
  });
  it('numune planı yoksa çizilmez', () => {
    const { container } = render(<NumuneSeridi girdi={{ kurallar: [], meas: {}, bekleyen: [], zamani: [], siradaki: null, ilkKarar: null }} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('664: sayaç kadranı, numune çizgisi ve iş başlığı', () => {
  it('kadranda "Kalan süre", "Son çevrim", planlı "Çevrim" ve gecikme sayacı yok; süre aşılınca yalnız halka renk alır', () => {
    const { container } = render(<SayacKadrani is={is({ state: 'running' })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={{ ...olcer(5000), son: () => 28000 }} />);
    expect(container.textContent).not.toContain('Kalan süre');
    expect(container.textContent).not.toContain('Son çevrim');
    expect(container.textContent).not.toMatch(/Çevrim\d|Çevrim$|\/ 30 sn/);
    cleanup();
    const gec = render(<SayacKadrani is={is({ state: 'running' })} etiket="İyi parça" birim="adet" duzelt={null} cevrim={olcer(40000)} />);
    expect(gec.container.textContent).not.toMatch(/Gecikme|\+10 sn/);
    expect(gec.container.querySelector('.tc-ay1-cevrim-yay')?.hasAttribute('data-gec')).toBe(true);
  });
  it('aralıklı kuralda çizgi sıradaki numuneye yaklaşmayı gösterir; son onda birde yakın, zamanı gelince dolu', () => {
    const kural = (gecen: number) => ({ id: 'her', etiket: 'Her 50 parça', olcen: 'Kalite', ilk: false, olculer: [3], aralik: { n: 50, birim: 'parça' as const, gecen, hedef: 50 } });
    const ciz = (gecen: number, zamani: number[] = []) => render(<NumuneSeridi girdi={{ kurallar: [kural(gecen)], meas: {}, bekleyen: [], zamani, siradaki: { olcu: 3, v: 50 - gecen, u: 'parça' }, ilkKarar: null }} />);
    const ilk = ciz(38);
    expect(ilk.getByRole('img', { name: 'Sıradaki numune 50. parça · 12 parça kaldı' })).toBeTruthy();
    expect(ilk.container.querySelector('.tc-ay1-numune-cizgi-dolu')?.getAttribute('x2')).toBe('76');
    expect(ilk.container.querySelector('.tc-ay1-numune-cizgi')?.hasAttribute('data-yakin')).toBe(false);
    cleanup();
    expect(ciz(46).container.querySelector('.tc-ay1-numune-cizgi')?.hasAttribute('data-yakin')).toBe(true);
    cleanup();
    const zamani = ciz(0, [3]);
    expect(zamani.getByRole('img', { name: 'Numune zamanı' })).toBeTruthy();
    expect(zamani.container.querySelector('.tc-ay1-numune-cizgi')?.hasAttribute('data-dolu')).toBe(true);
  });
  it('iş başlığı etiketli alanlar sırasıyla; boş alan "—"; geniş düzende emir no başlıktır', () => {
    const o = is({ empty: false, no: 'UE-DENEME-7', part: 'Deneme parça', op: 'Op 10 · Tornalama', target: 1200, pkg: { partNo: 'P-DENEME', rev: 'B', proje: 'Deneme proje' } as never });
    const { container, getByRole } = render(<IsAlanlari is={o} baslik />);
    const alanlar = Array.from(container.querySelectorAll('.tc-ay1-is-alan')).map((a) => a.textContent);
    expect(alanlar).toEqual(['ProjeDeneme proje', 'Üretim emriUE-DENEME-7', 'OpOp 10 · Tornalama', 'MalzemeP-DENEME', 'Malzeme adıDeneme parça', 'RevB', 'Hedef1.200 adet']);
    expect(getByRole('heading', { name: 'UE-DENEME-7' })).toBeTruthy();
    cleanup();
    const bos = render(<IsAlanlari is={is({ empty: false, no: 'UE-8', part: 'X', op: '', pkg: { partNo: '', rev: '' } as never })} />);
    expect(Array.from(bos.container.querySelectorAll('.tc-ay1-is-alan b')).map((b) => b.textContent)).toEqual(['—', 'UE-8', '—', '—', 'X', '—', '10 adet']);
    expect(bos.queryByRole('heading')).toBeNull();
    cleanup();
    const issiz = render(<IsAlanlari is={is({})} baslik />);
    expect(issiz.container.querySelector('.tc-ay1-is-alan')).toBeNull();
    expect(issiz.container.textContent).toContain('Deneme');
  });
});

describe('685: telefonda iş özeti', () => {
  it('kapalıyken emir · op · malzeme kodu · rev tek satır; dokununca bütün alanlar açılır', () => {
    let acik = false;
    const o = is({ empty: false, no: 'UE-DENEME-9', part: 'Deneme parça', op: 'Op 20', pkg: { partNo: 'P-DENEME', rev: 'C', proje: 'Deneme proje' } as never });
    const { container, rerender, getByRole } = render(<IsOzeti is={o} acik={acik} degistir={() => { acik = !acik; }} />);
    expect(container.querySelector('.tc-ay1-is-ozet-satir')?.textContent).toBe('UE-DENEME-9 · Op 20 · P-DENEME · Rev C');
    expect(container.querySelector('.tc-ay1-is-alan')).toBeNull();
    fireEvent.click(getByRole('button', { expanded: false }));
    rerender(<IsOzeti is={o} acik={acik} degistir={() => { acik = !acik; }} />);
    expect(getByRole('button', { expanded: true })).toBeTruthy();
    expect(container.querySelectorAll('.tc-ay1-is-alan').length).toBe(7);
  });
  it('işsiz istasyonda açılıp kapanmaz', () => {
    const { container } = render(<IsOzeti is={bosIs({ l: 'Boş' })} acik={false} degistir={() => {}} />);
    expect(container.querySelector('button')).toBeNull();
  });
});

describe('Aynı emrin iki adımı kuyrukta (639f)', () => {
  const adim = (id: string, op: string, state: string) => ({ ...is({ no: 'IE-1', op, state: state as never }), pkg: { id, rev: 'A' } as never });
  it('iki ayrı kart; sıradaki işareti yalnız kendi adımında', () => {
    const { container } = render(<IsKuyrugu isler={[adim('tmi-ie-10', 'Op 10', 'running'), adim('tmi-ie-20', 'Op 20', 'queued')]} aktif={0} sec={() => {}}
      siradaki="tmi-ie-20" onde={null} kartlar={[]} kartla={null} />);
    const kartlar = container.querySelectorAll('.tc-sk');
    expect(kartlar).toHaveLength(2);
    expect(kartlar[0]!.textContent).not.toContain('Sıradaki');
    expect(kartlar[1]!.textContent).toContain('Sıradaki');
  });

  it('5340: gruplanmamış kartta makine kodu yazar, makinesiz işte "Makine seçilmedi" uyarısı; uzun makine adı yazmaz', () => {
    const yerler = [{ istasyon: 'ORN-IST-1', makine: 'ORN-CNC-01', makineAd: 'ORN 5 eksen' }, { istasyon: 'ORN-IST-1', makine: null, makineAd: null }];
    const { container } = render(<IsKuyrugu isler={[adim('tmi-ie-10', 'Op 10', 'running'), adim('tmi-ie-20', 'Op 20', 'queued')]} aktif={0} sec={() => {}}
      siradaki={undefined} onde={null} kartlar={[]} kartla={null} yer={(i) => yerler[i]!} />);
    const kartlar = [...container.querySelectorAll('.tc-sk')];
    expect(kartlar.map((k) => [k.textContent?.includes('ORN-CNC-01'), k.querySelector('[data-ton="uyari"]')?.textContent ?? null])).toEqual([[true, null], [false, 'Makine seçilmedi']]);
    expect(container.textContent).not.toContain('ORN 5 eksen');
  });

  it('5340: bütün işler aynı makinedeyse kartlar makineyi yinelemez', () => {
    const { container } = render(<IsKuyrugu isler={[adim('tmi-ie-10', 'Op 10', 'running'), adim('tmi-ie-20', 'Op 20', 'queued')]} aktif={0} sec={() => {}}
      siradaki={undefined} onde={null} kartlar={[]} kartla={null} yer={() => ({ istasyon: 'ORN-IST-1', makine: 'ORN-CNC-01', makineAd: null })} />);
    expect(container.querySelectorAll('.tc-sk')).toHaveLength(2);
    expect(container.querySelector('.tc-sk-makine')).toBeNull();
  });

  it('5340: hiçbir işin makinesi seçilmemişse her kart bunu söyler; sıradaki işin hâli "Sırada" diye yazılmaz', () => {
    const { container } = render(<IsKuyrugu isler={[adim('tmi-ie-10', 'Op 10', 'queued'), adim('tmi-ie-20', 'Op 20', 'paused')]} aktif={0} sec={() => {}}
      siradaki={undefined} onde={null} kartlar={[]} kartla={null} yer={() => ({ istasyon: 'ORN-IST-1', makine: null, makineAd: null })} />);
    const kartlar = [...container.querySelectorAll('.tc-sk')];
    expect(kartlar.map((k) => k.querySelector('.tc-sk-makine')?.textContent)).toEqual(['Makine seçilmedi', 'Makine seçilmedi']);
    expect(kartlar.map((k) => k.querySelector('.tc-sk-isaretler')?.textContent ?? null)).toEqual([null, durumAdi('paused')]);
  });

  it('5340: makineye göre gruplanmış listede makineyi başlık yazar; yalnız çalışan işin kartı kendi makinesini yazar', () => {
    const makineler = { makineler: [{ id: 'ORN-CNC-01', ad: 'ORN 5 eksen' }, { id: 'ORN-CNC-02' }], suzgec: null, suzgecYaz: () => {} };
    const yerler = ['ORN-CNC-01', 'ORN-CNC-02'].map((makine) => ({ istasyon: 'ORN-IST-1', makine, makineAd: 'ORN 5 eksen' }));
    const { container } = render(<IsKuyrugu isler={[{ ...adim('tmi-ie-10', 'Op 10', 'running'), empty: false }, { ...adim('tmi-ie-20', 'Op 20', 'queued'), empty: false }]} aktif={0} sec={() => {}}
      siradaki={undefined} onde={null} kartlar={[]} kartla={null} makineler={makineler} yer={(i) => yerler[i]!} />);
    expect([...container.querySelectorAll('.tc-ay1-kuyruk-grup')].map((g) => [g.querySelector('.tc-sk-grup > b')?.textContent, g.querySelector('.tc-sk-makine')?.textContent ?? null]))
      .toEqual([['Çalışan işler', 'ORN-CNC-01'], ['ORN-CNC-02', null]]);
  });

  it('5340: karttan kalkan bilgi (malzeme kodu, revizyon, proje, sıranın nedeni) ipucunda durur; bilinmeyen yazılmaz', () => {
    const paketli = { ...adim('tmi-ie-10', 'Op 10', 'queued'), pkg: { id: 'tmi-ie-10', rev: 'B', partNo: 'ORN-PRC-1', proje: 'ORN-PRJ-1' } as never };
    const isler = [paketli, adim('tmi-ie-20', 'Op 20', 'queued')];
    const { container } = render(<IsKuyrugu isler={isler} aktif={0} sec={() => {}} siradaki="tmi-ie-10" onde={null} kartlar={[]} kartla={null}
      nedenler={new Map([[isler[0]!, 'Hazırlık öne aldı (planda 3.)']])} />);
    const [ilk, oteki] = [...container.querySelectorAll('.tc-sk')];
    for (const x of ['ORN-PRC-1', 'Rev B', 'ORN-PRJ-1', 'Hazırlık öne aldı (planda 3.)']) { expect(ilk!.getAttribute('title')).toContain(x); expect(ilk!.textContent).not.toContain(x); }
    expect(oteki!.getAttribute('title')).not.toMatch(/null|undefined|Planda/);
  });

  it('4212: eksikle gönderilen paketin kartında "Eksikle gönderildi"; sonraki tam sürümde ve biten işte yok', () => {
    const paketli = (id: string, op: string, state: string, history: unknown[]) => ({ ...adim(id, op, state), pkg: { id, rev: 'A', history } as never });
    const ek = { v: 1, at: 1, by: 'ORN', eksikle: { m: ['Ana teknik resim seçildi'], g: 'ORN gerekçe' } };
    const { container } = render(<IsKuyrugu isler={[paketli('tmi-ie-10', 'Op 10', 'queued', [ek]), paketli('tmi-ie-20', 'Op 20', 'queued', [ek, { v: 2, at: 2, by: 'ORN' }]), paketli('tmi-ie-30', 'Op 30', 'done', [ek])]}
      aktif={0} sec={() => {}} siradaki={undefined} onde={null} kartlar={[]} kartla={null} />);
    expect([...container.querySelectorAll('.tc-sk')].map((k) => k.textContent?.includes('Eksikle gönderildi'))).toEqual([true, false, false]);
  });

  it('5340: başlatılabilen kart beklediği adımı ve terminini yazar; açılan kartta beklenen yazılmaz', () => {
    const eylemler = { dugme: (i: number) => (i === 0 ? { tur: 'baslat' as const, engel: null } : { tur: 'ac' as const, not: null }), bakilan: null, malzeme: () => null, bekleyen: () => 'Op 5 Kesim bitmedi', baslat: () => {}, ac: () => {} };
    const { container } = render(<IsKuyrugu isler={[{ ...adim('tmi-ie-10', 'Op 10', 'queued'), due: '2026-10-14' }, { ...adim('tmi-ie-20', 'Op 20', 'queued'), due: '' }]} aktif={0} sec={() => {}}
      siradaki={undefined} onde={null} kartlar={[]} kartla={null} eylemler={eylemler as never} />);
    const kartlar = [...container.querySelectorAll('.tc-sk')];
    expect(kartlar.map((k) => k.textContent?.includes('Op 5 Kesim bitmedi'))).toEqual([true, false]);
    expect(kartlar.map((k) => k.querySelector('[aria-label^="Termin "]')?.textContent ?? null)).toEqual(['14.10', null]);
  });

  it('639h: fazla sayan adımın kartında eksi bakiye; öteki adımda ve biten işte yok', () => {
    const eksili = (id: string, op: string, state: string, eksi: number) => ({ ...adim(id, op, state), pkg: { id, rev: 'A', tmi: { eksi } } as never });
    const { container } = render(<IsKuyrugu isler={[adim('tmi-ie-10', 'Op 10', 'running'), eksili('tmi-ie-20', 'Op 20', 'running', 2), eksili('tmi-ie-30', 'Op 30', 'done', 1)]}
      aktif={0} sec={() => {}} siradaki={undefined} onde={null} kartlar={[]} kartla={null} />);
    const kartlar = [...container.querySelectorAll('.tc-sk')];
    expect(kartlar.map((k) => k.textContent?.includes('Eksi bakiye'))).toEqual([false, true, false]);
    expect(kartlar[1]!.textContent).toContain('Eksi bakiye · 2 fazla sayıldı');
  });
});

describe('702: Şimdi şeridi', () => {
  it('numune şeridi görev kartının içinde, başlığın altında çizilir', () => {
    const gorev = { tone: 'run' as const, icon: 'layers' as const, t: 'Sıradaki işe hazırlan', d: 'UE-2' };
    const { getByRole, getByText } = render(
      <GorevKarti gorev={gorev} eylem={() => {}} ertele={() => {}} izinli={() => true} ek={<ul aria-label="Numune planı" />} />,
    );
    const kart = getByRole('status');
    expect(kart.contains(getByRole('list', { name: 'Numune planı' }))).toBe(true);
    expect(kart.contains(getByText('Sıradaki işe hazırlan'))).toBe(true);
  });
});

describe('3718 a: numune yolu Şimdi kartında', () => {
  it('basış başladıktan sonra görev değişirse eski düğmeye bırakılan basış hiçbir görevi çalıştırmaz (4870 T2)', () => {
    const yap = vi.fn();
    const kart = (g: Gorev) => <GorevKarti gorev={g} eylem={yap} ertele={() => {}} izinli={() => true} />;
    const olc: Gorev = { tone: 'run', icon: 'ruler', t: 'Ölçüm sırası sende', d: '', act: 'measure', btn: 'Ölç' };
    const { getByRole, rerender } = render(kart(olc));
    const eski = getByRole('button', { name: 'Ölç' });
    fireEvent.pointerDown(eski);
    rerender(kart({ ...olc, tone: 'done', icon: 'flag', t: 'Hedef doldu', act: 'finish', btn: 'Bitir' }));
    expect(eski.isConnected).toBe(false);
    fireEvent.click(eski);
    expect(yap).not.toHaveBeenCalled();
    fireEvent.click(getByRole('button', { name: 'Bitir' }));
    expect(yap).toHaveBeenCalledTimes(1);
  });

  it('tamamlanan adım tikli, geçerli adım vurgulu (aria-current), bekleyen soluk', () => {
    const gorev = { tone: 'done' as const, icon: 'cube' as const, t: 'Numune kalitede · teslim 14:12', d: 'Bekleme 02:00', adimlar: [
      { ad: 'Yolda', durum: 'bitti' as const }, { ad: 'Kalitede', durum: 'simdi' as const }, { ad: 'Karar', durum: 'bekliyor' as const }] };
    const { getByLabelText } = render(<GorevKarti gorev={gorev} eylem={() => {}} ertele={() => {}} izinli={() => true} />);
    const yol = getByLabelText('Numune yolu');
    const adim = (ad: string) => Array.from(yol.children).find((x) => x.textContent === ad)!;
    expect(adim('Yolda').getAttribute('data-durum')).toBe('bitti');
    expect(adim('Yolda').querySelector('svg')).toBeTruthy();
    expect(adim('Kalitede').getAttribute('aria-current')).toBe('step');
    expect(adim('Karar').getAttribute('data-durum')).toBe('bekliyor');
  });
});

describe('1999 a: adımlar sayfalanır', () => {
  const adimlar = Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, t: `Adım ${i + 1}`, on: i < 7 ? 1 : 0 }));
  const kutular = () => screen.getAllByRole('checkbox').map((k) => k.textContent);
  it('ilk yapılmamış adımın sayfasıyla açılır; numara ve sayaç bütün listedendir; oklar ve yana kaydırma sayfa çevirir, işaretlemez', () => {
    render(<YerelAdimlar adimlar={adimlar} />);
    expect(kutular()).toEqual(['5. Adım 5', '6. Adım 6', '7. Adım 7', '8. Adım 8']);
    expect(screen.getByText('2 / 2')).toBeTruthy();
    expect(document.body.textContent).toContain('7 / 8 tamamlandı');
    fireEvent.click(screen.getByRole('button', { name: 'Önceki adımlar' }));
    expect(kutular()[0]).toBe('1. Adım 1');
    // jsdom PointerEvent tanımlamaz; konumlu ve kimlikli olay MouseEvent alt sınıfıyla verilir.
    class Isaretci extends MouseEvent {
      readonly pointerId: number;
      constructor(tur: string, ek: MouseEventInit & { pointerId?: number } = {}) { super(tur, ek); this.pointerId = ek.pointerId ?? 0; }
    }
    const eskiOlay = Object.getOwnPropertyDescriptor(window, 'PointerEvent');
    Object.defineProperty(window, 'PointerEvent', { value: Isaretci, configurable: true });
    const alan = document.querySelector('.tc-ay1-adimlar')!;
    const ilk = screen.getAllByRole('checkbox')[0]!;
    fireEvent.pointerDown(alan, { clientX: 300, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(alan, { clientX: 150, clientY: 105, pointerId: 1 });
    fireEvent.click(ilk);
    if (eskiOlay) Object.defineProperty(window, 'PointerEvent', eskiOlay); else Reflect.deleteProperty(window, 'PointerEvent');
    expect(kutular()[0]).toBe('5. Adım 5');
    expect(document.body.textContent).toContain('7 / 8 tamamlandı');
  });
  it('tek sayfalık listede gezgin çizilmez', () => {
    render(<YerelAdimlar adimlar={adimlar.slice(0, 4)} />);
    expect(screen.queryByRole('navigation', { name: 'Adım sayfaları' })).toBeNull();
  });
});
