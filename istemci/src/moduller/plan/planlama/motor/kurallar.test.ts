import { describe, expect, it } from 'vitest';
import { planGuncel } from '../durum.ts';
import { bitenler, derle, nabizOlc, zamanTanisiYazisi, girdiKur, olayAdi, planOku, plandanBitenler, saatYaz, simdiSaati, sorunlar, veriDenetimi, yerlesmeyenSiparisler } from './kurallar.ts';
import { ornekCalisma } from './ornek.ts';
import { ACIK_TEZGAH_YOK, beklemeler, cevap, gostergeler, ozetVerisi, yorumlar, type Metin } from './ozet/veri.ts';
import { nabizDurumu } from './ust/nabiz.ts';

import { saatiSabitle } from '../test-saati.ts';

saatiSabitle(() => ornekCalisma());

// Beklenen değerler eski sayfanın (cerceve/planlama) aynı örnek kayıtla ekrana yazdığı değerlerdir; kalın yazı <b> ile.
const html = (m: Metin) => m.map((x) => (typeof x === 'string' ? x : `<b>${x.b}</b>`)).join('');
function kur() {
  const c = ornekCalisma(); const p = planOku(c);
  if (!p) throw new Error('plan yok');
  const cx = derle(girdiKur(c, plandanBitenler(c, p)));
  const tg = (m: string) => c.D.tezgahlar.find((t) => t.id === m)?.grup ?? 'diger';
  return { c, p, cx, tg, v: ozetVerisi(c, p, cx, 'hafta', 0) };
}

describe('planlama motoru hesapları', () => {
  it('4971: emirde fasona alınan adım o siparişte fason sayılır, tezgâhı değişen adım yeni tezgâhındadır; ürünün öteki siparişi reçetedeki yerindedir', () => {
    const c = ornekCalisma(), D = c.D, u = D.urunler.find((x) => x.rota?.some((o) => !o.fason && (o.tezgahlar?.length ?? 0) > 0) && D.siparisler.some((s) => s.urun === x.id && !s.dugum))!;
    const o = u.rota!.find((x) => !x.fason && (x.tezgahlar?.length ?? 0) > 0)!, s = D.siparisler.find((x) => x.urun === u.id && !x.dugum)!;
    const f = D.fasoncular![0]!.id, m = D.tezgahlar.find((t) => !o.tezgahlar!.some((x) => x.id === t.id))!.id;
    const kur = (adimYeri: NonNullable<typeof s.adimYeri>[string] | null) => {
      const oteki = { ...s, id: 'ORN-DIGER' };
      const cx = derle(girdiKur({ ...c, D: { ...D, siparisler: [{ ...s, ...(adimYeri === null ? {} : { adimYeri: { [o.k]: adimYeri } }) }, oteki] } }));
      return [s.id, 'ORN-DIGER'].map((id) => cx.byId[`${id}.${o.k}`]!.c);
    };
    const [recete, diger] = kur(null);
    expect(recete).toEqual(diger);
    expect(kur({ tezgahlar: [], fason: f, fasonGun: 4 })).toEqual([[`@${f}`], diger]);
    expect(kur({ tezgahlar: [{ id: m, ayar: 0, cevrim: 1 }] })).toEqual([[m], diger]);
  });

  it('plan okunurken biten iş işaretlenir (bitmiş ve başlamış ya da bitti kayıtlı); süren ve başlamamış iş işaretlenmez', () => {
    const c = ornekCalisma();
    const ops = c.plan!.ops as Record<string, Record<string, unknown>>;
    const [a, b, d, e] = Object.keys(ops) as [string, string, string, string];
    const c2 = { ...c, plan: { ...c.plan!, ops: { ...ops, [a]: { ...ops[a], done: 1, act: 1 }, [b]: { ...ops[b], done: 1, act: 0, bitti: 1 }, [d]: { ...ops[d], done: 0, act: 1 }, [e]: { ...ops[e], done: 1, act: 0 } } } } as typeof c;
    const p = planOku(c2)!;
    expect([p.ops[a]?.bitti, p.ops[b]?.bitti, p.ops[d]?.bitti, p.ops[e]?.bitti]).toEqual([true, true, undefined, undefined]);
  });
  it('3457: plan kaydındaki zaman alt nedeni okunur; bilinmeyen alt neden ve zaman dışı kodda tanı atılır', () => {
    const c = ornekCalisma();
    const tani = { alt: 'sure', m: '100', ad: 'ORN-Torna 1', gerek: 1170, mevcut: 640, ufukGun: 120 };
    const c2 = { ...c, plan: { ...c.plan!, failNeden: { a: { kod: 'zaman', tani }, b: { kod: 'zaman', tani: { ...tani, alt: 'uydurma' } }, d: { kod: 'aday', tani } } } } as typeof c;
    const n = planOku(c2)!.failNeden!;
    expect(n['a']).toEqual({ kod: 'zaman', tani });
    expect(n['b']).toEqual({ kod: 'zaman' });
    expect(n['d']).toEqual({ kod: 'aday' });
  });
  it('4301: ayarcısız tezgâh nedeni (kod ayarci) tanısıyla okunur; yazı "ayarcı yok" der', () => {
    const c = ornekCalisma();
    const tani = { alt: 'ayarci', m: '100', ad: 'ORN-Taslama 1', gerek: null, mevcut: 0, ufukGun: 240 };
    const c2 = { ...c, plan: { ...c.plan!, failNeden: { a: { kod: 'ayarci', m: '100', tani }, d: { kod: 'ayarci' } } } } as typeof c;
    const n = planOku(c2)!.failNeden!;
    expect(n['a']).toEqual({ kod: 'ayarci', tani });
    expect(n['d']).toEqual({ kod: 'ayarci' });
    expect(zamanTanisiYazisi(n['a']!.tani!)).toBe('ORN-Taslama 1 tezgâhının vardiyalarında ayarcı yok. Vardiyaya ayarcı atayın.');
  });
  it('Yapılacaklar ve veri denetimi eski sayfanınkiyle aynı', () => {
    const { c, p, cx } = kur();
    expect(sorunlar(c, p, cx, planGuncel(c)).map((s) => [s.ton, s.baslik, s.eylem.tur])).toEqual([
      ['uyari', 'Plan eski veriyle hesaplı', 'ekip'], ['hata', '2 72,9 sa gecikiyor', 'one-al'], ['uyari', '10 veri bulgusu', 'git'],
    ]);
    expect(veriDenetimi(c, cx)).toHaveLength(10);
  });

  it('kapasitesi girilmemiş fasoncu veri bulgusudur: motor sınırsız sayar (B-2483-16)', () => {
    const { c, cx } = kur();
    expect(veriDenetimi(c, cx).some((b) => b.t.includes('kapasite girilmemiş'))).toBe(false);
    for (const k of [undefined, null, 'iki']) {
      const c2 = structuredClone(c); const f = c2.D.fasoncular?.[0];
      if (f) (f as Record<string, unknown>)['kapasite'] = k;
      const cx2 = derle(girdiKur(c2, plandanBitenler(c2, planOku(c2))));
      expect(veriDenetimi(c2, cx2)).toContainEqual({ k: 'fason', t: '5: kapasite girilmemiş; motor sınırsız sayıyor.' });
    }
  });

  it('741 a: başlangıç gününden önceki gecenin vardiyası gece yarısından sonra da çalışma saatidir', () => {
    const { c, p } = kur();
    const gunler = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
    c.D.vardiyalar = [{ id: 'G', bas: '22:00', bit: '06:00' }];
    c.D.calismaGunleri = Object.fromEntries(gunler.map((g) => [g, ['G']]));
    c.D.tezgahlar = c.D.tezgahlar.map((m) => ({ ...m, vardiyalar: [] }));
    const sw = Object.values(derle(girdiKur(c, plandanBitenler(c, p))).M)[0]!.sw;
    expect(sw.slice(0, 2)).toEqual([[0, 6], [22, 30]]);
  });

  it('3920: "Tezgâhın kendi vardiyası" kısıtı kapalıyken kişinin el tezgâhı kendi vardiyasını korur, makine tezgâhınınki kalkar', () => {
    const { c } = kur();
    const t0 = c.D.tezgahlar[0]!;
    c.D.tezgahlar = [{ ...t0, vardiyalar: ['V-YOK'] }, { ...t0, id: 'kisi-7', ad: 'ORN-Operatör 1', vardiyalar: ['V-KISI'] }];
    c.kapali = [...c.kapali.filter((k) => k !== 'tvardiya'), 'tvardiya'];
    const D = girdiKur(c).D;
    expect(D.tezgahlar.find((t) => t.id === 'kisi-7')?.vardiyalar).toEqual(['V-KISI']);
    expect(D.tezgahlar.find((t) => t.id === t0.id)?.vardiyalar).toBeUndefined();
  });

  it('nabız bu haftayı ölçer ve önceki sürümle karşılaştırır', () => {
    const { c, p, cx } = kur();
    const n = nabizDurumu(c, p, cx, 'hafta', 0);
    expect(n.cur.zam).toBe(50); expect(n.cur.late).toBe(1); expect(n.cur.suH).toBeCloseTo(0.75, 6);
    expect(n.cur.wT).toBeCloseTo(72.92105263157893, 6); expect(n.cur.dar).toBeCloseTo(2.4189261031366036, 6);
    expect(n.donemYazi).toBe('19.10 Pzt – 25.10 Paz');
    expect(n.ozet).toEqual({ metin: 'Referansa göre 4 gösterge kötü, 1 iyi.', ton: 'kotu' });
  });

  it('ertelenen termin Kokpit listesinde, planda ve nabızda aynı gecikeni verir (PL-12)', () => {
    const c0 = ornekCalisma();
    const c = { ...c0, D: { ...c0.D, siparisler: c0.D.siparisler.map((s) => ({ ...s, termin: s.termin === null ? null : '2027-12-31' })) } } as typeof c0;
    const p = planOku(c)!; const cx = derle(girdiKur(c, plandanBitenler(c, p)));
    expect(Object.values(planOku(c0)!.J).some((x) => (x.T ?? 0) > 0)).toBe(true);
    expect(Object.values(p.J).filter((x) => (x.T ?? 0) > 0)).toEqual([]);
    expect(nabizOlc(c.plan as never, new Set(c.D.siparisler.map((s) => s.id)), cx, { a: 0, b: 1000 } as never).late).toBe(0);
  });

  it('Özet: eksen, beklemeler, yorumlar ve bölüm cevapları', () => {
    const { c, v, tg } = kur();
    expect([v.T0, v.H1, v.gun, v.gunAd, v.gruplar]).toEqual([0, 168, 7, ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'], ['1', '3', 'fason', '4', '5']]);
    expect(beklemeler(v).map((x) => [x.id, Math.round(x.bek * 100) / 100, Math.round(x.bekG * 100) / 100])).toEqual([
      ['1', 120, 0], ['3', 130.62, 130.62], ['fason', 2.75, 2.75], ['4', 0, 0], ['5', 0, 0],
    ]);
    const yor = yorumlar(c, v, tg);
    expect(yor.map((x) => [x.ton, html(x.m)])).toEqual([
      ['hata', "2 siparişin <b>1</b>'i zamanında, <b>1</b>'i geç. En çok geciken <b>2</b> (ORNEK Flanş), termininden <b>73 sa</b> sonra bitiyor."],
      ['uyari', 'Geç siparişleri en çok <b>Fason · Ornek Fason Isil Islem</b> bekletiyor: toplam <b>2,8 sa</b>. Bu kaynağı rahatlatmak gecikmeyi en çok azaltır.'],
      ['bilgi', "Bir sipariş atölyede geçirdiği sürenin yalnız <b>%3</b>'ünde işleniyor. En büyük pay <b>başlangıç koşulu (serbest, malzeme, nc programı, kilit)</b> (%74)."],
      ['bilgi', "En yoğun gün <b>Cmt</b> (24.10): tezgâhların ortalama <b>%12</b>'si dolu."],
      ['bilgi', 'En boş grup <b>3</b> (%0), en dolu <b>1</b> (%2). Dolu gruptaki adımlara boş gruptan alternatif tezgâh tanımlamak yükü dengeler.'],
      ['bilgi', 'Ayara <b>0,8 sa</b> gidiyor (2 ayar).'],
      ['bilgi', 'Plandaki son işin bitişi: <b>27.10 Sal 17:55</b>.'],
    ]);
    expect((['ozet', 'bekle', 'yuk', 'sure', 'yaris', 'yorum'] as const).map((id) => html(cevap(c, v, id, yor)))).toEqual([
      "2 siparişin <b>1</b>'i zamanında, <b>1</b>'i geç (toplam 73 sa). Son işin bitişi: <b>27.10 Sal 17:55</b>.",
      "En çok bekleme <b>3</b> grubunda: 131 sa, bunun <b>131 sa</b>'i geç siparişlerin.",
      'En yoğun gün <b>Cmt 24.10</b> (ortalama %12). Plan boyunca en dolu tezgâh <b>1</b> (%2).',
      "Bir sipariş atölyede geçirdiği sürenin yalnız <b>%3</b>'ünde işleniyor. En büyük pay <b>başlangıç koşulu (serbest, malzeme, nc programı, kilit)</b> (%74).",
      '<b>1</b> sipariş geç; en çok geciken <b>2</b>, termininden 73 sa sonra biter.',
      'Veriden çıkan <b>7</b> gözlem; önce sorunlar.',
    ]);
    expect(gostergeler(c, v, tg).map((g) => [g.ad, g.deger])).toEqual([
      ['Sipariş', 2], ['Zamanında', 1], ['Geç', 1], ['Ortalama doluluk', 1], ['En yoğun tezgâh', '1'], ['Ayar', 1], ['Son iş biter', 'Sal 17:55'],
    ]);
  });

  it('termini olmayan sipariş zamanında sayılmaz; hiç termin yoksa Zamanında boştur (1786 PLN-4)', () => {
    const { c, p, cx, tg } = kur();
    const biri = { ...c, D: { ...c.D, siparisler: c.D.siparisler.map((s) => (s.id === '3' ? { ...s, termin: null } : s)) } };
    const cx1 = derle(girdiKur(biri, plandanBitenler(biri, p)));
    const v1 = ozetVerisi(biri, p, cx1, 'hafta', 0);
    expect(v1.terminsiz).toBe(1);
    expect(gostergeler(biri, v1, tg).find((g) => g.ad === 'Zamanında')).toMatchObject({ deger: 0, alt: 'termininden önce biter; 1 terminsiz' });
    expect(html(cevap(biri, v1, 'ozet', yorumlar(biri, v1, tg)))).toMatch(/^1 siparişin <b>0<\/b>'ı zamanında, <b>1<\/b>'i geç \(toplam 73 sa\)\. Termini olmayan <b>1<\/b> sipariş sayılmadı\./);
    const hic = { ...c, D: { ...c.D, siparisler: c.D.siparisler.map((s) => ({ ...s, termin: null })) } };
    const cx2 = derle(girdiKur(hic, plandanBitenler(hic, p)));
    const v2 = ozetVerisi(hic, p, cx2, 'hafta', 0);
    expect(v2.sip.some((s) => s.gec)).toBe(false);
    expect(gostergeler(hic, v2, tg).find((g) => g.ad === 'Zamanında')).toMatchObject({ deger: null, alt: 'termini olan sipariş yok' });
    expect(html(cevap(hic, v2, 'ozet', yorumlar(hic, v2, tg)))).toMatch(/^2 siparişin termini yok; zamanında olup olmadığı ölçülmez\./);
    expect(html(cevap(hic, v2, 'yaris', []))).toBe('Termini olan sipariş yok.');
    void cx;
  });

  it('tezgâh kodu ve istasyon adı varsa Özet kimlik yerine onları yazar (1786 PLN-7)', () => {
    const { c, p, cx, tg } = kur();
    const adli = { ...c, D: { ...c.D, tezgahlar: c.D.tezgahlar.map((t) => ({ ...t, kod: `KOD-${t.id}`, grupKod: `IST-${t.grup ?? ''}`, grupAd: `İstasyon ${t.grup ?? ''}` })) } };
    const v = ozetVerisi(adli, p, cx, 'hafta', 0);
    expect(gostergeler(adli, v, tg).find((g) => g.ad === 'En yoğun tezgâh')?.deger).toBe('KOD-1');
    const yor = yorumlar(adli, v, tg).map((x) => html(x.m));
    expect(yor.find((x) => x.startsWith('En boş grup'))).toBe('En boş grup <b>İstasyon 3</b> (%0), en dolu <b>İstasyon 1</b> (%2). Dolu gruptaki adımlara boş gruptan alternatif tezgâh tanımlamak yükü dengeler.');
    expect(html(cevap(adli, v, 'bekle', []))).toMatch(/^En çok bekleme <b>İstasyon 3<\/b> grubunda/);
    expect(html(cevap(adli, v, 'yuk', []))).toMatch(/en dolu tezgâh <b>KOD-1<\/b>/);
  });

  it('dönem değişince Özet o dönemi gösterir; günde üçer saatlik sekiz sütun, yılda sütun haftadır', () => {
    const { c, p, cx } = kur();
    const gun = ozetVerisi(c, p, cx, 'gun', 0);
    expect([gun.T0, gun.H1, gun.gun, gun.kova * 24, gun.gunAd]).toEqual([0, 24, 8, 3, ['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00']]);
    expect(gun.yuk.every((y) => y.g.length === 8)).toBe(true);
    const yil = ozetVerisi(c, p, cx, 'yil', 0);
    expect([yil.kova, yil.gun]).toEqual([7, 52]);
    expect(ozetVerisi(c, p, cx, 'hafta', 1).sip.map((s) => s.id)).toEqual(['2']);
  });

  it('açık tezgâh saati olmayan dönemde yüzde yerine durum yazılır (489/1 c)', () => {
    const { c, p, cx } = kur();
    const tg = (m: string) => c.D.tezgahlar.find((t) => t.id === m)?.grup ?? 'diger';
    const kapali = [0, 1, 2, 3, 4, 5, 6].map((k) => ozetVerisi(c, p, cx, 'gun', k)).find((v) => v.yuk.every((y) => y.g.every((x) => x == null)));
    if (!kapali) throw new Error('kapalı gün yok');
    const yor = yorumlar(c, kapali, tg);
    expect(yor.find((y) => y.simge === 'grid')?.m).toEqual([ACIK_TEZGAH_YOK]);
    expect(html(cevap(c, kapali, 'yuk', yor))).toMatch(/^Bu dönemde açık tezgâh yok\. Plan boyunca en dolu tezgâh /);
  });

  it('saat biçimi eski sayfanınki', () => {
    const { c } = kur();
    expect(saatYaz(c.D, 8)).toBe('19.10 Pzt 08:00');
    expect(saatYaz(c.D, null)).toBe('—');
  });
  it('olay adı süre sapmasını açıkça yazar: ürün, adım, çarpan, sipariş sayısı (494 b)', () => {
    const c = ornekCalisma(); const u = c.D.siparisler.find((x) => x.id === '2')?.urun;
    const ad = c.D.urunler.find((x) => x.id === u)?.ad ?? String(u); const n = c.D.siparisler.filter((x) => !x.havuz && x.urun === u).length;
    expect(olayAdi(c, { tip: 'sure', urun: u, k: '20', oran: 1.5 })).toBe(`${ad}, adım 20: süre ×1,5 (${String(n)} sipariş)`);
    expect(olayAdi(c, { tip: 'sureOp', id: '2.20', oran: 0.8 })).toBe('2.20: süre ×0,8');
  });
});

// 1786 (PLN-3): plandan sonra gelen sipariş planda yoktur; iş emri durumu okununca biten sayılmaz, yerleşmeyen sayılır.
describe('yerleşmeyen siparişler', () => {
  it('planda olmayan açık sipariş sayılır; biten ve havuzdaki sayılmaz', () => {
    const c = ornekCalisma(); const p = planOku(c);
    if (!p) throw new Error('plan yok');
    delete p.J['3'];
    // Örnekte 1 bitmiş emirdir (bütün adımları planın dışında).
    const acik = { orders: c.D.siparisler.map((s) => ({ id: s.id, status: s.id === '1' ? 'tamam' : 'uretimde' })), opStatus: {} };
    expect(yerlesmeyenSiparisler(c, p, bitenler(acik, c.D))).toEqual(['3']);
    expect(yerlesmeyenSiparisler(c, p, bitenler({ ...acik, orders: [{ id: '1', status: 'tamam' }, { id: '3', status: 'tamam' }] }, c.D))).toEqual([]);
    const h = structuredClone(c); h.D.siparisler.find((s) => s.id === '3')!.havuz = true;
    expect(yerlesmeyenSiparisler(h, p, bitenler(acik, h.D))).toEqual([]);
  });
});

// 3512: adım ortasından bölünen parti (kol) yalnız kendi adımlarını işler; öteki adımları üst emir yapar. Kaynak sunucunun emir okumasıdır
// (parentId, kol { n, m }); kural motorun girdisiyle aynıdır (girdi.js kolAraligi).
describe('adım ortasından bölünen parti (3512)', () => {
  const kur = (kol: unknown, opStatus: Record<string, string> = {}, parentId: string | null = 'U') => {
    const c = ornekCalisma();
    c.D.urunler.push({ id: 'KU', ad: 'Ornek burc', rota: [{ k: '10', tezgahlar: [] }, { k: '20', tezgahlar: [], bag: [['10', 'b']] }, { k: '30', tezgahlar: [], bag: [['20', 'b']] }] });
    c.D.siparisler.push({ id: 'U', urun: 'KU', adet: 6, termin: null }, { id: 'K', urun: 'KU', adet: 3, termin: null });
    const b = bitenler({ orders: [{ id: 'U', status: 'uretimde' }, { id: 'K', status: 'serbest', parentId, kol }], opStatus }, c.D);
    return { b, cx: derle(girdiKur(c, b)) };
  };
  it('kolun işlemediği adım plana girmez ama biten adım da değildir; ardılı onu beklemez', () => {
    const { b, cx } = kur({ n: 1, m: 4 });
    expect([...(b.kolDisi ?? [])]).toEqual(['K.10']);
    expect([...b.adim].filter((id) => id.startsWith('K.'))).toEqual([]);
    expect(cx.jobs['K']?.ops.map((o) => [o.id, o.pr.map(([q]) => q)])).toEqual([['K.20', []], ['K.30', ['K.20']]]);
    expect(cx.jobs['U']?.ops.map((o) => o.id)).toEqual(['U.10', 'U.20', 'U.30']);
    // Katılan kol: katıldığı adımdan sonrası da üst emirdedir.
    expect([...(kur({ n: 1, m: 3 }).b.kolDisi ?? [])]).toEqual(['K.10', 'K.30']);
  });
  it('kendi adımlarının hepsi biten kol bitmiştir; bir kısmı bittiyse o adım biten adımdır', () => {
    expect(kur({ n: 1, m: 3 }, { 'K|root|2': 'tamam' }).b.siparis.has('K')).toBe(true);
    const kismi = kur({ n: 1, m: 4 }, { 'K|root|2': 'tamam' });
    expect(kismi.b.siparis.has('K')).toBe(false);
    expect([...kismi.b.adim].filter((id) => id.startsWith('K.'))).toEqual(['K.20']);
    expect(kismi.cx.jobs['K']?.ops.map((o) => o.id)).toEqual(['K.30']);
  });
  it('tam rotalı parti (kol yok) ve rotaya uymayan aralık bütün rotasıyla kalır', () => {
    for (const kol of [null, { n: 2, m: 3 }, { n: 1, m: 5 }, { n: 3, m: 4 }]) {
      const { b, cx } = kur(kol);
      expect(b.kolDisi?.size ?? 0).toBe(0);
      expect(cx.jobs['K']?.ops.map((o) => o.id)).toEqual(['K.10', 'K.20', 'K.30']);
    }
    // Üst emri olmayan emir kol değildir.
    expect(kur({ n: 1, m: 4 }, {}, null).cx.jobs['K']?.ops.length).toBe(3);
  });
});

describe('ekranın şimdisi (B-2500-3, 2506 a)', () => {
  it('verilen an tesis saatiyle planın eksenine çevrilir; an yoksa ya da eksen yoksa kayıttaki simdi, o da yoksa 07:00', () => {
    const c = { ...ornekCalisma(), simdi: 8 };
    const b = c.D.meta?.baslangic ?? '';
    expect(simdiSaati(c, Date.parse(`${b}T07:30:00Z`) + 24 * 3_600_000)).toBe(34.5);
    expect(simdiSaati(c)).toBe(8);
    expect(simdiSaati({ ...c, D: { ...c.D, meta: {} } }, Date.now())).toBe(8);
    expect(simdiSaati({ ...c, simdi: undefined, D: { ...c.D, meta: {} } }, Date.now())).toBe(7);
  });

  it('aparat kısıtı gevşetilince ikincil kaynaklar İzle olur: plan sınırlamaz, aşımı uyarır (3199)', () => {
    const { c } = kur();
    const x = structuredClone(c);
    Object.assign(x.D, { ikincilKaynaklar: [{ id: '1', kart: '900', kod: 'AP-ORN-12', adet: 1, kisit: 'sert' }] });
    const kisit = (kapali: string[]) => ((girdiKur({ ...x, kapali }).D as unknown as { ikincilKaynaklar: { kisit: string }[] }).ikincilKaynaklar[0]!.kisit);
    expect(kisit([])).toBe('sert');
    expect(kisit(['aparat'])).toBe('izle');
  });

  it('aparat ve ölçü aleti anahtarı ayrıdır: aparat ölçü aletine, kalibrasyon aparata dokunmaz (3650)', () => {
    const { c } = kur();
    const x = structuredClone(c);
    Object.assign(x.D, { ikincilKaynaklar: [
      { id: '1', kart: '900', kod: 'AP-ORN-12', adet: 1, tur: 'aparat', kisit: 'sert' },
      { id: '2', kart: 'olcu-5', kod: 'ORN-Mikrometre', adet: 2, tur: 'olcu_aleti', kisit: 'sert' },
    ] });
    const kisitlar = (kapali: string[]) => (girdiKur({ ...x, kapali }).D as unknown as { ikincilKaynaklar: { kisit: string }[] }).ikincilKaynaklar.map((k) => k.kisit);
    expect(kisitlar([])).toEqual(['sert', 'sert']);
    expect(kisitlar(['aparat'])).toEqual(['izle', 'sert']);
    expect(kisitlar(['kalibrasyon'])).toEqual(['sert', 'izle']);
    expect(kisitlar(['aparat', 'kalibrasyon'])).toEqual(['izle', 'izle']);
  });

  it('kisitKipi: Kapalı tür kaynağını ve isteklerini düşürür, Uyarı izle yapar, eski aparat biti aparatı ve takımı Uyarı okur (3652)', () => {
    const { c } = kur();
    const x = structuredClone(c);
    Object.assign(x.D, {
      ikincilKaynaklar: [
        { id: '1', kart: '900', kod: 'AP-ORN-12', adet: 1, tur: 'aparat', kisit: 'sert' },
        { id: '2', kart: '950', kod: 'TK-ORN-03', adet: 1, tur: 'ozel_takim', kisit: 'sert' },
        { id: '3', kart: 'olcu-5', kod: 'ORN-Mikrometre', adet: 2, tur: 'olcu_aleti', kisit: 'sert' },
      ],
      opKaynak: { 'S1.10': [{ kart: '900', adet: 1, asama: 'isleme', tur: 'aparat' }, { kart: '950', adet: 1, asama: 'isleme', tur: 'takim' }, { kart: 'olcu-5', adet: 1, asama: 'isleme', tur: 'olcu' }], 'S2.10': [{ kart: '950', adet: 1, asama: 'isleme' }] },
    });
    const d = (kapali: string[], kisitKipi?: Record<string, string>) => girdiKur({ ...x, kapali, ...(kisitKipi ? { kisitKipi } : {}) } as typeof x).D as unknown as {
      ikincilKaynaklar: { id: string; kisit: string }[]; opKaynak: Record<string, { kart: string }[]>;
    };
    expect(d([]).ikincilKaynaklar.map((k) => k.kisit)).toEqual(['sert', 'sert', 'sert']);
    const kapali = d([], { takim: 'kapali', olcu: 'uyari' });
    expect(kapali.ikincilKaynaklar.map((k) => [k.id, k.kisit])).toEqual([['1', 'sert'], ['3', 'izle']]);
    expect(Object.fromEntries(Object.entries(kapali.opKaynak).map(([k, l]) => [k, l.map((i) => i.kart)]))).toEqual({ 'S1.10': ['900', 'olcu-5'] });
    expect(d(['aparat']).ikincilKaynaklar.map((k) => k.kisit)).toEqual(['izle', 'izle', 'sert']);
    expect(d(['aparat'], { aparat: 'acik', takim: 'acik' }).ikincilKaynaklar.map((k) => k.kisit)).toEqual(['sert', 'sert', 'sert']);
  });
});

// 3457 Test T4: her alt neden kendi önlemini yazar; sayısı olmayan tanıda sayısız cümle.
describe('zaman tanısı yazısı', () => {
  const t = (alt: Parameters<typeof zamanTanisiYazisi>[0]['alt'], gerek: number | null = null, mevcut: number | null = null) =>
    zamanTanisiYazisi({ alt, m: '100', ad: 'ORN-Torna 1', gerek, mevcut, ufukGun: 120 });
  it.each([
    ['vardiya', 'ORN-Torna 1 tezgâhı 120 günlük planlama süresi içinde hiç vardiyada değil. Tezgâha vardiya atayın.'],
    ['kisi', 'ORN-Torna 1 tezgâhı için vardiyada çalışacak yetkin kişi yok. Vardiyaya yetkin kişi atayın.'],
    ['malzeme', 'malzemesi 120 günlük planlama süresi içinde karşılanmıyor (stok ve sipariş yetmiyor). Satın alma talebi açın.'],
    ['hazirlik', 'hazırlık ORN-Torna 1 tezgâhında kesintisiz çalışma süresine sığmıyor; hazırlık bölünmez. Hazırlık süresini kontrol edin ya da vardiyayı uzatın.'],
  ] as const)('%s', (alt, yazi) => { expect(t(alt)).toBe(yazi); });
  it('hazırlık ve ayarcı sayılarıyla yazılır; tezgâh adı yoksa "uygun tezgâh"', () => {
    expect(t('hazirlik', 30, 8)).toBe('hazırlık 30 sa, ORN-Torna 1 tezgâhı en çok 8 sa kesintisiz çalışıyor; hazırlık bölünmez. Hazırlık süresini kontrol edin ya da vardiyayı uzatın.');
    expect(t('ayarci', 15, 8)).toBe('hazırlık 15 sa, ORN-Torna 1 tezgâhında ayarcı en çok 8 sa kesintisiz bulunuyor. Ayarcı atayın ya da hazırlık süresini kontrol edin.');
    expect(zamanTanisiYazisi({ alt: 'kisi', m: null, ad: null, gerek: null, mevcut: null, ufukGun: null })).toBe('uygun tezgâh için vardiyada çalışacak yetkin kişi yok. Vardiyaya yetkin kişi atayın.');
  });
  it('kişi tezgâhı kişi diye anılır, tezgâh denmez (3890)', () => {
    const k = (alt: Parameters<typeof zamanTanisiYazisi>[0]['alt'], ad: string | null = 'ORN-Operatör 1') => zamanTanisiYazisi({ alt, m: 'kisi-7', ad, gerek: null, mevcut: 0, ufukGun: 120 });
    expect(k('vardiya')).toBe('ORN-Operatör 1 120 günlük planlama süresi içinde hiç vardiyada değil. Kişiye vardiya atayın.');
    expect(k('ayarci')).toBe('ORN-Operatör 1 adlı kişinin vardiyalarında ayarcı yok. Vardiyaya ayarcı atayın.');
    expect(k('vardiya', null)).toBe('uygun kişi 120 günlük planlama süresi içinde hiç vardiyada değil. Kişiye vardiya atayın.');
    for (const alt of ['sure', 'dolu', 'vardiya', 'hazirlik', 'ayarci'] as const) expect(k(alt)).not.toMatch(/tezgâh(ı|ında|ının)\b/);
  });
});
