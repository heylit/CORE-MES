import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { KENAR_ILETISI, kopruKur, STOK_BASI, UC_BASI, stokDususleriniBul, takimOlaylariniBul, YUKLU_DEGIL_ILETISI } from './kopru.ts';

interface Istek { yol: string; govde: unknown }

function sunucuKur(): Istek[] {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    istekler.push({ yol: adres.replace('/api', ''), govde: secenek?.body ? JSON.parse(String(secenek.body)) as unknown : null });
    return new Response(JSON.stringify(adres.endsWith('/takimlar/olaylar') ? { yazilan: 1 } : { kayit: { surum: 4 } }), { status: 200 });
  }));
  return istekler;
}

afterEach(() => { vi.unstubAllGlobals(); });

const DURUM = {
  machine: 'f5a', inv: { t1: { qty: 3 } },
  prep: { done: { machine: 'm1' }, src: 'P1.h', qty: 10, fin: null, at: 2 },
};

describe('CNC köprüsü: hazırlık onaylayıcısı', () => {
  it('KP-01: onaylayıcı bütün durumu değil yalnız hazırlık onay alanlarını onay ucuna yollar', async () => {
    const istekler = sunucuKur();
    await kopruKur(true)('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DURUM, beklenenSurum: 3 });
    expect(istekler).toEqual([{ yol: '/cnc-kurulum/hazirlik/onayla', govde: { hazirlik: { done: { machine: 'm1' }, fin: null, at: 2 }, beklenenSurum: 3 } }]);
  });

  it('KP-02: onaylayıcı durum anahtarı dışına ya da metin biçiminde yazamaz; istek gitmez', async () => {
    const istekler = sunucuKur();
    const isle = kopruKur(true);
    const emir = await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.emir', bicim: 'json', deger: { id: 1 }, beklenenSurum: 1 }).catch((e: unknown) => e);
    const metin = await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'metin', deger: 'x', beklenenSurum: 1 }).catch((e: unknown) => e);
    expect([emir, metin].map((h) => (h instanceof ApiHatasi ? h.durum : null))).toEqual([403, 403]);
    expect(istekler).toEqual([]);
  });

  it('KP-03: yazabilen kişi onaylar değişmedikçe bütün durumu yalnız kayıt ucuna yazar (anahtar sırası fark etmez)', async () => {
    const istekler = sunucuKur();
    const ilk = JSON.stringify({ prep: { fin: null, done: { machine: 'm1', T1: null } } });
    await kopruKur(false, ilk)('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DURUM, beklenenSurum: 3 });
    expect(istekler).toEqual([{ yol: '/cnc-kurulum/kayitlar/yaz', govde: { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DURUM, beklenenSurum: 3 } }]);
  });

  it('KP-04: yazabilen kişinin onayı önce onay ucuna, sonra bütün durum dönen sürümle kayıt ucuna gider; aynı onay bir daha gitmez', async () => {
    const istekler = sunucuKur();
    const isle = kopruKur(false, JSON.stringify({ prep: { done: {}, fin: null } }));
    await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DURUM, beklenenSurum: 3 });
    await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: { ...DURUM, machine: 'nlx' }, beklenenSurum: 4 });
    expect(istekler).toEqual([
      { yol: '/cnc-kurulum/hazirlik/yazar-onayla', govde: { hazirlik: { done: { machine: 'm1' }, fin: null, at: 2 }, beklenenSurum: 3 } },
      { yol: '/cnc-kurulum/kayitlar/yaz', govde: { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DURUM, beklenenSurum: 4 } },
      { yol: '/cnc-kurulum/kayitlar/yaz', govde: { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: { ...DURUM, machine: 'nlx' }, beklenenSurum: 4 } },
    ]);
  });

  it('KP-04b: tek onay tek istek (CNC-6): onaylayıcıda yalnız adım değişimi istek göndermez, onay bir kez gider; yazanda onay ucu aynı durumu dönerse kayıt ucuna gidilmez', async () => {
    const istekler = sunucuKur();
    const ilk = { prep: { done: { machine: 'm1' }, fin: null, at: 1 } };
    const isle = kopruKur(true, JSON.stringify(ilk));
    const gezin = await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: { prep: { ...ilk.prep, at: 2 } }, beklenenSurum: 3 });
    expect(gezin).toEqual({ kayit: { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: { prep: { ...ilk.prep, at: 2 } }, surum: 3 }, gonderilmedi: true });
    const onay = { prep: { done: { machine: 'm1', fixture: 'm1' }, fin: null, at: 3 } };
    await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: onay, beklenenSurum: 3 });
    await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: { prep: { ...onay.prep, at: 4 } }, beklenenSurum: 4 });
    expect(istekler.map((i) => i.yol)).toEqual(['/cnc-kurulum/hazirlik/onayla']);
    expect(istekler[0]?.govde).toEqual({ hazirlik: onay.prep, beklenenSurum: 3 });

    const yazan: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      yazan.push(adres.replace('/api', ''));
      const govde = JSON.parse(String(secenek?.body)) as { hazirlik?: unknown };
      return new Response(JSON.stringify({ kayit: { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: { prep: govde.hazirlik }, surum: 4 } }), { status: 200 });
    }));
    const cevap = await kopruKur(false, JSON.stringify(ilk))('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: onay, beklenenSurum: 3 });
    expect(yazan).toEqual(['/cnc-kurulum/hazirlik/yazar-onayla']);
    expect(cevap).toEqual({ kayit: { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: onay, surum: 4 } });
  });
});

describe('CNC köprüsü: emir başına kurulum', () => {
  it('KP-05: emir seçimi emir seçme ucuna gider ve yanıttan sonra çerçeve yeniden kurulur; kurulum tamam sürümle gider', async () => {
    vi.useFakeTimers();
    try {
      const istekler = sunucuKur();
      const yenile = vi.fn();
      const isle = kopruKur(false, undefined, yenile);
      await isle('emir-sec', { isEmriId: 7, beklenenSurum: 3 });
      expect(yenile).not.toHaveBeenCalled();
      await vi.runAllTimersAsync();
      expect(yenile).toHaveBeenCalledTimes(1);
      await isle('kurulum-tamam', { beklenenSurum: 5 });
      // 4957: ekranda görünen iş emri taşınır; sunucu kişinin seçimiyle karşılaştırır.
      await isle('kurulum-tamam', { beklenenSurum: 5, isEmriId: 7, emirSurum: 4 });
      expect(istekler).toEqual([
        { yol: '/cnc-kurulum/emir-sec', govde: { isEmriId: 7, beklenenSurum: 3 } },
        { yol: '/cnc-kurulum/kurulum-tamam', govde: { beklenenSurum: 5 } },
        { yol: '/cnc-kurulum/kurulum-tamam', govde: { beklenenSurum: 5, isEmriId: 7, emirSurum: 4 } },
      ]);
    } finally { vi.useRealTimers(); }
  });

  it('KP-06: onaylayıcı emir seçemez, kurulumu tamamlayamaz; geçersiz emir ve sürüm istek göndermez', async () => {
    const istekler = sunucuKur();
    const yakala = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof ApiHatasi ? e.durum : e instanceof Error ? e.message : e));
    const onaylayici = kopruKur(true);
    expect(await yakala(onaylayici('emir-sec', { isEmriId: 7, beklenenSurum: 3 }))).toBe(403);
    expect(await yakala(onaylayici('kurulum-tamam', { beklenenSurum: 3 }))).toBe(403);
    const yazar = kopruKur(false);
    expect(await yakala(yazar('emir-sec', { isEmriId: '7', beklenenSurum: 3 }))).toBe('Geçersiz iş emri.');
    expect(await yakala(yazar('kurulum-tamam', { beklenenSurum: null }))).toBe('Geçersiz sürüm.');
    expect(istekler).toEqual([]);
  });
});

describe('CNC köprüsü: takım değişimi (300 a)', () => {
  const asinma = (kayitlar: Record<string, unknown>, machine = 'm1', wearLog: unknown[] = []) => ({ machine, wear: { m1: kayitlar }, wearLog });
  const ILK = asinma({ 0: { id: 't-a', used: 4, parts: 8, since: null }, 2: { id: 't-b', used: 0, parts: 8, since: 5 } });
  const DEGISIM = asinma({ 0: { id: 't-a', used: 0, parts: 0, since: 9 }, 2: { id: 't-b', used: 0, parts: 8, since: 5 } });

  it('KP-07: başlangıcı yenilenip sıfırlanan cep değişim, kullanımı değişen cep fark olarak düzeltmedir; başka takım, başka tezgâh, örnek veri ve elle üretim olay değildir', () => {
    expect(takimOlaylariniBul(ILK, asinma({ 0: { id: 't-a', used: 0, parts: 0, since: 9 }, 2: { id: 't-b', used: 1.5, parts: 8, since: 5 } }), 'm1')).toEqual([
      { tur: 'degisim', cep: 0, takimKimligi: 't-a' },
      { tur: 'duzeltme', cep: 2, takimKimligi: 't-b', farkDk: 1.5, farkAdet: 0 },
    ]);
    expect(takimOlaylariniBul(ILK, asinma({ 0: { id: 't-c', used: 0, parts: 0, since: 9 } }), 'm1')).toEqual([]);
    expect(takimOlaylariniBul(ILK, asinma({ 0: { id: 't-a', used: 0, parts: 0, since: 9 } }, 'm2'), 'm1')).toEqual([]);
    expect(takimOlaylariniBul(ILK, ILK, 'm1')).toEqual([]);
    expect(takimOlaylariniBul(ILK, asinma({ 0: { id: 't-a', used: 30, parts: 40, since: null, demo: 1 } }), 'm1')).toEqual([]);
    // Elle üretim satırının değiştirdiği cep gitmez; aynı yazımdaki öteki cebin düzeltmesi gider.
    expect(takimOlaylariniBul(ILK, asinma({ 0: { id: 't-a', used: 6, parts: 10, since: null }, 2: { id: 't-b', used: 1, parts: 8, since: 5 } }, 'm1', [{ ts: 1, d: { 0: 2 } }]), 'm1'))
      .toEqual([{ tur: 'duzeltme', cep: 2, takimKimligi: 't-b', farkDk: 1, farkAdet: 0 }]);
  });

  it('KP-08: değişim durum yazıldıktan sonra takım ucuna bir kez gider; işlemi olmayanınki gitmez', async () => {
    const istekler = sunucuKur();
    const isle = kopruKur(false, JSON.stringify(ILK), undefined, true);
    await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DEGISIM, beklenenSurum: 3 });
    await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DEGISIM, beklenenSurum: 4 });
    expect(istekler.map((i) => i.yol)).toEqual(['/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/takimlar/olaylar', '/cnc-kurulum/kayitlar/yaz']);
    expect(istekler[1]?.govde).toEqual({ olaylar: [{ tur: 'degisim', cep: 0, takimKimligi: 't-a' }] });
    const onaylayici = sunucuKur();
    await kopruKur(true, JSON.stringify(ILK), undefined, true)('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DEGISIM, beklenenSurum: 3 });
    expect(onaylayici.map((i) => i.yol)).toEqual(['/cnc-kurulum/takimlar/olaylar']);
    const digerleri = sunucuKur();
    await kopruKur(false, JSON.stringify(ILK))('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DEGISIM, beklenenSurum: 3 });
    expect(digerleri.map((i) => i.yol)).toEqual(['/cnc-kurulum/kayitlar/yaz']);
  });

  it('KP-08b: reddedilen takım değişimi kişiye söylenir', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (adres.endsWith('/olaylar')
      ? new Response(JSON.stringify({ kod: 'GECERSIZ', mesaj: 'Takım kartı kapalı.' }), { status: 422 }) : new Response(JSON.stringify({ kayit: { surum: 4 } }), { status: 200 }))));
    const uyarilar: string[] = [];
    await kopruKur(false, JSON.stringify(ILK), undefined, true, false, (i) => { uyarilar.push(i); })('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DEGISIM, beklenenSurum: 3 });
    expect(uyarilar).toEqual(['Takım değişimi kaydedilmedi: Takım kartı kapalı.']);
  });

  it('KP-09: durum reddedilirse olay gitmez, sonraki yazımda gider; uç olayı reddederse olay bırakılır, ağ hatasında yeniden denenir', async () => {
    const istekler: string[] = [];
    let cevaplar: Record<string, number[]> = { '/cnc-kurulum/kayitlar/yaz': [409, 200, 200, 200], '/cnc-kurulum/takimlar/olaylar': [400] };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      istekler.push(yol);
      const durum = cevaplar[yol]?.shift() ?? 200;
      const govde = yol.endsWith('/olaylar') ? { yazilan: 1 } : { kayit: { surum: 4 } };
      return new Response(JSON.stringify(durum === 200 ? govde : { kod: 'HATA', mesaj: 'Hata.' }), { status: durum });
    }));
    const isle = kopruKur(false, JSON.stringify(ILK), undefined, true);
    const yaz = () => isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DEGISIM, beklenenSurum: 3 });
    await expect(yaz()).rejects.toBeInstanceOf(ApiHatasi);
    await yaz();
    await yaz();
    expect(istekler).toEqual(['/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/takimlar/olaylar', '/cnc-kurulum/kayitlar/yaz']);
    // Ağ hatasında durum yazımının cevabı yine döner (çerçeve sürümü kaybetmez); olay aynı kimlikle sonraki yazımda gider.
    istekler.length = 0;
    cevaplar = {};
    const kimlikler: (string | null)[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      istekler.push(adres.replace('/api', ''));
      if (adres.endsWith('/olaylar')) {
        kimlikler.push(new Headers(secenek?.headers).get('istek-kimligi'));
        if (kimlikler.length === 1) throw new TypeError('ağ');
      }
      return new Response(JSON.stringify(adres.endsWith('/olaylar') ? { yazilan: 1 } : { kayit: { surum: 4 } }), { status: 200 });
    }));
    const ikinci = kopruKur(false, JSON.stringify(ILK), undefined, true);
    const yaz2 = () => ikinci('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: DEGISIM, beklenenSurum: 3 });
    expect(await yaz2()).toEqual({ kayit: { surum: 4 }, yenidenDene: true });
    await yaz2();
    await yaz2();
    expect(istekler).toEqual(['/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/takimlar/olaylar', '/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/takimlar/olaylar', '/cnc-kurulum/kayitlar/yaz']);
    expect(kimlikler[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(kimlikler[1]).toBe(kimlikler[0]);
  });
});

describe('CNC köprüsü: kurulum kaydını yazamayan kişinin takım değişimi (5322)', () => {
  const ILK = { machine: 'm1', wear: { m1: { 0: { id: 't-a', used: 5, parts: 10, since: null }, 1: { id: 't-b', used: 2, parts: 3, since: null, ed: 1 } } } };
  const wear = (m1: object, m2?: object) => ({ machine: 'm1', wear: { m1: { ...ILK.wear.m1, ...m1 }, ...(m2 === undefined ? {} : { m2 }) } });
  const DEGISEN = { 0: { id: 't-a', used: 0, parts: 0, since: 9, elle: true } };
  function kur(cevap: () => Response = () => new Response(JSON.stringify({ yazilan: 1 }), { status: 200 })) {
    const istekler: { yol: string; govde: unknown; kimlik: string | null }[] = [], uyarilar: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      istekler.push({ yol: adres.replace('/api', ''), govde: JSON.parse(String(secenek?.body)) as unknown, kimlik: new Headers(secenek?.headers).get('istek-kimligi') });
      return cevap();
    }));
    const isle = kopruKur(false, JSON.stringify(ILK), undefined, true, false, (i) => { uyarilar.push(i); }, true);
    const yaz = (deger: unknown) => isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger, beklenenSurum: 3, isEmriId: 12 });
    return { istekler, uyarilar, isle, yaz };
  }

  it('değişim iş emriyle takım ucuna gider, kayıt ucuna istek gitmez; değişmeyen durum istek göndermez', async () => {
    const { istekler, uyarilar, yaz } = kur();
    const cevap = await yaz(wear(DEGISEN));
    expect(istekler.map((i) => [i.yol, i.govde])).toEqual([['/cnc-kurulum/takimlar/olaylar', { olaylar: [{ tur: 'degisim', cep: 0, takimKimligi: 't-a' }], isEmriId: 12 }]]);
    expect(cevap).toMatchObject({ kayit: { surum: 3 } });
    expect(cevap).not.toHaveProperty('gonderilmedi');
    expect(await yaz(wear(DEGISEN))).toMatchObject({ gonderilmedi: true });
    expect(istekler).toHaveLength(1);
    expect(uyarilar).toEqual([]);
  });

  it('başka tezgâha bakıp dönmek açılıştaki tezgâhın değişimini düşürmez', async () => {
    const { istekler, uyarilar, yaz } = kur();
    await yaz({ ...wear(DEGISEN), machine: 'm2' });
    expect(istekler).toHaveLength(1);
    expect(uyarilar).toEqual([]);
  });

  it('ağ hatasında yazma katmanına hata döner, yeniden denenince aynı kimlikle bir kez gider', async () => {
    let kez = 0;
    const { istekler, yaz } = kur(() => { if (kez++ === 0) throw new TypeError('ağ'); return new Response(JSON.stringify({ yazilan: 1 }), { status: 200 }); });
    await expect(yaz(wear(DEGISEN))).rejects.toThrow();
    expect(await yaz(wear(DEGISEN))).not.toHaveProperty('gonderilmedi');
    expect(istekler).toHaveLength(2);
    expect(istekler[1]).toEqual(istekler[0]);
  });

  it('açılıştaki tezgâhta yüklü olmayan ve başka tezgâhtaki değişim gitmez, söylenir; ekranın kendi açtığı kayıt değişim sayılmaz', async () => {
    const bakilan = { id: 't-c', used: 0, parts: 0, since: 7 };
    const sessiz = kur();
    expect(await sessiz.yaz(wear({ 4: bakilan }, { 0: bakilan }))).toMatchObject({ gonderilmedi: true });
    expect([sessiz.istekler, sessiz.uyarilar]).toEqual([[], []]);
    for (const deger of [wear({ 4: { ...bakilan, elle: true } }), wear({}, { 0: { ...bakilan, elle: true } }), wear({}, { 0: { ...bakilan, used: 3 } })]) {
      const k = kur();
      const cevap = await k.yaz(deger);
      expect(cevap).toMatchObject({ gonderilmedi: true });
      // Ekrandaki sıfırlama geri alınır, öteki cepler kalır.
      expect((cevap as { baskasi: { alan: string[]; deger: object }[] }).baskasi.map((b) => [b.alan.join('/'), Object.keys(b.deger)]))
        .toEqual([deger.wear.m2 === undefined ? ['wear/m1', ['0', '1']] : ['wear/m2', []]]);
      expect([k.istekler, k.uyarilar]).toEqual([[], [YUKLU_DEGIL_ILETISI]]);
    }
  });

  it('aynı cep numarası iki tezgâhta değişirse yalnız açılıştaki tezgâhınki kaydedilmiş sayılır', async () => {
    const k = kur();
    const cevap = await k.yaz(wear(DEGISEN, { 0: { id: 't-c', used: 0, parts: 0, since: 7, elle: true } }));
    expect(cevap).toMatchObject({ gonderilmedi: true, baskasi: [{ alan: ['wear', 'm2'], deger: {} }] });
    expect((cevap as { baskasi: unknown[] }).baskasi).toHaveLength(1);
    expect(k.istekler).toHaveLength(1);
    expect(k.uyarilar).toEqual([YUKLU_DEGIL_ILETISI]);
  });

  it('sunucunun deftere yazmadığı ya da reddettiği değişim kaydedilmiş sayılmaz', async () => {
    const geri = { gonderilmedi: true, baskasi: [{ alan: ['wear', 'm1'], deger: ILK.wear.m1 }] };
    const yazilmayan = kur(() => new Response(JSON.stringify({ yazilan: 0 }), { status: 200 }));
    expect(await yazilmayan.yaz(wear(DEGISEN))).toMatchObject(geri);
    expect(yazilmayan.uyarilar).toEqual([YUKLU_DEGIL_ILETISI]);
    const ret = kur(() => new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'Seçili iş emri değişti.' }), { status: 409 }));
    expect(await ret.yaz(wear(DEGISEN))).toMatchObject(geri);
    // Geri alınan değişim yeniden yapılınca yeni istek olarak gider.
    await ret.yaz(wear(DEGISEN));
    expect(ret.istekler).toHaveLength(2);
    expect(ret.istekler[1]?.kimlik).not.toBe(ret.istekler[0]?.kimlik);
    expect(ret.uyarilar).toEqual(Array(2).fill('Takım değişimi kaydedilmedi: Seçili iş emri değişti.'));
  });

  it('iki cepten biri yazılmazsa yalnız o geri alınır; ağ hatasından sonra da hangisinin yazıldığı bilinir', async () => {
    let kez = 0;
    const { istekler, uyarilar, yaz } = kur(() => {
      kez += 1;
      if (kez === 2) throw new TypeError('ağ');
      return new Response(JSON.stringify({ yazilan: kez === 1 ? 1 : 0 }), { status: 200 });
    });
    const ikisi = wear({ ...DEGISEN, 1: { ...ILK.wear.m1[1], used: 0, parts: 0, since: 9, elle: true } });
    await expect(yaz(ikisi)).rejects.toThrow();
    const cevap = await yaz(ikisi);
    expect(istekler.map((i) => (i.govde as { olaylar: { cep: number }[] }).olaylar.map((o) => o.cep))).toEqual([[0], [1], [1]]);
    expect(cevap).toMatchObject({ gonderilmedi: true, baskasi: [{ alan: ['wear', 'm1'], deger: { 0: DEGISEN[0], 1: ILK.wear.m1[1] } }] });
    expect(uyarilar).toEqual([YUKLU_DEGIL_ILETISI]);
  });

  it('ekranda düşen depo adedi geri gelir: bu kişinin değişimi stoktan düşmez', async () => {
    const inv = { 'f-1': { qty: 4 }, 'f-2': { qty: 2 } };
    const isle = kopruKur(false, JSON.stringify({ ...ILK, inv }), undefined, true, false, undefined, true);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ yazilan: 1 }), { status: 200 })));
    const cevap = await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: { ...wear(DEGISEN), inv: { ...inv, 'f-1': { qty: 3 } } }, beklenenSurum: 3 });
    expect((cevap as { baskasi: unknown }).baskasi).toEqual([{ alan: ['inv', 'f-1'], deger: { qty: 4 } }]);
    expect(cevap).not.toHaveProperty('gonderilmedi');
  });

  it('kenar çevirmede kullanım kaydedilir, kenar sayısının kaydedilmediği söylenir', async () => {
    const { istekler, uyarilar, yaz } = kur();
    const cevap = await yaz(wear({ 1: { id: 't-b', used: 0, parts: 0, since: 9, ed: 2, elle: true } }));
    expect(istekler[0]?.govde).toMatchObject({ olaylar: [{ tur: 'degisim', cep: 1, takimKimligi: 't-b' }] });
    expect(cevap).toMatchObject({ gonderilmedi: true, baskasi: [{ alan: ['wear', 'm1'], deger: { 1: { used: 0, since: 9, ed: 1 } } }] });
    expect(uyarilar).toEqual([KENAR_ILETISI]);
  });

  it('durum dışındaki kayıt yazılmaz', async () => {
    const { istekler, isle } = kur();
    await expect(isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.secim', bicim: 'json', deger: {}, beklenenSurum: null })).rejects.toBeInstanceOf(ApiHatasi);
    expect(istekler).toEqual([]);
  });
});

describe('CNC köprüsü: takım stoğu (164 b)', () => {
  const bag = { malzemeId: 4, kod: 'DB-1', ad: 'Freze' };
  const stok = (inv: Record<string, unknown>) => ({ machine: 'm1', inv });
  const ILK = stok({ 'f-10': { qty: 5, min: 1, loc: '', tmiStok: bag }, 'u-2': { qty: 9, min: 0, loc: '' } });
  const AZALAN = stok({ 'f-10': { qty: 3, min: 1, loc: '', tmiStok: bag }, 'u-2': { qty: 2, min: 0, loc: '' } });

  it('KP-10: yalnız stok kartına bağlı kalemin azalışı düşüştür; artış, bağsız kalem, kart değişimi ve yeni bağ düşüş değildir', () => {
    expect(stokDususleriniBul(ILK, AZALAN)).toEqual([{ kimlik: 'f-10', miktar: 2 }]);
    expect(stokDususleriniBul(ILK, stok({ 'f-10': { qty: 8, tmiStok: bag } }))).toEqual([]);
    expect(stokDususleriniBul(ILK, stok({ 'f-10': { qty: 1, tmiStok: { ...bag, malzemeId: 5 } } }))).toEqual([]);
    expect(stokDususleriniBul(stok({}), AZALAN)).toEqual([]);
    expect(stokDususleriniBul(ILK, stok({ 'f-10': { qty: null, tmiStok: bag } }))).toEqual([]);
    // Kesirli stok miktarında yuvarlanır; yarımdan az düşüş yoktur.
    expect(stokDususleriniBul(stok({ a: { qty: 2.5, tmiStok: bag } }), stok({ a: { qty: 1.5, tmiStok: bag } }))).toEqual([{ kimlik: 'a', miktar: 1 }]);
    expect(stokDususleriniBul(stok({ a: { qty: 2.5, tmiStok: bag } }), stok({ a: { qty: 2.2, tmiStok: bag } }))).toEqual([]);
  });

  it('KP-11: düşüş durum yazıldıktan sonra istek kimliğiyle stok ucuna bir kez gider; işlemi olmayanınki ve onaylayıcınınki gitmez', async () => {
    const kimlikler: (string | null)[] = [];
    const istekler: Istek[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      istekler.push({ yol: adres.replace('/api', ''), govde: secenek?.body ? JSON.parse(String(secenek.body)) as unknown : null });
      if (adres.endsWith('/stok-dus')) kimlikler.push(new Headers(secenek?.headers).get('istek-kimligi'));
      return new Response(JSON.stringify(adres.endsWith('/stok-dus') ? { hareketSayisi: 1 } : { kayit: { surum: 4 } }), { status: 200 });
    }));
    const isle = kopruKur(false, JSON.stringify(ILK), undefined, false, true);
    await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: AZALAN, beklenenSurum: 3 });
    await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: AZALAN, beklenenSurum: 4 });
    expect(istekler.map((i) => i.yol)).toEqual(['/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/takimlar/stok-dus', '/cnc-kurulum/kayitlar/yaz']);
    expect(istekler[1]?.govde).toEqual({ kimlik: 'f-10', miktar: 2 });
    expect(kimlikler[0]).toMatch(/^[0-9a-f-]{36}$/);
    const digerleri = sunucuKur();
    await kopruKur(false, JSON.stringify(ILK))('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: AZALAN, beklenenSurum: 3 });
    await kopruKur(true, JSON.stringify(ILK), undefined, false, true)('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: AZALAN, beklenenSurum: 3 });
    expect(digerleri.map((i) => i.yol)).toEqual(['/cnc-kurulum/kayitlar/yaz']);
  });

  it('KP-12: durum reddedilirse düşüş gitmez; uç reddederse (yetersiz stok) bırakılır, ağ hatasında aynı kimlikle yeniden denenir', async () => {
    const istekler: string[] = [];
    const kimlikler: (string | null)[] = [];
    const cevaplar: Record<string, (number | 'ag')[]> = { '/cnc-kurulum/kayitlar/yaz': [409], '/cnc-kurulum/takimlar/stok-dus': ['ag', 200, 422] };
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      istekler.push(yol);
      const durum = cevaplar[yol]?.shift() ?? 200;
      if (yol.endsWith('/stok-dus')) kimlikler.push(new Headers(secenek?.headers).get('istek-kimligi'));
      if (durum === 'ag') throw new TypeError('ağ');
      const govde = yol.endsWith('/stok-dus') ? { hareketSayisi: 1 } : { kayit: { surum: 4 } };
      return new Response(JSON.stringify(durum === 200 ? govde : { kod: 'GECERSIZ', mesaj: 'Stok yetmiyor.' }), { status: durum });
    }));
    const uyarilar: string[] = [];
    const isle = kopruKur(false, JSON.stringify(ILK), undefined, false, true, (i) => { uyarilar.push(i); });
    const yaz = (deger: unknown) => isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger, beklenenSurum: 3 });
    await expect(yaz(AZALAN)).rejects.toBeInstanceOf(ApiHatasi);
    expect(await yaz(AZALAN)).toEqual({ kayit: { surum: 4 } });
    await yaz(AZALAN);
    await yaz(stok({ 'f-10': { qty: 0, tmiStok: bag } }));
    await yaz(stok({ 'f-10': { qty: 0, tmiStok: bag } }));
    expect(istekler).toEqual([
      '/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/takimlar/stok-dus', '/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/takimlar/stok-dus',
      '/cnc-kurulum/kayitlar/yaz', '/cnc-kurulum/takimlar/stok-dus', '/cnc-kurulum/kayitlar/yaz',
    ]);
    expect(kimlikler[1]).toBe(kimlikler[0]);
    expect(kimlikler[2]).not.toBe(kimlikler[0]);
    // Reddedilen düşüm söylenir; ağ hatası sonraki yazımda yinelenir.
    expect(uyarilar).toEqual(['Depodan düşüm kaydedilmedi: Stok yetmiyor.']);
  });

  it('KP-13: kart arama sorguyla okur; bağlama ucuna gider ve çerçeve Kütüphane görünümünde yeniden kurulur; geçersiz kimlik ve kart istek göndermez', async () => {
    vi.useFakeTimers();
    try {
      const istekler: Istek[] = [];
      vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
        istekler.push({ yol: adres.replace('/api', ''), govde: secenek?.body ? JSON.parse(String(secenek.body)) as unknown : null });
        return new Response(JSON.stringify(adres.includes('/stok-kartlari') ? { kartlar: [], toplam: 0 } : { kart: null }), { status: 200 });
      }));
      const yenile = vi.fn();
      const isle = kopruKur(false, undefined, yenile);
      await isle('stok-kartlari', { metin: ' freze ', sayfa: 2 });
      await isle('stok-kartlari', {});
      await isle('stok-karti-bagla', { kimlik: 'f-10', malzemeId: 4 });
      await isle('stok-karti-bagla', { kimlik: 'f-10', malzemeId: null });
      await vi.runAllTimersAsync();
      expect(yenile.mock.calls).toEqual([['lib'], ['lib']]);
      const hatalar = await Promise.all([
        isle('stok-karti-bagla', { kimlik: 'a b', malzemeId: 4 }), isle('stok-karti-bagla', { kimlik: 'f-10', malzemeId: 1.5 }),
        isle('stok-karti-bagla', { kimlik: 'f-10' }),
      ].map((p) => p.then(() => null, (e: unknown) => (e instanceof Error ? e.message : e))));
      expect(hatalar).toEqual(['Geçersiz kütüphane kimliği.', 'Geçersiz stok kartı.', 'Geçersiz stok kartı.']);
      expect(istekler).toEqual([
        { yol: '/cnc-kurulum/takimlar/stok-kartlari?sayfa=2&metin=freze', govde: null },
        { yol: '/cnc-kurulum/takimlar/stok-kartlari?sayfa=1', govde: null },
        { yol: '/cnc-kurulum/takimlar/stok-karti', govde: { kimlik: 'f-10', malzemeId: 4 } },
        { yol: '/cnc-kurulum/takimlar/stok-karti', govde: { kimlik: 'f-10', malzemeId: null } },
      ]);
    } finally { vi.useRealTimers(); }
  });
});

describe('CNC köprüsü: tezgâh ayarı (1091 a)', () => {
  it('KP-14: tezgâh listesi okunur; ayar makinenin ucuna kimliksiz gövdeyle gider; geçersiz makine istek göndermez', async () => {
    const istekler = sunucuKur();
    const isle = kopruKur();
    await isle('tezgahlar', {});
    await isle('tezgah-ayar', { makineId: 5, tur: 'mill', cepSayisi: 30, beklenenSurum: 0 });
    const hatalar = await Promise.all([isle('tezgah-ayar', { makineId: '5' }), isle('tezgah-ayar', { makineId: 1.5 }), isle('tezgah-ayar', {})]
      .map((p) => p.then(() => null, (e: unknown) => (e instanceof Error ? e.message : e))));
    expect(hatalar).toEqual(['Geçersiz makine.', 'Geçersiz makine.', 'Geçersiz makine.']);
    expect(istekler).toEqual([
      { yol: '/cnc-kurulum/tezgahlar', govde: null },
      { yol: '/cnc-kurulum/tezgahlar/5/ayar', govde: { tur: 'mill', cepSayisi: 30, beklenenSurum: 0 } },
    ]);
  });
});

describe('CNC köprüsü: ham malzeme analizden (1705 a)', () => {
  it('KP-15: analiz okuması gövdesiz GET olarak kendi ucuna gider', async () => {
    const istekler = sunucuKur();
    const isle = kopruKur();
    await isle('ham-analizi', { yoksay: true });
    expect(istekler).toEqual([{ yol: '/cnc-kurulum/ham-analizi', govde: null }]);
  });
});

describe('CNC köprüsü: takım değişiminde depodan 1 adet (5316)', () => {
  const bagli = (qty: number) => ({ qty, min: 0, loc: '', tmiStok: { malzemeId: 4, kod: 'ORN-1' } });
  type Kayitlar = Record<string, Record<string, object>>;
  const durum = (wear: Kayitlar, inv: object) => ({ machine: 'm1', wear, inv });
  const cep = (id: string, ek: object = {}) => ({ id, used: 5, parts: 9, since: 1, ...ek });
  const yeni = (id: string, ek: object = { dusen: [{ an: 9 }] }) => ({ id, used: 0, parts: 0, since: 9, elle: true, ...ek });
  const ILK = durum({ m1: { 0: cep('t-a'), 1: cep('t-b'), 2: cep('lv_t-a') }, m2: { 0: cep('t-a') } }, { 't-a': bagli(5), 't-b': bagli(3) });
  const degisik = (m1: object, inv: object = {}, m2: object = {}) => durum({ m1: { ...ILK.wear['m1'], ...m1 }, m2: { ...ILK.wear['m2'], ...m2 } }, { ...ILK.inv, ...inv });
  const sonuc = (cepNo: number, takimKimligi: string, kod: string, mevcut: string | null, neden: string | null = null) => ({ cep: cepNo, takimKimligi, kod, neden, mevcut });
  type Yanit = { durum?: number; govde: unknown } | 'ag';
  type Cevap = { baskasi?: { alan: string[]; deger: { qty?: number } }[]; yenidenDene?: true };
  function kur(olaylar: Yanit[], secenek: { yonetici?: boolean; yalnizTakim?: boolean; ilk?: object } = {}) {
    const istekler: { yol: string; govde: Record<string, unknown>; kimlik: string | null }[] = [], uyarilar: string[] = [];
    let surum = 3;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
      const yol = adres.replace('/api/cnc-kurulum', '');
      istekler.push({ yol, govde: JSON.parse(String(s?.body)) as Record<string, unknown>, kimlik: new Headers(s?.headers).get('istek-kimligi') });
      if (yol === '/takimlar/olaylar') {
        const y = olaylar.shift() ?? { govde: { yazilan: 1 } };
        if (y === 'ag') throw new TypeError('ağ');
        return new Response(JSON.stringify(y.govde), { status: y.durum ?? 200 });
      }
      return new Response(JSON.stringify(yol === '/takimlar/stok-dus' ? { hareketSayisi: 1 } : { kayit: { surum: ++surum } }), { status: 200 });
    }));
    const isle = kopruKur(false, JSON.stringify(secenek.ilk ?? ILK), undefined, true, secenek.yonetici === true, (i) => { uyarilar.push(i); }, secenek.yalnizTakim === true);
    const yaz = async (deger: unknown) => await isle('kayit-yaz', { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger, beklenenSurum: surum, isEmriId: 12 }) as Cevap;
    const adetler = (c: Cevap) => (c.baskasi ?? []).filter((b) => b.alan[0] === 'inv').map((b) => [b.alan[1], b.deger.qty]);
    return { istekler, uyarilar, yaz, adetler, yollar: () => istekler.map((i) => i.yol) };
  }

  it('işaret yalnız değişim onayından gelir: uç çevirme ve yeni takım aynı olayı işaretsiz üretir', () => {
    const olay = (y: object) => takimOlaylariniBul(ILK, degisik({ 0: y }), 'm1');
    expect(olay(yeni('t-a'))).toEqual([{ tur: 'degisim', cep: 0, takimKimligi: 't-a', depodanDus: true }]);
    expect(olay(yeni('t-a', {}))).toEqual([{ tur: 'degisim', cep: 0, takimKimligi: 't-a' }]);
    // Gönderilmiş istek kayıtta dursa da sonraki yenileme onu yeniden istemez.
    const gonderilmis = degisik({ 0: yeni('t-a') });
    expect(takimOlaylariniBul(gonderilmis, degisik({ 0: { ...yeni('t-a'), ed: 2, since: 12 } }), 'm1')).toEqual([{ tur: 'degisim', cep: 0, takimKimligi: 't-a' }]);
  });

  it('düşen adet ekrandakiyle aynıysa ekrana dokunmaz; düşmediyse adet sunucunun söylediğine döner ve nedeni yazar', async () => {
    const DUSEN = degisik({ 0: yeni('t-a') }, { 't-a': bagli(4) });
    const oldu = kur([{ govde: { yazilan: 1, stok: [sonuc(0, 't-a', 'dustu', '4')] } }]);
    expect(await oldu.yaz(DUSEN)).not.toHaveProperty('baskasi');
    expect([oldu.yollar(), oldu.uyarilar]).toEqual([['/kayitlar/yaz', '/takimlar/olaylar'], []]);

    const olmadi = kur([{ govde: { yazilan: 1, stok: [sonuc(0, 't-a', 'dusmedi', '5', 'Stok başka işe ayrılmış.')] } }]);
    expect(olmadi.adetler(await olmadi.yaz(DUSEN))).toEqual([['t-a', 5]]);
    expect(olmadi.uyarilar).toEqual([`${STOK_BASI} T01: Stok başka işe ayrılmış.`]);
    // Reddedilen istekte miktar bilinmez: ekranın azalttığı 1 geri gelir.
    const ret = kur([{ durum: 409, govde: { kod: 'CAKISMA', mesaj: 'Seçim değişti.' } }]);
    expect(ret.adetler(await ret.yaz(DUSEN))).toEqual([['t-a', 5]]);
    expect(ret.uyarilar).toEqual(['Takım değişimi kaydedilmedi: Seçim değişti.']);
  });

  it('yöneticide değişimin 1 adedi stok ucuna ayrıca gitmez; aynı kayıttaki elle azaltma gider', async () => {
    const yalniz = kur([{ govde: { yazilan: 1, stok: [sonuc(0, 't-a', 'dustu', '4')] } }], { yonetici: true });
    await yalniz.yaz(degisik({ 0: yeni('t-a') }, { 't-a': bagli(4) }));
    expect(yalniz.yollar()).toEqual(['/kayitlar/yaz', '/takimlar/olaylar']);

    const ikisi = kur([{ govde: { yazilan: 1, stok: [sonuc(0, 't-a', 'dustu', '4')] } }], { yonetici: true });
    const c = await ikisi.yaz(degisik({ 0: yeni('t-a') }, { 't-a': bagli(3) }));
    expect(ikisi.istekler.slice(1).map((i) => i.govde)).toEqual([
      { olaylar: [{ tur: 'degisim', cep: 0, takimKimligi: 't-a', depodanDus: true }], isEmriId: 12 }, { kimlik: 't-a', miktar: 1, isEmriId: 12 }]);
    expect(ikisi.adetler(c)).toEqual([]);

    // Değişim yazıldı, düşüş yetmedi: aynı adet stok ucuyla yeniden denenmez, tek uyarı çıkar.
    const yetmez = kur([{ govde: { yazilan: 1, stok: [sonuc(0, 't-a', 'dusmedi', '0', 'Stokta yok.')] } }], { yonetici: true });
    const DUSEN = degisik({ 0: yeni('t-a') }, { 't-a': bagli(4) });
    expect(yetmez.adetler(await yetmez.yaz(DUSEN))).toEqual([['t-a', 0]]);
    await yetmez.yaz({ ...DUSEN, inv: { ...DUSEN.inv, 't-a': bagli(0) } });
    expect([yetmez.yollar().filter((y) => y === '/takimlar/stok-dus'), yetmez.uyarilar.length]).toEqual([[], 1]);
  });

  it('açılıştaki tezgâhın dışındaki değişim gitmez; stok düşmez (yöneticide de), söylenir ve adet geri gelir', async () => {
    for (const yonetici of [false, true]) {
      const k = kur([], { yonetici });
      expect(k.adetler(await k.yaz(degisik({}, { 't-a': bagli(4) }, { 0: yeni('t-a') })))).toEqual([['t-a', 5]]);
      expect([k.yollar(), k.uyarilar]).toEqual([['/kayitlar/yaz'], [`${STOK_BASI} T01: Yalnız sayfa açılırken seçili olan tezgâhta düşer.`]]);
    }
  });

  it('canlı takımın adedi kütüphane kaleminden sayılır; bağsız kalem bir kez söylenir', async () => {
    const k = kur([{ govde: { yazilan: 1, stok: [sonuc(2, 'lv_t-a', 'dusmedi', '5', 'Yok.')] } }], { yonetici: true });
    expect(k.adetler(await k.yaz(degisik({ 2: yeni('lv_t-a') }, { 't-a': bagli(4) })))).toEqual([['t-a', 5]]);
    const bagsiz = (since: number) => ({ govde: { yazilan: 1, stok: [sonuc(0, 't-x', 'bagsiz', null, `Bağlı değil ${String(since)}.`)] } });
    const b = kur([bagsiz(1), bagsiz(2)]);
    await b.yaz(degisik({ 0: yeni('t-a') }));
    await b.yaz(degisik({ 0: { ...yeni('t-a'), since: 10, dusen: [{ an: 9 }, { an: 10 }] } }));
    expect([b.yollar().filter((y) => y === '/takimlar/olaylar').length, b.uyarilar]).toEqual([2, [`${STOK_BASI} T01: Bağlı değil 1.`]]);
  });

  it('ağ kesilirse aynı kimlikle yeniden denenir, kayıt ikinci kez yazılmaz, adet kesin cevaba kadar durur', async () => {
    const k = kur(['ag', 'ag', { govde: { yazilan: 1, stok: [sonuc(0, 't-a', 'dusmedi', '5', 'Yok.')] } }]);
    const DUSEN = degisik({ 0: yeni('t-a') }, { 't-a': bagli(4) });
    for (let i = 0; i < 2; i++) {
      const c = await k.yaz(DUSEN);
      expect([c.yenidenDene, k.adetler(c), k.uyarilar]).toEqual([true, [], []]);
    }
    const son = await k.yaz(DUSEN);
    expect([son.yenidenDene, k.adetler(son)]).toEqual([undefined, [['t-a', 5]]]);
    expect(k.yollar()).toEqual(['/kayitlar/yaz', '/takimlar/olaylar', '/takimlar/olaylar', '/takimlar/olaylar']);
    expect(new Set(k.istekler.slice(1).map((i) => i.kimlik)).size).toBe(1);
  });

  it('reddedilen değişimin adedi bir kez geri gelir; ekranın azaltmadığı adet (depo 0) geri gelmez', async () => {
    const ret = { durum: 409, govde: { kod: 'CAKISMA', mesaj: 'Seçim değişti.' } };
    const k = kur([ret, ret]);
    expect(k.adetler(await k.yaz(degisik({ 0: yeni('t-a') }, { 't-a': bagli(4) })))).toEqual([['t-a', 5]]);
    // Sonraki kayıtta başka kalem reddedilir: ilk kalemin adedi yeniden artmaz.
    expect(k.adetler(await k.yaz(degisik({ 0: yeni('t-a'), 1: yeni('t-b') }, { 't-b': bagli(2) })))).toEqual([['t-b', 3]]);

    const bos = kur([{ govde: { yazilan: 1, stok: [sonuc(1, 't-b', 'dustu', '0')] } }, ret]);
    const SIFIR = degisik({ 1: yeni('t-b') }, { 't-b': bagli(0) });
    await bos.yaz(SIFIR);
    expect(bos.adetler(await bos.yaz(degisik({ 1: { ...yeni('t-b'), since: 10, dusen: [{ an: 9 }, { an: 10 }] } }, { 't-b': bagli(0) })))).toEqual([]);
  });

  it('kurulum kaydını yazamayan kişide düşen adet kalır, düşmeyen geri gelir', async () => {
    const DUSEN = degisik({ 0: yeni('t-a'), 1: yeni('t-b') }, { 't-a': bagli(4), 't-b': bagli(2) });
    const k = kur([{ govde: { yazilan: 1, stok: [sonuc(0, 't-a', 'dustu', '4')] } }, { govde: { yazilan: 0, stok: [sonuc(1, 't-b', 'yazilmadi', '3', 'Görünmüyor.')] } }], { yalnizTakim: true });
    const c = await k.yaz(DUSEN);
    expect(k.adetler(c)).toEqual([['t-b', 3]]);
    // Değişimin kendisi kaydedilmedi: stok ayrıca söylenmez.
    expect([k.yollar(), k.uyarilar]).toEqual([['/takimlar/olaylar', '/takimlar/olaylar'], [YUKLU_DEGIL_ILETISI]]);
  });

  // 5333: yeni uç setinde uçlar. fm40 gövdesinin ucu i_apkt, seti 3 adettir; gövdenin de stok kartı vardır.
  describe('yeni uç setinde uçlar (5333)', () => {
    const UCLU = durum({ m1: { 0: cep('fm40'), 1: cep('fa63') }, m2: {} }, { fm40: bagli(5), i_apkt: bagli(12), i_sekt: bagli(9) });
    const uclu = (m1: object, inv: object = {}) => durum({ m1: { ...UCLU.wear['m1'], ...m1 }, m2: {} }, { ...UCLU.inv, ...inv });
    const set = (an: number, ek: object = {}) => ({ id: 'fm40', used: 0, parts: 0, since: an, elle: true, ed: 1, dusen: [{ an, uc: true }], ...ek });
    const ucSonucu = (mevcut: string | null, kod = 'dustu', neden: string | null = null, kimlik: string | null = 'i_apkt') => ({ ...sonuc(0, 'fm40', kod, mevcut, neden), uc: { kimlik, adet: 3 } });
    const yanit = (...stok: object[]): Yanit => ({ govde: { yazilan: stok.length || 1, ...(stok.length === 0 ? {} : { stok }) } });
    const UC_OLAYI = { tur: 'degisim', cep: 0, takimKimligi: 'fm40', ucDepodanDus: true }, TAKIM_OLAYI = { tur: 'degisim', cep: 0, takimKimligi: 'fm40', depodanDus: true };
    const giden = (k: ReturnType<typeof kur>) => k.istekler.filter((i) => i.yol === '/takimlar/olaylar').map((i) => i.govde['olaylar']);
    const ilkUclu = (secenek: Parameters<typeof kur>[1] = {}) => (y: Yanit[]) => kur(y, { ...secenek, ilk: UCLU });

    it('sonuç ucun adedine yazılır; gövdenin yedek adedi değişmez, yöneticide stok ucuna istek gitmez', async () => {
      for (const yonetici of [false, true]) {
        const k = ilkUclu({ yonetici })([yanit(ucSonucu('9'))]);
        const c = await k.yaz(uclu({ 0: set(9) }));
        expect([giden(k), k.adetler(c), k.uyarilar]).toEqual([[[UC_OLAYI]], [['i_apkt', 9]], []]);
        await k.yaz(uclu({ 0: { ...set(9), used: 4, parts: 1 } }, { i_apkt: bagli(9) }));
        expect(k.yollar()).not.toContain('/takimlar/stok-dus');
      }
    });

    it('yöneticide aynı ucun elle azaltması ayrıca gider; set yetmese de elle azaltma doğru kalır', async () => {
      const ikisi = ilkUclu({ yonetici: true })([yanit(ucSonucu('9'))]);
      expect(ikisi.adetler(await ikisi.yaz(uclu({ 0: set(9) }, { i_apkt: bagli(10) })))).toEqual([['i_apkt', 7]]);
      expect(ikisi.istekler.at(-1)?.govde).toEqual({ kimlik: 'i_apkt', miktar: 2, isEmriId: 12 });
      const yetmez = ilkUclu({ yonetici: true })([yanit(ucSonucu('12', 'dusmedi', 'Yetmez.'))]);
      expect(yetmez.adetler(await yetmez.yaz(uclu({ 0: set(9) }, { i_apkt: bagli(10) })))).toEqual([]);
      expect([yetmez.istekler.at(-1)?.govde, yetmez.uyarilar]).toEqual([{ kimlik: 'i_apkt', miktar: 2, isEmriId: 12 }, [`${UC_BASI} T01: Yetmez.`]]);
    });

    it('takım ve uç aynı kayıtta düşmezse iki ayrı başlıkla yazılır; bağsız uç bir kez söylenir', async () => {
      const k = ilkUclu()([yanit(ucSonucu(null, 'bagsiz', 'Bağsız.'), sonuc(1, 'fa63', 'dusmedi', '0', 'Yok.')), yanit(ucSonucu(null, 'bagsiz', 'Bağsız.'))]);
      const IKISI = { 0: set(9), 1: { ...set(9), id: 'fa63', dusen: [{ an: 9 }] } };
      await k.yaz(uclu(IKISI));
      expect(k.uyarilar).toEqual([`${STOK_BASI} T02: Yok. ${UC_BASI} T01: Bağsız.`]);
      await k.yaz(uclu({ ...IKISI, 0: set(20, { dusen: [{ an: 9, uc: true }, { an: 20, uc: true }] }) }));
      expect([giden(k).length, k.uyarilar.length]).toEqual([2, 1]);
    });

    it('kayıt gitmeden uç çevrilirse istek kaybolmaz: önce düşen değişim, sonra düz değişim', async () => {
      const k = ilkUclu()([yanit(ucSonucu('9'))]);
      await k.yaz(uclu({ 0: set(9, { ed: 2, since: 15 }) }));
      expect(giden(k)).toEqual([[UC_OLAYI], [{ tur: 'degisim', cep: 0, takimKimligi: 'fm40' }]]);
      // Yenilemeden sonra elle girilen kullanım sıfırdan sayılır.
      const elle = ilkUclu()([yanit(ucSonucu('9'))]);
      await elle.yaz(uclu({ 0: set(9, { used: 2, parts: 1 }) }));
      expect(giden(elle)).toEqual([[UC_OLAYI], [{ tur: 'duzeltme', cep: 0, takimKimligi: 'fm40', farkDk: 2, farkAdet: 1 }]]);
    });

    it('aynı cepte takım değişimi ve hemen ardından yeni uç seti: ikisi ayrı istekte gider, ikisi de düşer; öteki cep ilk istektedir', async () => {
      const k = ilkUclu({ yonetici: true })([yanit(sonuc(0, 'fm40', 'dustu', '4'), sonuc(1, 'fa63', 'dustu', '2')), yanit(ucSonucu('9'))]);
      const c = await k.yaz(uclu({ 0: set(15, { dusen: [{ an: 9 }, { an: 15, uc: true }] }), 1: { ...set(9), id: 'fa63' } }, { fm40: bagli(4) }));
      expect(giden(k)).toEqual([[TAKIM_OLAYI, { ...UC_OLAYI, cep: 1, takimKimligi: 'fa63' }], [UC_OLAYI]]);
      expect(new Set(k.istekler.map((i) => i.kimlik).filter((x) => x !== null)).size).toBe(2);
      expect([k.adetler(c).find(([ad]) => ad === 'i_apkt'), k.yollar().includes('/takimlar/stok-dus')]).toEqual([['i_apkt', 9], false]);
    });

    it('bağlantı kesikken yapılan ikinci set ve geri alma: her istek bir kez gider, sonda ekran sunucunun adedidir', async () => {
      const k = ilkUclu()(['ag', 'ag', yanit(ucSonucu('9')), yanit(ucSonucu('6'))]);
      expect(await k.yaz(uclu({ 0: set(9) }))).toMatchObject({ yenidenDene: true });
      const IKI = uclu({ 0: set(20, { dusen: [{ an: 9, uc: true }, { an: 20, uc: true }] }) });
      expect(await k.yaz(IKI)).toMatchObject({ yenidenDene: true });
      expect(k.adetler(await k.yaz(IKI))).toEqual([['i_apkt', 6]]);
      const kimlikler = k.istekler.filter((i) => i.yol === '/takimlar/olaylar').map((i) => i.kimlik);
      expect([kimlikler.length, new Set(kimlikler).size]).toEqual([4, 2]);
      // Düştükten sonra geri alma: ikinci düşüş ve uyarı yok, kullanım geri yazılır.
      await k.yaz(uclu({ 0: set(20, { used: 5, parts: 9, dusen: [{ an: 9, uc: true }] }) }, { i_apkt: bagli(6) }));
      expect([giden(k).at(-1), k.uyarilar]).toEqual([[{ tur: 'duzeltme', cep: 0, takimKimligi: 'fm40', farkDk: 5, farkAdet: 9 }], []]);
      // Kayıttan önce geri alınan istek hiç gitmez.
      const once = ilkUclu()([]);
      await once.yaz(uclu({ 0: { ...cep('fm40'), since: 9, dusen: [] } }));
      expect(giden(once)).toEqual([]);
    });

    it('başka tezgâhtaki set gitmez, söylenir; adet değişmez', async () => {
      const k = ilkUclu({ yonetici: true })([]);
      const c = await k.yaz({ ...UCLU, wear: { ...UCLU.wear, m2: { 0: set(9) } } });
      expect([k.yollar(), k.adetler(c), k.uyarilar]).toEqual([['/kayitlar/yaz'], [], [`${UC_BASI} T01: Yalnız sayfa açılırken seçili olan tezgâhta düşer.`]]);
    });

    it('kurulum kaydını yazamayan kişide aynı cebin iki isteği de gider, uç adedi sunucununkidir', async () => {
      const k = ilkUclu({ yalnizTakim: true })([yanit(sonuc(0, 'fm40', 'dustu', '4')), yanit(ucSonucu('9'))]);
      const c = await k.yaz(uclu({ 0: set(15, { dusen: [{ an: 9 }, { an: 15, uc: true }] }) }, { fm40: bagli(4) }));
      expect([giden(k), k.adetler(c), k.uyarilar]).toEqual([[[TAKIM_OLAYI], [UC_OLAYI]], [['i_apkt', 9]], []]);
    });
  });
});
