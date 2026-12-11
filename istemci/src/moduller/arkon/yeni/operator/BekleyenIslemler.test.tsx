import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BekleyenPenceresi, SayacCipi, bekleyenBildirimi, cipGorunur, bekleyenSayilari, cozumYollari, islemAdi, kesinlesenleriKat, kesinlesmeOzeti, kuyruktakiSayim, yolIpucu, type Bekleyen, type DusenSonucu } from './BekleyenIslemler.tsx';

// Bağlantı yokken bekleyen işlemler (3158 a, 3167 b). Emir numaraları uydurmadır (ORN-).

afterEach(() => { cleanup(); });

const kayit = (ek: Partial<Bekleyen> = {}): Bekleyen => ({
  anahtar: 1, tur: 'counts', satir: { cid: 'c1', kind: 'good', delta: 3, orderNo: 'ORN-UE-1' }, zaman: null, durum: 'bekliyor', neden: null, yenidenDenenir: false, ...ek,
});

describe('bekleyen işlem kuralları', () => {
  it('işlem adı: sayım yönüyle, durum değişikliği adıyla', () => {
    expect(islemAdi(kayit())).toBe('İyi +3');
    expect(islemAdi(kayit({ satir: { kind: 'scrap', delta: -2 } }))).toBe('Hurda −2');
    expect(islemAdi(kayit({ tur: 'events', satir: { state: 'paused' } }))).toBe('Duraklatıldı');
  });

  it('çözüm yolları: yeniden dene yalnız hakkı varsa; düzelterek gönder yalnız sayımda; vazgeç her kararda', () => {
    expect(cozumYollari(kayit())).toEqual([]);
    expect(cozumYollari(kayit({ durum: 'karar', yenidenDenenir: true }))).toEqual(['yeniden', 'duzelt', 'vazgec']);
    expect(cozumYollari(kayit({ durum: 'karar' }))).toEqual(['duzelt', 'vazgec']);
    expect(cozumYollari(kayit({ durum: 'karar', tur: 'events', yenidenDenenir: true }))).toEqual(['yeniden', 'vazgec']);
  });

  it('yol cümlesi sunulan yola göre; neden metni yorumlanmaz', () => {
    expect(yolIpucu(kayit())).toBeNull();
    expect(yolIpucu(kayit({ durum: 'karar', yenidenDenenir: true }))).toMatch(/güncel hâline göre/);
    expect(yolIpucu(kayit({ durum: 'karar' }))).toMatch(/adedi yazıp gönderin/);
    expect(yolIpucu(kayit({ durum: 'karar', tur: 'events', neden: 'İş zaten çalışıyor; ORN' }))).toBe('Bu işlem buradan yeniden denenmez. İşi terminalden yeniden yapın ya da vazgeçin.');
  });

  it('sayılar ve kesinleşme özeti', () => {
    expect(bekleyenSayilari([kayit(), kayit({ durum: 'gonderiliyor' }), kayit({ durum: 'karar' }), kayit({ durum: 'vazgecildi' }), kayit({ durum: 'reddedildi' }), kayit({ durum: 'kesin' })]))
      .toEqual({ bekliyor: 2, karar: 1, reddedildi: 1, kesin: 1 });
    expect(kesinlesmeOzeti({ kesin: 0, karar: 0 })).toBeNull();
    expect(kesinlesmeOzeti({ kesin: 3, karar: 0 })).toBe('3 işlem kesinleşti');
    expect(kesinlesmeOzeti({ kesin: 0, karar: 2 })).toBe('2 işlem karar bekliyor');
    expect(kesinlesmeOzeti({ kesin: 2, karar: 0, reddedildi: 4 })).toBe('2 işlem kesinleşti, 4 işlem reddedildi');
    expect(kesinlesmeOzeti({ kesin: 0, karar: 1, reddedildi: 3 })).toBe('3 işlem reddedildi, 1 işlem karar bekliyor');
  });

  it('Bildirimler satırındaki bekleyen bildirimi: karar > ret > bekleyen; yoksa çizilmez (4152)', () => {
    const ac = vi.fn();
    const hepsi = [kayit(), kayit({ durum: 'reddedildi' }), kayit({ durum: 'karar' }), kayit({ durum: 'karar' })];
    expect(bekleyenBildirimi(hepsi, true, ac)).toMatchObject({ metin: '2 işlem karar bekliyor', ton: 'durdu', simge: 'alert' });
    expect(bekleyenBildirimi(hepsi.filter((k) => k.durum !== 'karar'), true, ac)).toMatchObject({ metin: '1 işlem reddedildi', ton: 'durdu' });
    expect(bekleyenBildirimi([kayit()], true, ac)).toMatchObject({ metin: '1 işlem bekliyor', ton: 'durakli' });
    expect(bekleyenBildirimi([kayit()], false, ac)).toMatchObject({ metin: 'Kesinleşiyor · 1', ton: 'sirada' });
    expect(bekleyenBildirimi([kayit({ durum: 'kesin' })], true, ac)).toBeNull();
    bekleyenBildirimi([kayit({ durum: 'karar' })], true, ac)?.ac?.();
    expect(ac).toHaveBeenCalledOnce();
  });

  it('kuyruktan düşen kayıt yalnız sunucu kabul ettiyse "kesin" olur; sonucu bilinmeyen "Kesinleşiyor" kalır (4049)', () => {
    const sonuc = new Map<string, DusenSonucu>([['c1', { durum: 'kesin', neden: null, yenidenDenendi: false }]]);
    const onceki = [kayit({ anahtar: 1 }), kayit({ anahtar: 2, durum: 'vazgecildi' }), kayit({ anahtar: 3, durum: 'karar' }), kayit({ anahtar: 4, satir: { cid: 'c4' } })];
    const sonra = kesinlesenleriKat(onceki, [kayit({ anahtar: 3, durum: 'karar' })], sonuc);
    expect(sonra.map((k) => [k.anahtar, k.durum])).toEqual([[1, 'kesin'], [4, 'gonderiliyor'], [3, 'karar']]);
    expect(bekleyenSayilari(sonra)).toEqual({ bekliyor: 1, karar: 1, reddedildi: 0, kesin: 1 });
  });

  it('kurala takılıp reddedilen kayıt "reddedildi" olur, nedeniyle; kesinleşmiş görünen kayıt da sonra gelen retle döner (4049)', () => {
    const sonuc = new Map<string, DusenSonucu>();
    const sayimlar = ['r1', 'r2', 'r3'].map((cid, i) => kayit({ anahtar: i + 1, satir: { cid, kind: 'good', delta: 1, orderNo: 'ORN-UE-1' }, durum: 'gonderiliyor' }));
    for (const k of sayimlar) sonuc.set(String(k.satir['cid']), { durum: 'reddedildi', neden: 'Hammadde ORN-HM-1 bu istasyonda yetmiyor.', yenidenDenendi: false });
    const sonra = kesinlesenleriKat(sayimlar, [], sonuc);
    expect(sonra.map((k) => k.durum)).toEqual(['reddedildi', 'reddedildi', 'reddedildi']);
    expect(sonra.every((k) => k.neden === 'Hammadde ORN-HM-1 bu istasyonda yetmiyor.' && k.yenidenDenenir)).toBe(true);

    sonuc.set('r1', { durum: 'kesin', neden: null, yenidenDenendi: true });
    sonuc.set('r2', { durum: 'reddedildi', neden: 'Yine yetmiyor.', yenidenDenendi: true });
    const tekrar = kesinlesenleriKat(sonra, [], sonuc);
    expect(tekrar.map((k) => [k.durum, k.neden, k.yenidenDenenir])).toEqual([['kesin', null, false], ['reddedildi', 'Yine yetmiyor.', false], ['reddedildi', 'Hammadde ORN-HM-1 bu istasyonda yetmiyor.', true]]);
  });

  it('reddedilen işlemde yol: malzeme nedeninde ipucu; yeniden deneme yalnız hakkı olan sayımda', () => {
    const red = (ek: Partial<Bekleyen>) => kayit({ durum: 'reddedildi', neden: 'Hammadde ORN-HM-1 bu istasyonda yetmiyor.', yenidenDenenir: true, ...ek });
    expect(yolIpucu(red({}))).toBe('Malzeme gelince yeniden sayın.');
    expect(yolIpucu(red({ neden: 'Malzeme kabulü bekleniyor.' }))).toBe('Malzeme gelince yeniden sayın.');
    expect(yolIpucu(red({ neden: 'Hedef aşılıyor.' }))).toMatch(/güncel hâline göre/);
    expect(yolIpucu(red({ neden: 'Hedef aşılıyor.', yenidenDenenir: false }))).toMatch(/kaydedilmedi/);
    expect(cozumYollari(red({}))).toEqual(['yeniden']);
    expect(cozumYollari(red({ yenidenDenenir: false }))).toEqual([]);
  });
});

describe('sayaç çipi ve pencere', () => {
  it('çip yalnız bekleyen varken görünür; karar bekleyen öne geçer', () => {
    const { rerender, container } = render(<SayacCipi liste={[]} kopuk ac={() => undefined} />);
    expect(container.textContent).toBe('');
    rerender(<SayacCipi liste={[kayit(), kayit({ anahtar: 2 })]} kopuk ac={() => undefined} />);
    expect(screen.getByRole('button', { name: '2 işlem bekliyor' })).toBeTruthy();
    rerender(<SayacCipi liste={[kayit(), kayit({ anahtar: 2, durum: 'karar' })]} kopuk={false} ac={() => undefined} />);
    expect(screen.getByRole('button', { name: '1 işlem karar bekliyor' })).toBeTruthy();
  });

  it('son ret gelince çip "Kesinleşiyor" değil ret sayısını gösterir (4049)', () => {
    const red = (anahtar: number) => kayit({ anahtar, durum: 'reddedildi', neden: 'Hammadde yetmiyor.' });
    const { rerender } = render(<SayacCipi liste={[red(1), red(2), red(3), kayit({ anahtar: 4, durum: 'kesin' })]} kopuk={false} ac={() => undefined} />);
    expect(screen.getByRole('button', { name: '3 işlem reddedildi' })).toBeTruthy();
    expect(screen.queryByText(/Kesinleşiyor/)).toBeNull();
    expect(cipGorunur(bekleyenSayilari([red(1)]))).toBe(true);
    expect(cipGorunur(bekleyenSayilari([kayit({ durum: 'kesin' })]))).toBe(false);
    rerender(<SayacCipi liste={[red(1), red(2)]} kopuk={false} kisa ac={() => undefined} />);
    expect(screen.getByRole('button', { name: '2 işlem reddedildi' }).textContent).toContain('2 ret');
    rerender(<SayacCipi liste={[kayit({ anahtar: 4, durum: 'kesin' })]} kopuk={false} ac={() => undefined} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('pencerede reddedilen sayım "Reddedildi" ve nedeniyle görünür; özet sayar, "Kesinleşti" yazmaz', async () => {
    const coz = vi.fn(async () => undefined);
    const red = (anahtar: number) => kayit({ anahtar, satir: { cid: `r${String(anahtar)}`, kind: 'good', delta: 1, orderNo: 'ORN-UE-1' }, durum: 'reddedildi', neden: 'Hammadde ORN-HM-1 bu istasyonda yetmiyor.', yenidenDenenir: true });
    render(<BekleyenPenceresi acik kapat={() => undefined} kopuk={false} coz={coz} liste={[red(1), red(2), red(3)]} />);
    const pencere = await screen.findByRole('dialog', { name: 'Bekleyen işlemlerim' });
    expect(within(pencere).getAllByText('Reddedildi')).toHaveLength(3);
    expect(within(pencere).queryByText('Kesinleşti')).toBeNull();
    expect(within(pencere).getAllByText('Hammadde ORN-HM-1 bu istasyonda yetmiyor.')).toHaveLength(3);
    expect(within(pencere).getAllByText('Malzeme gelince yeniden sayın.')).toHaveLength(3);
    expect(within(pencere).getByText(/3 işlem reddedildi/)).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: /Vazgeç|Düzelterek/ })).toBeNull();
    fireEvent.click(within(pencere).getAllByRole('button', { name: /Yeniden dene/ })[0]!);
    await waitFor(() => { expect(coz).toHaveBeenCalledWith(expect.objectContaining({ durum: 'reddedildi' }), 'yeniden', undefined); });
  });

  it('pencerede karar bekleyen nedenini ve yollarını gösterir; düzelterek gönder adet sorar', async () => {
    const coz = vi.fn(async () => undefined);
    render(<BekleyenPenceresi acik kapat={() => undefined} kopuk={false} coz={coz}
      liste={[kayit({ durum: 'karar', neden: 'Hedef aşılıyor.', yenidenDenenir: false }), kayit({ anahtar: 2, durum: 'vazgecildi' }), kayit({ anahtar: 3, durum: 'kesin' })]} />);
    const pencere = await screen.findByRole('dialog', { name: 'Bekleyen işlemlerim' });
    expect(within(pencere).getByText('Reddedildi · Hedef aşılıyor.')).toBeTruthy();
    expect(within(pencere).getByText('Karar bekliyor')).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: /Yeniden dene/ })).toBeNull();
    expect(within(pencere).getAllByRole('listitem')).toHaveLength(2);
    expect(within(pencere).getByText('Kesinleşti')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: /Düzelterek gönder/ }));
    fireEvent.change(within(pencere).getByLabelText(/Gönderilecek adet/), { target: { value: '2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Gönder$/ }));
    await waitFor(() => { expect(coz).toHaveBeenCalledWith(expect.objectContaining({ anahtar: 1 }), 'duzelt', 2); });
  });
});

describe('kuyruktaki sayım (4399 tezgâh şeridi, Risk k1)', () => {
  const s = (delta: number, ek: Partial<Bekleyen> = {}, pkgId = 'P1', kind = 'good') => kayit({ ...ek, satir: { cid: `c${String(delta)}`, kind, delta, pkgId } });
  it('işin bekleyen, gönderilen ve karar bekleyen sayımları net toplanır (hurda dahil); vazgeçilen, düzeltilen, başka iş ve sayım dışı sayılmaz', () => {
    const kuyruk = [
      s(3), s(2, { durum: 'gonderiliyor' }), s(1, { durum: 'karar' }), s(-1), s(4, {}, 'P1', 'scrap'),
      s(5, { durum: 'vazgecildi' }), s(6, { durum: 'duzeltildi' }), s(7, {}, 'P2'), kayit({ tur: 'events', satir: { pkgId: 'P1', delta: 9 } }),
    ];
    expect(kuyruktakiSayim(kuyruk, 'P1')).toBe(9);
    expect(kuyruktakiSayim(kuyruk, null)).toBe(0);
    expect(kuyruktakiSayim([], 'P1')).toBe(0);
  });
});
