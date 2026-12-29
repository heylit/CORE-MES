import type { Locator, Page, Route } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { bakisSec, digerMenusu } from './kokpit-gorunum.ts';
import { durumCevabi, type DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';

// Kart 3151: Kokpit (Planlama > Kokpit). Genişlik projeden gelir (360, 768, 1280). Çalışma okuması ve sunucu komutları ağ katmanında uydurma
// cevaplarla verilir (page.route); veritabanına yazılmaz. Akış: tahta açılır, iş basılıp sürüklenir ve bırakılır (önizleme, sonra iş taşı),
// taslağa yazar ve Geri sayar, Matris yükü ve emirleri tek ekranda gösterir, plansız emir boş yere basılarak plana alınır. Telefonda tahta yerine liste
// vardır; taşıma ve plana alma operasyon bölümündeki yer listesindendir. Sayfa hiçbir adımda yatay taşmaz.
test.use({ hesap: 'ornek.yonetici' });

type Is = { job: string; m: string; S: number; C: number };
// Veri uydurmadır: üç tezgâh, dört emir; S1 terminden sonra biter, S3 termine dört saat kala biter, S4 plana alınmamıştır.
const plan = (ops: Record<string, Is>) => ({
  dataVer: 3, ops, warn: [], ozet: { wT: 20, T: 20, late: 1 },
  J: { S1: { C: ops['S1.a2']?.C ?? 0, T: 20 }, S2: { C: ops['S2.a1']?.C ?? 0, T: 0 }, S3: { C: ops['S3.a1']?.C ?? 0, T: 0 } },
});
const ILK: Record<string, Is> = {
  'S1.a1': { job: 'S1', m: 'M1', S: 8, C: 16 }, 'S1.a2': { job: 'S1', m: 'M2', S: 57, C: 65 },
  'S2.a1': { job: 'S2', m: 'M2', S: 32, C: 40 }, 'S3.a1': { job: 'S3', m: 'M1', S: 32, C: 38 },
};
const calisma = (ops: Record<string, Is>, locks: Record<string, unknown>) => ({
  surum: 2, dataVer: 3, w: { dondurma: 4 }, locks,
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: [
      { id: 'S1', urun: 'U1', adet: 8, termin: '2026-10-20 21:00' }, { id: 'S2', urun: 'U2', adet: 8, termin: '2026-10-30 17:00' },
      { id: 'S3', urun: 'U2', adet: 6, termin: '2026-10-20 18:00' }, { id: 'S4', urun: 'U2', adet: 4, termin: '2026-10-28 17:00' },
    ],
    urunler: [
      { id: 'U1', ad: 'Deneme flans', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }] }, { k: 'a2', ad: 'Freze', bag: [['a1', 'FS']], tezgahlar: [{ id: 'M2', cevrim: 60 }, { id: 'M3', cevrim: 60 }] }] },
      { id: 'U2', ad: 'Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }] }] },
    ],
    tezgahlar: [{ id: 'M1', kod: 'T-01', ad: 'Deneme torna' }, { id: 'M2', kod: 'F-01', ad: 'Deneme freze 1' }, { id: 'M3', kod: 'F-02', ad: 'Deneme freze 2' }],
    vardiyalar: [{ id: '1', bas: '08:00', bit: '16:00', molalar: [] }, { id: '2', bas: '16:00', bit: '00:00', molalar: [] }],
    calismaGunleri: { pzt: ['1', '2'], sal: ['1', '2'], car: ['1', '2'], per: ['1', '2'], cum: ['1', '2'], cmt: ['1'], paz: [] },
  },
  plan: plan(ops),
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });

// Planlama kaynağının (GET /plan/planlama-kaynagi) sabit cevabı: gerçek sunucuya gidilmez (route.fetch bağlantı kopmasıyla düşüyordu, 3835).
// Gövde boş veride sunucunun verdiği şekildir (dilimler boş, ayar varsayılan, plan canlıya alınmamış); sözleşmeye karşı doğrulanır. Test yalnız
// emir okumasını (`emirler`) ve sipariş bağını (`siparisBaglari`) verir; listedeki emir yalnız kimlik ve numarayla yazılır, kalanı varsayılandır.
const kaynakCevabi = (ek: { emirler?: { orders?: { id: string; no: string }[]; opYer?: NonNullable<NonNullable<DurumCevabi['emirler']>['opYer']> }; siparisBaglari?: DurumCevabi['siparisBaglari'] } = {}): DurumCevabi => durumCevabi.parse({
  items: [], units: [], opdefs: [], wcs: [], stations: [], machines: [], people: [], routes: {}, routeRevs: [], fasonFirms: [],
  cal: { shifts: [{ id: '1', name: 'Örnek Gündüz', start: '08:00', end: '16:00', breaks: [{ start: '12:00', end: '12:30' }], netDakika: 450 }], holidays: [] },
  emirler: {
    orders: (ek.emirler?.orders ?? []).map((e) => ({
      id: e.id, kayitNo: Number(e.id.replace(/\D/g, '')) || 1, no: e.no, itemId: '1', qty: 1, start: null, due: null, priority: 3, note: null, rev: null,
      parcaRev: null, parcaRevId: null, status: 'serbest', created: 0, doneAt: null, tur: 'seri', parentId: null, kol: null, birlestigiId: null, surum: 1,
    })),
    opStatus: {}, opProg: {}, opYer: ek.emirler?.opYer ?? {},
  },
  adimAdetleri: {}, maliyet: { yazabilir: true, malzeme: {}, istasyon: {}, kisi: {} }, statuses: [], moves: [], malzemeKesildi: false,
  calisanAdimlar: [], settings: { rule: 'oncelik', dir: 'ileri', buffer: 2, freezeDays: 2, peopleLimit: false, planDrafts: false },
  planCanli: { planSurumu: 1, sonCanliyaAlma: null, kuyruklar: [], planlanacak: [], adetler: {}, yersizBolmeler: [] },
  siparisBaglari: ek.siparisBaglari ?? {},
});

// Kişinin taslağı uydurmadır (3282 1d-2b): komutlar sırayla tutulur, görünüm her okumada ortak duruma oynatılarak kurulur. Taşı ve plana al
// işi yerine koyar, ayar ve yön w'ye yazar; dizilmemiş komut planı bekletir (bekleyen), dizme temizler. Canlıya al görünümü ortak ve canlı yapar.
type Komut = { tur: string } & Record<string, unknown>;
interface Durum { ops: Record<string, Is>; locks: Record<string, unknown>; w: Record<string, unknown>; down?: Record<string, unknown>[]; ekMesai?: Record<string, unknown>[] }
const IS = '00000000-0000-4000-8000-0000000000a1';
function oynat(d: Durum, l: readonly Komut[]): Durum {
  let { ops, locks, w } = d, down = d.down ?? [], ekMesai = d.ekMesai ?? [];
  for (const k of l) {
    const S = Number(k['baslangic']), m = String(k['tezgah']);
    if (k.tur === 'tasi') {
      const id = String(k['isId']), x = ops[id];
      if (x) { ops = { ...ops, [id]: { ...x, m, S, C: S + (x.C - x.S) } }; locks = { ...locks, [id]: { m, S } }; }
      // 3488 a: yerleşmeyen adım elle yerleştirilir (uydurma süre sekiz saat).
      else if (id.includes('.')) { ops = { ...ops, [id]: { job: id.slice(0, id.lastIndexOf('.')), m, S, C: S + 8 } }; locks = { ...locks, [id]: { m, S } }; }
    } else if (k.tur === 'plana-al') {
      const job = String(k['emirId']);
      ops = { ...ops, [`${job}.a1`]: { job, m, S, C: S + 4 } }; locks = { ...locks, [`${job}.a1`]: { m, S } };
    } else if (k.tur === 'ayar') {
      w = { ...w, ...(k['ayar'] as { w: Record<string, unknown> }).w };
    } else if (k.tur === 'yon') {
      const y = { ...(w['yonEmir'] as Record<string, unknown> | undefined) }, id = String(k['emirId']);
      if (k['yon'] === 'plan') delete y[id]; else y[id] = k['yon'];
      w = { ...w, yonEmir: y };
    } else if (k.tur === 'durus') {
      down = [...down, { m, from: k['bas'], to: k['bit'], neden: k['neden'] }];
    } else if (k.tur === 'durus-sil') {
      down = down.filter((x) => !(x['m'] === m && x['from'] === k['bas'] && x['to'] === k['bit']));
    } else if (k.tur === 'ek-mesai') {
      ekMesai = [...ekMesai, { m, gun: k['gun'], vardiya: k['vardiya'], ...(k['personel'] === null ? {} : { personel: k['personel'] }) }];
    } else if (k.tur === 'ek-mesai-sil') {
      ekMesai = ekMesai.filter((x) => !(x['m'] === m && x['gun'] === k['gun'] && x['vardiya'] === k['vardiya']));
    } else if (k.tur === 'adim-uzadi' || k.tur === 'adim-uzadi-sil') {
      const e = { ...(w['adimEk'] as Record<string, unknown> | undefined) }, id = String(k['isId']);
      // Uzama adımın bitişini kaydırır (bitis0: ilk bildirimdeki bitiş); silinince bitiş geri gelir.
      const x = ops[id], once = e[id] as { bitis0: number } | undefined, b0 = once?.bitis0 ?? x?.C ?? 0;
      if (k.tur === 'adim-uzadi') e[id] = { ekSaat: k['ekSaat'], bitis0: b0 }; else delete e[id];
      if (x) ops = { ...ops, [id]: { ...x, C: b0 + (k.tur === 'adim-uzadi' ? Number(k['ekSaat']) : 0) } };
      w = { ...w, adimEk: e };
    } else if (k.tur === 'adim-bekler' || k.tur === 'adim-bekler-sil') {
      const e = { ...(w['adimBekle'] as Record<string, unknown> | undefined) }, id = String(k['isId']);
      // Bekleme adımı bildirilen ana kaydırır (süresi aynı kalır); emrin sonraki adımı öncülü bitmeden başlamaz, o da kayar.
      const x = ops[id], kadar = Number(k['kadar']);
      if (k.tur === 'adim-bekler') {
        e[id] = { kadar, neden: k['neden'] };
        if (x && x.S < kadar) {
          const C = kadar + (x.C - x.S);
          ops = { ...ops, [id]: { ...x, S: kadar, C } };
          for (const [o, y] of Object.entries(ops)) if (o !== id && y.job === x.job && y.S >= x.S && y.S < C) ops = { ...ops, [o]: { ...y, S: C, C: C + (y.C - y.S) } };
        }
      } else delete e[id];
      w = { ...w, adimBekle: e };
    }
  }
  return { ops, locks, w, down, ekMesai };
}
const ILK_DURUM: Durum = { ops: ILK, locks: {}, w: { dondurma: 4 } };
const calismaKur = (d: Durum) => ({ ...calisma(d.ops, d.locks), w: d.w, down: d.down ?? [], ekMesai: d.ekMesai ?? [] });
// 3297: Önce / sonra, Duruş ve mesai ve Ayarlar üst şeritte tek "Araçlar" menüsündedir.
// 3414: görünüm ve ölçek seçenekleri "Görünüm" düğmesinin ardındadır. Var olan testler onları açık kullanır; kapalı geliş 3414 testinde ölçülür.
// Olay doğrudan düğmeye gider: açılış karşılaması üstte dursa da açılır.
// 3669: Canlıya al ve Onaya gönder, sunucunun gönderme önizlemesi sıra denetimini bitirene kadar kapalıdır. Bu senaryolar sunucuyu taklit eder
// (çalışma sürümü gerçek kayıtta yok), gerçek uç 409 verirdi; temiz sonuç (ihlal yok) burada verilir.
const temizOnizleme = (page: Page) => page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
// 4233 D1: varsayılan tablo dardır (Emir, Fark, İlerleme). Eski sütun düzenine bakan testler kişinin saklı seçimini önceden yazar
// (saklı seçim önceliklidir): genişte bütün sütunlar, tablette Emir, Termin, Fark, İlerleme. Kişi sonra değiştirirse yeniden yazılmaz.
const eskiSutunlar = (page: Page, proje: string) => page.addInitScript((s) => {
  if (localStorage.getItem('coremes.kokpit-tablo') === null) localStorage.setItem('coremes.kokpit-tablo', JSON.stringify({ sutunlar: s, en: null }));
}, proje === 'g1280' ? ['emir', 'urun', 'adet', 'termin', 'bitis', 'fark', 'ilerleme', 'tezgah'] : ['emir', 'termin', 'fark', 'ilerleme']);
const gorunumAc = (kokpit: Locator) => kokpit.locator('.tc-pyq-gorunum-dugme').dispatchEvent('click');
async function arac(kokpit: Locator, ad: string) {
  await kokpit.getByRole('button', { name: 'Araçlar' }).click();
  await kokpit.getByRole('menu', { name: 'Araçlar' }).locator('button', { hasText: ad }).click();
}
// Değerlendirmenin özeti: adıma uzama bildirildiyse gecikme o kadar artar (uzama planı iyileştirmez); öteki komutlarda sabit iyileşme.
function degerlendirmeOzeti(d: Durum) {
  const ek = Object.values((d.w['adimEk'] as Record<string, { ekSaat: number }> | undefined) ?? {}).reduce((t, e) => t + Number(e.ekSaat), 0);
  // Bekleme emrin son adımını ittiyse gecikme o kadar artar.
  const itme = Object.keys((d.w['adimBekle'] as Record<string, unknown> | undefined) ?? {}).length > 0 ? Math.max(0, (d.ops['S1.a2']?.C ?? 0) - (ILK['S1.a2']?.C ?? 0)) : 0;
  return ek + itme > 0 ? { wT: 20 + ek + itme, T: 20 + ek + itme, late: 1 } : { wT: 8, T: 8, late: 0 };
}
// 4344: çubuğun üstünde işaret (gelen değişiklik, hazırlık rozeti) yoktur; üstüne gelmek kaydırmadan yapılır (çubuğun görünen sağ ucu).
async function cubugaGel(page: Page, cubuk: Locator): Promise<void> {
  const k = await cubuk.boundingBox();
  if (!k) throw new Error('çubuk görünmüyor');
  await page.mouse.move(k.x + k.width - 3, k.y + k.height / 2);
}
const kapi = (kokpit: Locator) => kokpit.locator('[data-yayin-kapisi] > button').first();
const taslakVar = (kokpit: Locator) => expect(kapi(kokpit)).toHaveClass(/tc-dugme-birincil/);
const serit4838 = (kokpit: Locator) => kokpit.getByRole('region', { name: 'Canlıya alma', exact: true });
function canliFarki(canli: Record<string, Is>, ops: Record<string, Is>, g: { planSurumu: number; calismaSurumu: number; taslakSurumu: number | null; komut: number }) {
  const yer = (x: Is | undefined) => (x === undefined ? null : { kaynak: { tur: 'makine', id: Number(x.m.slice(1)) }, baslangic: new Date(Date.parse('2026-10-19T00:00:00+03:00') + x.S * 3_600_000).toISOString() });
  const isler = [...new Set([...Object.keys(canli), ...Object.keys(ops)])].flatMap((k) => {
    const a = canli[k], b = ops[k];
    if (a !== undefined && b !== undefined && a.m === b.m && a.S === b.S) return [];
    const [emir, adim] = k.split('.');
    return [{ anahtar: `${String(emir)}|${String(Number(adim?.slice(1)) * 10)}`, k, tur: a === undefined ? 'yeni' : b === undefined ? 'eksik' : a.m !== b.m ? 'tezgah' : 'sira', eski: yer(a), yeni: yer(b) }];
  });
  const say = (t: string) => isler.filter((x) => x.tur === t).length;
  return { planSurumu: g.planSurumu, ayni: isler.length === 0, yayinda: isler.length === 0 && g.komut === 0, guncel: true, tasinan: say('tezgah') + say('sira'), tezgah: say('tezgah'), sira: say('sira'), yeni: say('yeni'), eksik: say('eksik'), isler, yazilamaz: [],
    gonderme: { calismaSurumu: g.calismaSurumu, taslakSurumu: g.taslakSurumu, komut: g.komut, secim: false } };
}
async function taslakSunucusu(page: Page, kur: (d: Durum) => Record<string, unknown> = calismaKur) {
  const s = { ortak: ILK_DURUM, surum: 1, taslakSurumu: 0, satirlar: [] as { komut: Komut; ne: string; t: number; hata: null }[], komutlar: [] as Komut[], degerlendirme: [] as unknown[],
    canli: ILK_DURUM.ops, canliSurumu: 3, canliyaAlinan: [] as Record<string, unknown>[] };
  const gorunum = () => oynat(s.ortak, s.satirlar.map((x) => x.komut));
  const bekleyen = [{ id: 'ORN-b', ne: 'Taslak değişikliği', ayrinti: '', kim: '', t: 0, isler: ['*'], geri: null }];
  const cevap = () => {
    if (s.satirlar.length === 0) return { taslak: null, calisma: kur(s.ortak), surum: s.surum };
    const c = kur(gorunum()), dizildi = s.satirlar.at(-1)?.komut.tur === 'diz';
    return { taslak: { surum: s.taslakSurumu, tabanSurum: s.surum, satirlar: s.satirlar }, calisma: dizildi ? c : { ...c, dataVer: 4, bekleyen }, surum: s.surum };
  };
  const ekle = (komut: Komut, ne: string) => { s.satirlar.push({ komut, ne, t: 0, hata: null }); s.taslakSurumu += 1; };
  // Başka bir kişinin yakın zamanlı yazması "düzenleyen" şeridini açıp tabloyu aşağı iterdi; taklit sunucuda düzenleyen yoktur.
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: kur(s.ortak), surum: s.surum }));
  await page.route('**/api/plan/taslagim', (r) => json(r, cevap()));
  await page.route('**/api/plan/taslagim/komut', (r) => {
    const k = (r.request().postDataJSON() as { komut: Komut }).komut;
    s.komutlar.push(k); ekle(k, `${k.tur} ${String(k['isId'] ?? k['emirId'] ?? '')}`);
    return json(r, cevap());
  });
  await page.route('**/api/plan/taslagim/geri-al', (r) => { s.satirlar.pop(); s.taslakSurumu += 1; return json(r, cevap()); });
  await page.route('**/api/plan/taslagim/vazgec', (r) => { s.satirlar = []; return json(r, cevap()); });
  await page.route('**/api/plan/taslagim/degerlendirme', (r) => { s.degerlendirme.push(r.request().postDataJSON()); return json(r, { is: IS }); });
  await page.route(`**/api/plan/planlama-degerlendirmesi/${IS}`, (r) => json(r, {
    durum: 'bitti', cevap: { calismaSurumu: s.surum, dataVer: 4, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: { ...plan(gorunum().ops), ozet: degerlendirmeOzeti(gorunum()) } } },
  }));
  await page.route('**/api/plan/taslagim/diz', (r) => { ekle({ tur: 'diz', isler: ['*'] }, 'Plan yeniden dizildi'); return json(r, cevap()); });
  // Canlıya fark (4838): yeri ya da saati canlıdan ayrı işler; cevap okunduğu sürümleri taşır.
  await page.route('**/api/plan/planlama-calismasi/canli-farki?*', (r) => json(r, canliFarki(s.canli, gorunum().ops, { planSurumu: s.canliSurumu, calismaSurumu: s.surum, taslakSurumu: s.satirlar.length === 0 ? null : s.taslakSurumu, komut: s.satirlar.filter((x) => x.komut.tur !== 'diz').length })));
  await page.route('**/api/plan/planlama-calismasi/canliya-al', (r) => {
    s.canliyaAlinan.push(r.request().postDataJSON() as Record<string, unknown>);
    s.ortak = gorunum(); s.canli = s.ortak.ops; s.satirlar = []; s.surum += 1; s.canliSurumu += 1;
    return json(r, { taslak: { id: 1 }, yazilan: 2, atlanan: 0, yazilamaz: [], uyarilar: [], senaryolar: { canli: null, canliSurum: s.canliSurumu, senaryolar: [] } });
  });
  const tur = (t: string) => s.komutlar.filter((k) => k.tur === t);
  return { s, gorunum, tasinan: () => tur('tasi'), alinan: () => tur('plana-al') };
}

// Siparişler Gantt'ı yalnız siparişi olan işi çizer: her emir kendi siparişinin tek kalemidir.
const siparisliKaynak = (page: Page) => page.route('**/api/plan/planlama-kaynagi', (r) => json(r, kaynakCevabi({
  siparisBaglari: Object.fromEntries([1, 2, 3, 4].map((i) => [`S${String(i)}`, { siparis: String(900 + i), no: `ORN-SP-10${String(i)}`, musteri: 'ORN-Musteri', kalem: 1 }])),
})));
// Siparişin özeti: geniş ekranda Gantt satırına, telefonda listedeki emre basınca açılır.
const ozetAc = async (kokpit: Locator, sira: number, telefon: boolean): Promise<Locator> => {
  await kokpit.locator(telefon ? `[data-liste-satir="S${String(sira)}"] > button` : `[data-satir="sp:sp:${String(900 + sira)}"] .tc-pyq-tablo-satir [data-sutun="fark"]`).click();
  const ozet = kokpit.getByRole('complementary', { name: `ORN-SP-10${String(sira)} özeti` });
  await expect(ozet).toBeVisible();
  return ozet;
};

test('Kokpit: tahta, sağ tıkla tut ve bırak, taslak, Geri ve Canlıya al, Matris; telefonda liste; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await temizOnizleme(page);
  const t = await taslakSunucusu(page);
  const { tasinan, alinan } = t;
  const onizleme: string[] = [];
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const id = q.get('isId') ?? '', S = Number(q.get('baslangic')), x = t.gorunum().ops[id];
    onizleme.push(id);
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: x ? [{ isId: id, tezgah: q.get('tezgah'), S, C: S + (x.C - x.S), eskiTezgah: x.m, eskiS: x.S, tur: 'tasinan' }] : [] });
  });
  // Plana alma: önizleme ilk adımı istenen yerde gösterir; komut taslakta emri plana koyar.
  await page.route('**/api/plan/planlama-calismasi/plana-al-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, S = Number(q.get('baslangic'));
    return json(r, { calismaSurumu: Number(q.get('calismaSurumu')), gecerli: true, ileti: null, isler: [{ isId: 'S4.a1', tezgah: q.get('tezgah'), S, C: S + 4 }], bitis: S + 4 });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  await tasma();
  const suzgec = kokpit.getByRole('group', { name: 'Durum süzgeci' });
  await expect(suzgec.getByRole('button', { name: /Geç/ })).toContainText('1');
  await expect(suzgec.getByRole('button', { name: /Plansız/ })).toContainText('1');

  // Sadeleştirme (3304 a): sorun turu ve plan iyileştirme araması üst şeritte yoktur.
  await expect(kokpit.getByRole('button', { name: 'Sorunları sırayla çöz' })).toHaveCount(0);
  await kokpit.getByRole('button', { name: 'Araçlar' }).click();
  await expect(kokpit.getByRole('menu', { name: 'Araçlar' }).locator('button', { hasText: 'Plan iyileştirme ara' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // Geç emrin "neden geç" satırı tahtası olmayan görünümde (Matris) emrin satırında yazar; Tezgâh görünümünde yazmaz (gecikme tahtada görünür).
  const kartlar = kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' });
  const neden = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' }).locator('[data-emir="S1"] [data-emir-neden]');
  await kartlar.locator('[data-kart="S1"]').click();
  await expect(kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' }).locator('[data-emir="S1"] [data-emir-ozet]')).toContainText('geç');
  await expect(neden).toHaveCount(0);
  await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Matris' }).click();
  await expect(neden).toContainText(/Neden geç: \d\. adım \(.+\) .+ tezgâhında .+ sıra bekliyor\./);
  await tasma();
  await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Tezgâh' }).click();
  await expect(neden).toHaveCount(0);
  await kartlar.locator('[data-kart="S4"]').click();

  if (bilgi.project.name === 'g360') {
    // Telefon: tahta yok, liste var. Tezgâh gözünde işler tezgâha göre toplanır; Sipariş gözünde emirler sıralanır.
    await expect(kokpit.locator('.tc-pyq-tahta')).toBeHidden();
    const grup = kokpit.getByRole('group', { name: 'Tezgâhlar ve işler' });
    await expect(grup.getByRole('heading', { name: /Yerleştirilecek/ })).toBeVisible();
    await expect(grup.getByRole('heading', { name: /T-01/ })).toBeVisible();
    await tasma();
    await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Sipariş' }).click();
    // Emre dokununca kartı seçilir; operasyona basınca taşınacak yerler listelenir ve Taşı taşır. Ayrıntı paneli açılmaz (3304 a).
    const liste = kokpit.getByRole('list', { name: 'Emirler' });
    await expect(liste.getByRole('button')).toHaveCount(4);
    await liste.getByRole('button', { name: /S1/ }).click();
    await expect(kokpit.getByRole('complementary')).toHaveCount(0);
    const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
    await bolum.locator('[data-adim="S1.a2"]').click();
    const yerler = bolum.getByRole('group', { name: 'Freze için taşınacak yerler' });
    await expect(yerler.getByRole('listitem').filter({ hasText: 'F-02' })).toContainText(/termine yetişir/);
    await tasma();
    await yerler.locator('[data-tasi-tezgah="M3"]').click();
    await expect.poll(() => tasinan().length).toBe(1);
    expect(tasinan()[0]).toMatchObject({ isId: 'S1.a2', tezgah: 'M3' });
    await expect(suzgec.getByRole('button', { name: /Geç/ })).toContainText('0');
    await tasma();
  } else {
    // Tahta (3365): iş basılıp sürüklenir, başka saate bırakılır; sürüklerken ve bırakınca önizleme sorulur, sonra iş taşı gider.
    const tahta = kokpit.locator('.tc-pyq-tahta');
    await tahta.evaluate((el) => { el.scrollTo({ left: 0 }); });
    const is = tahta.locator('[data-is="S2.a1"]');
    await expect(is).toBeVisible();
    await is.evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
    await is.click({ button: 'right' });
    // Sağ tık menüsünde tutma yoktur; Ayrıntı ve Planda böl (bölünemezse pasif, nedeni altında yazar).
    await expect(tahta.getByRole('menu').getByRole('menuitem')).toHaveText(['Ayrıntı', 'Planda böl']);
    if (bilgi.project.name === 'g1280') await page.screenshot({ path: '/tmp/tmiv2-ekran/3661-tahta-menu-g1280.png' });
    await page.keyboard.press('Escape');
    const kutu = await is.boundingBox();
    if (!kutu) throw new Error('iş görünmüyor');
    await page.mouse.move(kutu.x + 6, kutu.y + kutu.height / 2);
    await page.mouse.down();
    await page.mouse.move(kutu.x + kutu.width + 60, kutu.y + kutu.height / 2, { steps: 6 });
    await expect(tahta.getByText(/Bırakın: iş taşınır/)).toBeVisible();
    await expect(tahta.locator('.tc-pyq-hayalet')).toBeVisible();
    await page.mouse.up();
    // 3531 b: bırakılan taşıma onay bekler; Uygula yazar.
    // 3605: onay gövdede sabittir; ekranın altında, görünür alanın içinde durur.
    const onay = page.getByRole('group', { name: 'Taşımayı onayla' });
    await expect(onay).toBeVisible();
    const onayKutu = await onay.boundingBox();
    const gorunum = page.viewportSize();
    if (!onayKutu || !gorunum) throw new Error('onay görünmüyor');
    expect(onayKutu.y + onayKutu.height).toBeLessThanOrEqual(gorunum.height);
    expect(onayKutu.y + onayKutu.height).toBeGreaterThan(gorunum.height - 40);
    expect(onayKutu.x).toBeGreaterThanOrEqual(0);
    expect(onayKutu.x + onayKutu.width).toBeLessThanOrEqual(gorunum.width);
    if (process.env['RESIM_3605']) await page.screenshot({ path: `${process.env['RESIM_3605']}-${String(gorunum.width)}.png` });
    await onay.getByRole('button', { name: 'Uygula' }).click();
    await expect.poll(() => tasinan().length).toBe(1);
    expect(onizleme).toContain('S2.a1');
    expect(tasinan()[0]).toMatchObject({ isId: 'S2.a1', tezgah: 'M2' });
    expect(Number(tasinan()[0]?.['baslangic'])).toBeGreaterThan(32);
    // Taşıma taslağa yazılır, plan taslağın görünümünde yeniden dizilir. Geri taslağın değişiklik sayısını gösterir; geri alınınca taslak boşalır.
    await expect.poll(() => t.s.satirlar.map((x) => x.komut.tur)).toEqual(['tasi', 'diz']);
    expect(t.s.degerlendirme).toEqual([{ taslakSurumu: 1, istek: { tur: 'plan-uygula', isler: ['*'] } }]);
    const geri = kokpit.getByRole('group', { name: 'Geri ve İleri' }).getByRole('button', { name: /Geri/ });
    await expect(geri.locator('.tc-pyq-rozet')).toHaveText('1');
    // Canlıya alma tek kapıdadır (4838): sayı canlıya göre değişen iştir.
    await expect(kapi(kokpit)).toHaveText('Canlıya al · 1');
    await taslakVar(kokpit);
    await tasma();
    await geri.click();
    await expect(kapi(kokpit)).toHaveText('Canlı · sürüm 3');
    await expect(geri.locator('.tc-pyq-rozet')).toHaveCount(0);

    // Space imlecin altındaki işi tutar, Esc vazgeçer.
    await tahta.locator('[data-is="S3.a1"]').hover();
    await page.keyboard.press('Space');
    await expect(tahta.getByText(/Bırakmak için tıklayın/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tahta.getByText(/Bırakmak için tıklayın/)).toBeHidden();

    // Ölçek (dilim 3c, G): Ay'da tezgâh satırı gün gün doluluk hücresidir, iş kutusu yok; Yıl'da haftalık yük hücreleri, hücre haftasına (Ay) iner.
    const olcek = kokpit.getByRole('group', { name: 'Ölçek' });
    await olcek.getByRole('button', { name: 'Ay' }).click();
    await expect(tahta.locator('[data-satir="M1"] .tc-pyq-gunhucre').first()).toBeVisible();
    await expect(tahta.locator('[data-satir="M1"] .tc-pyq-is')).toHaveCount(0);
    await tasma();
    await olcek.getByRole('button', { name: 'Yıl' }).click();
    await expect(tahta.locator('.tc-pyq-hucre').first()).toBeVisible();
    await tahta.locator('[data-satir="M1"] .tc-pyq-hucre:not(:disabled)').first().click();
    await expect(olcek.getByRole('button', { name: 'Ay', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await olcek.getByRole('button', { name: '3 gün' }).click();
  }

  // Matris: yük ve emirler tek ekranda. Tıklama sayfa değiştirmez ve panel açmaz: emir ve adım seçilir; yük hücresi emirleri süzer.
  const goz = kokpit.getByRole('group', { name: 'Görünüm' });
  await goz.getByRole('button', { name: 'Matris' }).click();
  const duzen = kokpit.getByRole('group', { name: 'Düzen' });
  await expect(duzen.getByRole('button', { name: bilgi.project.name === 'g360' ? 'Yan yana' : 'Akış' })).toHaveAttribute('aria-pressed', 'true');
  await expect(kokpit.locator('.tc-pyq-ozet')).toContainText(/emir geç|Geç emir yok/);
  await duzen.getByRole('button', { name: 'Akış' }).click();
  const akis = kokpit.getByRole('region', { name: 'Tezgâh yükü ve emirler, gün gün' });
  await expect(akis.locator('tbody tr[data-emir]')).toHaveCount(4);
  await expect(akis.locator('thead tr').first().getByRole('columnheader')).toHaveCount(15);
  await tasma();
  await akis.locator('[data-hucre="S3.a1"]').first().click();
  await expect(goz.getByRole('button', { name: 'Matris' })).toHaveAttribute('aria-pressed', 'true');
  await expect(kokpit.getByRole('complementary')).toHaveCount(0);
  await expect(akis.locator('tbody tr[data-emir="S3"]')).toHaveAttribute('data-sec', '');
  await expect(akis.locator('tbody tr[data-emir="S3"]')).toBeInViewport();
  // Seçili emrin geçtiği tezgâh-gün yükte çerçevelidir; o hücre emirleri süzer, süzgeç kalkınca hepsi döner.
  const izli = akis.locator('tr[data-yuk-satiri] td[data-iz] button').first();
  await expect(izli).toBeVisible();
  await izli.click();
  await expect(kokpit.locator('.tc-pyq-suz')).toContainText('süzgeci');
  await expect(akis.locator('tbody tr[data-emir="S3"]')).toBeVisible();
  await expect(akis.locator('tbody tr[data-emir="S4"]')).toHaveCount(0);
  await tasma();
  await kokpit.getByRole('button', { name: 'Süzgeci kaldır' }).click();
  await expect(akis.locator('tbody tr[data-emir]')).toHaveCount(4);
  await duzen.getByRole('button', { name: 'Yan yana' }).click();
  const matris = kokpit.getByRole('region', { name: 'Emir × adım matrisi' });
  await expect(matris.getByRole('row')).toHaveCount(5);
  await expect(matris.locator('tr[data-emir="S4"]')).toContainText('plansız');
  await expect(kokpit.getByRole('region', { name: 'Tezgâh × gün yükü' }).getByRole('columnheader')).toHaveCount(15);
  await expect(matris.locator('[data-hucre="S3.a1"]')).toHaveAttribute('aria-pressed', 'true');
  await tasma();
  if (bilgi.project.name !== 'g360') await goz.getByRole('button', { name: 'Tezgâh' }).click();
  if (bilgi.project.name !== 'g360') {
    // Seçili iş ok tuşuyla yarım saat kayar; her basış bir taşımadır.
    const n = tasinan().length, eski = t.gorunum().ops['S3.a1']?.S ?? 0;
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => tasinan().length).toBe(n + 1);
    expect(tasinan()[n]).toMatchObject({ isId: 'S3.a1', baslangic: eski - 0.5 });
    // Yazma bitince taslakta bekleyen taşıma kalmaz (3365: yazılırken gelen taşıma sıraya girer, geri çevrilmez).
    await expect(kokpit.locator('[data-yayin-kapisi]').getByRole('status')).toHaveCount(0);
  }

  // Plana alma. Geniş ekranda tepsideki emir basılıp sürüklenir ve ilk adımının aday tezgâhına bırakılır; ötekilerde emrin kartı seçilir ve
  // operasyonun boş yer listesinden yerleştirilir. İkisi de aynı komuta gider; Plansız sayısı düşer.
  if (bilgi.project.name === 'g1280') {
    await page.keyboard.press('Escape');
    const tahta = kokpit.locator('.tc-pyq-tahta');
    await tahta.evaluate((el) => { el.scrollTo({ left: 0 }); });
    // Tepsideki emir de basılıp tezgâh satırına sürüklenir (3365). Fare olayı yalnız görünen alanda olur: önce satır görünür kılınır.
    await tahta.locator('[data-satir="M2"]').scrollIntoViewIfNeeded();
    await tahta.locator('[data-fis="S4"]').scrollIntoViewIfNeeded();
    const fis = await tahta.locator('[data-fis="S4"]').boundingBox();
    if (!fis) throw new Error('emir görünmüyor');
    await page.mouse.move(fis.x + fis.width / 2, fis.y + fis.height / 2);
    await page.mouse.down();
    const alan = await tahta.locator('[data-satir="M2"] .tc-pyq-alan').boundingBox();
    if (!alan) throw new Error('satır görünmüyor');
    await page.mouse.move(alan.x + 420, alan.y + alan.height / 2, { steps: 6 });
    await expect(tahta.getByText(/Bırakın: iş taşınır/)).toBeVisible();
    await expect(tahta.locator('[data-satir="M3"]')).toHaveAttribute('data-aday', 'hayir');
    await expect(tahta.locator('[data-satir="M2"] .tc-pyq-hayalet')).toContainText('planla');
    await page.mouse.up();
    await expect.poll(() => alinan().length).toBe(1);
    expect(alinan()[0]).toMatchObject({ emirId: 'S4', tezgah: 'M2' });
  } else {
    await kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' }).locator('[data-kart="S4"]').click();
    const yerler = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' }).getByRole('group', { name: 'Torna için boş yerler' });
    await tasma();
    await yerler.getByRole('listitem').filter({ hasText: 'T-01' }).getByRole('button', { name: 'Yerleştir' }).click();
    await expect.poll(() => alinan().length).toBe(1);
    expect(alinan()[0]).toMatchObject({ emirId: 'S4', tezgah: 'M1' });
    // Sonuç bildirimle yazar; sayfa yerinde kalır.
    await expect(page.getByText('Emir yerleştirildi; Geri al ile alınır.')).toBeVisible();
  }
  await expect(suzgec.getByRole('button', { name: /Plansız/ })).toContainText('0');

  // Kapı şeridi açar, hiçbir şey yazmaz; Canlıya al taslağı ortak plana ve canlıya tek işlemde geçirir, sonra gönderilecek bir şey kalmaz (4838).
  await tasma();
  await kapi(kokpit).click();
  const serit = serit4838(kokpit);
  await expect(serit.getByRole('heading', { name: /iş değişiyor$/ })).toBeVisible();
  await expect(serit.getByRole('region', { name: 'Taşıdıklarınız' }).getByRole('listitem').first()).toBeVisible();
  expect(t.s.canliyaAlinan).toEqual([]);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4838-serit-${bilgi.project.name}.png` });
  await serit.getByRole('button', { name: 'Canlıya al', exact: true }).click();
  await expect(serit.getByText('Plan canlıda', { exact: true })).toBeVisible();
  await expect(serit.getByRole('button', { name: 'Canlıya al', exact: true })).toHaveCount(0);
  // Çalışma ve fark arkadan yeniden okunurken düğme geri gelmez.
  await page.waitForTimeout(3500);
  await expect(serit.getByText('Plan canlıda', { exact: true })).toBeVisible();
  await expect(serit.getByRole('button', { name: 'Canlıya al', exact: true })).toHaveCount(0);
  expect(t.s.canliyaAlinan).toHaveLength(1);
  expect(t.s.canliyaAlinan[0]).toMatchObject({ calismaSurumu: 1, planSurumu: 3, taslak: { surum: expect.any(Number) as unknown } });
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4838-canlida-${bilgi.project.name}.png` });
  await page.keyboard.press('Escape');
  await expect(serit).toHaveCount(0);
  await expect(kapi(kokpit)).toHaveText('Canlı · sürüm 4');

  await tasma();
  expect(ag.hatalar).toEqual([]);
  // gonderme-onizlemesi POST'tur ama yazdıklarını ara noktaya geri alır (3669 TK-07); kayıt bırakmaz.
  expect(ag.yazmalar.every((y) => /plan\/taslagim\/|duzenleyen|gonderme-onizlemesi|canliya-al/.test(y))).toBe(true);
});

// Tezgâh çoksa yük şeridi emirleri ilk ekrandan itmesin: her genişlikte yalnız dolu tezgâhlar görünür, düğme hepsini açar.
test('Kokpit Matris: tezgâh çoksa yük şeridinde yalnız dolu tezgâhlar, düğmeyle hepsi', async ({ page, ac, ag }) => {
  const c = calisma({ ...ILK }, {});
  const yedek = Array.from({ length: 9 }, (_, i) => ({ id: `Y${String(i + 1)}`, kod: `Y-0${String(i + 1)}`, ad: `Deneme yedek ${String(i + 1)}` }));
  c.D.tezgahlar = [...c.D.tezgahlar, ...yedek];
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: c, surum: 1 }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Matris' }).click();
  const satir = kokpit.locator('tr[data-yuk-satiri]');
  await expect(satir).toHaveCount(12);
  // Uydurma veride hiçbir tezgâh günü %85'e varmaz: kapalıyken şeritte satır görünmez, emirler hemen başlıktan sonra gelir.
  await expect(satir.filter({ visible: true })).toHaveCount(0);
  await expect(kokpit.locator('tr[data-emir]').first()).toBeVisible();
  const dugme = kokpit.getByRole('button', { name: 'Dolu tezgâhlar' });
  await dugme.click();
  await expect(kokpit.getByRole('button', { name: 'Tüm tezgâhlar' })).toHaveAttribute('aria-pressed', 'true');
  await expect(satir.filter({ visible: true })).toHaveCount(12);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// Kart 3282 (dilim 1a), 3317 a: Planlama Kokpit'le açılır; saha olayı şeritteki listede görünür, plansız emrin kartını seçer ve boş yerleri
// açar. Canlıya al, şeridi Kokpit'in üstünde açar; Kokpit görünür kalır. Sayfa hiçbir adımda yatay taşmaz.
test('Kokpit 3282: /plan Kokpit\'i açar; saha olayı şeritteki listede; plansız emir kartı seçili gelir; Canlıya al şeridi Kokpit\'in üstünde açar (değişenler, kontrol, geçmiş; geri düğmesi kapatır); yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await temizOnizleme(page);
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma({ ...ILK }, {}), surum: 1 }));
  // Canlıda S1'in ikinci adımı başka tezgâhta, S3 bir gün önce.
  await page.route('**/api/plan/planlama-calismasi/canli-farki?*', (r) => json(r, canliFarki({ ...ILK, 'S1.a2': { ...ILK['S1.a2']!, m: 'M3' }, 'S3.a1': { ...ILK['S3.a1']!, S: 12 } }, ILK, { planSurumu: 3, calismaSurumu: 1, taslakSurumu: null, komut: 0 })));
  await page.route('**/api/plan/surum', (r) => json(r, {
    planSurumu: 3, sonCanliyaAlma: { zaman: '2026-10-19T05:00:00Z', kisi: 'ORN-Mudur' },
    bayat: { bayat: true, sonCanliyaAlma: '2026-10-19T05:00:00Z', olaylar: [{ neden: 'durus', zaman: '2026-10-19T06:00:00Z', uretimEmriId: null, emirNo: null, makineId: 1, makineKod: 'F-01' }] },
  }));
  await page.route('**/api/plan/planlama-calismasi/plana-al-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, S = Number(q.get('baslangic'));
    return json(r, { calismaSurumu: 1, gecerli: true, ileti: null, isler: [{ isId: 'S4.a1', tezgah: q.get('tezgah'), S, C: S + 4 }], bitis: S + 4 });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  // 3317 a: Gelenler ve "Tümü" yoktur; saha olayı plan şeridindeki özet ve listede durur. Emre bağlanamayan olayda (tezgâh arızası) "Göster"
  // yoktur. Plansız emir kartın kendisidir: yerleşmesi eksik ilk kart seçili gelir.
  const serit = kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' });
  await expect(serit.getByRole('button', { name: /Tümü/ })).toHaveCount(0);
  const ozet = page.locator('[data-degisiklik-ozeti]');
  await expect(ozet).toContainText('1 değişiklik');
  await ozet.getByRole('button', { name: 'Değişiklikleri aç' }).click();
  const liste = page.getByRole('region', { name: 'Planı etkileyen değişiklikler' });
  await expect(liste.getByRole('region', { name: 'Sahada oldu' }).getByRole('listitem')).toContainText('Duruş: F-01');
  await expect(liste.getByRole('button', { name: 'Emre git' })).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3282-kokpit-${bilgi.project.name}.png` });
  await ozet.getByRole('button', { name: 'Değişiklikleri kapat' }).click();
  await expect(liste).toHaveCount(0);
  await expect(serit.locator('[data-kart="S4"]')).toHaveAttribute('aria-pressed', 'true');
  const s4 = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
  await expect(s4.locator('[data-adim="S4.a1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(s4.getByRole('group', { name: 'Torna için boş yerler' }).getByRole('listitem').first()).toBeVisible();
  await kapi(kokpit).click();
  // 4838: şerit üst çubuğun altında açılır, adrestedir; tahta görünür kalır, sekme yoktur, karar tek düğmeyledir.
  const yayin = serit4838(kokpit);
  await expect(yayin).toBeInViewport();
  await expect(page).toHaveURL(/[?&]sayfa=onay/);
  await expect(kokpit.locator('.tc-pyq-ust')).toBeVisible();
  await expect(serit).toBeVisible();
  await expect(kokpit.getByRole('tab')).toHaveCount(0);
  await expect(yayin.getByRole('heading', { name: '2 iş değişiyor' })).toBeVisible();
  await expect(yayin.locator('.ypn-liste > li')).toHaveCount(2);
  await expect(yayin.getByRole('button', { name: 'Geçmiş' })).toBeVisible();
  await expect(yayin.getByRole('button', { name: 'Canlıya al', exact: true })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4838-planim-${bilgi.project.name}.png`, fullPage: true });
  // Kapat, Esc ve tarayıcının geri düğmesi şeridi kapatır; ileri yeniden açar.
  await yayin.getByRole('button', { name: 'Kapat' }).click();
  await expect(yayin).toHaveCount(0);
  await expect(page).not.toHaveURL(/sayfa=onay/);
  await kapi(kokpit).click();
  await expect(yayin).toBeVisible();
  await page.goBack();
  await expect(yayin).toHaveCount(0);
  await page.goForward();
  await expect(yayin).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(yayin).toHaveCount(0);
  await expect(serit).toBeVisible();
  expect(ag.hatalar).toEqual([]);
});

// Kart 3335 a: 4 saat kuralı canlıya almayı gerekçe isteyerek geri çevirince pencere açılmaz; neden karar düğmesinin altında yazar, zorunlu
// gerekçe alanı açılır ve boşken karar düğmeleri kapalıdır. Onayda bekleyen plan aynı şeritte açılır. Veriler uydurmadır.
test('Kokpit 3335: 4 saat kuralı reddedince karar alanı zorunlu gerekçe olur, yazılınca komut gerekçeyle gider; onay bekleyen plan aynı şeritte; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await temizOnizleme(page);
  const c = calisma({ ...ILK }, {});
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: { ...c, plan: { ...c.plan, kim: 'ORN-Planlamaci', zaman: Date.parse('2026-10-19T06:30:00+03:00') } }, surum: 1 }));
  const bekleyen = {
    id: 7, ad: 'ORN-Onay plani', aciklama: null, durum: 'onayda', acan: 'ORN-Planlamaci', benim: false, acilma: '2026-10-19T03:00:00Z', surum: 1, tabanPlanSurumu: 3, canliDegisti: false,
    gostergeler: null, degisiklikler: [], etki: null, bekleyenler: [], onay: null, yapabilir: { onayaGonder: false, onaydanCek: false, geriGonder: true, canliyaAl: true },
  };
  await page.route('**/api/plan/senaryolar', (r) => json(r, { canli: null, canliSurum: 3, senaryolar: [bekleyen] }));
  await page.route('**/api/plan/planlama-calismasi/canli-farki?*', (r) => json(r, canliFarki({ ...ILK, 'S1.a2': { ...ILK['S1.a2']!, m: 'M3' }, 'S3.a1': { ...ILK['S3.a1']!, S: 12 } }, ILK, { planSurumu: 3, calismaSurumu: 1, taslakSurumu: null, komut: 0 })));
  const govdeler: Record<string, unknown>[] = [];
  await page.route('**/api/plan/planlama-calismasi/canliya-al', (r) => {
    govdeler.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'S1 Torna 4 saatten kısa sürede başlayacak; gerekçe yazın.', ayrinti: { neden: 'dort-saat', gerekceIle: true } } });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?sayfa=onay');
  const kokpit = page.locator('.tc-pyq');
  const yayin = serit4838(kokpit);
  await expect(yayin).toBeVisible({ timeout: 20_000 });
  const canliyaAl = yayin.getByRole('button', { name: 'Canlıya al', exact: true });
  await canliyaAl.click();
  const alan = yayin.getByRole('textbox', { name: /^Gerekçe \(zorunlu: 4 saat kuralı/ });
  await expect(alan).toBeVisible();
  await expect(alan).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(yayin.locator('.ypn-gerekce').getByText('4 saatten kısa sürede başlayacak', { exact: false })).toBeVisible();
  await expect(yayin.getByText('Gerekçe yazınca açılır.')).toBeVisible();
  await expect(canliyaAl).toBeDisabled();
  await expect(yayin.getByRole('button', { name: 'Onaya gönder' })).toBeDisabled();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await alan.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4838-gerekce-${bilgi.project.name}.png` });
  await alan.fill('Deneme: acil sevkiyat');
  await expect(yayin.getByText('Gerekçe yazınca açılır.')).toHaveCount(0);
  await canliyaAl.click();
  await expect.poll(() => govdeler.length).toBe(2);
  expect(govdeler[1]).toMatchObject({ dortSaatGerekcesi: 'Deneme: acil sevkiyat' });
  // Onayda bekleyen plan aynı şeritte açılır; karar düğmeleri oradadır, geri düğmesi kişinin planına döner.
  await yayin.getByRole('list', { name: 'Onay bekleyen ve kayıtlı planlar' }).getByRole('button').click();
  await expect(yayin.getByRole('heading', { name: 'ORN-Onay plani' })).toBeVisible();
  await expect(yayin.getByText('Onay bekliyor', { exact: true })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4838-bekleyen-${bilgi.project.name}.png`, fullPage: true });
  await yayin.getByRole('button', { name: 'Planıma dön' }).click();
  await expect(canliyaAl).toBeVisible();
  // Beklenen: 4 saat reddi (409) ve uydurma onay planının sunucuda olmayan ayrıntısı (404).
  expect(ag.hatalar.filter((h) => !/409|404 GET \/api\/plan(\/motor-ayarlari)?\?taslak=7$|404 \(Not Found\)/.test(h))).toEqual([]);
});

// Kart 3297 a (A2): gövde yukarıdan aşağı akar: 1 emir kartları sırasıyla, 2 seçilen kartın operasyonları, 3 tam genişlik tahta. Plansız emirde
// adım seçilidir; tahtada o adımı yapabilen tezgâhlar öne çıkar ve boş yerler basılabilir çerçevedir (telefonda liste). Seçimler ekranda
// birikir; son tezgâh adımı seçilince emir tek değişiklik olarak taslağa yazılır. S4 burada iki adımlıdır (Torna: T-01, F-01; Freze: F-01, F-02).
test('Kokpit 3297: yukarıdan aşağı düzen; kart, adım ve boş yere basarak yerleştirme; tahta tam genişlik; telefonda boş yer listesi; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const c = calisma({ ...ILK }, {});
  c.D.urunler = [...c.D.urunler, { id: 'U3', ad: 'Deneme govde', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }] }, { k: 'a2', ad: 'Freze', bag: [['a1', 'FS']], tezgahlar: [{ id: 'M2', cevrim: 60 }, { id: 'M3', cevrim: 60 }] }] }];
  c.D.siparisler = c.D.siparisler.map((x) => (x.id === 'S4' ? { ...x, urun: 'U3' } : x));
  const t = await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: plan(d.ops) }));
  // Önizleme: ilk adım istenen tezgâhta (T-01'de 20, F-01'de 24 saatinde boş), ikinci adım seçilen tezgâhta ilk adımdan sonra.
  await page.route('**/api/plan/planlama-calismasi/plana-al-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, tezgah = q.get('tezgah') ?? '';
    const sec = (JSON.parse(q.get('adimlar') ?? '[]') as { isId: string; tezgah?: string }[])[0];
    const S = tezgah === 'M1' ? 20 : 24, iki = sec?.tezgah ?? 'M2', S2 = S + 4 + (iki === 'M3' ? 2 : 6);
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: [{ isId: 'S4.a1', tezgah, S, C: S + 4 }, { isId: 'S4.a2', tezgah: iki, S: S2, C: S2 + 4 }], bitis: S2 + 4 });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const telefon = bilgi.project.name === 'g360';

  // Üç bölüm bu sırayla alt alta; yan sütun yok. Yerleşmesi eksik ilk kart (S4) seçili açılır.
  await expect(kokpit.locator('.tc-pyq-ana > section')).toHaveCount(3);
  const ust = await kokpit.locator('.tc-pyq-ana > section').evaluateAll((l) => l.map((x) => [x.getAttribute('aria-label'), Math.round(x.getBoundingClientRect().top)] as const));
  expect(ust.map((x) => x[0])).toEqual(['Siparişler, sırasıyla', 'Emirler ve operasyonlar', 'Tezgâhlar']);
  expect(ust[0]![1] < ust[1]![1] && ust[1]![1] < ust[2]![1]).toBe(true);
  const serit = kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' });
  await expect(serit.locator('[data-kart="S4"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(serit.locator('[data-kart="S4"]')).toContainText('0 / 2 operasyon yerleşti');
  const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
  const torna = bolum.locator('[data-adim="S4.a1"]'), freze = bolum.locator('[data-adim="S4.a2"]');
  await expect(torna).toHaveAttribute('aria-pressed', 'true');
  await expect(bolum.locator('[data-adim-satir="S4.a1"]')).toContainText('Yerleşmedi');
  const yerler = bolum.getByRole('group', { name: 'Torna için boş yerler' });
  await expect(yerler.getByRole('listitem')).toHaveCount(2);
  await expect(yerler.getByRole('listitem').first()).toContainText(/T-01.*En erken biten yer/s);
  await tasma();
  if (!telefon) {
    // Tahta gövdenin tam genişliğindedir; yalnız Torna'yı yapabilen satırlar öne çıkar, boş yerler tahtada çerçevedir.
    const tahta = kokpit.locator('.tc-pyq-tahta');
    const tk = await tahta.boundingBox(), gk = await kokpit.locator('.tc-pyq-govde').boundingBox();
    expect(tk && gk && tk.width >= gk.width - 40).toBe(true);
    await expect(tahta.locator('[data-satir="M1"]')).toHaveAttribute('data-aday', 'evet');
    await expect(tahta.locator('[data-satir="M3"]')).toHaveAttribute('data-aday', 'hayir');
    await expect(tahta.locator('[data-bos-yer]')).toHaveCount(2);
    await expect(tahta.locator('[data-bos-yer="M1"]')).toHaveAttribute('data-ilk', '');
    await page.screenshot({ path: `/tmp/tmiv2-ekran/3297-duzen-${bilgi.project.name}.png`, fullPage: true });
    await tahta.locator('[data-bos-yer="M1"]').click();
  } else {
    await expect(kokpit.locator('.tc-pyq-tahta')).toBeHidden();
    await page.screenshot({ path: `/tmp/tmiv2-ekran/3297-duzen-${bilgi.project.name}.png`, fullPage: true });
    await yerler.getByRole('button', { name: 'Yerleştir' }).first().click();
  }
  // İlk seçim ekranda birikir, taslağa yazılmaz; sıradaki adım kendiliğinden seçilir.
  await expect(bolum.getByRole('combobox', { name: 'Torna tezgâhı' })).toHaveValue('M1');
  await expect(freze).toHaveAttribute('aria-pressed', 'true');
  expect(t.alinan()).toEqual([]);
  const yerler2 = bolum.getByRole('group', { name: 'Freze için boş yerler' });
  await expect(yerler2.getByRole('listitem')).toHaveCount(2);
  await expect(yerler2.getByRole('listitem').first()).toContainText(/F-02.*En erken biten yer/s);
  await tasma();
  if (!telefon) await kokpit.locator('.tc-pyq-tahta [data-bos-yer="M3"]').click();
  else await yerler2.getByRole('button', { name: 'Yerleştir' }).first().click();
  // Son adımla emir tek değişiklik olarak taslağa yazılır: ilk adım T-01'de, ikinci adım F-02'de.
  await expect.poll(() => t.alinan().length).toBe(1);
  expect(t.alinan()[0]).toMatchObject({ tur: 'plana-al', emirId: 'S4', tezgah: 'M1', adimlar: [{ isId: 'S4.a2', tezgah: 'M3' }] });
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// Kart 3318 a (1. dilim): operasyonlar tablodadır; yerleşecek tezgâh ve saat satırda girilir. Seçim ekranda birikir, sonucu sunucuya sorulup
// satırda öngörü olarak görünür; "İleriye yerleştir" emri tek değişiklik olarak taslağa yazar. Uymayan seçimin nedeni satırda yazar.
// Önizleme uydurmadır: ilk adım istenen tezgâh ve saatte, ikinci adım ondan 6 saat sonra; F-02'de (M3) ilk adım reddedilir.
test('Kokpit 3318: operasyon tablosu; satırda tezgâh ve saat girişi, öngörü, uymayan seçimin nedeni, "İleriye yerleştir"; Akış görünümü; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const c = calisma({ ...ILK }, {});
  c.D.urunler = [...c.D.urunler, { id: 'U3', ad: 'Deneme govde', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }, { id: 'M3', cevrim: 60 }] }, { k: 'a2', ad: 'Freze', bag: [['a1', 'FS']], tezgahlar: [{ id: 'M2', cevrim: 60 }, { id: 'M3', cevrim: 60 }] }] }];
  c.D.siparisler = c.D.siparisler.map((x) => (x.id === 'S4' ? { ...x, urun: 'U3' } : x));
  const t = await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: plan(d.ops) }));
  await page.route('**/api/plan/planlama-calismasi/plana-al-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, tezgah = q.get('tezgah') ?? '', S = Number(q.get('baslangic'));
    const sec = (JSON.parse(q.get('adimlar') ?? '[]') as { isId: string; tezgah?: string }[])[0];
    if (tezgah === 'M3') return json(r, { calismaSurumu: t.s.surum, gecerli: false, ileti: 'Deneme: bu tezgâh o saatte dolu.', isler: [], bitis: null });
    const iki = sec?.tezgah ?? 'M2';
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: [{ isId: 'S4.a1', tezgah, S, C: S + 4 }, { isId: 'S4.a2', tezgah: iki, S: S + 10, C: S + 14 }], bitis: S + 14 });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const telefon = bilgi.project.name === 'g360';
  const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
  const satir = (id: string) => bolum.locator(`[data-adim-satir="${id}"]`);
  await expect(bolum.getByRole('group', { name: 'Operasyon görünümü' }).getByRole('button', { name: 'Tablo' })).toHaveAttribute('aria-pressed', 'true');
  await expect(satir('S4.a1')).toContainText('Yerleşmedi');
  // Sistemin öngörüsü yazılmadan satırda görünür.
  await expect(satir('S4.a1').locator('[data-ongoru]').first()).toContainText('öngörü');
  const tezgah = bolum.getByRole('combobox', { name: 'Torna tezgâhı' }), saat = bolum.getByLabel('Torna başlangıcı');
  await expect(tezgah).toHaveValue('');
  if (telefon) for (const a of [tezgah, saat]) expect((await a.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  // Telefonda tarih ve saat alanı tam satırdır (yarım sütunda saat kesiliyordu).
  if (telefon) expect((await saat.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(250);
  await tasma();

  // Uymayan seçim: neden satırda, yazma düğmesi kapalı.
  await tezgah.selectOption('M3');
  await expect(bolum.locator('[data-satir-notu="S4.a1"]').getByRole('alert')).toHaveText('Deneme: bu tezgâh o saatte dolu.');
  await expect(bolum.getByRole('button', { name: 'İleriye yerleştir' })).toBeDisabled();
  // Not satırı tablonun sütunlarını kaydırmaz: hata varken de operasyon sütunu yerinde, not bölümün genişliğine yayılır.
  if (!telefon && bilgi.project.name === 'g1280') {
    const not = await bolum.locator('[data-satir-notu="S4.a1"] td').boundingBox(), govde = await bolum.locator('table').first().boundingBox();
    expect(not && govde && not.width >= govde.width - 2).toBe(true);
  }
  await expect(tezgah).toHaveAttribute('aria-invalid', 'true');
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3318-hata-${bilgi.project.name}.png`, fullPage: true });

  // Tezgâh ve saat satırda girilir; ikinci adımın tezgâhı da seçilir. Hiçbiri kendiliğinden taslağa yazılmaz.
  await tezgah.selectOption('M2');
  await saat.fill('2026-10-20T08:00');
  await bolum.getByRole('combobox', { name: 'Freze tezgâhı' }).selectOption('M3');
  await expect(bolum.locator('[data-satir-notu]')).toHaveCount(0);
  // Satırın bütün hücreleri bölümün içindedir (dar ekranda sütun kırpılmaz).
  const kutu = await bolum.boundingBox();
  for (const h of await satir('S4.a1').locator('td:visible').all()) { const k = await h.boundingBox(); expect(k && kutu && k.x + k.width <= kutu.x + kutu.width + 1).toBe(true); }
  expect((await tezgah.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(96);
  await expect(satir('S4.a2').locator('[data-ongoru]').first()).toContainText('öngörü F-02 · 20.10');
  expect(t.alinan()).toEqual([]);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3318-tablo-${bilgi.project.name}.png`, fullPage: true });
  await bolum.getByRole('button', { name: 'İleriye yerleştir' }).click();
  await expect.poll(() => t.alinan().length).toBe(1);
  expect(t.alinan()[0]).toMatchObject({ tur: 'plana-al', emirId: 'S4', tezgah: 'M2', baslangic: 32, adimlar: [{ isId: 'S4.a2', tezgah: 'M3' }] });

  // Akış görünümü eski kutuları verir; tablo kalkar.
  await bolum.getByRole('group', { name: 'Operasyon görünümü' }).getByRole('button', { name: 'Akış' }).click();
  await expect(bolum.locator('table')).toHaveCount(0);
  await expect(bolum.locator('.tc-pyq-rota').first()).toBeVisible();
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// Kart 3318 a (2. dilim): toplu yerleştirme. "Teslimden geriye yerleştir" emri termine yetişen en geç yere alır: önce onay penceresi, sonra
// taslağa iki değişiklik (emrin yönü ve plana alma). Önizleme uydurmadır: ilk adım istenen saatte; emir T-01'de başlarsa 14, F-01'de başlarsa 400
// saat sonra biter (F-01'de termine sığmaz).
test('Kokpit 3318-2: "Teslimden geriye yerleştir" onay sorar, emrin yönünü geriye çevirip termine yetişen en geç yere alır; sığmayan emir yazılmaz; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const c = calisma({ ...ILK }, {});
  c.D.urunler = [...c.D.urunler, { id: 'U3', ad: 'Deneme govde', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }] }, { k: 'a2', ad: 'Freze', bag: [['a1', 'FS']], tezgahlar: [{ id: 'M3', cevrim: 60 }] }] }];
  c.D.siparisler = c.D.siparisler.map((x) => (x.id === 'S4' ? { ...x, urun: 'U3' } : x));
  const t = await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: plan(d.ops) }));
  await page.route('**/api/plan/planlama-calismasi/plana-al-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, tezgah = q.get('tezgah') ?? '', S = Number(q.get('baslangic')), sure = tezgah === 'M2' ? 400 : 14;
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: [{ isId: 'S4.a1', tezgah, S, C: S + 4 }, { isId: 'S4.a2', tezgah: 'M3', S: S + sure - 4, C: S + sure }], bitis: S + sure });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
  const geri = bolum.getByRole('button', { name: 'Teslimden geriye yerleştir' });
  await expect(bolum.getByRole('button', { name: 'İleriye yerleştir' })).toBeEnabled();
  await expect(geri).toBeEnabled();
  await expect(bolum.locator('[data-toplu-emir]')).toHaveText('S4 için:');
  if (bilgi.project.name === 'g360') expect((await geri.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await tasma();

  // Sığmayan emir: F-01'de en erken yerleşim de termini (28.10 17:00) geçer; yazılmaz, neden yazılır.
  await bolum.getByRole('combobox', { name: 'Torna tezgâhı' }).selectOption('M2');
  await geri.click();
  await expect(bolum.getByRole('alert')).toContainText('Teslimden geriye sığmıyor');
  expect(t.s.komutlar).toEqual([]);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3318-2-sigmaz-${bilgi.project.name}.png`, fullPage: true });

  // Sığan emir (sistemin seçtiği T-01): termin planın 233. saati, emir 14 saat sürer; en geç başlangıç 219 (28.10 03:00).
  await bolum.getByRole('button', { name: 'Seçimleri sil' }).click();
  await expect(geri).toBeEnabled();
  await geri.click();
  const pencere = page.getByRole('dialog', { name: 'Teslimden geriye yerleştir' });
  await expect(pencere).toContainText('ilk operasyon T-01 tezgâhında 28.10');
  await expect(pencere).toContainText('öngörüye göre emir 28.10');
  await expect(pencere).toContainText('Emrin yönü "Teslimden geriye" olur.');
  expect(t.s.komutlar).toEqual([]);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3318-2-onay-${bilgi.project.name}.png`, fullPage: true });
  await pencere.getByRole('button', { name: 'Yerleştir' }).click();
  await expect.poll(() => t.alinan().length).toBe(1);
  expect(t.s.komutlar).toMatchObject([{ tur: 'yon', emirId: 'S4', yon: 'geri' }, { tur: 'plana-al', emirId: 'S4', tezgah: 'M1', baslangic: 219 }]);
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// Kart 3335 a, dilim 2b: "Geride kalanları yeniden planla (N)". Saat 12:00: S1'in Torna adımı 08:00'de başlayacaktı, başlamadı.
test('Kokpit 3335-2b: Planla menüsünde geride kalanları yeniden planla; sayı geride emir sayısı, komut taslağa yazılır ve Geri alır; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T12:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible().catch(() => false)) await karsilama.click();
  const dugme = kokpit.getByRole('button', { name: 'Plan', exact: true });
  await expect(dugme).toBeEnabled();
  await dugme.click();
  const menu = kokpit.getByRole('menu', { name: 'Plan' });
  await menu.getByRole('button', { name: 'Seçili sipariş ve plan ayarları' }).click();
  const geride = menu.getByRole('menuitem', { name: /Geride kalanları baştan kur \(1\)/ });
  await expect(geride).toBeEnabled();
  await expect(geride).toContainText('şimdiden sonraya dizilir');
  // Bütün plan dört ana seçenektedir (4662: Geride kalanları baştan kur ana bölümde); seçili siparişin işleri ikinci bölümdedir (3414).
  await expect(menu.getByRole('menuitem').filter({ hasText: /aştan kur/ })).toHaveText([/Baştan kur…/, /Geride kalanları baştan kur/, /Seçili siparişi baştan kur/]);
  const kutu = await menu.boundingBox(), gen = page.viewportSize()!.width;
  expect(kutu!.x).toBeGreaterThanOrEqual(0);
  expect(kutu!.x + kutu!.width).toBeLessThanOrEqual(gen + 1);
  if (bilgi.project.name === 'g360') expect((await geride.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await geride.scrollIntoViewIfNeeded();
  await expect(geride).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-2b-menu-${bilgi.project.name}.png` });
  await geride.click();
  await expect(menu).toHaveCount(0);
  await expect.poll(() => t.s.satirlar.map((x) => x.komut.tur)).toEqual(['yeniden-planla', 'diz']);
  expect(t.s.komutlar).toEqual([{ tur: 'yeniden-planla', isler: ['S1'] }]);
  await taslakVar(kokpit);
  await kokpit.getByRole('group', { name: 'Geri ve İleri' }).getByRole('button').click();
  await expect.poll(() => t.s.satirlar.length).toBe(0);
  expect(ag.hatalar).toEqual([]);
});

// Pencere Kokpit'in kabı dışında çizilir: yalnız o kapta tanımlı renkler buraya ulaşmaz, uyarı siyah yazılırdı (5241).
test('Kokpit 5241: Planı baştan kur penceresinde eksik seçim uyarısı kırmızıdır, arama kutusu seçilince çerçevesi görünür', async ({ page, ac }, bilgi) => {
  await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T12:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible().catch(() => false)) await karsilama.click();
  await kokpit.getByRole('button', { name: 'Plan', exact: true }).click();
  await kokpit.getByRole('menu', { name: 'Plan' }).getByRole('menuitem', { name: /^Baştan kur…/ }).click();
  const pencere = page.getByRole('dialog', { name: 'Planı baştan kur' });
  await pencere.locator('[data-kapsam="secili"]').click();
  const kirmizi = await page.evaluate(() => {
    const s = document.body.appendChild(document.createElement('span'));
    s.style.color = 'var(--stop)';
    const renk = getComputedStyle(s).color;
    s.remove();
    return renk;
  });
  await expect(pencere.getByRole('status').filter({ hasText: 'Önce en az bir sipariş seçin.' })).toHaveCSS('color', kirmizi);
  await pencere.getByRole('searchbox').focus();
  await expect(pencere.locator('.tc-pyq-bk-ara')).toHaveCSS('outline-style', 'solid');
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5241-bastan-kur-${bilgi.project.name}.png` });
});

// Kart 3335 a, 2. dilim: "Planla" menüsü üst şeridin başındadır. Toplu ve yeniden planlama taslağa "yeniden-planla" komutu yazar, plan
// taslağın görünümünde yeniden dizilir, Geri ikisini birlikte alır; seçili plansız siparişin yönü satırın içinde seçilir (var olan plana alma).
test('Kokpit 3335-2: Planla menüsü; plansızların hepsini planla taslağa yazar ve Geri alır; seçili siparişi ileriye planla; tüm planın yönü Planla menüsünde; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const c = calisma({ ...ILK }, {});
  const t = await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: plan(d.ops) }));
  await page.route('**/api/plan/planlama-calismasi/plana-al-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, tezgah = q.get('tezgah') ?? '', S = Number(q.get('baslangic'));
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: [{ isId: 'S4.a1', tezgah, S, C: S + 4 }], bitis: S + 4 });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const dugme = kokpit.getByRole('button', { name: 'Plan', exact: true });
  const menu = kokpit.getByRole('menu', { name: 'Plan' });
  await expect(dugme).toBeEnabled();
  // Planlama yolu ve taslak cümlesi üst şeridin altında, taşmadan durur.
  await expect(kokpit.locator('.tc-pyq-yol')).toBeVisible();
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await expect(karsilama).toHaveCount(0);
  await dugme.scrollIntoViewIfNeeded();
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-2-kapali-${bilgi.project.name}.png` });
  await dugme.click();
  await expect(menu).toBeVisible();
  const hepsi = menu.getByRole('menuitem', { name: /Plansızları yerleştir \(1\)/ });
  const secili = menu.getByRole('group', { name: 'Seçili siparişi yerleştir' });
  await expect(hepsi).toBeEnabled();
  // Seyrek kullanılanlar kapalı gelir; bir basışla açılır ve menü yeniden açılınca açık kalır (3414). Seçili siparişi yerleştirme de burada (3504 b).
  await expect(menu.getByRole('menuitem', { name: /İşaretli adımları yerleştir/ })).toBeHidden();
  await menu.getByRole('button', { name: 'Seçili sipariş ve plan ayarları' }).click();
  await expect(secili).toContainText('S4');
  await expect(secili).toContainText('yönü seçin');
  await expect(secili.getByRole('menuitem', { name: 'İleriye' })).toBeEnabled();
  await expect(menu.getByRole('menuitem', { name: /İşaretli adımları yerleştir \(0\)/ })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: /Seçili siparişi baştan kur/ })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: /Baştan kur…/ })).toBeEnabled();
  // Menü ekrana sığar; telefonda satırlar parmağa göredir.
  const kutu = await menu.boundingBox(), gen = page.viewportSize()!.width;
  expect(kutu!.x).toBeGreaterThanOrEqual(0);
  expect(kutu!.x + kutu!.width).toBeLessThanOrEqual(gen + 1);
  if (bilgi.project.name === 'g360') for (const b of await menu.getByRole('menuitem').all()) expect((await b.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-2-menu-${bilgi.project.name}.png` });

  // Toplu: istek taslağa kendi satırıyla yazılır, plan yeniden dizilir; Geri ikisini birlikte alır.
  await hepsi.click();
  await expect(menu).toHaveCount(0);
  await expect.poll(() => t.s.satirlar.map((x) => x.komut.tur)).toEqual(['yeniden-planla', 'diz']);
  expect(t.s.komutlar).toEqual([{ tur: 'yeniden-planla', isler: ['S4'] }]);
  await taslakVar(kokpit);
  await kokpit.getByRole('group', { name: 'Geri ve İleri' }).getByRole('button').click();
  await expect.poll(() => t.s.satirlar.length).toBe(0);

  // Seçerek: yön satırın içinde; İleriye var olan plana alma komutunu yazar.
  await expect(dugme).toBeEnabled();
  await dugme.click();
  await expect(secili.getByRole('menuitem', { name: 'İleriye' })).toBeEnabled();
  await secili.getByRole('menuitem', { name: 'İleriye' }).click();
  await expect.poll(() => t.alinan().length).toBe(1);
  expect(t.alinan()[0]).toMatchObject({ tur: 'plana-al', emirId: 'S4' });

  // Tüm planın yönü üst şeritte ayrı düğme değildir; Planla menüsündedir, Araçlar'da yoktur (3365-4).
  await expect(kokpit.getByRole('button', { name: /^Tüm plan:/ })).toHaveCount(0);
  await kokpit.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(kokpit.getByRole('menu', { name: 'Plan' }).getByRole('menuitemradio', { name: /^İleriye/ })).toHaveAttribute('aria-checked', 'true');
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3365-4-planla-${bilgi.project.name}.png` });
  // Geniş ekranda uzun menü ekranın altından taşmaz, içinde kaydırılır; 360'ta araç satırı alt alta dizildiği için sayfa kayar.
  if (page.viewportSize()!.width >= 768) {
    const menuKutusu = await kokpit.getByRole('menu', { name: 'Plan' }).boundingBox();
    expect((menuKutusu?.y ?? 0) + (menuKutusu?.height ?? 0)).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  await page.keyboard.press('Escape');
  await expect(kokpit.getByRole('menu', { name: 'Plan' })).toHaveCount(0);
  await kokpit.getByRole('button', { name: 'Araçlar' }).click();
  await expect(kokpit.getByRole('menu', { name: 'Araçlar' })).toBeVisible();
  await expect(kokpit.getByRole('menu', { name: 'Araçlar' }).getByRole('menuitemradio', { name: /Tüm plan:/ })).toHaveCount(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3365-4-araclar-${bilgi.project.name}.png` });
  await page.keyboard.press('Escape');
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// Kart 3318 a, 3. dilim: tabloda seçili operasyonun uygun tezgâhları odaklı panelde durur (geniş ekranda tablonun yanında, dar ekranda
// seçili satırın altında). Boş yere basınca tezgâh ve başlangıç satıra yazılır; yerleşmiş operasyonda yeni yer "Taşı" ile yazılır.
// Önizleme uydurmadır: T-01 altı saat sonra boşalır, F-01 hemen boştur.
test('Kokpit 3318-3: odaklı tezgâh paneli; uygun tezgâhlar, dolu işler ve boş yerler; boş yere basınca satır dolar; yerleşmiş operasyonda "Taşı"; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const c = calisma({ ...ILK }, {});
  c.D.urunler = [...c.D.urunler, { id: 'U3', ad: 'Deneme govde', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }] }, { k: 'a2', ad: 'Freze', bag: [['a1', 'FS']], tezgahlar: [{ id: 'M3', cevrim: 60 }] }] }];
  c.D.siparisler = c.D.siparisler.map((x) => (x.id === 'S4' ? { ...x, urun: 'U3' } : x));
  const t = await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: plan(d.ops) }));
  let ilk: number | null = null;
  await page.route('**/api/plan/planlama-calismasi/plana-al-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, tezgah = q.get('tezgah') ?? '', istenen = Number(q.get('baslangic'));
    ilk ??= istenen;
    // F-01'e elle girilen (şimdiden sonraki) saat doludur; saat verilmeden sorulunca boş yeri şimdidir.
    if (tezgah === 'M2' && istenen !== ilk) return json(r, { calismaSurumu: t.s.surum, gecerli: false, ileti: 'Deneme: bu tezgâh o saatte dolu.', isler: [], bitis: null });
    const S = tezgah === 'M1' ? Math.max(istenen, ilk + 6) : istenen;
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: [{ isId: 'S4.a1', tezgah, S, C: S + 4 }, { isId: 'S4.a2', tezgah: 'M3', S: S + 10, C: S + 14 }], bitis: S + 14 });
  });
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const id = q.get('isId') ?? '', S = Number(q.get('baslangic')), x = t.gorunum().ops[id];
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: x ? [{ isId: id, tezgah: q.get('tezgah'), S, C: S + (x.C - x.S), eskiTezgah: x.m, eskiS: x.S, tur: 'tasinan' }] : [] });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const genis = bilgi.project.name === 'g1280', telefon = bilgi.project.name === 'g360';
  const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
  const kutu = async (l: Locator) => { const b = await l.boundingBox(); if (!b) throw new Error('kutu'); return b; };

  // Yerleşmemiş emrin ilk operasyonu seçili gelir: panel Torna'nın iki tezgâhını ve boş yerlerini gösterir.
  const panel = bolum.getByRole('complementary', { name: 'Torna için tezgâhlar' });
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-odak-satir]')).toHaveCount(2);
  await expect(panel.locator('[data-odak-yer]')).toHaveCount(2);
  await expect(panel.locator('[data-odak-yer="M2"]')).toHaveAttribute('data-ilk', '');
  // Tahta boş yere düzgün kayarken sayfa da kayar; ayrı ayrı ölçülen kutular başka anların yeridir, bu yüzden hepsi tek anda ölçülür.
  const { bk, tablo, pk, satir } = await bolum.evaluate((b) => {
    const olc = (e: Element | null) => { if (!e) throw new Error('kutu'); const { x, y, width, height } = e.getBoundingClientRect(); return { x, y, width, height }; };
    return {
      bk: olc(b), tablo: olc(b.querySelector('.tc-pyq-optablo')), pk: olc(b.querySelector('[aria-label="Torna için tezgâhlar"]')), satir: olc(b.querySelector('[data-adim-satir="S4.a1"]')),
    };
  });
  if (genis) {
    // Geniş ekranda panel tablonun altında, boydan boya; tablo bütün sütunlarıyla durur.
    await expect(bolum.locator('[data-satir-odagi]')).toHaveCount(0);
    await expect(bolum.locator('.tc-pyq-optablo th[data-ad="Bağımlılık"]')).toBeVisible();
    expect(pk.y).toBeGreaterThanOrEqual(tablo.y + tablo.height - 1);
    expect(pk.width).toBeGreaterThanOrEqual(tablo.width * 0.95);
  } else {
    // Dar ekranda panel seçili satırın hemen altında, tam genişlikte.
    await expect(bolum.locator('[data-satir-odagi="S4.a1"]')).toBeVisible();
    expect(pk.y).toBeGreaterThanOrEqual(satir.y + satir.height - 1);
    expect(pk.width).toBeGreaterThanOrEqual(tablo.width * 0.9);
  }
  expect(pk.x).toBeGreaterThanOrEqual(bk.x - 1);
  expect(pk.x + pk.width).toBeLessThanOrEqual(bk.x + bk.width + 1);
  if (telefon) expect((await kutu(panel.locator('[data-odak-yer="M1"]'))).height).toBeGreaterThanOrEqual(44);
  await tasma();

  // Uymayan saat: nedenin yanında seçili tezgâhın en yakın boş yeri önerilir.
  await bolum.getByRole('combobox', { name: 'Torna tezgâhı' }).selectOption('M2');
  await bolum.getByLabel('Torna başlangıcı').fill('2026-10-20T08:00');
  const not = bolum.locator('[data-satir-notu="S4.a1"]');
  await expect(not.getByRole('alert')).toHaveText('Deneme: bu tezgâh o saatte dolu.');
  await expect(not.locator('[data-yakin-bos="M2"]')).toHaveText(/^En yakın boş: F-01 · 19\.10/);
  await expect(panel.locator('[data-odak-yer="M2"]')).toHaveAttribute('aria-pressed', 'false');
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3318-3-oneri-${bilgi.project.name}.png`, fullPage: true });

  // Boş yere basınca tezgâh ve başlangıç satıra yazılır; plana yazılmaz.
  await panel.locator('[data-odak-yer="M1"]').click();
  await expect(not).toHaveCount(0);
  await expect(bolum.getByRole('combobox', { name: 'Torna tezgâhı' })).toHaveValue('M1');
  await expect(bolum.getByLabel('Torna başlangıcı')).toHaveValue(/T\d\d:\d\d$/);
  await expect(panel.locator('[data-odak-yer="M1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(bolum.locator('[data-adim-satir="S4.a1"] [data-yazilmadi]')).toBeVisible();
  expect(t.s.komutlar).toEqual([]);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3318-3-panel-${bilgi.project.name}.png`, fullPage: true });

  // "Bütün tezgâhlar" öteki tezgâhları soluk gösterir; boş yer yalnız uygun tezgâhlardadır.
  await panel.getByRole('button', { name: 'Bütün tezgâhlar' }).click();
  await expect(panel.locator('[data-odak-satir][data-uygun="hayir"]').first()).toBeVisible();
  await expect(panel.locator('[data-odak-yer]')).toHaveCount(2);
  await tasma();
  await panel.getByRole('button', { name: 'Uygun tezgâhlar' }).click();

  // Seçim "İleriye yerleştir" ile yazılır: panelden seçilen tezgâh ve saat komuta girer.
  await bolum.getByRole('button', { name: 'İleriye yerleştir' }).click();
  await expect.poll(() => t.alinan().length).toBe(1);
  expect(t.s.komutlar).toMatchObject([{ tur: 'plana-al', emirId: 'S4', tezgah: 'M1', baslangic: (ilk ?? 0) + 6 }]);

  // Yerleşmiş operasyon: panel kendi işini işaretler; boş yere basınca satırda "Taşı" çıkar, basınca taşıma yazılır.
  await kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' }).locator('[data-kart="S1"]').click();
  await bolum.locator('[data-adim="S1.a2"]').click();
  const fpanel = bolum.getByRole('complementary', { name: 'Freze için tezgâhlar' });
  await expect(fpanel).toBeVisible();
  await expect(fpanel.locator('.tc-pyq-odak-is[data-kendi]')).toHaveCount(1);
  await expect(fpanel.locator('[data-odak-yer]')).toHaveCount(2);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3318-3-tasi-${bilgi.project.name}.png`, fullPage: true });
  await fpanel.locator('[data-odak-yer="M3"]').click();
  const satirTasi = bolum.locator('[data-satir-tasi="S1.a2"]');
  await expect(satirTasi).toBeVisible();
  expect(t.tasinan()).toEqual([]);
  await satirTasi.click();
  await expect.poll(() => t.tasinan().length).toBe(1);
  expect(t.tasinan()[0]).toMatchObject({ tur: 'tasi', isId: 'S1.a2', tezgah: 'M3', baslangic: 16 });
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// Kart 3318: panel altta boydan boya durunca uzak tarihe yerleşmiş iş de pencerede görünür; gün yazıları seyrelir ve üst üste binmez.
test('Kokpit 3318-4: odaklı tezgâh panelinde haftalar sonraya yerleşmiş iş görünür; gün yazıları binmez; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const c = calisma({ ...ILK }, {});
  const t = await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: plan({ ...d.ops, 'S1.a2': { job: 'S1', m: 'M2', S: 393, C: 401 } }) }));
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: [] }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
  await kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' }).locator('[data-kart="S1"]').click();
  await bolum.locator('[data-adim="S1.a2"]').click();
  const panel = bolum.getByRole('complementary', { name: 'Freze için tezgâhlar' });
  await expect(panel).toBeVisible();
  const kutu = async (l: Locator) => { const b = await l.boundingBox(); if (!b) throw new Error('kutu'); return b; };
  const kendi = panel.locator('.tc-pyq-odak-is[data-kendi]');
  await expect(kendi).toHaveCount(1);
  const serit = await kutu(panel.locator('[data-odak-satir="M2"] .tc-pyq-odak-serit')), kk = await kutu(kendi);
  expect(kk.width).toBeGreaterThanOrEqual(2);
  expect(kk.x).toBeGreaterThanOrEqual(serit.x - 1);
  expect(kk.x + kk.width).toBeLessThanOrEqual(serit.x + serit.width + 1);
  const yazilar = panel.locator('.tc-pyq-odak-eksen > i');
  const n = await yazilar.count();
  expect(n).toBeGreaterThan(1);
  expect(n).toBeLessThanOrEqual(8);
  const kutular = await Promise.all(Array.from({ length: n }, (_, i) => kutu(yazilar.nth(i))));
  kutular.sort((a, b) => a.x - b.x);
  for (let i = 1; i < n; i++) expect(kutular[i]!.x, `gün yazısı ${String(i)} öncekine biniyor`).toBeGreaterThanOrEqual(kutular[i - 1]!.x + kutular[i - 1]!.width);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3318-4-ileri-${bilgi.project.name}.png`, fullPage: true });
  expect(ag.hatalar).toEqual([]);
});

// Kart 3317 a, 1. adım: planı etkileyen değişiklikler plan şeridinde özetlenir ve altında üç başlıkta listelenir (veri değişti, sahada
// oldu, plan geride). "Göster" emrin kartını seçer ve listeyi kapatır; liste seçili karta süzülür. Veri değişiklikleri şeritteki ikincil
// toplu düğmeyle uygulanır. Veri uydurmadır: çalışma planından bir sürüm ileridedir, bir duruş ve bir satın alma olayı vardır, saat 10:00'da
// S1'in tornası (08:00) başlamamıştır.
test('Kokpit 3317: değişiklik özeti şeritte, liste üç başlıkta; Göster kartı seçer; karta süzme; toplu düğme ikincil ve adıyla; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: { ...calisma({ ...ILK }, {}), dataVer: 4 }, surum: 1 }));
  await page.route('**/api/plan/surum', (r) => json(r, {
    planSurumu: 3, sonCanliyaAlma: { zaman: '2026-10-19T05:00:00Z', kisi: 'ORN-Mudur' },
    bayat: { bayat: true, sonCanliyaAlma: '2026-10-19T05:00:00Z', olaylar: [
      { neden: 'durus', zaman: '2026-10-19T06:00:00Z', uretimEmriId: null, emirNo: null, makineId: 1, makineKod: 'F-01' },
      { neden: 'satin-alma-termini', zaman: '2026-10-19T06:30:00Z', uretimEmriId: 3, emirNo: 'S3', makineId: null, makineKod: null },
    ] },
  }));
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const telefon = bilgi.project.name === 'g360';
  const cubuk = page.getByRole('toolbar', { name: 'Plan çubuğu' });
  const ozet = cubuk.locator('[data-degisiklik-ozeti]');
  await expect(ozet.locator('b')).toHaveText('4 değişiklik');
  // Döküm telefonda yazmaz; sayı ve düğme kalır.
  if (!telefon) await expect(ozet.getByText('1 veri · 2 saha · 1 başlamadı')).toBeVisible();
  // Nabzın ayrı olay göstergesi Kokpit'te çizilmez (şeritte tek sayı: değişiklikler; çalışmanın olayları açık nabızda listelenir).
  await expect(cubuk.locator('[data-olaylar]')).toHaveCount(0);
  await expect(cubuk.getByText('Veri değişti')).toHaveCount(0);
  // Ayrı değişiklik satırı (sayfanın üstündeki) Kokpit'te çizilmez.
  await expect(page.getByRole('region', { name: 'Değişiklik akışı' })).toHaveCount(0);
  const toplu = cubuk.getByRole('button', { name: 'Planı güncelle' });
  await expect(toplu).toBeVisible();
  await expect(toplu).not.toHaveClass(/tc-dugme-birincil/);
  const serit = kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' });
  await expect(serit.locator('[data-kart="S3"] [data-olay]')).toContainText('1 değişiklik');
  await expect(serit.locator('[data-kart="S1"] [data-olay]')).toContainText('1 değişiklik');
  await tasma();

  const ac2 = ozet.getByRole('button', { name: 'Değişiklikleri aç' });
  if (telefon) expect((await ac2.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await ac2.click();
  const liste = page.getByRole('region', { name: 'Planı etkileyen değişiklikler' });
  await expect(liste.getByRole('region', { name: 'Veri değişti' }).getByRole('listitem')).toHaveCount(1);
  await expect(liste.getByRole('region', { name: 'Sahada oldu' }).getByRole('listitem')).toHaveCount(2);
  const geride = liste.getByRole('region', { name: 'Plan geride' });
  await expect(geride.getByRole('listitem')).toHaveCount(1);
  await expect(geride.getByRole('listitem')).toContainText('S1 · Torna · T-01');
  await expect(geride.getByRole('listitem')).toContainText('2 sa geride');
  await expect(liste).toContainText('"Planı güncelle (1)" başka sayfalarda yapılan 1 değişikliği plana işler');
  // Liste şeridin altında, Kokpit'in üstünde durur; sayfayı yana taşırmaz.
  const lk = await liste.boundingBox(), kk = await kokpit.boundingBox(), ck = await cubuk.boundingBox();
  expect(lk && ck ? lk.y >= ck.y + ck.height - 1 : false).toBe(true);
  expect(lk && kk ? lk.y + lk.height <= kk.y + 1 : false).toBe(true);
  if (telefon) expect((await liste.getByRole('button', { name: 'Emre git' }).first().boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await tasma();

  // Seçili karta süzme: S4 seçili gelir (değişikliği yok, süzgeç çıkmaz); S3 seçilince yalnız onun satırı kalır.
  await expect(liste.getByRole('button', { name: /^Yalnız / })).toHaveCount(0);
  await serit.locator('[data-kart="S3"]').click();
  await liste.getByRole('button', { name: 'Yalnız S3' }).click();
  await expect(liste.getByRole('listitem')).toHaveCount(1);
  await expect(liste).toContainText('S3 için · 1 değişiklik');
  await tasma();
  await liste.getByRole('button', { name: 'Tümünü göster' }).click();
  await expect(liste.getByRole('listitem')).toHaveCount(4);

  // Göster: geride kalan işin emri seçilir, liste kapanır.
  await geride.getByRole('button', { name: 'Emre git' }).click();
  await expect(liste).toHaveCount(0);
  await expect(serit.locator('[data-kart="S1"]')).toHaveAttribute('aria-pressed', 'true');
  await tasma();

  // 3317-1b: Motor sayfasında aynı özet ve liste aynı yerdedir; Motor yalnız gösterir (satırda "Göster" yok), bağlantı Kokpit'i açar.
  await ac('/plan/plan');
  const motor = page.locator('.tc-pym[data-gorunum]');
  await expect(motor).toBeVisible({ timeout: 20_000 });
  const mKarsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await mKarsilama.isVisible().catch(() => false)) await mKarsilama.click();
  const mCubuk = motor.getByRole('toolbar', { name: 'Plan çubuğu' });
  const mOzet = mCubuk.locator('[data-degisiklik-ozeti]');
  await expect(mOzet.locator('b')).toHaveText('4 değişiklik');
  await expect(mCubuk.getByText('Veri değişti')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Değişiklik akışı' })).toHaveCount(0);
  await expect(mCubuk.getByRole('button', { name: 'Planı güncelle' })).toHaveClass(/tc-dugme-birincil/);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3317-1b-motor-kapali-${bilgi.project.name}.png` });
  const mAc = mOzet.getByRole('button', { name: 'Değişiklikleri aç' });
  if (telefon) expect((await mAc.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await mAc.click();
  const mListe = page.getByRole('region', { name: 'Planı etkileyen değişiklikler' });
  await expect(mListe.getByRole('listitem')).toHaveCount(4);
  await expect(mListe.getByRole('region', { name: 'Plan geride' }).getByRole('listitem')).toContainText('S1 · Torna · T-01');
  await expect(mListe.getByRole('button', { name: 'Emre git' })).toHaveCount(0);
  const kGit = mListe.getByRole('button', { name: "Kokpit'te gör ve düzelt" });
  expect((await kGit.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(telefon ? 44 : 24);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3317-1b-motor-liste-${bilgi.project.name}.png`, fullPage: true });
  await kGit.click();
  await expect(page.locator('.tc-pyq')).toBeVisible({ timeout: 20_000 });
  expect(ag.hatalar).toEqual([]);
});

// Kart 3317 a (2. adım): "Veri değişti" satırında "Etkisini gör" satırın emirleri için taslağa yeniden planlama isteği yazar, planı yalnız
// o emirlerle yeniden dizdirir ve önce ile sonrayı satırın altında gösterir; "Vazgeç" isteği geri alır, "Uygula" dizmeyi taslağa yazar:
// satır listeden düşer, öteki bekler, taslak çubuğu ve Geri değişikliği gösterir. Veriler uydurmadır.
test('Kokpit 3317-2: veri değişikliği satırında Etkisini gör, önce ve sonra; Vazgeç geri alır; Uygula yalnız o satırı taslağa uygular; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const bekleyen = [
    { id: 'ORN-b1', ne: 'Rota değişti: Deneme burc', ayrinti: 'S3', kim: 'ORN-Planlamaci', t: Date.parse('2026-10-19T06:00:00Z'), isler: ['S3'], geri: [] },
    { id: 'ORN-b2', ne: 'Termin değişti: S2', ayrinti: 'S2', kim: 'ORN-Planlamaci', t: Date.parse('2026-10-19T06:10:00Z'), isler: ['S2'], geri: [] },
  ];
  const ortak = { ...calisma({ ...ILK }, {}), dataVer: 4, bekleyen };
  const YENI = { ...plan({ ...ILK, 'S3.a1': { job: 'S3', m: 'M1', S: 40, C: 46 } }), ozet: { wT: 26, T: 26, late: 2 } };
  // Kişinin taslağı: komutlar sırayla; dizilmemiş istek görünümde bekleyen satırıdır, dizme işleri kapsanan bekleyenleri düşürür.
  const t = { surum: 0, satirlar: [] as { komut: { tur: string; isler: string[] }; ne: string; t: number; hata: null }[], degerlendirme: [] as unknown[] };
  const gorunum = () => {
    let c: Record<string, unknown> = ortak, bek: { id: string; isler: string[] }[] = bekleyen;
    for (const x of t.satirlar) {
      if (x.komut.tur === 'yeniden-planla') bek = [...bek, { id: `ORN-t${String(bek.length)}`, ne: 'Yeniden planlama istendi', ayrinti: '', kim: '', t: 0, isler: x.komut.isler, geri: [] } as never];
      else { bek = bek.filter((b) => !b.isler.every((i) => x.komut.isler.includes(i))); c = { ...c, plan: YENI }; }
      c = { ...c, dataVer: Number(c['dataVer']) + 1, bekleyen: bek };
    }
    return c;
  };
  const cevap = () => (t.satirlar.length === 0 ? { taslak: null, calisma: ortak, surum: 1 } : { taslak: { surum: t.surum, tabanSurum: 1, satirlar: t.satirlar }, calisma: gorunum(), surum: 1 });
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: ortak, surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, cevap()));
  await page.route('**/api/plan/taslagim/komut', (r) => {
    const k = (r.request().postDataJSON() as { komut: { tur: string; isler: string[] } }).komut;
    t.satirlar.push({ komut: k, ne: 'Yeniden planlama istendi', t: 0, hata: null }); t.surum += 1;
    return json(r, cevap());
  });
  await page.route('**/api/plan/taslagim/geri-al', (r) => { t.satirlar.pop(); t.surum += 1; return json(r, cevap()); });
  await page.route('**/api/plan/taslagim/degerlendirme', (r) => { t.degerlendirme.push((r.request().postDataJSON() as { istek: unknown }).istek); return json(r, { is: IS }); });
  await page.route(`**/api/plan/planlama-degerlendirmesi/${IS}`, (r) => json(r, {
    durum: 'bitti', cevap: { calismaSurumu: 1, dataVer: 4, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: YENI } },
  }));
  await page.route('**/api/plan/taslagim/diz', (r) => {
    const son = t.satirlar.at(-1)?.komut.isler ?? ['*'];
    t.satirlar.push({ komut: { tur: 'diz', isler: son }, ne: 'Plan yeniden dizildi', t: 0, hata: null }); t.surum += 1;
    return json(r, cevap());
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const telefon = bilgi.project.name === 'g360';
  const ozet = page.getByRole('toolbar', { name: 'Plan çubuğu' }).locator('[data-degisiklik-ozeti]');
  await expect(ozet.locator('b')).toHaveText('2 değişiklik');
  await ozet.getByRole('button', { name: 'Değişiklikleri aç' }).click();
  const liste = page.getByRole('region', { name: 'Planı etkileyen değişiklikler' });
  const veri = liste.getByRole('region', { name: 'Veri değişti' });
  await expect(veri.getByRole('listitem')).toHaveCount(2);
  const gor = veri.getByRole('button', { name: 'Etkisini gör' });
  await expect(gor).toHaveCount(2);
  if (telefon) expect((await gor.first().boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(liste).toContainText('altında çıkan düğme taslağınıza yazar');
  await tasma();

  await gor.first().click();
  const etki = liste.getByRole('region', { name: 'Etkisi' });
  await expect(etki).toBeVisible();
  expect(t.satirlar.map((x) => x.komut)).toEqual([{ tur: 'yeniden-planla', isler: ['S3'] }]);
  expect(t.degerlendirme).toEqual([{ tur: 'plan-uygula', isler: ['S3'] }]);
  await expect(etki).toContainText('Geciken iş1 → 2');
  await expect(etki).toContainText('Ağırlıklı gecikme20,0 sa → 26,0 sa');
  // Kötüleşme tonuyla yazılır (liste Kokpit kökünün dışına taşınır; ton yine okunur).
  const dd = etki.locator('dd[data-yon="kotu"]');
  await expect(dd).toHaveCount(2);
  expect(await dd.first().evaluate((x) => getComputedStyle(x).color)).not.toBe(await etki.locator('dt').first().evaluate((x) => getComputedStyle(x).color));
  expect(await dd.first().evaluate((x) => getComputedStyle(x).color)).not.toBe(await veri.locator('.tc-pyq-dg-ne b').first().evaluate((x) => getComputedStyle(x).color));
  // Etki kendi satırının altındadır; taslaktaki istek satır olmaz; öteki satırın düğmesi etki kapanana kadar bekler.
  await expect(veri.getByRole('listitem')).toHaveCount(2);
  await expect(veri.getByRole('listitem').first().getByRole('region', { name: 'Etkisi' })).toHaveCount(1);
  await expect(gor).toHaveCount(1);
  await expect(gor).toBeDisabled();
  const uygula = etki.getByRole('button', { name: 'Uygula' });
  await expect(uygula).not.toHaveClass(/tc-dugme-birincil/);
  if (telefon) expect((await uygula.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3317-2-etki-${bilgi.project.name}.png`, fullPage: true });

  // Vazgeç: istek taslaktan geri alınır, satır eski hâline döner.
  await etki.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(etki).toHaveCount(0);
  await expect(gor).toHaveCount(2);
  expect(t.satirlar).toEqual([]);

  // Uygula: dizme taslağa yazılır; yalnız o satır düşer, öteki bekler; taslak çubuğu değişikliği gösterir, Geri açılır.
  await gor.first().click();
  await etki.getByRole('button', { name: 'Uygula' }).click();
  await expect(veri.getByRole('listitem')).toHaveCount(1);
  await expect(veri.getByRole('listitem')).toContainText('Termin değişti: S2');
  await expect(ozet.locator('b')).toHaveText('1 değişiklik');
  expect(t.satirlar.map((x) => x.komut)).toEqual([{ tur: 'yeniden-planla', isler: ['S3'] }, { tur: 'diz', isler: ['S3'] }]);
  // Toplu düğme ortak planın bekleyenlerini sayar (2); not farkı söyler.
  await expect(liste).toContainText('1 veri değişikliği taslağınızda uygulandı, listede durmaz');
  await taslakVar(kokpit);
  await expect(kokpit.getByRole('group', { name: 'Geri ve İleri' }).getByRole('button', { name: /Geri/ })).toBeEnabled();
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3317-2-uygulandi-${bilgi.project.name}.png`, fullPage: true });
  expect(ag.hatalar).toEqual([]);
});

// Kart 3317 a (3. adım): "Plan geride" satırında "Etkisini gör" o emri yeniden dizdirir (geride kalan iş şimdiden sonraya gider), önce ile
// sonrayı satırın altında gösterir; "Uygula" dizmeyi taslağa yazar ve satır listeden düşer. Saat 12:00: S1'in ilk adımı 08:00'de
// başlayacaktı, başlamadı. Veriler uydurmadır.
test('Kokpit 3317-3: plan geride satırında Etkisini gör, önce ve sonra; Uygula emri taslakta yeniden dizer, satır düşer; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const ortak = calisma({ ...ILK }, {});
  const YENI = { ...plan({ ...ILK, 'S1.a1': { job: 'S1', m: 'M1', S: 13, C: 21 } }), ozet: { wT: 25, T: 25, late: 1 } };
  const t = { surum: 0, satirlar: [] as { komut: { tur: string; isler: string[] }; ne: string; t: number; hata: null }[], degerlendirme: [] as unknown[] };
  const gorunum = () => {
    let c: Record<string, unknown> = ortak, bek: unknown[] = [];
    for (const x of t.satirlar) {
      if (x.komut.tur === 'yeniden-planla') bek = [{ id: 'ORN-t', ne: 'Yeniden planlama istendi', ayrinti: '', kim: '', t: 0, isler: x.komut.isler, geri: [] }];
      else { bek = []; c = { ...c, plan: { ...YENI, dataVer: Number(c['dataVer']) + 1 } }; }
      c = { ...c, dataVer: Number(c['dataVer']) + 1, bekleyen: bek };
    }
    return c;
  };
  const cevap = () => (t.satirlar.length === 0 ? { taslak: null, calisma: ortak, surum: 1 } : { taslak: { surum: t.surum, tabanSurum: 1, satirlar: t.satirlar }, calisma: gorunum(), surum: 1 });
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: ortak, surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, cevap()));
  await page.route('**/api/plan/taslagim/komut', (r) => {
    const k = (r.request().postDataJSON() as { komut: { tur: string; isler: string[] } }).komut;
    t.satirlar.push({ komut: k, ne: 'Yeniden planlama istendi', t: 0, hata: null }); t.surum += 1;
    return json(r, cevap());
  });
  await page.route('**/api/plan/taslagim/geri-al', (r) => { t.satirlar.pop(); t.surum += 1; return json(r, cevap()); });
  await page.route('**/api/plan/taslagim/degerlendirme', (r) => { t.degerlendirme.push((r.request().postDataJSON() as { istek: unknown }).istek); return json(r, { is: IS }); });
  await page.route(`**/api/plan/planlama-degerlendirmesi/${IS}`, (r) => json(r, {
    durum: 'bitti', cevap: { calismaSurumu: 1, dataVer: 3, baslangic: '2026-10-19', simdi: 12, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: YENI } },
  }));
  await page.route('**/api/plan/taslagim/diz', (r) => {
    const son = t.satirlar.at(-1)?.komut.isler ?? ['*'];
    t.satirlar.push({ komut: { tur: 'diz', isler: son }, ne: 'Plan yeniden dizildi', t: 0, hata: null }); t.surum += 1;
    return json(r, cevap());
  });
  await page.clock.setSystemTime(new Date('2026-10-19T12:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible().catch(() => false)) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const telefon = bilgi.project.name === 'g360';
  const ozet = page.getByRole('toolbar', { name: 'Plan çubuğu' }).locator('[data-degisiklik-ozeti]');
  await expect(ozet.locator('b')).toHaveText('1 değişiklik');
  await ozet.getByRole('button', { name: 'Değişiklikleri aç' }).click();
  const liste = page.getByRole('region', { name: 'Planı etkileyen değişiklikler' });
  const geride = liste.getByRole('region', { name: 'Plan geride' });
  await expect(geride.getByRole('listitem')).toHaveCount(1);
  const gor = geride.getByRole('button', { name: 'Etkisini gör' });
  await expect(gor).toHaveCount(1);
  if (telefon) expect((await gor.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(liste).toContainText('"Etkisini gör" yalnız o satırın planı nasıl değiştireceğini hesaplar, plan değişmez');
  await tasma();

  await gor.click();
  const etki = liste.getByRole('region', { name: 'Etkisi' });
  await expect(etki).toBeVisible();
  expect(t.satirlar.map((x) => x.komut)).toEqual([{ tur: 'yeniden-planla', isler: ['S1'] }]);
  expect(t.degerlendirme).toEqual([{ tur: 'plan-uygula', isler: ['S1'] }]);
  await expect(etki).toContainText('Ağırlıklı gecikme20,0 sa → 25,0 sa');
  await expect(geride.getByRole('listitem').getByRole('region', { name: 'Etkisi' })).toHaveCount(1);
  await expect(gor).toHaveCount(0);
  const uygula = etki.getByRole('button', { name: 'Bu emri yeniden diz' });
  if (telefon) expect((await uygula.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3317-3-etki-${bilgi.project.name}.png`, fullPage: true });

  // Vazgeç: istek taslaktan geri alınır, satır eski hâline döner.
  await etki.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(etki).toHaveCount(0);
  await expect(gor).toHaveCount(1);
  expect(t.satirlar).toEqual([]);

  // Uygula: dizme taslağa yazılır; iş şimdiden sonraya gittiği için satır düşer, plan güncel yazar; taslak çubuğu ve Geri açılır.
  await gor.click();
  await etki.getByRole('button', { name: 'Bu emri yeniden diz' }).click();
  await expect(ozet).toHaveText('Plan güncel');
  expect(t.satirlar.map((x) => x.komut)).toEqual([{ tur: 'yeniden-planla', isler: ['S1'] }, { tur: 'diz', isler: ['S1'] }]);
  await taslakVar(kokpit);
  await expect(kokpit.getByRole('group', { name: 'Geri ve İleri' }).getByRole('button', { name: /Geri/ })).toBeEnabled();
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3317-3-uygulandi-${bilgi.project.name}.png`, fullPage: true });
  expect(ag.hatalar).toEqual([]);
});

// Kart 3297-4: planlı operasyon seç-yerleştir ile taşınır. Operasyona basılınca taşınabileceği yerler listelenir ve tahtada çerçevelenir;
// yere basınca taşıma taslağa tek değişiklik olarak yazılır. Önizleme uydurmadır: istenen yer geçerlidir.
test('Kokpit 3330: kart seçilince siparişin işleri parlak, ötekiler soluk ama okunur; adımlar arasında bağ oku (düz bitince, kesik örtüşmeli); Esc ve boş alan seçimi kaldırır; telefonda bağ satırda; operasyonlar tablosunda bağımlılık; yatay taşma yok', async ({ page, ac }, bilgi) => {
  // S1 üç adımlıdır: Freze Torna bitince başlar, Çapak Freze ile örtüşür (Freze bitmeden başlar).
  const ops = { ...ILK, 'S1.a3': { job: 'S1', m: 'M3', S: 61, C: 69 } };
  const c = calisma(ops, {});
  c.D.urunler = c.D.urunler.map((u) => (u.id === 'U1' ? { ...u, rota: [...u.rota, { k: 'a3', ad: 'Capak', bag: [['a2', 'o']], tezgahlar: [{ id: 'M3', cevrim: 60 }] }] } : u));
  await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: plan({ ...ops, ...d.ops }) }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const telefon = bilgi.project.name === 'g360';
  const kart = kokpit.locator('[data-kart="S1"]');
  const oklar = kokpit.locator('.tc-pyq-oklar [data-ok]');
  // Operasyonlar tablosu: geniş ekranda "Bağımlılık" sütunu, 900 px altında sütun yerine operasyon adının altında kısa yazı.
  const bagDenetle = async (): Promise<void> => {
    const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
    const hucre = (id: string) => bolum.locator(`[data-adim-satir="${id}"] td[data-ad="Bağımlılık"]`), kisa = (id: string) => bolum.locator(`[data-adim-satir="${id}"] .tc-pyq-bag-kisa`);
    await expect(bolum.locator('[data-adim-satir="S1.a1"]')).toBeVisible();
    if (bilgi.project.name === 'g1280') {
      await expect(hucre('S1.a1')).toHaveText('öncül yok');
      await expect(hucre('S1.a2')).toHaveText('1 Torna · bitince');
      await expect(hucre('S1.a3')).toHaveText('2 Freze · örtüşmeli (bitmeden başlayabilir)');
      await expect(kisa('S1.a2')).toBeHidden();
    } else {
      await expect(hucre('S1.a2')).toBeHidden();
      await expect(kisa('S1.a1')).toHaveCount(0);
      await expect(kisa('S1.a2')).toHaveText('1 Torna bitince');
      await expect(kisa('S1.a3')).toHaveText('2 Freze ile örtüşmeli');
      await expect(kisa('S1.a3')).toBeVisible();
    }
    await bolum.locator('[data-adim-satir="S1.a2"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/tmiv2-ekran/kart-3330-ops-${bilgi.project.name}.png`, fullPage: true });
  };

  if (telefon) {
    await kart.click();
    const liste = kokpit.locator('.tc-pyq-liste');
    await expect(liste.locator('button[data-yanan]')).toHaveCount(3);
    await expect(liste.locator('button[data-yanan]', { hasText: '1 Torna bitince' })).toHaveCount(1);
    await expect(liste.locator('button[data-yanan]', { hasText: '2 Freze ile örtüşmeli' })).toHaveCount(1);
    expect(await liste.locator('button[data-sonuk]').count()).toBeGreaterThan(0);
    await liste.locator('button[data-yanan]').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: '/tmp/tmiv2-ekran/kart-3330-g360.png', fullPage: true });
    await bagDenetle();
    await tasma();
    return;
  }

  // Kart açıkça seçilmeden tahta solmaz, ok yoktur.
  const tahta = kokpit.locator('.tc-pyq-tahta');
  await expect(tahta.locator('[data-sonuk]')).toHaveCount(0);
  await expect(oklar).toHaveCount(0);
  await kart.click();
  await expect(tahta.locator('.tc-pyq-is[data-yanan]')).toHaveCount(3);
  await expect(tahta.locator('.tc-pyq-is[data-sonuk]')).toHaveCount(2);
  // Soluk iş okunur: saydamlık yarının üstünde, yazısı mürekkep rengi.
  const soluk = tahta.locator('.tc-pyq-is[data-sonuk]').first();
  await expect.poll(() => soluk.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThanOrEqual(0.5);
  // 3365: ok yalnız odaktaki işin (seçili ya da üstüne gelinen) önceki ve sonraki adımına çizilir; kart seçmek tek başına ok çizmez.
  await expect(oklar).toHaveCount(0);
  await tahta.locator('[data-is="S1.a2"]').click();
  await expect(oklar).toHaveCount(2);
  await expect(kokpit.locator('[data-ok="S1.a1>S1.a2"]')).toHaveAttribute('data-tur', 'b');
  await expect(kokpit.locator('[data-ok="S1.a2>S1.a3"]')).toHaveAttribute('data-tur', 'o');
  expect(await kokpit.locator('[data-ok="S1.a1>S1.a2"] path').first().evaluate((el) => getComputedStyle(el).strokeDasharray)).toBe('none');
  expect(await kokpit.locator('[data-ok="S1.a2>S1.a3"] path').first().evaluate((el) => getComputedStyle(el).strokeDasharray)).not.toBe('none');
  // Ok öncülden çıkar, ardılın sol kenarının ortasına girer (iş yerine oturduktan sonra ölçülür).
  const uclar = async (ok: string, kimden: string, kime: string) => {
    await expect.poll(async () => {
      const yol = await kokpit.locator(`[data-ok="${ok}"] path`).first().evaluate((el) => {
        const p = el as unknown as SVGPathElement, k = (p.ownerSVGElement as SVGSVGElement).getBoundingClientRect(), a = p.getPointAtLength(0), b = p.getPointAtLength(p.getTotalLength());
        return { bas: { x: a.x + k.left, y: a.y + k.top }, son: { x: b.x + k.left, y: b.y + k.top } };
      });
      const o = (await tahta.locator(`[data-is="${kimden}"]`).boundingBox())!, x = (await tahta.locator(`[data-is="${kime}"]`).boundingBox())!;
      return { giris: Math.abs(yol.son.x - x.x) <= 2 && Math.abs(yol.son.y - (x.y + x.height / 2)) <= 3, cikis: yol.bas.x >= o.x - 1 && yol.bas.x <= o.x + o.width + 1 && yol.bas.y >= o.y - 1 && yol.bas.y <= o.y + o.height + 1 };
    }, { timeout: 5000 }).toEqual({ giris: true, cikis: true });
  };
  await uclar('S1.a1>S1.a2', 'S1.a1', 'S1.a2');
  await uclar('S1.a2>S1.a3', 'S1.a2', 'S1.a3');
  // Oklar tıklamayı yutmaz: altındaki iş seçilebilir.
  expect(await kokpit.locator('.tc-pyq-oklar').evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  await expect(kokpit.locator('[data-ok-aciklama]')).toHaveText(['Önceki adım bitince başlar', 'Örtüşmeli: önceki bitmeden başlayabilir']);
  await tahta.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/kart-3330-${bilgi.project.name}.png`, fullPage: true });
  await bagDenetle();
  await tasma();

  // Esc, karta yeniden basma ve boş tahta alanı seçimi kaldırır.
  await page.keyboard.press('Escape');
  // 3808: ilk Esc yalnız küçük kartı kapatır (açıksa); seçimi ikinci Esc bırakır.
  await page.keyboard.press('Escape');
  await expect(tahta.locator('[data-yanan]')).toHaveCount(0);
  await expect(tahta.locator('[data-sonuk]')).toHaveCount(0);
  // İmleç işin üstünde kaldıkça o işin okları durur; çekilince kalkar.
  await page.mouse.move(0, 0);
  await expect(oklar).toHaveCount(0);
  await kart.click();
  await expect(oklar).toHaveCount(0);
  // Oklar: seçili sipariş (Araçlar) kart seçilince siparişin bütün bağlarını çizer.
  await kokpit.getByRole('button', { name: 'Araçlar' }).click();
  await kokpit.getByRole('menuitemradio', { name: /Oklar: seçili sipariş/ }).click();
  await expect(oklar).toHaveCount(2);
  await kart.click();
  await expect(oklar).toHaveCount(0);
  await kart.click();
  await expect(oklar).toHaveCount(2);
  // Boş alan: T-01 satırının görünen sağ ucu (orada iş yok; kapalı saat taraması da boş alandır).
  await tahta.locator('[data-satir="M1"]').scrollIntoViewIfNeeded();
  const kutu = (await tahta.boundingBox())!, satir = (await tahta.locator('[data-satir="M1"]').boundingBox())!;
  await page.mouse.click(kutu.x + kutu.width - 30, satir.y + satir.height / 2);
  await expect(oklar).toHaveCount(0);
  await tasma();
});

test('Kokpit 3297-4: planlı operasyona basıp boş yere basarak taşıma; uygun tezgâhlar öne çıkar; telefonda yer listesi; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const id = q.get('isId') ?? '', S = Number(q.get('baslangic')), x = t.gorunum().ops[id];
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: x ? [{ isId: id, tezgah: q.get('tezgah'), S, C: S + (x.C - x.S), eskiTezgah: x.m, eskiS: x.S, tur: 'tasinan' }] : [] });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const telefon = bilgi.project.name === 'g360';

  await kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' }).locator('[data-kart="S1"]').click();
  const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
  const freze = bolum.locator('[data-adim="S1.a2"]');
  await expect(bolum.locator('[data-adim-satir="S1.a2"]').getByRole('combobox', { name: 'Freze tezgâhı' })).toHaveValue('M2');
  await freze.click();
  await expect(freze).toHaveAttribute('aria-pressed', 'true');
  // Freze F-01'de 57'de; Torna 16'da biter: iki aday tezgâhta da 16'da boş yer var.
  const yerler = bolum.getByRole('group', { name: 'Freze için taşınacak yerler' });
  await expect(yerler.getByRole('listitem')).toHaveCount(2);
  // Emre etkisi listede yazar (yeni bitiş, kazanç, termin).
  await expect(yerler.getByRole('listitem').first()).toContainText(/F-01.*Aynı tezgâh · en erken biten yer · emir .* biter · .* erken · termine yetişir/s);
  await expect(yerler.getByRole('listitem').nth(1)).toContainText(/F-02.*Başka tezgâh/s);
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3297-4-tasima-${bilgi.project.name}.png`, fullPage: true });
  if (!telefon) {
    const tahta = kokpit.locator('.tc-pyq-tahta');
    await expect(tahta.locator('[data-satir="M2"]')).toHaveAttribute('data-aday', 'evet');
    await expect(tahta.locator('[data-satir="M3"]')).toHaveAttribute('data-aday', 'evet');
    await expect(tahta.locator('[data-satir="M1"]')).toHaveAttribute('data-aday', 'hayir');
    await expect(tahta.locator('[data-bos-yer]')).toHaveCount(2);
    await expect(tahta.locator('[data-bos-yer="M3"]')).toHaveText('Taşı · 16:00');
    await tahta.locator('[data-bos-yer="M3"]').click();
  } else {
    await expect(kokpit.locator('.tc-pyq-tahta')).toBeHidden();
    const tasi = yerler.locator('[data-tasi-tezgah="M3"]');
    expect((await tasi.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await tasi.click();
  }
  // Taşıma taslağa tek değişiklik olarak yazılır; operasyon yeni yerinde görünür, Geri al geri alır.
  await expect.poll(() => t.tasinan().length).toBe(1);
  expect(t.tasinan()[0]).toMatchObject({ tur: 'tasi', isId: 'S1.a2', tezgah: 'M3', baslangic: 16 });
  await expect(bolum.locator('[data-adim-satir="S1.a2"]').getByRole('combobox', { name: 'Freze tezgâhı' })).toHaveValue('M3');
  // Liste taşımadan sonra yeni yerle kalır; seçili operasyona yeniden basmak seçimi bırakır ve liste kalkar. Ayrıntı paneli yoktur (3304 a).
  await expect(kokpit.locator('.tc-pyq-ayrinti')).toHaveCount(0);
  await expect(yerler).toBeVisible();
  await freze.click();
  await expect(yerler).toBeHidden();
  await expect(kokpit.getByRole('complementary')).toHaveCount(0);
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// Kart 3365-2: Ctrl ile çoklu seçim ve birlikte kaydırma, Geri sonrası İleri (Ctrl+Y), sürekli yakınlaştırma ve Seçileni sığdır. Telefonda tahta
// ve ölçek yoktur (liste).
test('Kokpit 3365-2: çoklu seçim birlikte kayar; Geri sonra İleri; yakınlaştırma sürgüsü ve Seçileni sığdır; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const id = q.get('isId') ?? '', S = Number(q.get('baslangic')), x = t.gorunum().ops[id];
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: x ? [{ isId: id, tezgah: q.get('tezgah'), S, C: S + (x.C - x.S), eskiTezgah: x.m, eskiS: x.S, tur: 'tasinan' }] : [] });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  if (bilgi.project.name === 'g360') {
    await expect(kokpit.getByRole('slider', { name: 'Yakınlaştırma' })).toBeHidden();
    await tasma();
    expect(ag.hatalar).toEqual([]);
    return;
  }
  const tahta = kokpit.locator('.tc-pyq-tahta');
  await tahta.evaluate((el) => { el.scrollTo({ left: 0 }); });
  // Çoklu seçim: S2.a1 seçilir, Ctrl ile S3.a1 eklenir; → ikisini yarım saat kaydırır (her biri ayrı taşıma, tezgâhı aynı).
  await tahta.locator('[data-is="S2.a1"]').click();
  await tahta.locator('[data-is="S3.a1"]').click({ modifiers: ['Control'] });
  await expect(tahta.locator('[data-coklu]')).toHaveCount(2);
  await expect(kokpit.getByText('2 iş seçili · birlikte kayar')).toBeVisible();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3365-2-coklu-${bilgi.project.name}.png` });
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => t.tasinan().length).toBe(2);
  expect(t.tasinan().map((k) => [k['isId'], k['tezgah'], k['baslangic']]).sort()).toEqual([['S2.a1', 'M2', 32.5], ['S3.a1', 'M1', 32.5]]);
  await expect.poll(() => t.s.satirlar.filter((x) => x.komut.tur !== 'diz').length).toBe(2);
  // Geri sonuncuyu alır; İleri görünür ve Ctrl+Y onu yeniden yazar, sonra kalkar.
  const gi = kokpit.getByRole('group', { name: 'Geri ve İleri' });
  await expect(gi.getByRole('button', { name: /Geri/ })).toBeEnabled();
  await gi.getByRole('button', { name: /Geri/ }).click();
  await expect(gi.getByRole('button', { name: /İleri/ })).toBeEnabled();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3365-2-ileri-${bilgi.project.name}.png` });
  await page.keyboard.press('Control+y');
  await expect.poll(() => t.tasinan().length).toBe(3);
  await expect(gi.getByRole('button', { name: /İleri/ })).toHaveCount(0);
  await expect.poll(() => t.s.satirlar.filter((x) => x.komut.tur !== 'diz').length).toBe(2);
  // Düz tıklama kümeyi bırakır.
  await page.keyboard.press('Escape');
  await expect(tahta.locator('[data-coklu]')).toHaveCount(0);
  // Yakınlaştırma: sürgü en yakına Gün'ü basar; Seçileni sığdır seçili işi genişletir.
  const olcek = kokpit.getByRole('group', { name: 'Ölçek' });
  const surgu = olcek.getByRole('slider', { name: 'Yakınlaştırma' });
  await surgu.fill('100');
  await expect(olcek.getByRole('button', { name: 'Gün', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await olcek.getByRole('button', { name: '3 gün', exact: true }).click();
  const en = async () => (await tahta.locator('[data-is="S1.a1"]').boundingBox())?.width ?? 0;
  const once = await en();
  await tahta.locator('[data-is="S1.a1"]').click();
  await olcek.getByRole('button', { name: 'Seçileni sığdır' }).click();
  await expect.poll(en).toBeGreaterThan(once * 2);
  // İş tahtanın görünen genişliğinin içindedir (yatayda).
  await expect.poll(async () => {
    const k = await tahta.boundingBox(), b = await tahta.locator('[data-is="S1.a1"]').boundingBox();
    return k && b ? b.x >= k.x && b.x + b.width <= k.x + k.width : false;
  }).toBe(true);
  await tahta.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3365-2-sigdir-${bilgi.project.name}.png` });
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// Kart 3330 a, dilim 3c: fason adımın satırında açık satın alma siparişindeki firma tarihi ve sipariş numarası yazar. Burada S1'in ikinci
// adımı fasondur; tarih ve numara kaynağın gerçek cevabına eklenen uydurma emir okumasındadır.
test('Kokpit 3330-3c: fason adımın satırında firma tarihi ve sipariş numarası; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  // Plan firma tarihine göre dizilmiştir: fason adım 24.10 08:00'de döner (eksen 19.10 00:00'dan saat: 128).
  const ops = { ...ILK, 'S1.a2': { job: 'S1', m: '@F1', S: 57, C: 128, fas: 1 } } as unknown as Record<string, Is>;
  const c = calisma(ops, {});
  c.D.urunler = c.D.urunler.map((u) => (u.id === 'U1' ? { ...u, rota: [u.rota[0]!, { k: 'a2', ad: 'Kaplama', bag: [['a1', 'FS']], fason: 'F1', tezgahlar: [] }] } : u)) as typeof c.D.urunler;
  (c.D as Record<string, unknown>)['fasoncular'] = [{ id: 'F1', ad: 'Deneme Kaplama', kapasite: 999, sureGun: 1, cikisGunleri: ['pzt', 'sal', 'car', 'per', 'cum', 'cmt'], cikisSaat: 16 }];
  await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: plan(ops) }));
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const yer = { fasonId: 'F1', terminGun: 2, stationId: null, setup: null, cycle: null, fasonSiparis: { tarih: '2026-10-24', siparisNo: 'ORN-SA-7' } };
    await json(r, kaynakCevabi({ emirler: { opYer: { 'S1|root|2': yer } } }));
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  await kokpit.locator('[data-kart="S1"]').click();
  const not = kokpit.locator('[data-adim-satir="S1.a2"] small[data-firma]');
  await expect(not).toHaveText('Firma tarihi 24.10 · sipariş ORN-SA-7');
  await not.scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await expect(kokpit.locator('[data-adim-satir="S1.a2"] td[data-ad="Bitiş"]')).toContainText('24.10');
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3330-3c-firma-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// 5186: parça siparişteki dönüş gününden sonra çıkıyor; plan fasonun kendi süresini sayar.
test('Kokpit 5186: siparişteki dönüş günü tutmuyorsa fason satırı bunu yazar; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  // Fason adım 21.10 09:00'da çıkar (eksen 19.10 00:00'dan saat: 57); siparişteki dönüş günü 20.10'dur.
  const ops = { ...ILK, 'S1.a2': { job: 'S1', m: '@F1', S: 57, C: 128, fas: 1 } } as unknown as Record<string, Is>;
  const c = calisma(ops, {});
  c.D.urunler = c.D.urunler.map((u) => (u.id === 'U1' ? { ...u, rota: [u.rota[0]!, { k: 'a2', ad: 'Kaplama', bag: [['a1', 'FS']], fason: 'F1', tezgahlar: [] }] } : u)) as typeof c.D.urunler;
  (c.D as Record<string, unknown>)['fasoncular'] = [{ id: 'F1', ad: 'Deneme Kaplama', kapasite: 999, sureGun: 1, cikisGunleri: ['pzt', 'sal', 'car', 'per', 'cum', 'cmt'], cikisSaat: 16 }];
  await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: plan(ops) }));
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const yer = { fasonId: 'F1', terminGun: 2, stationId: null, setup: null, cycle: null, fasonSiparis: { tarih: '2026-10-20', siparisNo: 'ORN-SA-7' } };
    await json(r, kaynakCevabi({ emirler: { opYer: { 'S1|root|2': yer } } }));
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  await kokpit.locator('[data-kart="S1"]').click();
  const not = kokpit.locator('[data-adim-satir="S1.a2"] small[data-firma]');
  await expect(not).toHaveText('Firma tarihi 20.10 · sipariş ORN-SA-7 · siparişteki dönüş günü yetişmiyor');
  await not.scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await expect(kokpit.locator('[data-adim-satir="S1.a2"] td[data-ad="Bitiş"]')).toContainText('24.10');
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5186-donus-gunu-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// Kart 3369 a: emrin malzemesi rotadan önceki satırdır. Pay plan kaydından (uydurma), sipariş no ve tedarikçi satın alma ekinden gelir.
test('Kokpit 3369: malzeme satırı adımlardan önce; şirket, termin, stoktan ve siparişten miktar; geç emrin nedeni malzeme; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  // S1'in tornası malzemeyi bekleyerek 20.10 08:00'de (eksen saati 32) başlar; S3'ün malzemesinin 40 adedi için sipariş yok.
  const ops = { ...ILK, 'S1.a1': { job: 'S1', m: 'M1', S: 32, C: 40, why: { t: 'malzeme' } }, 'S3.a1': { job: 'S3', m: 'M1', S: 8, C: 14 } } as unknown as Record<string, Is>;
  const mal = {
    S1: [{ kod: 'H1', adim: 'a1', need: 40, t: 32, stok: 15, eksik: 0, pay: [{ tur: 'sa', kim: 7001, q: 25, gelis: 32, tb: 0 }] }],
    S3: [{ kod: 'H2', adim: 'a1', need: 60, t: 7, stok: 20, eksik: 0, pay: [{ tur: 'yok', q: 40, gelis: 7, tb: 1 }] }],
    S2: [{ kod: 'H1', adim: 'a1', need: 16, t: 7, stok: 16, eksik: 0, pay: [] }],
  };
  const c = calisma(ops, {});
  (c.D as Record<string, unknown>)['malzemeler'] = [{ kod: 'H1', ad: 'ORN-Çubuk Ø40', birim: 'kg', stok: 31 }, { kod: 'H2', ad: 'ORN-Levha 12 mm', birim: 'adet', stok: 20 }];
  await taslakSunucusu(page, (d) => ({ ...c, w: d.w, locks: d.locks, plan: { ...plan(ops), mal } }));
  await page.route('**/api/plan/satin-alma-eki', (r) => json(r, {
    acikSiparisler: [{ kod: 'H1', miktar: 25, tarih: '2026-10-20', siparisNo: 'ORN-SA-7', satir: 7001, tedarikci: 'ORN-Tedarikçi A' }], tedarikTerminleri: [],
  }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  await kokpit.locator('[data-kart="S1"]').click();
  const emir = kokpit.locator('[data-emir="S1"]');
  const satir = emir.locator('tr[data-malzeme="H1"]');
  await expect(satir).toHaveAttribute('data-durum', 'geliyor');
  await expect(satir.locator('td[data-ad="Operasyon"]')).toContainText('ORN-Çubuk Ø40 · 40 kg gerekli');
  await expect(satir.locator('td[data-ad="Şirket"]')).toHaveText('ORN-Tedarikçi Asipariş ORN-SA-7');
  await expect(satir.locator('td[data-ad="Termin"]')).toContainText('20.10');
  await expect(satir.locator('td[data-ad="Termin"]')).toContainText('Torna bu tarihten önce başlamaz');
  await expect(satir.locator('td[data-ad="Adet"]')).toHaveText('15 kg stoktan25 kg siparişten');
  // Malzeme satırı tablonun ilk satırıdır; adım satırları ondan sonra gelir.
  await expect(emir.locator('tbody > tr').first()).toHaveAttribute('data-malzeme', 'H1');
  await expect(emir.locator('[data-emir-neden="malzeme"]')).toContainText('1. adım (Torna) malzemeyi bekliyor');
  await satir.scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3369-malzeme-geliyor-${bilgi.project.name}.png` });
  // 3369-2: tahtada "Malzeme" satırı; gelişi beklenen malzeme şimdiden geliş anına çubuktur, eksik ve stoktaki çubuk olmaz. Çubuk emri seçer.
  const cubuk = kokpit.locator('.tc-pyq-tahta [data-malzeme-cubugu]');
  if (await kokpit.locator('.tc-pyq-tahta').isVisible()) {
    await expect(kokpit.locator('.tc-pyq-tahta [data-malzeme-satiri] .tc-pyq-bas')).toHaveText('Malzeme1 emir bekliyor');
    await expect(cubuk).toHaveCount(1);
    await expect(cubuk).toHaveAttribute('data-malzeme-cubugu', 'S1');
    await expect(cubuk).toContainText('ORN-Tedarikçi A');
    const kutu = await cubuk.boundingBox(), is = await kokpit.locator('.tc-pyq-tahta [data-is="S1.a1"]').boundingBox();
    expect(kutu && is && Math.abs(kutu.x + kutu.width - is.x)).toBeLessThanOrEqual(2);
    await cubuk.scrollIntoViewIfNeeded();
    // Satır öteki satırların başlığını örtmez; görüntü kaydırma bittikten sonra alınır.
    await expect(kokpit.locator('.tc-pyq-tahta [data-satir="M1"] .tc-pyq-bas')).toBeVisible();
    await expect(kokpit.locator('[data-aciklama="malzeme"]')).toHaveText('Malzeme bekleniyor');
    await page.waitForTimeout(800);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/3369-tahta-cubugu-${bilgi.project.name}.png` });
  }

  await kokpit.locator('[data-kart="S3"]').click();
  const eksik = kokpit.locator('[data-emir="S3"] tr[data-malzeme="H2"]');
  await expect(eksik).toHaveAttribute('data-durum', 'eksik');
  await expect(eksik.locator('td[data-ad="Şirket"]')).toHaveText('sipariş yok');
  await expect(eksik.locator('td[data-ad="Adet"]')).toHaveText('20 adet stoktan40 adet eksik');
  await expect(eksik.locator('td[data-ad="Durum"]')).toHaveText('Eksik');
  await eksik.scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3369-malzeme-eksik-${bilgi.project.name}.png` });

  await kokpit.locator('[data-kart="S2"]').click();
  const stokta = kokpit.locator('[data-emir="S2"] tr[data-malzeme="H1"]');
  await expect(stokta.locator('td[data-ad="Termin"]')).toHaveText('stokta');
  await expect(stokta.locator('td[data-ad="Adet"]')).toHaveText('16 kg stoktan');
  expect(ag.hatalar).toEqual([]);
});

// Kart 3297-5 a: üstteki kartlar müşteri siparişidir. Bağ plan kaynağından gelir; burada kaynağın gerçek cevabına uydurma bağ eklenir:
// S1 ve S3 aynı siparişte, S4 başka siparişte, S2 siparişe bağlı değil.
test('Kokpit 3297-5: kartlar müşteri siparişine göre toplanır; siparişin emirleri alt alta; siparişsiz emir kendi kartında; arama siparişle bulur; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await taslakSunucusu(page);
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const a = { siparis: '901', no: 'ORN-SP-101', musteri: 'Deneme Müşteri A' }, b = { siparis: '902', no: 'ORN-SP-102', musteri: 'Deneme Müşteri B' };
    await json(r, kaynakCevabi({ siparisBaglari: { S1: { ...a, kalem: 1 }, S3: { ...a, kalem: 2 }, S4: { ...b, kalem: 1 } } }));
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const serit = kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' });
  // Üç kart, termin sırasıyla: iki emirli sipariş, tek emirli sipariş, siparişsiz emir. Yerleşmesi eksik ilk kart (S4'ün siparişi) seçili açılır.
  await expect(serit.locator('[data-kart]')).toHaveCount(3);
  expect(await serit.locator('[data-kart]').evaluateAll((l) => l.map((x) => x.getAttribute('data-kart')))).toEqual(['sp:901', 'sp:902', 'S2']);
  const a = serit.locator('[data-kart="sp:901"]');
  await expect(a).toContainText('ORN-SP-101');
  await expect(a).toContainText('Deneme Müşteri A · 2 emir · termin 20.10');
  await expect(a).toContainText('3 / 3 operasyon yerleşti');
  await expect(serit.locator('[data-kart="sp:902"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(serit.locator('[data-kart="S2"]')).toContainText(/Siparişsiz · .+ · termin 30\.10/);
  await tasma();
  // Kart seçilince siparişin bütün emirleri alt alta gelir; başlık sipariş no ve emir sayısıdır.
  await a.click();
  const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
  await expect(bolum.getByRole('heading', { level: 2 })).toContainText('ORN-SP-101 · 2 emir ve operasyonları');
  expect(await bolum.locator('[data-emir]').evaluateAll((l) => l.map((x) => x.getAttribute('data-emir')))).toEqual(['S3', 'S1']);
  await expect(bolum.locator('[data-adim="S1.a2"]')).toBeVisible();
  await expect(bolum.locator('[data-adim="S3.a1"]')).toBeVisible();
  await tasma();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3297-5-siparis-${bilgi.project.name}.png`, fullPage: true });
  // Matristen emir seçilince emrin siparişinin kartı seçilir; siparişsiz emirde kendi kartı.
  await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Matris' }).click();
  await kokpit.locator('tr[data-emir="S2"] [data-emir-sec="S2"]').click();
  await expect(serit.locator('[data-kart="S2"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(bolum.getByRole('heading', { level: 2 })).toContainText('S2 · operasyonlar');
  await kokpit.locator('tr[data-emir="S3"] [data-emir-sec="S3"]').click();
  await expect(a).toHaveAttribute('aria-pressed', 'true');
  // Arama sipariş no ve müşteri adıyla da bulur: yalnız o siparişin emirleri kalır.
  const ara = kokpit.getByRole('searchbox', { name: 'Ara' });
  await ara.fill('orn-sp-101');
  await expect(kokpit.locator('tr[data-emir]')).toHaveCount(2);
  await ara.fill('müşteri b');
  await expect(kokpit.locator('tr[data-emir]')).toHaveCount(1);
  await expect(kokpit.locator('tr[data-emir="S4"]')).toBeVisible();
  await tasma();
  // Plansız emrin siparişi kendi kartındadır; karta basınca seçilir.
  await ara.fill('');
  await expect(a).toHaveAttribute('aria-pressed', 'true');
  await serit.locator('[data-kart="sp:902"]').click();
  await expect(serit.locator('[data-kart="sp:902"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(bolum.getByRole('heading', { level: 2 })).toContainText('ORN-SP-102 · 1 emir ve operasyonları');
  expect(ag.hatalar).toEqual([]);
});

// Kart 3208 a: 3B görünümü. Sahne başsız tarayıcının yazılım çizicisinde de çizilsin diye 'zorla' konur (uygulama bunu koymaz). Onaylı plan
// uydurmadır: S1'in ikinci adımı onaylı planda başka tezgâhta, S3 dört saat sonra; taslak bunları değiştirmiş sayılır.
test('Kokpit 3B: Matris düz açılır, 3B\'ye kalkar; hücre emirleri süzer; Yük ve gecikme, Önce / sonra; yatay taşma yok', async ({ page, ac, ag }) => {
  await page.addInitScript(() => { (globalThis as { tmiv2Sahne3B?: string }).tmiv2Sahne3B = 'zorla'; });
  // Onaylı planın kaynağı makine kimliğidir (sayı): tezgâhlar bu testte sayıyla adlanır.
  const no: Record<string, string> = { M1: '1', M2: '2', M3: '3' };
  const ops = Object.fromEntries(Object.entries(ILK).map(([k, x]) => [k, { ...x, m: no[x.m] ?? x.m }]));
  const c = calisma(ops, {});
  // İstasyonlar: torna tek başına, iki freze bir arada (Yük ve gecikme, Önce / sonra istasyona göre toplar).
  c.D.tezgahlar = c.D.tezgahlar.map((t) => ({ ...t, id: no[t.id] ?? t.id, grup: t.id === 'M1' ? '10' : '11', grupAd: t.id === 'M1' ? 'Deneme torna' : 'Deneme freze' }));
  for (const u of c.D.urunler) for (const a of u.rota) for (const t of a.tezgahlar) t.id = no[t.id] ?? t.id;
  const bas = Date.parse('2026-10-19T00:00:00+03:00');
  const iso = (h: number) => new Date(bas + h * 3_600_000).toISOString();
  const onayli: Record<string, { m: number; S: number; C: number }> = { 'S1.a1': { m: 1, S: 8, C: 16 }, 'S1.a2': { m: 3, S: 57, C: 65 }, 'S2.a1': { m: 2, S: 32, C: 40 }, 'S3.a1': { m: 1, S: 36, C: 42 } };
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: c, surum: 1 }));
  await page.route('**/api/plan/planlama-calismasi/taban-ve-canli', (r) => json(r, {
    planSurumu: 1,
    isler: Object.entries(onayli).map(([k, x], i) => ({
      k, anahtar: `ORN-${String(i + 1)}|10`, isEmriId: i + 1, uretimEmriId: i + 1, taban: null,
      canli: { kaynak: { tur: 'makine', id: x.m }, baslangic: iso(x.S), bitis: iso(x.C), parcalar: [] },
    })),
  }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: '3B' }).click();
  const sahne = kokpit.locator('.tc-pyq-3b-sahne');
  await expect(sahne).toHaveAttribute('data-cizici', 'tamam', { timeout: 20_000 });
  // Düz açılış: tezgâh ve gün adları sahnenin üstünde yazılı.
  await sahne.scrollIntoViewIfNeeded();
  const yazi = (m: RegExp) => sahne.locator('.tc-pyq-3b-et:not([hidden])').filter({ hasText: m }).first();
  const tez = yazi(/^T-01$/), gun = yazi(/^(Pzt )?19$/);
  await expect(tez).toBeVisible();
  await expect(gun).toBeVisible();
  // Hücre: gün sütunu ile tezgâh satırının kesişimi (üstten bakış).
  const t = await tez.boundingBox(), g = await gun.boundingBox();
  if (!t || !g) throw new Error('yazı yeri okunamadı');
  await page.mouse.click(g.x + g.width / 2, t.y + t.height / 2);
  const panel = kokpit.getByRole('complementary', { name: 'Açıklama' });
  await expect(panel.getByRole('heading')).toContainText('T-01 ·');
  await expect(panel.getByRole('list', { name: 'Hücrenin emirleri' }).getByRole('button')).toHaveCount(1);
  const satir = kokpit.getByRole('region', { name: 'Emirler', exact: true }).locator('tbody tr');
  await expect(satir).toHaveCount(1);
  await expect(satir.first()).toContainText('S1');
  await kokpit.getByRole('button', { name: 'Süzgeci kaldır' }).click();
  await expect(satir).toHaveCount(4);
  const kaldir = kokpit.getByRole('button', { name: "3B'ye kaldır" });
  await kaldir.click();
  await expect(kokpit.getByRole('button', { name: "2B'ye indir" })).toHaveAttribute('aria-pressed', 'true');
  await kokpit.getByRole('group', { name: 'Kamera' }).getByRole('button', { name: 'Yandan' }).click();
  await expect(kokpit.getByRole('group', { name: 'Kamera' }).getByRole('button', { name: 'Yandan' })).toHaveAttribute('aria-pressed', 'true');

  const bakis = kokpit.getByRole('group', { name: '3B bakış' });
  await bakis.getByRole('button', { name: 'Yük ve gecikme' }).click();
  await expect(kokpit.locator('.tc-pyq-3b-boyut')).toContainText('taslakta yeri değişen');
  await expect(panel).toContainText('darboğaz');
  await expect(yazi(/^%100$/)).toBeVisible();
  // İstasyon başlığı telefonda eğik bakışta yazılmaz (yer dar), yalnız üstten bakışta.
  if ((page.viewportSize()?.width ?? 0) >= 768) await expect(yazi(/^Deneme freze$/)).toBeVisible();
  // İstasyon başlığı tezgâh kodunu örtmez.
  await expect(tez).toBeVisible();
  await bakis.getByRole('button', { name: 'Önce / sonra' }).click();
  await expect(panel).toContainText('Geç emir');
  const kaydir = kokpit.getByRole('slider', { name: 'Önce ve sonra arası' });
  await expect(kaydir).toHaveValue('100');
  await kokpit.getByRole('button', { name: 'Önce ↔ Sonra' }).click();
  await expect(kaydir).toHaveValue('0');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

// Kalabalık atölyede boş tezgâhlar ızgarayı uzatıp çubukları okunmaz kılmasın: 8'den çok tezgâhta yalnız yükü olanlar çizilir, düğme hepsini açar.
test('Kokpit 3B: tezgâh çoksa yalnız yükü olan tezgâhlar çizilir, düğmeyle hepsi', async ({ page, ac, ag }) => {
  await page.addInitScript(() => { (globalThis as { tmiv2Sahne3B?: string }).tmiv2Sahne3B = 'zorla'; });
  const c = calisma({ ...ILK }, {});
  const yedek = Array.from({ length: 9 }, (_, i) => ({ id: `Y${String(i + 1)}`, kod: `Y-0${String(i + 1)}`, ad: `Deneme yedek ${String(i + 1)}` }));
  c.D.tezgahlar = [...c.D.tezgahlar, ...yedek];
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: c, surum: 1 }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: '3B' }).click();
  const yazi = (ad: RegExp) => kokpit.locator('.tc-pyq-3b-etiketler span').filter({ hasText: ad });
  await expect(yazi(/^T-01$/)).toBeVisible({ timeout: 20_000 });
  const secim = kokpit.getByRole('group', { name: 'Tezgâhlar' });
  await expect(secim.getByRole('button', { name: 'Yükü olan (2)' })).toHaveAttribute('aria-pressed', 'true');
  await expect(yazi(/^Y-0\d$/)).toHaveCount(0);
  await secim.getByRole('button', { name: 'Tümü (12)' }).click();
  // Dar ekranda çakışan tezgâh kodu gizlenir; etiketin sahnede olması yeter.
  await expect(yazi(/^Y-01$/)).toHaveCount(1);
  if ((page.viewportSize()?.width ?? 0) >= 768) await expect(yazi(/^Y-01$/)).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

// 3282 1b, 3561: Ayarlar artık Ayarlar ve raporlar sayfasıdır; değişiklik önce etkisiyle gösterilir (değerlendirme ucu, plan-uygula),
// Uygula planı taslağa alır. Kokpit'in Araçlar menüsündeki Ayarlar bu sayfaya gider. Sunucu cevapları uydurmadır.
test('Kokpit 3282 1b: Araçlar > Ayarlar sayfaya gider; dondurma değişir, etkisi önce ve sonra görünür, Uygula; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  await page.route('**/api/plan/motor-ayarlari', (r) => json(r, {
    guncel: { surumId: null, degerler: { amac: 'sirali', eksikStok: 'varsay', kural: 'atcs', ogrenme: 'kapali', acilPay: 0.05, bolmeKip: 'otomatik', bolmeMaks: 3 }, yazan: null, zaman: null }, taslak: null,
  }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  await arac(kokpit, 'Ayarlar');
  await expect(page).toHaveURL(/\/plan\/ayarlar/);
  await page.goto('/plan/ayarlar?yer=zaman');
  const sayfa = page.locator('.tc-pya');
  await expect(sayfa).toBeVisible({ timeout: 20_000 });
  const dondurma = sayfa.getByLabel(/Dondurulmuş bölge/);
  await dondurma.fill('8');
  await dondurma.blur();
  await expect(sayfa.getByText('Dondurulmuş bölge: 4 sa → 8 sa')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3282-ayarlar-${bilgi.project.name}.png` });
  await sayfa.getByRole('button', { name: 'Etkisini gör' }).click();
  const etki = sayfa.getByRole('region', { name: 'Ayarın etkisi' });
  await expect(etki.getByText('1 → 0')).toBeVisible({ timeout: 10_000 });
  // Ayar taslağa yazılır, etkisi taslağın görünümünde hesaplanır; ortak çalışma değişmez.
  expect(t.s.komutlar).toEqual([{ tur: 'ayar', ayar: { w: { dondurma: 8 }, param: {}, ac: [], kapat: [] }, ayrinti: expect.any(String) as unknown }]);
  expect(t.s.degerlendirme).toEqual([{ taslakSurumu: 1, istek: { tur: 'plan-uygula', isler: ['*'] } }]);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  for (const k of await page.getByRole('button', { name: 'Bildirimi kapat' }).all()) await k.click();
  await etki.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3282-ayar-etki-${bilgi.project.name}.png` });
  await etki.getByRole('button', { name: 'Uygula' }).click();
  await expect(etki).toHaveCount(0);
  // Uygula hesaplanan planı taslağa yazar.
  expect(t.s.satirlar.map((x) => x.komut.tur)).toEqual(['ayar', 'diz']);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 3561 Z4: çalışma açıkken ayar yerleri: Kontrol (farklı satırlı), Zaman (yapışık çubuk), Kısıtlar, Öncelik ve bedel; her genişlikte taşma yok.
test('Planlama ayarları 3561: çalışma açıkken Kontrol, Zaman çubuğu, Kısıtlar ve Öncelik görünür; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await taslakSunucusu(page);
  await page.route('**/api/plan/motor-ayarlari', (r) => json(r, {
    guncel: { surumId: null, degerler: { amac: 'sirali', eksikStok: 'varsay', kural: 'atcs', ogrenme: 'kapali', acilPay: 0.05, bolmeKip: 'otomatik', bolmeMaks: 3 }, yazan: null, zaman: null }, taslak: null,
  }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/ayarlar?yer=zaman');
  const sayfa = page.locator('.tc-pya');
  await expect(sayfa).toBeVisible({ timeout: 20_000 });
  const ad = bilgi.project.name;
  const basla = page.getByRole('button', { name: 'Başlayalım' });
  if (await basla.isVisible()) await basla.click();
  const cek = async (n: string): Promise<void> => {
    expect((await tasmaOlc(page)).belge, n).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/3561-calisma-${n}-${ad}.png` });
  };
  const dondurma = sayfa.getByLabel(/Dondurulmuş bölge/);
  await dondurma.fill('8');
  await dondurma.blur();
  await expect(sayfa.getByText('Dondurulmuş bölge: 4 sa → 8 sa')).toBeVisible();
  await cek('zaman-cubuk');
  const gec = async (adi: RegExp, bolum: string): Promise<void> => {
    const liste = page.getByRole('navigation', { name: 'Ayarlar ve raporlar', exact: true });
    if (!(await liste.isVisible())) await page.getByRole('link', { name: 'Listeye dön' }).click();
    await liste.getByRole('link', { name: adi }).click();
    await expect(page).toHaveURL(new RegExp(`yer=${bolum}$`));
  };
  await gec(/^Bütün plan ayarları/, 'kontrol');
  await expect(sayfa.getByRole('table')).toBeVisible();
  await expect(sayfa.getByText('Dondurulmuş bölge').first()).toBeVisible();
  await cek('kontrol');
  await gec(/^Uyulacak kurallar/, 'kisit');
  await expect(sayfa.getByRole('heading', { name: 'Açılıp kapanan kısıtlar' })).toBeVisible();
  await cek('kisitlar');
  await gec(/^Öncelik ve bedel/, 'oncelik');
  await expect(page.getByRole('heading', { name: 'Öncelik ve bedel', level: 2 })).toBeVisible();
  await cek('oncelik');
});

// Kart 3304 a: planın yönü yalnız üst şeritteki Yön düğmesindedir (her genişlikte); emrin yönü emrin satırında tek satırdır.
test('Kokpit 3282 1c: plan yönü üst şeritte, emrin yönü emir satırında; etkisini gösterir, Uygula; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  await page.route('**/api/plan/motor-ayarlari', (r) => json(r, {
    guncel: { surumId: null, degerler: { amac: 'sirali', eksikStok: 'varsay', kural: 'atcs', ogrenme: 'kapali', acilPay: 0.05, bolmeKip: 'otomatik', bolmeMaks: 3 }, yazan: null, zaman: null }, taslak: null,
  }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  // Düğme geçerli yönü yazar, menüde iki yön açıklamasıyla durur; öteki yön seçilince yalnız yönün etkisini taşıyan küçük panel açılır.
  const ustYon = kokpit.getByRole('button', { name: 'Plan', exact: true });
  const yonMenusu = kokpit.getByRole('menu', { name: 'Plan' });
  const panel = kokpit.getByRole('complementary', { name: 'Aparat, takım ve ölçü aleti kısıtı' });
  const yonEtkisi = panel.getByRole('region', { name: 'Ayarın etkisi' });
  await expect(kokpit.getByRole('button', { name: /^Tüm plan:/ })).toHaveCount(0);
  await ustYon.click();
  await yonMenusu.getByRole('button', { name: 'Seçili sipariş ve plan ayarları' }).click();
  await expect(yonMenusu.getByRole('menuitemradio', { name: /^İleriye/ })).toHaveAttribute('aria-checked', 'true');
  await expect(yonMenusu.getByRole('menuitemradio', { name: /Teslimden geriye/ })).toContainText('iş termine yetişecek en geç saatte başlar');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await yonMenusu.getByRole('menuitemradio', { name: /Teslimden geriye/ }).click();
  await expect(yonMenusu).toHaveCount(0);
  await expect(panel).toContainText('İleriye → Teslimden geriye');
  await expect(yonEtkisi.getByRole('button', { name: 'Uygula' })).toBeVisible();
  // Yön paneli öteki ayarları taşımaz; onlar Araçlar > Ayarlar'dadır ve orada yön yoktur.
  await expect(panel.getByRole('combobox')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3282-yon-panel-${bilgi.project.name}.png` });
  expect(t.s.komutlar).toEqual([{ tur: 'ayar', ayar: { w: { yon: 'geri' }, param: {}, ac: [], kapat: [] }, ayrinti: 'Planlama yönü: İleri: hemen başla → Geri: teslimden geriye' }]);
  // Etki beklerken ekranda tek birincil Uygula'dır: üst çubuktaki Canlıya al kapalıdır. Vazgeç komutu geri alır ve paneli kapatır.
  await expect(kapi(kokpit)).toBeDisabled();
  await yonEtkisi.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(panel).toHaveCount(0);
  expect(t.s.satirlar).toEqual([]);
  t.s.komutlar.length = 0;
  // Geçerli yön seçilirse menü kapanır; panel açılmaz, plana dokunulmaz.
  await ustYon.click();
  await yonMenusu.getByRole('menuitemradio', { name: /^İleriye/ }).click();
  await expect(yonMenusu).toHaveCount(0);
  await expect(panel).toHaveCount(0);
  expect(t.s.komutlar).toEqual([]);
  // Etki beklerken panel X ile kapatılırsa kilit kalkar: komut taslakta kalır, Canlıya al yeniden açılır (Test T1).
  await ustYon.click();
  await yonMenusu.getByRole('menuitemradio', { name: /Teslimden geriye/ }).click();
  await expect(yonEtkisi.getByRole('button', { name: 'Uygula' })).toBeVisible();
  const canli = kapi(kokpit);
  await expect(canli).toBeDisabled();
  await panel.getByRole('button', { name: 'Yönü kapat' }).click();
  await expect(panel).toHaveCount(0);
  await expect(canli).toBeEnabled();
  await kokpit.getByRole('group', { name: 'Geri ve İleri' }).getByRole('button', { name: /Geri/ }).click();
  await expect.poll(() => t.s.satirlar.length).toBe(0);
  t.s.komutlar.length = 0;

  // Emrin yönü emrin satırında tek satırdır; Değiştir seçenekleri açar, seçim etkisiyle uygulanır.
  await kokpit.locator('[data-kart="S4"]').click();
  const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
  await expect(bolum.getByText('Bu emir: tüm planla aynı (İleriye)')).toBeVisible();
  await bolum.getByRole('button', { name: 'S4 yönünü değiştir' }).click();
  const yon = bolum.getByRole('group', { name: 'Bu emrin yönü' });
  await expect(yon.getByRole('button', { name: 'Tüm planla aynı (İleriye)' })).toHaveAttribute('aria-pressed', 'true');
  await yon.getByRole('button', { name: 'Teslimden geriye' }).click();
  const etki = bolum.getByRole('region', { name: 'Yönün etkisi' });
  await expect(etki.getByText('1 → 0')).toBeVisible({ timeout: 10_000 });
  expect(t.s.komutlar).toEqual([{ tur: 'yon', emirId: 'S4', yon: 'geri' }]);
  for (const k of await page.getByRole('button', { name: 'Bildirimi kapat' }).all()) await k.click();
  await etki.scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3282-yon-emir-${bilgi.project.name}.png` });
  await etki.getByRole('button', { name: 'Uygula' }).click();
  await expect(etki).toHaveCount(0);
  await expect(yon.getByRole('button', { name: 'Teslimden geriye' })).toHaveAttribute('aria-pressed', 'true');
  await expect(bolum.getByText('Bu emir: Teslimden geriye (tüm plan: İleriye)')).toBeVisible();
  await expect(bolum.getByText('Plandan ayrı')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 3282 2a-1: üst şeritteki Duruş ve mesai; tahtada çubuk; arıza taslağa yazılır, etkisi görünür, Uygula; kendiliğinden gelen bakım silinmez; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  t.s.ortak = { ...t.s.ortak, down: [{ m: 'M2', from: 30, to: 34, neden: 'bakım', oto: 1, bakim: 'ORN-b1' }] };
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  await arac(kokpit, 'Duruş ve mesai');
  const panel = kokpit.getByRole('complementary', { name: 'Duruş ve mesai' });
  await panel.getByLabel('Tezgâh').selectOption('M2');
  const oto = panel.getByRole('listitem').filter({ hasText: 'kendiliğinden geldi' });
  await expect(oto).toBeVisible();
  await expect(oto.getByRole('button')).toHaveCount(0);
  await panel.getByLabel('Başlangıç').fill('2026-10-20T08:00');
  await panel.getByLabel('Bitiş').fill('2026-10-20T16:00');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3282-2a1-kapasite-${bilgi.project.name}.png` });
  await panel.getByRole('button', { name: 'Duruş ekle, etkisini gör' }).click();
  const etki = panel.getByRole('region', { name: 'Duruşun etkisi' });
  await expect(etki).toBeVisible({ timeout: 10_000 });
  expect(t.s.komutlar).toEqual([{ tur: 'durus', tezgah: 'M2', bas: 32, bit: 40, neden: 'arıza' }]);
  await etki.getByRole('button', { name: 'Uygula' }).click();
  await expect(etki).toHaveCount(0);
  const yeni = panel.getByRole('listitem').filter({ hasText: /^Arıza/ }).first();
  await expect(yeni).toBeVisible();
  await expect(yeni).toBeFocused();
  // Planlı duruşlar tahtada tezgâhın satırında kesik kenarlı çubuktur (arıza ve kendiliğinden gelen bakım).
  const serit = kokpit.locator('.tc-pyq-satir[data-satir="M2"]');
  await expect(serit.locator('.tc-pyq-durus[data-plan="arıza"]')).toHaveAttribute('title', 'Arıza · 20.10 Sal 08:00 → 20.10 Sal 16:00');
  await expect(serit.locator('.tc-pyq-durus[data-plan="bakım"]')).toHaveCount(1);
  // Telefonda tahta yerine liste durur; çubuk görüntüde tahtalı genişliklerde görünsün.
  if (bilgi.project.name !== 'g360') await serit.locator('.tc-pyq-durus[data-plan="arıza"]').scrollIntoViewIfNeeded();
  await taslakVar(kokpit);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3282-2a1-kapasite-sonra-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// 3335 a, tezgâhta sorun bildir: tahtada tezgâh adına (telefonda listedeki tezgâh başlığının düğmesine) basınca Duruş ve mesai o tezgâhla
// açılır; arıza aynı taslak komutuyla yazılır ve etkisi görünür.
test('Kokpit 3335-3a: tezgâh adından sorun bildir; Duruş ve mesai o tezgâhla açılır, arıza taslağa yazılır, etkisi görünür; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const telefon = bilgi.project.name === 'g360';
  const dugme = kokpit.locator(`${telefon ? '.tc-pyq-liste' : '.tc-pyq-satir'} [data-sorun-bildir="M2"]`);
  await expect(dugme).toHaveAccessibleName('F-01 için sorun bildir');
  const kutu = await dugme.boundingBox();
  expect(kutu?.height ?? 0).toBeGreaterThanOrEqual(telefon ? 44 : 24);
  // Karşılama penceresi görüntüyü örtmesin.
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible().catch(() => false)) await karsilama.click();
  await dugme.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3a-dugme-${bilgi.project.name}.png` });
  await dugme.click();
  const panel = kokpit.getByRole('complementary', { name: 'Duruş ve mesai' });
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Tezgâh')).toHaveValue('M2');
  await expect(panel.getByLabel('Tür')).toBeFocused();
  // Bölümün başı görünür kalır: hangi tezgâh için açıldığı dar ekranda da okunur.
  await expect(panel.getByLabel('Tezgâh')).toBeInViewport({ ratio: 1 });
  await expect(panel.getByLabel('Tür')).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3a-form-${bilgi.project.name}.png` });
  await panel.getByLabel('Başlangıç').fill('2026-10-20T08:00');
  await panel.getByLabel('Bitiş').fill('2026-10-20T16:00');
  await panel.getByRole('button', { name: 'Duruş ekle, etkisini gör' }).click();
  await expect(panel.getByRole('region', { name: 'Duruşun etkisi' })).toBeVisible({ timeout: 10_000 });
  expect(t.s.komutlar).toEqual([{ tur: 'durus', tezgah: 'M2', bas: 32, bit: 40, neden: 'arıza' }]);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3a-etki-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// 3335 a, adıma sorun bildir (3b): operasyon satırındaki düğme paneli o adımla açar; uzama taslağa "adim-uzadi" komutuyla yazılır, etkisi
// görünür, Uygula'dan sonra satırın bitişinde yazar; "Uzamayı kaldır" silme komutunu yazar.
test('Kokpit 3335-3b: operasyon satırından adıma sorun bildir; uzama taslağa yazılır, etkisi görünür, Uygula; satırda yazar; kaldırılır; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible().catch(() => false)) await karsilama.click();
  await kokpit.locator('[data-kart="S1"]').click();
  const satir = kokpit.locator('[data-adim-satir="S1.a1"]');
  const dugme = satir.locator('[data-adim-sorun="S1.a1"]');
  await expect(dugme).toHaveAccessibleName('Torna için sorun bildir');
  const kutu = await dugme.boundingBox();
  expect(kutu?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(kutu?.width ?? 0).toBeGreaterThanOrEqual(44);
  // Kart düzeninde (360, 768) düğme yazısıyla durur; geniş tabloda yalnız simge.
  await expect(dugme.locator("span")).toBeVisible({ visible: bilgi.project.name !== "g1280" });
  await dugme.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3b-dugme-${bilgi.project.name}.png` });
  await dugme.click();
  const panel = kokpit.getByRole('complementary', { name: 'Adıma sorun bildir' });
  await expect(panel).toBeVisible();
  const alan = panel.getByLabel('Kaç saat uzadı');
  await expect(alan).toBeFocused();
  await expect(alan).toBeInViewport({ ratio: 1 });
  await expect(panel.locator('dl')).toContainText('Torna');
  await expect(panel.locator('dl')).toContainText('T-01');
  await alan.fill('0,1');
  await panel.getByRole('button', { name: 'Etkisini gör' }).click();
  await expect(panel.getByRole('alert')).toHaveText('Uzamayı 0,25 ile 240 saat arasında, çeyrek saat adımıyla girin.');
  expect(t.s.komutlar).toEqual([]);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3b-form-${bilgi.project.name}.png` });
  await alan.fill('2,5');
  await panel.getByRole('button', { name: 'Etkisini gör' }).click();
  const etki = panel.getByRole('region', { name: 'Uzamanın etkisi' });
  await expect(etki).toBeVisible({ timeout: 10_000 });
  expect(t.s.komutlar).toEqual([{ tur: 'adim-uzadi', isId: 'S1.a1', ekSaat: 2.5 }]);
  // Uzama gecikmeyi azaltmaz: etki kötüleşme tonundadır.
  await expect(etki.locator('dd[data-yon="kotu"]').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3b-etki-${bilgi.project.name}.png` });
  await etki.getByRole('button', { name: 'Uygula' }).click();
  await expect(etki).toHaveCount(0);
  await expect(satir.locator('[data-adim-ek]')).toHaveText('uzadı +2,5 sa');
  await expect(panel.locator('[data-adim-ek]')).toHaveText('+2,5 sa');
  // Plandaki bitiş uzamayı içerir: 16:00 + 2,5 saat.
  await expect(panel.locator('dl')).toContainText('19.10 Pzt 18:30');
  await expect(satir.locator('td[data-ad="Bitiş"]')).toContainText('19.10 Pzt 18:30');
  await expect(panel.getByLabel('Toplam kaç saat uzadı')).toBeVisible();
  await taslakVar(kokpit);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3b-sonra-${bilgi.project.name}.png` });
  await panel.getByRole('button', { name: 'Uzamayı kaldır' }).click();
  await expect(panel.getByRole('region', { name: 'Uzamanın etkisi' })).toBeVisible({ timeout: 10_000 });
  expect(t.s.komutlar.at(-1)).toEqual({ tur: 'adim-uzadi-sil', isId: 'S1.a1' });
  expect(ag.hatalar).toEqual([]);
});

// 3335 a, adıma sorun bildir (3c): aynı panelde "Malzeme yok" seçilir, geliş tarihi ve saati girilir; taslağa "adim-bekler" komutuyla
// yazılır, etkisi görünür, Uygula'dan sonra satırın başlangıcında yazar; "Bildirimi kaldır" silme komutunu yazar.
test('Kokpit 3335-3c: adıma malzeme yok bildirilir; bekleme taslağa yazılır, etkisi görünür, Uygula; satırda yazar; kaldırılır; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible().catch(() => false)) await karsilama.click();
  await kokpit.locator('[data-kart="S1"]').click();
  const satir = kokpit.locator('[data-adim-satir="S1.a1"]');
  await satir.locator('[data-adim-sorun="S1.a1"]').click();
  const panel = kokpit.getByRole('complementary', { name: 'Adıma sorun bildir' });
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Sorun', { exact: true }).locator('option')).toHaveText(['Adım uzadı', 'Malzeme yok', 'Kişi yok']);
  await panel.getByLabel('Sorun', { exact: true }).selectOption('kisi');
  await expect(panel.getByLabel('Ne zamana kadar')).toBeVisible();
  await panel.getByLabel('Sorun', { exact: true }).selectOption('malzeme');
  const alan = panel.getByLabel('Malzeme ne zaman gelir');
  await expect(alan).toBeInViewport({ ratio: 1 });
  await alan.fill('2026-10-18T10:00');
  await panel.getByRole('button', { name: 'Etkisini gör' }).click();
  await expect(panel.getByRole('alert')).toHaveText('Şimdiden sonraki bir tarih ve saat girin.');
  expect(t.s.komutlar).toEqual([]);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3c-form-${bilgi.project.name}.png` });
  await alan.fill('2026-10-21T08:00');
  await panel.getByRole('button', { name: 'Etkisini gör' }).click();
  const etki = panel.getByRole('region', { name: 'Beklemenin etkisi' });
  await expect(etki).toBeVisible({ timeout: 10_000 });
  expect(t.s.komutlar).toEqual([{ tur: 'adim-bekler', isId: 'S1.a1', kadar: 56, neden: 'malzeme' }]);
  // Bekleme gecikmeyi azaltmaz: etki kötüleşme tonundadır.
  await expect(etki.locator('dd[data-yon="kotu"]').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3c-etki-${bilgi.project.name}.png` });
  await etki.getByRole('button', { name: 'Uygula' }).click();
  await expect(etki).toHaveCount(0);
  await expect(satir.locator('[data-adim-bekle]')).toHaveText("bekliyor: malzeme yok, 21.10 Çar 08:00'e kadar");
  await expect(panel.locator('[data-adim-bekle]')).toHaveText("malzeme yok, 21.10 Çar 08:00'e kadar");
  await expect(satir.locator('[data-adim-bekle]')).toBeVisible();
  // Adım beklemeden sonra başlar (21.10 08:00), ardılı o bitince (21.10 16:00).
  await expect(satir.locator('td[data-ad="Bitiş"]')).toContainText('21.10 Çar 16:00');
  await expect(kokpit.locator('[data-adim-satir="S1.a2"] td[data-ad="Bitiş"]')).toContainText('22.10 Per 00:00');
  await taslakVar(kokpit);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3335-3c-sonra-${bilgi.project.name}.png` });
  await panel.getByRole('button', { name: 'Bildirimi kaldır' }).click();
  await expect(panel.getByRole('region', { name: 'Beklemenin etkisi' })).toBeVisible({ timeout: 10_000 });
  expect(t.s.komutlar.at(-1)).toEqual({ tur: 'adim-bekler-sil', isId: 'S1.a1' });
  expect(ag.hatalar).toEqual([]);
});

// 3282 2a-2: ek mesai operatörle. Kişiler uydurmadır; Deneme gündüz kendi vardiyası 1 (08:00–16:00), cumartesi de çalışır.
test('Kokpit 3282 2a-2: ek mesai operatörle taslağa yazılır, etkisi görünür, Uygula; kendi vardiyasıyla kesişen operatör listede yok; tezgâhta işaret; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page, (d) => {
    const x = calismaKur(d);
    return { ...x, D: { ...x.D, personel: [{ id: '7', ad: 'Deneme gündüz', vardiya: '1', gruplar: [], makineler: ['M2'] }, { id: '8', ad: 'Deneme gece', vardiya: '2', gruplar: [], makineler: ['M2'] }] } };
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  await arac(kokpit, 'Duruş ve mesai');
  const panel = kokpit.getByRole('complementary', { name: 'Duruş ve mesai' });
  await panel.getByLabel('Tezgâh').selectOption('M2');
  const form = panel.getByRole('form', { name: 'Ek mesai ekle' });
  await form.getByLabel('Gün').fill('2026-10-24');
  await form.getByLabel('Vardiya').selectOption('1');
  await expect(form.getByLabel('Operatör').locator('option')).toHaveText(['Deneme gece']);
  await form.getByLabel('Vardiya').selectOption('2');
  await expect(form.getByLabel('Operatör').locator('option')).toHaveText(['Deneme gündüz', 'Deneme gece']);
  await form.getByLabel('Operatör').selectOption('7');
  await expect(form.getByText('Bu hafta ek mesai: 0 / 8 saat.')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3282-2a2-mesai-${bilgi.project.name}.png` });
  await form.getByRole('button', { name: 'Ek mesai ekle, etkisini gör' }).click();
  const etki = panel.getByRole('region', { name: 'Ek mesainin etkisi' });
  await expect(etki).toBeVisible({ timeout: 10_000 });
  expect(t.s.komutlar).toEqual([{ tur: 'ek-mesai', tezgah: 'M2', gun: 5, vardiya: '2', personel: '7' }]);
  await etki.getByRole('button', { name: 'Uygula' }).click();
  await expect(etki).toHaveCount(0);
  const yeni = panel.getByRole('listitem').filter({ hasText: '24.10 Cmt 16:00–00:00 · Deneme gündüz' });
  await expect(yeni).toBeFocused();
  await expect(panel.getByRole('button', { name: 'F-01 24.10 Cmt 16:00–00:00 ek mesaisini sil' })).toBeVisible();
  // Tezgâhın satır başlığında işaret (telefonda listede).
  await expect(kokpit.locator('.tc-pyq-mesai-isaret:visible').first()).toHaveAttribute('title', 'Ek mesai: 24.10 Cmt 16:00–00:00');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/3282-2a2-mesai-sonra-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// Araçlar menüsü düğmenin altında tam görünür: düğme şeridin solunda olsa da (şerit ikinci satıra indiğinde) menü sola taşıp kesilmez.
test('Kokpit Araçlar menüsü: bütün maddeler ekranın içinde görünür, sola ve sağa taşmaz', async ({ page, ac }, bilgi) => {
  await taslakSunucusu(page, (d) => ({ ...calisma(ILK, {}), w: d.w, locks: d.locks, plan: plan(ILK) }));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await gorunumAc(kokpit);
  const menu = kokpit.getByRole('menu', { name: 'Araçlar' });
  const icinde = async (): Promise<void> => {
    await kokpit.getByRole('button', { name: 'Araçlar' }).click();
    await expect(menu).toBeVisible();
    const kok = (await kokpit.boundingBox())!, genislik = page.viewportSize()!.width;
    for (const b of [menu, ...await menu.getByRole('menuitem').all(), ...await menu.getByRole('menuitemradio').all()]) {
      const k = (await b.boundingBox())!;
      expect(k.x).toBeGreaterThanOrEqual(Math.max(0, kok.x) - 1);
      expect(k.x + k.width).toBeLessThanOrEqual(genislik + 1);
    }
  };
  await icinde();
  if (bilgi.project.name !== 'g1280') return;
  // Ara genişliklerde Araçlar düğmesi satırın soluna yaklaşır ya da ikinci satırın başına iner; hangi genişlikte olacağı araç satırının
  // içeriğine bağlıdır, bu yüzden aralık taranır. Düğme sol kenardaysa menü onunla hizalanır.
  for (const genislik of [1100, 1050, 1000, 950, 900, 850]) {
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: genislik, height: 900 });
    await icinde();
    const kok = (await kokpit.locator('.tc-pyq-ust').boundingBox())!, dugme = (await kokpit.getByRole('button', { name: 'Araçlar' }).boundingBox())!, m = (await menu.boundingBox())!;
    if (dugme.x - kok.x <= 1) expect(Math.abs(m.x - dugme.x)).toBeLessThanOrEqual(1);
  }
  await page.screenshot({ path: '/tmp/tmiv2-ekran/araclar-menu-g1100.png' });
});

// Kart 3414: planlama yolu. Kişi hangi adımda olduğunu ve yaptığının sonucunu cümleyle görür: plansız siparişte "Sistem önersin", plana
// alınınca bitiş ve termin, geç siparişte motorun kaydındaki neden ve sonucu yazılı seçenekler, taslak varken "Onaya geç".
test('Kokpit 3414: planlama yolu; plansız siparişte Sistem önersin, sonuç cümlesi, geç siparişte neden ve seçenekler, Onaya geç; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await temizOnizleme(page);
  const nedenli = (ops: Record<string, Is>) => ({ ...plan(ops), ops: { ...ops, 'S1.a2': { ...ops['S1.a2'], why: { t: 'tezgah', r: 'S2.a1' } } } });
  const t = await taslakSunucusu(page, (d) => ({ ...calismaKur(d), plan: nedenli(d.ops) }));
  await page.route('**/api/plan/planlama-calismasi/plana-al-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, tezgah = q.get('tezgah') ?? '', S = Number(q.get('baslangic'));
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: [{ isId: 'S4.a1', tezgah, S, C: S + 4 }], bitis: S + 4 });
  });
  // Freze adımı öteki frezede 24 saat erken biter.
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, S = Number(q.get('baslangic'));
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: [{ isId: q.get('isId'), tezgah: q.get('tezgah'), S, C: S + 8, tur: 'tasinan' }] });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/3414-${ad}-${bilgi.project.name}.png` }); };
  const yol = kokpit.getByRole('region', { name: 'Planlama yolu' });
  const adim = yol.locator('li[aria-current="step"]');

  // Araç satırı sade gelir: görünüm ve ölçek seçenekleri düğmeyle açılır, yeniden basınca kapanır.
  const gorunum = kokpit.locator('.tc-pyq-ust').getByRole('group', { name: 'Görünüm' });
  await expect(gorunum).toBeHidden();
  await kokpit.locator('.tc-pyq-gorunum-dugme').click();
  await expect(gorunum).toBeVisible();
  await tasma();
  await kokpit.locator('.tc-pyq-gorunum-dugme').click();
  await expect(gorunum).toBeHidden();
  // Planla menüsü ilk bakışta dört iş gösterir (4662: Geride kalanları ana bölümde).
  await kokpit.getByRole('button', { name: 'Plan', exact: true }).click();
  const planla = kokpit.getByRole('menu', { name: 'Plan' });
  await expect(planla.getByRole('menuitem').filter({ visible: true })).toHaveText([/Planı güncelle/, /Plansızları yerleştir/, /Baştan kur…/, /Geride kalanları baştan kur/]);
  await cek('planla-menusu');
  await page.keyboard.press('Escape');

  // 2. adım: plansız sipariş açık gelir; tek birincil düğme sistemin yerleştirmesidir.
  await expect(adim).toHaveText('2 Sistem önersin');
  await expect(yol.getByRole('status')).toContainText('S4: 1 adım planlanmayı bekliyor.');
  await tasma();
  await cek('2-oner');
  await yol.getByRole('button', { name: 'Sistem önersin' }).click();
  await expect.poll(() => t.alinan().length).toBe(1);

  // 3. adım: sonuç cümlesi operasyon sayısını, bitişi ve termine göre yeri yazar; taslak olduğu için Onaya geç birincildir.
  await expect(adim).toHaveText('3 Düzelt');
  await expect(yol.getByRole('status')).toContainText(/S4: 1 operasyon planda\. Bitiş .+, termin .+: .+ erken\./);
  await expect(yol.getByRole('button', { name: 'Onaya geç' })).toBeVisible();
  await expect(yol.getByRole('button', { name: 'Seçenekleri göster' })).toHaveCount(0);
  await tasma();
  await cek('3-sonuc');

  // Geç sipariş: neden motorun kaydından, tezgâhın kodu ve önündeki işle; seçenekler istenince ve sonucuyla gelir.
  await kokpit.getByRole('region', { name: /Siparişler/ }).getByRole('button', { name: /S1/ }).first().click();
  await expect(yol.getByRole('status')).toContainText(/S1: 2 operasyon planda\. Bitiş .+ geç\./);
  await expect(yol.getByRole('status')).toContainText('Neden: 2. adım (Freze) F-01 tezgâhının boşalmasını');
  await expect(yol.getByRole('status')).toContainText('önündeki iş S2');
  await yol.getByRole('button', { name: 'Seçenekleri göster' }).click();
  const secenek = yol.getByRole('group', { name: 'Düzeltme seçenekleri' });
  await expect(secenek.locator('li').first()).toContainText(/Freze → F-0[12]/);
  await expect(secenek.locator('li').first()).toContainText('erken');
  await tasma();
  await cek('3-gec-secenek');
  await secenek.getByRole('button', { name: 'Taşı' }).first().click();
  await expect.poll(() => t.tasinan().length).toBe(1);

  // 4. adım: canlıya alma şeridi açılır; Kokpit görünür kalır.
  await yol.getByRole('button', { name: 'Onaya geç' }).click();
  await expect(serit4838(kokpit)).toBeVisible();
  await expect(page).toHaveURL(/[?&]sayfa=onay/);
  await tasma();
  await cek('4-onay');
  expect(ag.hatalar).toEqual([]);
});

// Kart 3414 b, 5518: Siparişler'in Gantt'ı. Satır sipariştir; basınca özeti açılır: sonuç cümlesi, yapılabilecekler ve adımlar. Adıma basınca iş tahtada görünür.
test('Kokpit 3414 b: Siparişler Gantt çizelgesi; plansız sipariş özetten planlanır, sonuç cümlesi yazar, geç siparişte neden; adım düğmesi işi seçer; tek görünüm, Ayarlar ve Matris bu düzende; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const nedenli = (ops: Record<string, Is>) => ({ ...plan(ops), ops: { ...ops, 'S1.a2': { ...ops['S1.a2'], why: { t: 'tezgah', r: 'S2.a1' } } } });
  // Yeniden planlama taslakta plansız emre yer verir (uydurma: ilk aday tezgâhta dört saat).
  const yerlesik = (d: Durum, l: readonly Komut[]) => (l.some((k) => k.tur === 'yeniden-planla') ? { ...d.ops, 'S4.a1': { job: 'S4', m: 'M2', S: 41, C: 45 } } : d.ops);
  let komutlar: readonly Komut[] = [];
  const t = await taslakSunucusu(page, (d) => ({ ...calismaKur(d), plan: nedenli(yerlesik(d, komutlar)) }));
  komutlar = t.s.komutlar;
  await siparisliKaynak(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/3414b-${ad}-${bilgi.project.name}.png` }); };
  const telefon = bilgi.project.name === 'g360';
  // 3493 b: açılış Emirler ağacıdır; sipariş tablosu Siparişler görünümündedir.
  await bakisSec(kokpit, 'Siparişler');
  const bolum = kokpit.getByRole('region', { name: 'Siparişler', exact: true });
  await expect(bolum).toBeVisible();
  // Bölümler ve operasyon tablosu bu düzende yoktur; Plan menüsü iki düzende de aynıdır (3504 b).
  await expect(kokpit.locator('.tc-pyq-planla')).toHaveCount(1);
  if (!telefon) {
    // Açılınca emirleri, emir açılınca adımları altında.
    await expect(bolum.locator('.tc-pyq-tahta [data-satir]')).toHaveCount(4);
    await bolum.locator('button[data-siparis="sp:901"]').click();
    await bolum.locator('button[data-agac="S1"]').click();
    await expect(bolum.locator('[data-agac-adim]')).toHaveCount(2);
    await bolum.locator('button[data-siparis="sp:901"]').click();
    await expect(bolum.locator('.tc-pyq-tahta [data-satir]')).toHaveCount(4);
  }
  await tasma();
  await cek('1-liste');

  const s4 = await ozetAc(kokpit, 4, telefon);
  await expect(s4.getByRole('status')).toContainText('Planda yeri yok.');
  await s4.getByRole('button', { name: 'Planla' }).click();
  await expect.poll(() => t.s.komutlar.map((k) => k.tur)).toEqual(['yeniden-planla']);
  await expect(s4.getByRole('status')).toContainText(/1 operasyon planda\. Bitiş .+ erken\./);
  await taslakVar(kokpit);
  await tasma();
  await cek('2-planlandi');
  await s4.getByRole('button', { name: 'Özeti kapat' }).click();
  await expect(s4).toHaveCount(0);

  const s1 = await ozetAc(kokpit, 1, telefon);
  await expect(s1.getByRole('status')).toContainText('Neden: 2. adım (Freze) F-01 tezgâhının boşalmasını');
  await expect(s1.getByRole('list', { name: 'Adımlar' })).toContainText('1. Torna');
  // Geniş ekranda özet tahtanın yanındadır, üstünü örtmez.
  if (bilgi.project.name === 'g1280') {
    const o = (await s1.boundingBox())!, g = (await bolum.boundingBox())!;
    expect(g.x + g.width).toBeLessThanOrEqual(o.x);
  }
  await tasma();
  await cek('3-gec');

  // Planda yeri olan adım düğmedir: basınca iş tezgâhlarda seçilir, yeniden basınca bırakılır.
  const adim = s1.getByRole('list', { name: 'Adımlar' }).getByRole('button', { name: /1\. Torna/ });
  expect((await adim.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(telefon ? 44 : 24);
  await adim.click();
  await expect(adim).toHaveAttribute('aria-pressed', 'true');
  // İşin siparişi ve emri açılır; çubuğu görünen alanda, ad sütununun altında değil.
  if (!telefon) {
    const cubuk = bolum.locator('[data-agac-adim] [data-is="S1.a1"]').first();
    await expect(cubuk).toBeInViewport();
    await expect.poll(async () => { const c = (await cubuk.boundingBox())!, b = (await bolum.locator('.tc-pyq-eksen > .tc-pyq-bas').boundingBox())!; return c.x + c.width > b.x + b.width; }).toBe(true);
  }
  await tasma();
  await cek('4-adim-secili');
  await adim.click();
  await expect(adim).toHaveAttribute('aria-pressed', 'false');

  // Tek görünüm (4662, 5518): Matris, 3B ve Motor tahtası "Diğer" menüsündedir; Ayarlar üstteki sekmededir.
  const kipM = await digerMenusu(kokpit);
  await expect(kipM.getByRole('menuitem', { name: /Ayrıntılı Kokpit/ })).toHaveCount(0);
  // Motor menüde değildir (4246): okunur tahtası buradan açılır.
  await expect(kipM.getByRole('menuitem', { name: /^Motor tahtası/ })).toBeVisible();
  await expect(kokpit).toHaveAttribute('data-duzen', 'liste');
  await tasma();
  await kipM.getByRole('menuitem', { name: /^Matris/ }).click();
  await expect(kokpit.getByRole('region', { name: 'Matris', exact: true })).toBeVisible();
  await tasma();
  await kokpit.getByRole('button', { name: 'Listeye dön' }).click();
  await expect(bolum).toBeVisible();
  expect(ag.hatalar).toEqual([]);
});

// Kart 3488 a: yerleşmeyen adım sipariş özetinden elle yerleştirilir. Boş yerler önizlemeyle bulunur, seçilen yerin sonucu yazar,
// "Yerleştir ve kilitle" taşıma komutunu taslağa yazar; Böl paneli adımı tezgâhlara paylaştırma formunu açar.
test('Kokpit 3488: yerleşmeyen adım elle yerleştirilir ve kilitlenir; Planda böl paneli açılır; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  // S1'in Freze adımı planda yeri olmadan başlar; kilitlenince (taslakta elle yerleştirilince) plana girer.
  const { 'S1.a2': _, ...yerlesmeyen } = ILK;
  // Freze adımının malzemesi salı 16:00'da (40) gelir: daha erken başlayan yerde uyarı yazar (0004).
  const mal = { S1: [{ kod: 'ORN-H1', adim: 'a2', need: 8, t: 40, stok: 0, eksik: 0, pay: [{ tur: 'sa', kim: null, q: 8, gelis: 40, tb: false }] }] };
  const t = await taslakSunucusu(page, (d) => ({ ...calismaKur(d), plan: { ...(d.locks['S1.a2'] ? plan(d.ops) : { ...plan(d.ops), fail: ['S1.a2'] }), mal } }));
  t.s.ortak = { ...t.s.ortak, ops: yerlesmeyen };
  await siparisliKaynak(page);
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams, S = Number(q.get('baslangic'));
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: [{ isId: q.get('isId'), tezgah: q.get('tezgah'), S, C: S + 8, tur: 'tasinan' }] });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/3488-${ad}-${bilgi.project.name}.png` }); };
  await bakisSec(kokpit, 'Siparişler');
  const s1 = await ozetAc(kokpit, 1, bilgi.project.name === 'g360');
  const ac2 = s1.locator('[data-elle-ac="S1.a2"]');
  await expect(ac2).toBeVisible();
  // Böl adımın adedini tezgâhlara paylaştıran paneli açar (komut ve etkisi birim testlerinde).
  await s1.locator('[data-bol-ac="S1.a2"]').click();
  const bol = kokpit.getByRole('complementary', { name: 'Planda böl' });
  await expect(bol.getByLabel('Adet')).toHaveCount(2);
  await tasma();
  await cek('0-bol');
  // Etkisini gör komutu taslağa yazar ve sonucu Uygula ile gösterir; Vazgeç taslağı boşaltır.
  await bol.getByRole('button', { name: 'Etkisini gör' }).click();
  const etki = bol.getByRole('region', { name: 'Bölmenin etkisi' });
  await expect(etki.getByRole('button', { name: 'Uygula' })).toBeVisible();
  expect(t.s.komutlar.at(-1)).toMatchObject({ tur: 'elle-bol', isId: 'S1.a2', paylar: [{ adet: 4, tezgah: 'M2' }, { adet: 4, tezgah: 'M3' }] });
  await tasma();
  await cek('0b-bol-etki');
  await etki.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(etki).toHaveCount(0);
  await bol.getByRole('button', { name: 'Planda bölmeyi kapat' }).click();
  await expect(bol).toHaveCount(0);
  await ac2.click();
  const elle = s1.getByRole('group', { name: 'Freze için elle yerleştirme' });
  await expect(elle.getByRole('list', { name: 'Boş yerler' })).toBeVisible();
  await expect(elle.locator('[data-gerekli]')).toContainText('Gerekli 8 sa');
  await expect(elle.locator('[data-elle-yer="M3"] [data-elle-malzeme]')).toContainText('malzeme 20.10 Sal 16:00 geliyor');
  await elle.locator('[data-elle-yer="M3"]').click();
  await expect(elle.locator('[data-elle-malzeme-uyari]')).toContainText('kilitli adım malzemeyi beklemez');
  await expect(elle.locator('[data-elle-secilen="M3"]')).toContainText('Adım biter');
  await tasma();
  await cek('1-elle');
  await elle.getByRole('button', { name: 'Yerleştir ve kilitle' }).click();
  await expect.poll(() => t.tasinan().length).toBe(1);
  expect(t.tasinan()[0]).toMatchObject({ tur: 'tasi', isId: 'S1.a2', tezgah: 'M3' });
  await taslakVar(kokpit);
  await expect(s1.locator('[data-elle-ac="S1.a2"]')).toHaveCount(0);
  await expect(s1.locator('[data-elle-kilit="S1.a2"]')).toContainText('elle · kilitli');
  await tasma();
  await cek('2-yerlesti');
  expect(ag.hatalar).toEqual([]);
});

// Kart 3493 b: Kokpit emir satırlı Gantt ile açılır. Her satır bir emir, çubukları aynı satırda; emir açılınca adımları alt satır olur.
// Tahta kendi içinde değil sayfayla kayar. Tezgâhlar ve Siparişler ayrı görünümdür. Telefonda tahta yerine emir listesi.
test('Kokpit 3493 b: emir satırlı Gantt; emir açılır kapanır, adımlar alt satırda; tahta sayfayla kayar; Tezgâhlar ve Siparişler ayrı görünüm; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await eskiSutunlar(page, bilgi.project.name);
  await taslakSunucusu(page, (d) => calismaKur(d));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/3493-${ad}-${bilgi.project.name}.png` }); };
  await expect(kokpit.locator('.tc-pyq-kg-bakis > button[aria-pressed="true"]')).toHaveText(/Emirler/);
  const bolum = kokpit.getByRole('region', { name: 'Emirler' });
  if (bilgi.project.name === 'g360') {
    await expect(bolum.getByRole('list', { name: 'Emirler' }).getByRole('button')).toHaveCount(4);
    await expect(bolum.locator('.tc-pyq-tahta')).toBeHidden();
    await tasma();
    await cek('0-telefon');
  } else {
    const tahta = bolum.locator('.tc-pyq-tahta');
    await expect(tahta).toBeVisible();
    // Tahta kendi içinde dikey kaymaz: yüksekliği içeriği kadardır.
    expect(await tahta.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    const s1 = bolum.locator('button[data-agac="S1"]');
    await expect(s1).toHaveAttribute('aria-expanded', 'false');
    await expect(bolum.locator('[data-satir="S1"] [data-is]')).toHaveCount(2);
    await expect(bolum.locator('[data-agac-adim]')).toHaveCount(0);
    // Plansız emir de satırdır; çubuk alanında soluk not.
    await expect(bolum.locator('button[data-agac="S4"]')).toBeVisible();
    await expect(bolum.locator('[data-satir="S4"] [data-agac-bos]')).toHaveText('planda yeri yok');
    await expect(bolum.locator('[data-satir="S1"] [data-agac-bos]')).toHaveCount(0);
    await tasma();
    await cek('0-kapali');
    await s1.click();
    await expect(s1).toHaveAttribute('aria-expanded', 'true');
    await expect(bolum.locator('[data-agac-adim][data-satir^="S1>"]')).toHaveCount(2);
    await expect(bolum.locator('[data-satir="S1>S1.a1"] .tc-pyq-bas b')).toHaveText('1. Torna');
    // Tezgâh sütunu geniş ekranda açıktır; tablette Sütunlar menüsünden açılır (3533).
    if (bilgi.project.name === 'g1280') await expect(bolum.locator('[data-satir="S1>S1.a2"] .tc-pyq-bas')).toContainText('F-01');
    await expect(bolum.locator('[data-satir="S1"] [data-ozet="S1"]')).toBeVisible();
    await expect(bolum.locator('[data-satir="S1"] [data-is]')).toHaveCount(0);
    await tasma();
    await cek('1-acik');
    await s1.click();
    await expect(bolum.locator('[data-agac-adim]')).toHaveCount(0);
  }
  await bakisSec(kokpit, 'İstasyonlar');
  const tezgahlar = kokpit.getByRole('region', { name: 'Tezgâhlar' });
  await expect(tezgahlar).toBeVisible();
  // Telefonda tahta yerine tezgâh ve iş listesi; bölüm boş kalmaz.
  if (bilgi.project.name === 'g360') await expect(tezgahlar.getByRole('group', { name: 'Tezgâhlar ve işler' })).toBeVisible();
  else await expect(tezgahlar.locator('.tc-pyq-tahta')).toBeVisible();
  await tasma();
  await cek('2-tezgahlar');
  await bakisSec(kokpit, 'Siparişler');
  await expect(kokpit.getByRole('region', { name: 'Siparişler', exact: true })).toBeVisible();
  await tasma();
  await cek('3-siparisler');
  expect(ag.hatalar).toEqual([]);
});

// 3533: sol bölme sütunlu tablo. Emirler gözünde Emir, Ürün, Adet, Termin, Plan bitiş, Fark, İlerleme (tablette Emir, Termin, Fark, İlerleme: tamamlanma
// dairesi her genişlikte varsayılandır); tek Sıralama seçici (Plan sırası, Termine göre gecikme); Sütunlar menüsü; sürüklenen ayraç; açık emrin adımları aynı
// tabloda; Tezgâhlar gözü aynı dilde; telefonda emir kartında Fark rozeti ve daire. Sıralama yalnız görünümdür: hiçbir komut yazılmaz. Yatay taşma yok.
test('Kokpit 3533: sol bölme sütunlu tablo; Sıralama, Sütunlar ve ayraç; adımlar aynı tabloda; Tezgâhlar gözü; telefonda kart; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const yazilan: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/api/')) yazilan.push(`${r.method()} ${r.url()}`); });
  await taslakSunucusu(page, (d) => calismaKur(d));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/3533-${ad}-${bilgi.project.name}.png` }); };
  const bolum = kokpit.getByRole('region', { name: 'Emirler' });
  const secici = bolum.getByRole('combobox', { name: 'Sıralama' });
  await expect(secici).toBeVisible();
  await expect(secici.locator('option')).toHaveText(['Plan sırası', 'Termine göre gecikme']);
  // Seçici yeniden kurulmaz (odak ve açık liste yerinde kalır): işaret sıralamadan sonra da durur.
  await secici.evaluate((el) => { el.setAttribute('data-izleme', '1'); });
  if (bilgi.project.name === 'g360') {
    // Telefon: tahta yok; seçici kartların üstünde, Sütunlar menüsü yok; kartta fark rozeti ve küçük daire; plansız emirde daire yok.
    await expect(bolum.locator('.tc-pyq-tahta')).toBeHidden();
    await expect(bolum.getByRole('button', { name: /^Sütunlar \d+$/ })).toBeHidden();
    const kart = (id: string) => bolum.locator(`li[data-liste-satir="${id}"]`);
    await expect(kart('S1').locator('.tc-pyq-fark[data-ton="gec"]')).toContainText('geç');
    await expect(kart('S1').locator('svg.tc-pyq-halka[data-kucuk]')).toHaveAttribute('aria-label', '0/2 adım bitti');
    await expect(kart('S1')).toContainText('adet');
    await expect(kart('S1')).toContainText('Termin');
    await expect(kart('S4').locator('svg.tc-pyq-halka')).toHaveCount(0);
    await tasma();
    await cek('0-telefon');
    await secici.selectOption('gecikme');
    await expect(bolum.locator('li[data-liste-satir]')).toHaveCount(4);
    expect(await bolum.locator('li[data-liste-satir]').evaluateAll((l) => l.map((x) => x.getAttribute('data-liste-satir')))).toEqual(['S1', 'S3', 'S2', 'S4']);
    await expect(secici).toHaveAttribute('data-izleme', '1');
    await tasma();
    await cek('1-telefon-gecikme');
  } else {
    const tahta = bolum.locator('.tc-pyq-tahta');
    await expect(tahta).toBeVisible();
    const basliklar = bolum.getByRole('columnheader');
    // 4233 D1: varsayılan tablo her genişlikte dardır; öteki sütunlar Sütunlar menüsünden açılır.
    await expect(basliklar).toHaveText(['Emir', 'Fark', 'İlerleme']);
    const s1 = bolum.locator('[data-satir="S1"]');
    await expect(s1.locator('.tc-pyq-fark[data-ton="gec"]')).toContainText('geç');
    // Tamamlanma dairesi her genişlikte: S1 iki adımdan hiçbiri bitmedi; plansız S4'te daire yok.
    await expect(s1.locator('svg.tc-pyq-halka')).toHaveAttribute('aria-label', '0/2 adım bitti');
    await expect(bolum.locator('[data-satir="S4"] svg.tc-pyq-halka')).toHaveCount(0);
    await expect(bolum.locator('[data-satir="S4"] .tc-pyq-fark')).toHaveCount(0);
    // Tablo, gantt'ı ezmez: bölme görünen alanın en çok %70'idir; çizelge alanı genişliğini korur.
    const olc = async () => tahta.evaluate((el) => { const b = el.querySelector<HTMLElement>('.tc-pyq-satir:not(.tc-pyq-eksen) .tc-pyq-bas')!, a = el.querySelector<HTMLElement>('.tc-pyq-satir:not(.tc-pyq-eksen) .tc-pyq-alan')!; return { bas: b.getBoundingClientRect().width, alanGen: a.getBoundingClientRect().width, kap: el.clientWidth }; });
    const o0 = await olc();
    expect(o0.bas).toBeLessThanOrEqual(o0.kap * 0.75);
    expect(o0.alanGen).toBeGreaterThan(o0.kap * 0.3);
    await tasma();
    await cek('0-varsayilan');
    // Sıralama: en gecikecek üstte; terminsiz ve plansız en altta; seçici odakta kalır; hiçbir yazım yok.
    const siralar = () => bolum.locator('button[data-agac]').evaluateAll((l) => l.map((x) => x.getAttribute('data-agac')));
    const plan0 = await siralar();
    await secici.selectOption('gecikme');
    expect(await siralar()).toEqual(['S1', 'S3', 'S2', 'S4']);
    await expect(secici).toHaveAttribute('data-izleme', '1');
    await tasma();
    await cek('1-gecikme');
    await secici.selectOption('plan');
    expect(await siralar()).toEqual(plan0);
    // Sütunlar menüsü: dugmenin altında açılır, ekranın içindedir, Emir hep açık; kapatınca başlık azalır; Esc düğmeye odak verir.
    const sutunDugme = bolum.getByRole('button', { name: /^Sütunlar \d+$/ });
    await sutunDugme.click();
    const menu = bolum.getByRole('group', { name: 'Sütunlar' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('checkbox', { name: /Emir/ })).toBeDisabled();
    const mk = (await menu.boundingBox())!, dk = (await sutunDugme.boundingBox())!;
    expect(mk.x).toBeGreaterThanOrEqual(0);
    expect(mk.x + mk.width).toBeLessThanOrEqual(bilgi.project.use.viewport!.width);
    expect(mk.y).toBeGreaterThanOrEqual(dk.y + dk.height - 1);
    await cek('2-sutunlar');
    await menu.getByRole('checkbox', { name: 'Fark' }).uncheck();
    await expect(basliklar).toHaveCount(2);
    await menu.getByRole('checkbox', { name: 'Fark' }).check();
    await expect(basliklar).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(sutunDugme).toBeFocused();
    // Ayraç: ok tuşuyla genişler, çift tık doğal ene döner; gantt hâlâ yanında.
    const ayrac = bolum.getByRole('separator', { name: 'Tablo genişliği' });
    await ayrac.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const o1 = await olc();
    expect(o1.bas).toBeGreaterThan(o0.bas + 20);
    expect(o1.bas).toBeLessThanOrEqual(o1.kap * 0.75);
    await tasma();
    await cek('3-ayrac');
    await ayrac.dblclick();
    expect(Math.abs((await olc()).bas - o0.bas)).toBeLessThan(2);
    // Açık emrin adımları aynı tabloda: ara başlık ve Adım, Tezgâh, Başlangıç, Süre, Durum hücreleri.
    await s1.locator('button[data-agac]').click();
    await expect(bolum.locator('[data-agac-ara][data-satir="S1>ust"]')).toBeVisible();
    const adim = bolum.locator('[data-satir="S1>S1.a2"]');
    await expect(adim.getByRole('cell').first()).toHaveText('2. Freze');
    await expect(adim.getByRole('cell').last()).toHaveText('Bekliyor');
    await tasma();
    await cek('4-adimlar');
    await s1.locator('button[data-agac]').click();
    // Emir satırının boş hücresine basmak emri seçer; yanan satır sütunlarıyla işaretlenir.
    await s1.locator('.tc-pyq-h').nth(1).click();
    await expect(s1).toHaveAttribute('data-secili', '');
    // Tezgâhlar gözü: aynı tablo dili, Sıralama ve Sütunlar yok.
    await bakisSec(kokpit, 'İstasyonlar');
    const tez = kokpit.getByRole('region', { name: 'Tezgâhlar' });
    // 4233 D1: Tezgâh ve Yük; kodun altında durum noktası ve kısa durum yazısı (renk tek başına değil), ad ipucunda.
    await expect(tez.getByRole('columnheader')).toHaveText(['Tezgâh', 'Yük']);
    await expect(tez.locator('.tc-pyq-satir[data-satir="M1"] b[title*="Deneme torna"], .tc-pyq-satir[data-satir="M1"] button[title*="Deneme torna"]')).toHaveCount(1);
    const durumYazisi = tez.locator('.tc-pyq-satir[data-satir="M1"] .tc-pyq-tezgah-kunye > .tc-pyq-durum');
    await expect(durumYazisi).toHaveText(/^(Çalışıyor|Boşta|Duruş|Dış atölye)$/);
    expect(await durumYazisi.evaluate((d) => { const r = d.getBoundingClientRect(), k = d.parentElement?.firstElementChild?.getBoundingClientRect(); return r.width > 0 && k !== undefined && r.top >= k.bottom - 1; })).toBe(true);
    await expect(tez.getByRole('combobox', { name: 'Sıralama' })).toHaveCount(0);
    await expect(tez.locator('.tc-pyq-satir[data-satir="M1"] .tc-pyq-yuk')).toContainText('%');
    await expect(tez.locator('.tc-pyq-satir[data-satir="M1"] .tc-pyq-durum')).toBeVisible();
    await tasma();
    await cek('5-tezgahlar');
  }
  // Tablo yalnız görünümdür: sıralama, sütun, ayraç ve seçim sunucuya yazmaz.
  expect(yazilan).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});
// 3532 b: gelen değişiklik. Masaüstünde çubukta işaret yoktur (4344, kullanıcı 09.12); değişiklik çubuğun adında ve ipucunda, "iş etkilendi"
// şeridi etkilenen emri yakar. Telefonda listede ikon; satıra basınca cümle satırın altında açılır.
// Bekleyen değişiklik uydurmadır (S2'yi etkiler); "Planı güncelle"nin sunucu yolu burada denenmez.
test('Kokpit 3532: gelen değişiklik çubuğun adında ve ipucunda, çubukta işaret yok; telefonda satır altı cümle; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const gelen = [{ id: 'ORN-g', ne: 'Rota değişti ORN-R1', ayrinti: 'ORN-ayrinti', kim: '', t: 0, isler: ['S2', 'S3'], geri: null }];
  await taslakSunucusu(page, (d) => ({ ...calismaKur(d), dataVer: 4, bekleyen: gelen }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };

  if (bilgi.project.name === 'g360') {
    const liste = kokpit.getByRole('group', { name: 'Tezgâhlar ve işler' });
    const satir = liste.locator('button[data-gelen]').first();
    await expect(satir).toBeVisible();
    await expect(satir.locator('.tc-pyq-liste-gelen[data-tur="veri"]')).toBeVisible();
    expect((await satir.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await satir.click();
    const cumle = liste.locator('[data-liste-cumle]');
    await expect(cumle).toContainText('Veri değişti: Rota değişti ORN-R1');
    await tasma();
    await page.keyboard.press('Escape');
    await expect(cumle).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
    return;
  }

  const tahta = kokpit.locator('.tc-pyq-tahta');
  // 4344: çubukta işaret yok (üstüne gelince ya da seçilince de); değişiklik çubuğun adında (ipucu, ekran okuyucu) ve şeritte.
  const cubuk = tahta.locator('[data-is="S2.a1"]');
  await expect(cubuk).toHaveAttribute('aria-label', /Veri değişti: Rota değişti ORN-R1/);
  await expect(tahta.locator('[data-is="S1.a1"]')).not.toHaveAttribute('aria-label', /Veri değişti/);
  // İpucu çubuğun adıyla aynı yazıdır (3808); üstüne gelince de işaret çizilmez.
  await cubuk.hover();
  await expect(tahta.locator('[data-gelen-is]')).toHaveCount(0);
  // Şeritteki "iş etkilendi" etkilenen emri yakar, ötekini soldurur.
  const etkilenen = page.locator('[data-etkilenen]');
  await expect(etkilenen).toContainText('iş etkilendi');
  await etkilenen.click();
  await expect(tahta.locator('[data-is="S2.a1"]')).toHaveAttribute('data-yanan', '');
  await expect(tahta.locator('[data-is="S1.a1"]')).toHaveAttribute('data-sonuk', '');
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// Emirler Gantt'ında çizelge yatay kayınca çubuk ve işaretleri (termin, şimdi, hiza) yapışık ad sütununun altından geçer; sütunun
// üstünde görünmez. Saat ekseni de ad sütununun üstünde kalır. Bekleyen değişiklik uydurmadır (S2'yi etkiler).
test('Kokpit Gantt: kayınca çubuk işaretleri ad sütununun altında kalır, eksen sütunun üstünde; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', 'telefonda tahta yerine liste');
  const gelen = [{ id: 'ORN-g', ne: 'Rota değişti ORN-R1', ayrinti: 'ORN-ayrinti', kim: '', t: 0, isler: ['S2'], geri: null }];
  await taslakSunucusu(page, (d) => ({ ...calismaKur(d), dataVer: 4, bekleyen: gelen }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tahta = kokpit.getByRole('region', { name: 'Emirler' }).locator('.tc-pyq-tahta');
  // 4344: çubukta işaret yok; sütunun altından geçişi çubuğun kendisiyle ölçülür.
  await expect(tahta.locator('[data-gelen-is]')).toHaveCount(0);
  // Plan sırası listesi tahtanın üstündedir; tekerlek ve elementFromPoint yalnız görünen alanda çalışır, tahta görünüme alınır.
  await tahta.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  // Çubuğun sol ucu ad sütununun sağ kenarının biraz soluna gelecek kadar kaydırılır; o noktada en üstte ad sütunu vardır.
  const ust = await tahta.evaluate((k) => {
    const el = k.querySelector<HTMLElement>('[data-is="S2.a1"]'), bas = k.querySelector<HTMLElement>('.tc-pyq-satir:not(.tc-pyq-eksen) > .tc-pyq-bas');
    if (!el || !bas) return 'yok';
    const r0 = el.getBoundingClientRect(), b0 = bas.getBoundingClientRect();
    k.scrollLeft += r0.left + 6 - (b0.right - 12);
    const r = el.getBoundingClientRect(), b = bas.getBoundingClientRect();
    if (r.left + 6 > b.right - 4) return 'kaymadi';
    const h = document.elementFromPoint(r.left + 6, r.top + r.height / 2);
    return h?.closest('.tc-pyq-is') ? 'cubuk' : h?.closest('.tc-pyq-bas') ? 'sutun' : (h?.className ?? 'bos');
  });
  expect(ust).toBe('sutun');
  // Termin işareti, şimdi çizgisi ve öteki işaretler de ad sütununun altından geçer: sütunun içindeki her nokta sütuna aittir.
  const sutunTemiz = await tahta.evaluate((k) => {
    const satirlar = [...k.querySelectorAll<HTMLElement>('.tc-pyq-satir:not(.tc-pyq-eksen) > .tc-pyq-bas')], t = k.getBoundingClientRect();
    return satirlar.every((bas) => {
      const b = bas.getBoundingClientRect(), s = bas.parentElement?.getBoundingClientRect();
      // Sütun satırın çizgisini de örter: çizgi aralığından alttaki işaret sızmaz (işaret satırın üst kenarına taşar).
      if (!s || b.top > s.top + 0.01 || b.bottom < s.bottom - 0.01) return false;
      return [0.25, 0.5, 0.75].map((oran) => [b.right - 6, b.top + b.height * oran] as const).filter(([, y]) => y > t.top && y < Math.min(t.bottom, innerHeight)).every(([x, y]) => {
        const h = document.elementFromPoint(x, y);
        return !h || !k.contains(h) || h.closest('.tc-pyq-bas') !== null || h.closest('.tc-pyq-eksen') !== null || h.closest('.tc-pyq-balon, .tc-pyq-menu, .tc-pyq-ipucu') !== null;
      });
    });
  });
  expect(sutunTemiz).toBe(true);
  // Eksenin ad hücresi sütunun ve çizelgenin üstündedir.
  const eksen = await tahta.evaluate((k) => {
    const b = k.querySelector<HTMLElement>('.tc-pyq-eksen > .tc-pyq-bas')?.getBoundingClientRect();
    if (!b) return false;
    return document.elementFromPoint(b.right - 6, b.top + b.height / 2)?.closest('.tc-pyq-eksen') !== null;
  });
  expect(eksen).toBe(true);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/gantt-katman-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// 4151 dilim 2: Emirler tahtası sayfayla kayar (3493 b); sayfa aşağı kayınca saat ekseni kaydıran kabın üst kenarında kalır, açılan emrin adımları
// zaman çizgisiyle birlikte okunur. Tahtanın sonunda eksen tahtadan taşmaz.
test('Kokpit 4151: sayfa kayınca tarih ekseni görünür kalır, tahtanın sonunda durur; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', 'telefonda tahta yerine liste');
  await taslakSunucusu(page, (d) => calismaKur(d));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await page.setViewportSize({ width: page.viewportSize()?.width ?? 1280, height: 560 });
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const bolum = kokpit.getByRole('region', { name: 'Emirler' });
  const tahta = bolum.locator('.tc-pyq-tahta');
  for (const id of ['S1', 'S2', 'S3']) await bolum.locator(`button[data-agac="${id}"]`).click();
  const olc = () => tahta.evaluate((k) => {
    let kabi: HTMLElement | null = k.parentElement;
    while (kabi && !/(auto|scroll)/.test(getComputedStyle(kabi).overflowY)) kabi = kabi.parentElement;
    const e = k.querySelector<HTMLElement>('.tc-pyq-eksen')!.getBoundingClientRect(), t = k.getBoundingClientRect();
    return { ust: kabi ? kabi.getBoundingClientRect().top + kabi.clientTop : 0, e: { top: e.top, bottom: e.bottom }, t: { top: t.top, bottom: t.bottom } };
  });
  const kaydir = (y: number) => tahta.evaluate((k, y) => {
    let kabi: HTMLElement | null = k.parentElement;
    while (kabi && !/(auto|scroll)/.test(getComputedStyle(kabi).overflowY)) kabi = kabi.parentElement;
    const hedef = (kabi ?? document.scrollingElement)!;
    hedef.scrollTop += k.getBoundingClientRect().top - (kabi ? kabi.getBoundingClientRect().top : 0) + y;
  }, y);
  // Tahtanın ortasına kadar kayınca eksen kabın üst kenarındadır; altındaki adım satırı eksenin hemen altında görünür.
  await kaydir(120);
  await expect.poll(async () => { const o = await olc(); return Math.abs(o.e.top - o.ust); }).toBeLessThanOrEqual(1);
  const o = await olc();
  expect(o.t.top).toBeLessThan(o.ust);
  // İtilmiş eksen altına gelen satırların üstündedir: ad sütununda da zaman alanında da en üstte eksen vardır.
  const ustteEksen = await tahta.evaluate((k) => {
    const e = k.querySelector<HTMLElement>('.tc-pyq-eksen')!, b = e.querySelector<HTMLElement>(':scope > .tc-pyq-bas')!.getBoundingClientRect(), r = e.getBoundingClientRect();
    return [[b.left + b.width / 2, r.top + r.height / 2], [(b.right + Math.min(k.getBoundingClientRect().right, innerWidth)) / 2, r.top + r.height / 2]].map(([x = 0, y = 0]) => document.elementFromPoint(x, y)?.closest('.tc-pyq-eksen') === e);
  });
  expect(ustteEksen).toEqual([true, true]);
  await expect(tahta.locator('.tc-pyq-eksen')).toHaveAttribute('data-kayik', '');
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4151-kayik-${bilgi.project.name}.png` });
  // Tahtanın altında içerik varken tahtanın sonu kabın üst kenarına gelir: eksen tahtanın içinde durur, alttaki içeriğin üstüne taşmaz.
  await tahta.evaluate((k) => {
    let kabi: HTMLElement | null = k.parentElement;
    while (kabi && !/(auto|scroll)/.test(getComputedStyle(kabi).overflowY)) kabi = kabi.parentElement;
    const dolgu = document.createElement('div');
    dolgu.setAttribute('data-dolgu', '');
    dolgu.style.height = '2000px';
    (kabi ?? document.body).append(dolgu);
  });
  const boy = await tahta.evaluate((k) => k.getBoundingClientRect().height);
  await kaydir(boy - 6);
  // Eksen kaydırmadan sonraki karede yerleşir; beklenen yer kabın üst kenarı ile tahtanın sonu arasındaki küçüğüdür. Eski yer de, sınırsız
  // itilmiş yer de bu değere eşit olmaz: yoklama ancak doğru yerde geçer.
  await expect.poll(async () => {
    const s = await olc(), boyu = s.e.bottom - s.e.top;
    return s.t.bottom <= s.ust + 10 && Math.abs(s.e.top - Math.max(s.t.top, Math.min(s.ust, s.t.bottom - boyu))) <= 1;
  }).toBe(true);
  await page.locator('[data-dolgu]').evaluate((el) => { el.remove(); });
  // Başa dönünce eksen yerine oturur.
  await kaydir(-10_000);
  await expect.poll(async () => { const s = await olc(); return Math.abs(s.e.top - s.t.top) <= 2; }).toBe(true);
  await expect(tahta.locator('.tc-pyq-eksen')).not.toHaveAttribute('data-kayik');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 3532 b (Arayüz Z4): "Planı güncelle" ortak çalışmaya yazar (gerçek istemci yolu: kayıt, değerlendirme); sonra tahtanın üstünde sonuç çubuğu
// (Geri al, Kapat), kayan işin eski yeri hayalet ve çubukta "+3 sa"; telefonda satırda "3 sa ileri". Değerlendirme uydurmadır: S2'nin adımı
// üç saat kayar. Yatay taşma yok.
test('Kokpit 3532: Planı güncelle sonrası sonuç çubuğu, hayalet ve ileri/geri yazısı; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const gelen = [{ id: 'ORN-g', ne: 'Rota değişti ORN-R1', ayrinti: 'ORN-ayrinti', kim: '', t: 0, isler: ['S2'], geri: [] }];
  const ortak = { ...calisma({ ...ILK }, {}), dataVer: 4, bekleyen: gelen };
  const YENI = plan({ ...ILK, 'S2.a1': { job: 'S2', m: 'M2', S: 35, C: 43 } });
  let surum = 1;
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: ortak, surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: null, calisma: ortak, surum: 1 }));
  await page.route('**/api/plan/planlama-kayitlari/yaz', (r) => { surum += 1; return json(r, { kayit: { anahtar: 'ORN-calisma', bicim: 'json', deger: null, surum } }); });
  // Sonuç yazılmadan önce ortak kaydın sürümüne bakılır (5562).
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum }));
  await page.route('**/api/plan/planlama-degerlendirmesi', (r) => json(r, { is: IS }));
  await page.route(`**/api/plan/planlama-degerlendirmesi/${IS}`, (r) => json(r, {
    durum: 'bitti', cevap: { calismaSurumu: surum, dataVer: 4, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: YENI } },
  }));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const menu = kokpit.getByRole('button', { name: 'Plan', exact: true });
  await expect(menu).toBeEnabled();
  await menu.click();
  await page.getByRole('menuitem', { name: /^Planı güncelle \(1\)/ }).click();
  const sonuc = kokpit.getByRole('group', { name: 'Güncellemenin sonucu' });
  await expect(sonuc).toBeVisible({ timeout: 10_000 });
  await expect(sonuc).toContainText('1 iş kaydı');
  await expect(sonuc).toContainText('+3 sa');
  await expect(sonuc).toContainText('ortak çalışma planına yazıldı, canlıya değil');
  for (const ad of ['Geri al', 'Kapat']) {
    const d = sonuc.getByRole('button', { name: ad });
    await expect(d).toBeVisible();
    const k = await d.boundingBox();
    expect((k?.x ?? 0) + (k?.width ?? 0)).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 0.5);
  }
  if (bilgi.project.name === 'g360') {
    await expect(kokpit.getByRole('group', { name: 'Tezgâhlar ve işler' })).toContainText('3 sa ileri');
  } else {
    const tahta = kokpit.locator('.tc-pyq-tahta');
    await expect(tahta.locator('[data-eski-is="S2.a1"]')).toContainText('eski');
    await expect(tahta.locator('[data-is="S2.a1"]')).toContainText('+3 sa');
    await expect(tahta.locator('[data-is="S2.a1"]')).toHaveAttribute('data-kaydi', '');
  }
  await tasma();
  await sonuc.getByRole('button', { name: 'Kapat' }).click();
  await expect(sonuc).toHaveCount(0);
  await expect(kokpit.locator('[data-eski-is]')).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});

// 3551 dilim 3 (E, S2 a): Emirler gözünde kademe ölçeğe bağlıdır. Ay'da sipariş başına tek çubuk; çubuğa basınca o siparişin emirleri, emre basınca
// adımları açılır, aralık görünüme sığar (her çubuk görünür); odak yol izinin yeni halkasına geçer; Tüm plan geri döner. Telefonda tahta ve yol izi yok.
test('Kokpit 3551 E: sipariş, emir ve adım kademeleri; aralık görünüme sığar; yol izi geri döner; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await taslakSunucusu(page);
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const a = { siparis: '901', no: 'ORN-SP-101', musteri: 'Deneme Müşteri A' }, b = { siparis: '902', no: 'ORN-SP-102', musteri: 'Deneme Müşteri B' };
    await json(r, kaynakCevabi({ siparisBaglari: { S1: { ...a, kalem: 1 }, S2: { ...a, kalem: 2 }, S4: { ...b, kalem: 1 } } }));
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/3551e-${ad}-${bilgi.project.name}.png` }); };
  const bolum = kokpit.getByRole('region', { name: 'Emirler' });
  const yol = bolum.locator('[data-yol-izi]');
  if (bilgi.project.name === 'g360') {
    await expect(bolum.locator('.tc-pyq-tahta')).toBeHidden();
    await expect(yol).toBeHidden();
    await tasma();
    await cek('0-telefon');
    expect(ag.hatalar).toEqual([]);
    return;
  }
  const tahta = bolum.locator('.tc-pyq-tahta');
  // 4662: yol izi yalnız odak varken çizilir (tüm planda üst bölge boş kalır).
  await expect(yol).toHaveCount(0);
  // Ay: Ctrl+tekerlekle uzaklaşılır (sade düzende ölçek düğmesi yok).
  // Plan sırası listesi tahtanın üstündedir; tekerlek ve elementFromPoint yalnız görünen alanda çalışır, tahta görünüme alınır.
  await tahta.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  const k = await tahta.boundingBox();
  if (!k) throw new Error('tahta yok');
  await page.mouse.move(k.x + k.width * 0.7, k.y + 60);
  await page.keyboard.down('Control');
  for (let i = 0; i < 8 && (await tahta.getAttribute('data-olcek')) !== 'A'; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(150); }
  await page.keyboard.up('Control');
  await expect(tahta).toHaveAttribute('data-olcek', 'A');
  const siparisler = tahta.locator('[data-kademe="siparis"]');
  // İki siparişin çubuğu; planda yeri olmayan siparişte (S4) soluk not, siparişsiz S3 kendi satırında.
  await expect(siparisler).toHaveCount(2);
  await expect(tahta.locator('[data-agac-bos]')).toHaveCount(1);
  await expect(tahta.locator('[data-is]')).toHaveCount(0);
  await tasma();
  await cek('1-siparis');
  // Siparişe in: iki emri de görünen saat alanının içinde (Arayüz Z1); odak yol izinde (Z4).
  const gorunur = async (sec: string) => tahta.evaluate((t, s) => {
    const r = t.getBoundingClientRect(), bas = t.querySelector('.tc-pyq-bas')?.getBoundingClientRect().right ?? r.left;
    return [...t.querySelectorAll(s)].every((x) => { const q = x.getBoundingClientRect(); return q.right > bas && q.left < r.right; });
  }, sec);
  await siparisler.filter({ hasText: 'SP-101' }).dispatchEvent('click');
  await expect(yol.locator('[aria-current="page"]')).toHaveText('ORN-SP-101');
  await expect(yol.locator('[aria-current="page"]')).toBeFocused();
  await expect(tahta.locator('[data-kademe="emir"]')).toHaveCount(2);
  expect(await gorunur('[data-kademe="emir"]')).toBe(true);
  await tasma();
  await cek('2-emir');
  // Emre in: adımları görünür; yol izi üç halka; emir seçili.
  await tahta.locator('[data-kademe="emir"][data-kademe-id="S1"]').dispatchEvent('click');
  await expect(yol.locator('li')).toHaveCount(3);
  await expect(tahta.locator('[data-is^="S1."]').first()).toBeVisible();
  expect(await gorunur('[data-is^="S1."]')).toBe(true);
  await expect(yol).toContainText('Gün ve 3 gün: adımlar');
  await tasma();
  await cek('3-adim');
  // Tüm plan: sipariş kademesine döner, odak inilen siparişe.
  await yol.getByRole('button', { name: /Tüm plan/ }).click();
  await expect(yol).toHaveCount(0);
  await expect(tahta.locator('[data-kademe="siparis"]')).toHaveCount(2);
  expect(await page.evaluate(() => { const a = document.activeElement; return a?.getAttribute('data-siparis') ?? a?.getAttribute('data-kademe-id'); })).toBe('sp:901');
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

// 3570: sol tablo içeriğe göre açılır; yazı büyüse de emir no, adet ve tarihler kesilmez, Fark en çok iki satır; Hafta'da emir satırı tek satır boyundadır.
test('Kokpit 3570: sol tablo kesilmeden okunur (büyük yazıda da); emir kademesinde satır tek satır boyunda; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await eskiSutunlar(page, bilgi.project.name);
  await taslakSunucusu(page);
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    const a = { siparis: '901', no: 'ORN-SP-101', musteri: 'Deneme Müşteri A' };
    await json(r, kaynakCevabi({ siparisBaglari: { S1: { ...a, kalem: 1 }, S2: { ...a, kalem: 2 } } }));
  });
  const buyuk = bilgi.project.name !== 'g360';
  // Yazı boyu ayarı büyük kullanıcı: yazı değişkenleri büyür, px ölçüler aynı kalır (ekranda görülen kesilmenin ortamı).
  if (buyuk) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = ':root{--yazi-xs:17px;--yazi-s:19px;--yazi-m:21px}'; document.head.append(st); }); });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/3570-${ad}-${bilgi.project.name}.png` }); };
  const bolum = kokpit.getByRole('region', { name: 'Emirler' });
  if (bilgi.project.name === 'g360') {
    await expect(bolum.locator('.tc-pyq-tahta')).toBeHidden();
    await tasma();
    await cek('0-telefon');
    expect(ag.hatalar).toEqual([]);
    return;
  }
  const tahta = bolum.locator('.tc-pyq-tahta');
  await expect(tahta.locator('.tc-pyq-tablo-satir [data-sutun="termin"]').first()).toBeVisible();
  // Emir no, Adet, Termin, Plan bitiş ve başlıklar kesilmez; Fark rozeti en çok iki satır.
  const kesilen = async () => tahta.evaluate((t) => {
    const l: string[] = [];
    for (const h of t.querySelectorAll<HTMLElement>('.tc-pyq-h[data-sutun]')) {
      const id = h.dataset['sutun'] ?? '';
      if (id === 'urun' || id === 'ilerleme') continue;
      if (id === 'fark') {
        const r = h.querySelector<HTMLElement>('.tc-pyq-fark');
        if (r && r.getBoundingClientRect().height > parseFloat(getComputedStyle(r).lineHeight) * 2 + 12) l.push(`fark: ${r.textContent ?? ''}`);
        continue;
      }
      const ic = h.getAttribute('role') === 'columnheader' ? h : h.querySelector<HTMLElement>('b, .tc-pyq-h-veri') ?? h;
      if (ic.scrollWidth > ic.clientWidth + 1) l.push(`${id}: ${ic.textContent ?? ''}`);
    }
    return l;
  });
  expect(await kesilen()).toEqual([]);
  await tasma();
  await cek('1-tablo');
  // Ay'a uzaklaş, siparişe in: Hafta'da emir satırları tek satır boyunda (adımların şerit sayısıyla uzamaz).
  // Plan sırası listesi tahtanın üstündedir; tekerlek ve elementFromPoint yalnız görünen alanda çalışır, tahta görünüme alınır.
  await tahta.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  const k = await tahta.boundingBox();
  if (!k) throw new Error('tahta yok');
  await page.mouse.move(k.x + k.width * 0.7, k.y + 60);
  await page.keyboard.down('Control');
  for (let i = 0; i < 8 && (await tahta.getAttribute('data-olcek')) !== 'A'; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(150); }
  await page.keyboard.up('Control');
  await tahta.locator('[data-kademe="siparis"]').filter({ hasText: 'SP-101' }).dispatchEvent('click');
  await expect(tahta.locator('[data-kademe="emir"]')).toHaveCount(2);
  for (const s of await tahta.locator('[data-kademe="emir"]').all()) {
    const satir = s.locator('xpath=ancestor::*[@data-satir][1]');
    await expect(satir).not.toHaveAttribute('data-seritli', '');
    expect(await satir.evaluate((x) => getComputedStyle(x).getPropertyValue('--seritler').trim())).toBe('1');
  }
  expect(await kesilen()).toEqual([]);
  await tasma();
  await cek('2-emir');
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 3551 F: genel bakış şeridi bütün planı gösterir; pencere klavyeyle ve basarak tahtayı kaydırır, Shift ile genişler; kapanır; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  // 4233 D2: şerit varsayılan katlıdır; bu test açık şeridi ölçer (kişinin "açık" seçimi kurulur).
  await page.addInitScript(() => { try { localStorage.setItem('coremes.kokpit-genel-bakis', 'acik'); } catch { /* yok */ } });
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/3551f-${ad}-${bilgi.project.name}.png` }); };
  const bolum = kokpit.getByRole('region', { name: 'Emirler' });
  const serit = bolum.locator('[data-genel]');
  if (bilgi.project.name === 'g360') {
    // Telefonda tahta yok, şerit de yok.
    await expect(serit).toBeHidden();
    await tasma();
    await cek('0-telefon');
    expect(ag.hatalar).toEqual([]);
    return;
  }
  const tahta = bolum.locator('.tc-pyq-tahta');
  await expect(serit).toBeVisible();
  expect(await serit.locator('.tc-pyq-genel-gun').count()).toBeGreaterThan(0);
  const pencere = serit.getByRole('slider', { name: 'Görünen aralık' });
  // İşaretlerin anlamı görünür satırda (Arayüz 3b Z1); şerit adlı grup (Z2).
  await expect(bolum.locator('[data-genel-lejant]')).toBeVisible();
  await expect(bolum.getByRole('group', { name: 'Plan genel bakışı' })).toBeVisible();
  await expect(pencere).toHaveAttribute('aria-valuenow', /\d+/);
  await tasma();
  await cek('1-acilis');
  // Klavye: End son güne, Home başa; tahta kaydırması pencereyi izler.
  await pencere.focus();
  await page.keyboard.press('End');
  await expect.poll(() => tahta.evaluate((t) => t.scrollLeft)).toBeGreaterThan(0);
  // Pencere tahta kaydırmasını bir kare sonra izler.
  await expect.poll(async () => Number(await pencere.getAttribute('aria-valuenow'))).toBeGreaterThan(0);
  await page.keyboard.press('Home');
  await expect.poll(() => tahta.evaluate((t) => t.scrollLeft)).toBe(0);
  await expect(pencere).toHaveAttribute('aria-valuenow', '0');
  // Shift ve oklar pencereyi genişletir: başı yerinde, sonu ileri; tahta saat eni daralır.
  const once = await pencere.getAttribute('aria-valuetext');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => pencere.getAttribute('aria-valuetext')).not.toBe(once);
  expect((await pencere.getAttribute('aria-valuetext'))?.slice(0, 5)).toBe(once?.slice(0, 5));
  await tasma();
  await cek('2-genis');
  // Şeridin ortasına basınca pencere oraya gider.
  const s = await serit.boundingBox();
  if (!s) throw new Error('şerit yok');
  await page.mouse.click(s.x + s.width / 2, s.y + s.height / 2);
  await expect.poll(async () => Number(await pencere.getAttribute('aria-valuenow'))).toBeGreaterThan(0);
  await cek('3-orta');
  // Kapanır (hatırlanması birim testte).
  await bolum.getByRole('button', { name: 'Genel bakış' }).click();
  await expect(serit).toHaveCount(0);
  await tasma();
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 3551 G: Tezgâhlarda Hafta ve Ay doluluk hücresi; hücre günü yan panelde açar (genişte yanda, 768 altta); Esc odağı hücreye döndürür; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/3551g-${ad}-${bilgi.project.name}.png` }); };
  await bakisSec(kokpit, 'İstasyonlar');
  const bolum = kokpit.getByRole('region', { name: 'Tezgâhlar' });
  if (bilgi.project.name === 'g360') {
    await expect(bolum.locator('.tc-pyq-tahta')).toBeHidden();
    await tasma();
    await cek('0-telefon');
    expect(ag.hatalar).toEqual([]);
    return;
  }
  const tahta = bolum.locator('.tc-pyq-tahta');
  await expect(tahta).toBeVisible();
  // Hafta: Ctrl+tekerlekle uzaklaşılır (sade düzende ölçek düğmesi yok); satır tezgâh x gün hücresi, iş kutusu yok.
  const k = await tahta.boundingBox();
  if (!k) throw new Error('tahta yok');
  await page.mouse.move(k.x + k.width * 0.7, k.y + 60);
  await page.keyboard.down('Control');
  for (let i = 0; i < 8 && (await tahta.getAttribute('data-olcek')) !== 'H'; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(150); }
  await page.keyboard.up('Control');
  await expect(tahta).toHaveAttribute('data-olcek', 'H');
  const hucre = tahta.locator('[data-hucre]:not([disabled])').filter({ has: page.locator('.tc-pyq-gunhucre-sayi') }).first();
  await expect(hucre).toBeVisible();
  await expect(hucre).toHaveAttribute('aria-label', /: doluluk %\d+ \(\d+ \/ \d+ sa\)/);
  await tasma();
  await cek('1-hafta');
  const kimlik = await hucre.getAttribute('data-hucre');
  await hucre.click();
  const panel = bolum.locator('[data-hucre-paneli]');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-hucre-paneli', kimlik ?? '');
  await expect(page.locator('#tc-pyq-hpanel-baslik')).toBeFocused();
  // Arayüz 3c Y1 ve Test G1: kap 1200 px ve genişse tahta daralmaz, panel sağ kenarını örter ve seçili hücre panelin solunda tam görünür;
  // daha darda (768, sol menü açık 1280) panel tahtanın altında.
  const p = await panel.boundingBox(), t = await tahta.boundingBox();
  if (!p || !t) throw new Error('kutu yok');
  const kap = await bolum.locator('.tc-pyq-panelli').evaluate((el) => el.getBoundingClientRect().width);
  if (bilgi.project.name === 'g768') expect(kap).toBeLessThan(1200);
  if (kap >= 1200) {
    expect(t.width).toBeGreaterThanOrEqual(k.width - 1);
    await expect.poll(async () => { const h = await tahta.locator(`[data-hucre="${kimlik ?? ''}"]`).boundingBox(); return h ? h.x + h.width <= p.x : false; }).toBe(true);
  } else expect(p.y).toBeGreaterThanOrEqual(t.y + t.height - 1);
  await tasma();
  await cek('2-panel');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(tahta.locator(`[data-hucre="${kimlik ?? ''}"]`)).toBeFocused();
  // Arayüz 3c Z3: hücre ağı tek Tab durağı; sağ ok odağı aynı satırda ileri taşır, durak odakla gider.
  expect(await tahta.locator('[data-hucre][tabindex="0"]').count()).toBe(1);
  await page.keyboard.press('ArrowRight');
  const odakta = await page.evaluate(() => document.activeElement?.getAttribute('data-hucre') ?? '');
  expect(odakta.split('|')[0]).toBe((kimlik ?? '').split('|')[0]);
  expect(Number(odakta.split('|')[1])).toBeGreaterThan(Number((kimlik ?? '').split('|')[1]));
  await expect(tahta.locator('[data-hucre][tabindex="0"]')).toHaveAttribute('data-hucre', odakta);
  // Ay'da da hücre; Gün'e dönünce adım kutuları.
  await page.mouse.move(k.x + k.width * 0.7, k.y + 60);
  await page.keyboard.down('Control');
  for (let i = 0; i < 6 && (await tahta.getAttribute('data-olcek')) !== 'A'; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(150); }
  await page.keyboard.up('Control');
  await expect(tahta).toHaveAttribute('data-olcek', 'A');
  expect(await tahta.locator('[data-hucre]').count()).toBeGreaterThan(0);
  // Z2: Ay'da geç işareti yüzde rakamını örtmez; Z4: hücre lejantı görünür.
  const kesisen = await tahta.evaluate((el) => [...el.querySelectorAll('.tc-pyq-gunhucre')].filter((h) => {
    const s = h.querySelector('.tc-pyq-gunhucre-sayi'), g = h.querySelector('.tc-pyq-gunhucre-gec');
    if (!s || !g) return false;
    const r = document.createRange(); r.selectNodeContents(s); const a = r.getBoundingClientRect(), b = g.getBoundingClientRect();
    return a.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  }).length);
  expect(kesisen).toBe(0);
  await expect(bolum.locator('[data-hucre-lejant]')).toBeVisible();
  await tasma();
  await cek('3-ay');
  expect(ag.hatalar).toEqual([]);
});

// 3602: sürüklerken öteki adımların hizası kesikli çizgiyle görünür, yakına gelince hafifçe yakalanır (düz çizgi, "hizalı"); Alt bunu kapatır;
// yakalama kilit ya da başka komut doğurmaz, bırakınca düz taşıma komutu gider. Telefonda tahta yok, sürükleme yok.
test('Kokpit 3602: sürüklerken hiza çizgisi ve yumuşak yakalama; Alt ile kapanır; taşıma komutu değişmez; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const t = await taslakSunucusu(page);
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const id = q.get('isId') ?? '', S = Number(q.get('baslangic')), x = t.gorunum().ops[id];
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: x ? [{ isId: id, tezgah: q.get('tezgah'), S, C: S + (x.C - x.S), eskiTezgah: x.m, eskiS: x.S, tur: 'tasinan' }] : [] });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit?duzen=klasik');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  if (bilgi.project.name === 'g360') { expect(ag.hatalar).toEqual([]); return; }

  const tahta = kokpit.locator('.tc-pyq-tahta');
  await tahta.evaluate((el) => { el.scrollTo({ left: 0 }); });
  // S3.a1 (M1, 32-38) başlangıcı S1.a1'in bitişine (16) sürüklenir; aynı tezgâhta ikisi de var.
  const is = tahta.locator('[data-is="S3.a1"]');
  await expect(is).toBeVisible();
  await is.scrollIntoViewIfNeeded();
  const kutu = await is.boundingBox();
  if (!kutu) throw new Error('iş görünmüyor');
  const px = kutu.width / 6, y = kutu.y + kutu.height / 2, x0 = kutu.x + 6;
  const git = async (saat: number, adim = 8) => { await page.mouse.move(x0 + (saat - 32) * px, y, { steps: adim }); };
  await page.mouse.move(x0, y);
  await page.mouse.down();
  // Uzakta çizgi yok.
  await git(24);
  await expect(tahta.locator('.tc-pyq-hiza')).toHaveCount(0);
  // Yaklaşınca (yaklaşık 15 px) kesikli çizgi: yakalama yok, hizalı yazmaz.
  await git(16 + 14 / px);
  const cizgi = tahta.locator('.tc-pyq-hiza[data-kenar="bas"]');
  await expect(cizgi).toBeVisible();
  await expect(cizgi).not.toHaveAttribute('data-hizali', '');
  const resim = async (ad: string): Promise<void> => { const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim(); if (klasor) await tahta.screenshot({ path: `${klasor}/hiza-${ad}-${bilgi.project.name}.png` }); };
  await resim('kesikli');
  // 5 px içinde yakalar: düz çizgi ve "hizalı".
  await git(16 + 5 / px, 4);
  await expect(cizgi).toHaveAttribute('data-hizali', '');
  await expect(cizgi).toContainText('hizalı');
  await expect(tahta.getByText(/Hizalı: /)).toBeVisible();
  await resim('hizali');
  // Alt basılıyken yakalama ve çizgi kapanır.
  await page.keyboard.down('Alt');
  await page.mouse.move(x0 + (16 + 5 / px - 32) * px + 1, y);
  await expect(tahta.locator('.tc-pyq-hiza')).toHaveCount(0);
  await page.keyboard.up('Alt');
  await git(16 + 5 / px, 4);
  await expect(cizgi).toHaveAttribute('data-hizali', '');
  await page.mouse.up();
  await page.getByRole('group', { name: 'Taşımayı onayla' }).getByRole('button', { name: 'Uygula' }).click();
  await expect.poll(() => t.tasinan().length).toBe(1);
  expect(t.tasinan()[0]).toMatchObject({ isId: 'S3.a1', tezgah: 'M1', baslangic: 16 });
  // Yakalama başka komut ya da kilit yazmaz: taslakta yalnız taşıma ve diz var.
  await expect.poll(() => t.s.satirlar.map((x) => x.komut.tur)).toEqual(['tasi', 'diz']);
  expect(t.s.komutlar.filter((k) => k.tur !== 'tasi')).toEqual([]);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 3618: Emir sütunu uzun emir numarasını taşır, yer yoksa ortadan kısaltıp kuyruğu korur, yanındaki sütunları örtmez; yatay taşma yok', async ({ page, ac }, bilgi) => {
  await taslakSunucusu(page, (d) => calismaKur(d));
  const UZUN = 'ORN-2026-003-MM-ORN-00001-26-11-030', COK_UZUN = 'ORN-2026-003-MM-ORN-ARALIK-AYLIK-DENEME-00002-26-11-031';
  const NO: Record<string, string> = { S1: UZUN, S2: COK_UZUN, S3: 'ORN-7', S4: 'ORN-2026-003-MM-ORN-00004-26-11-033' };
  await page.route('**/api/plan/planlama-kaynagi', async (r) => {
    await json(r, kaynakCevabi({ emirler: { orders: Object.entries(NO).map(([id, no]) => ({ id, no })) } }));
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  const g = bilgi.project.name;
  const ac2 = async () => {
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    return kokpit.getByRole('region', { name: 'Emirler' });
  };
  let bolum = await ac2();
  if (g === 'g360') { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); return; }
  // Numara metni (4233 D1 KisaNo): ön ek ya da ara parça kendi eninden dar gösteriliyorsa kısalmıştır; kuyruk (ayırt eden kısaltma, burada
  // "11-030") ön ekten sonra gelir, tutulan parçaları (ilk ve son) kutunun içinde kesilmeden görünmelidir.
  const olc = (id: string) => bolum.locator(`button[data-agac="${id}"] b.tc-pyq-emir-no`).evaluate((b) => {
    const p = [...b.querySelectorAll<HTMLElement>('.tc-kno > span')], tut = p.filter((x) => x.dataset['kno'] === 'tut'), r = b.getBoundingClientRect();
    const kisaldi = p.some((x) => x.dataset['kno'] !== 'tut' && (getComputedStyle(x).display === 'none' || x.scrollWidth > x.clientWidth + 1));
    const kuyrukGorunur = tut.length > 0 && tut.every((x) => { const q = x.getBoundingClientRect(); return q.width > 0 && q.left >= r.left - 1 && q.right <= r.right + 1 && x.scrollWidth <= x.clientWidth + 1; });
    return { metin: b.textContent ?? '', kisaldi, kuyrukGorunur, sonYazi: p.filter((x) => x.dataset['kno'] !== 'bas').map((x) => x.textContent ?? '').join('') };
  });
  // Emir sütunu açılınca yanındaki sütunlar Gantt'ın ya da ayracın altına girmemeli: her hücre bölme satırının sağ kenarında biter (kırpılmaz),
  // ortasındaki nokta hücrenin kendisine aittir (başka öğe örtmüyor) ve tarih ile süre yazısı kesik değildir (adım satırlarının Durum ve Süre yazısı da ölçülür, 3660: sütun o kadar açılır, bölme de en dar sütun toplamının altına inmez). Emir satırında ve açılan emrin adım satırlarında ölçülür.
  const hucreler = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tc-pyq-tablo-satir > .tc-pyq-h[data-sutun]')].filter((h) => h.getAttribute('role') === 'cell' && h.firstElementChild !== null).map((h) => {
    const r = h.getBoundingClientRect(), y = r.top + r.height / 2, gorunur = y > 60 && y < innerHeight - 60, adim = h.closest('.tc-pyq-satir')?.hasAttribute('data-agac-adim') === true;
    const ic = h.querySelector<HTMLElement>('span.tc-pyq-h-veri'), son = (ic ?? h.firstElementChild ?? h).getBoundingClientRect();
    const ust = (x: number) => document.elementFromPoint(x, y)?.closest('.tc-pyq-h') === h;
    return { sutun: h.dataset['sutun'] ?? '', adim, gorunur, sag: Math.max(son.right, r.right) <= (h.parentElement?.getBoundingClientRect().right ?? 0) + 0.5, orta: ust(r.left + r.width / 2), kesik: ic !== null && ic.scrollWidth > ic.clientWidth + 1 };
  }));
  const kontrol = async (tamNo: boolean) => {
    for (const id of ['S1', 'S2', 'S3', 'S4']) {
      const o = await olc(id);
      expect(o.metin).toBe(NO[id]);
      expect(o.kuyrukGorunur, `${id} kuyruk`).toBe(true);
      if (id !== 'S3') expect(o.sonYazi, `${id} son parça`).toBe(NO[id]!.split('-').slice(-2).join('-'));
      if (tamNo && id !== 'S2') expect(o.kisaldi, `${id} kısaldı`).toBe(false);
    }
    await bolum.locator('button[data-agac="S1"]').click();
    await expect(bolum.locator('[data-agac-adim]').first()).toBeVisible();
    await bolum.locator('button[data-agac="S1"]').scrollIntoViewIfNeeded();
    const l = await hucreler();
    expect(l.some((x) => x.adim)).toBe(true);
    for (const x of l.filter((y) => y.gorunur)) {
      expect(x.sag, `${x.sutun}${x.adim ? ' (adım)' : ''} içeriği bölmeden taşıyor`).toBe(true);
      expect(x.orta, `${x.sutun}${x.adim ? ' (adım)' : ''} ortası örtülü`).toBe(true);
      expect(x.kesik, `${x.sutun}${x.adim ? ' (adım)' : ''} yazısı kesik`).toBe(false);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  };
  // Varsayılan sütunlar: bölme dar kalabilir, numara ortadan kısalır ama komşu sütunlar sağlam kalır.
  await kontrol(false);
  if (g === 'g1280') {
    // Dört sütun (Emir, Termin, Fark, İlerleme) bölmeye sığar: numara tam yazılır.
    await page.evaluate(() => { localStorage.setItem('coremes.kokpit-tablo', JSON.stringify({ sutunlar: ['emir', 'termin', 'fark', 'ilerleme'], en: null })); });
    bolum = await ac2();
    await kontrol(true);
  }
});

// 3808: kart ölçüsü. Kart seçili çubuğun satırını örtmez; satırdan sonra gelen satırlardan en çok ikisiyle kesişir (kart yüksekliği en çok iki satır); içerik 3 sıradır ve
// satırlarda yatay taşma yoktur. Ölçü gerçek ekranda alınır (jsdom'da yerleşim yoktur).
const kartOlc = (page: Page, isId: string) => page.evaluate((id) => {
  const k = document.querySelector<HTMLElement>('.tc-pyq-pano[data-kip="kart"]'), c = document.querySelector(`.tc-pyq-tahta [data-is="${id}"]`);
  const satir = c?.closest<HTMLElement>('.tc-pyq-satir');
  if (!k || !c || !satir || k.hidden) return null;
  const p = k.getBoundingClientRect(), s = satir.getBoundingClientRect(), b = c.getBoundingClientRect();
  const satirlar = [...document.querySelectorAll<HTMLElement>('.tc-pyq-tahta .tc-pyq-satir')].filter((x) => x !== satir).map((x) => x.getBoundingClientRect());
  const kesisen = satirlar.filter((r) => r.height > 0 && p.top < r.bottom - 1 && p.bottom > r.top + 1).length;
  const siralar = [...k.querySelectorAll<HTMLElement>('.tc-pyq-pano-sat')].map((r) => ({ tasma: r.scrollWidth - r.clientWidth, ust: r.getBoundingClientRect().top }));
  // Hiçbir yazı üç noktayla kesilmez (satırdaki her öğe kendi içeriğini sığdırır).
  const kesik = [...k.querySelectorAll<HTMLElement>('.tc-pyq-pano-sat *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').length;
  return {
    x: p.x, r: p.right, y: p.y, b: p.bottom, h: p.height, satirY: s.y, satirB: s.bottom, satirH: s.height, cubuk: { x: b.x, r: b.right, y: b.y, b: b.bottom },
    satirOrter: p.top < s.bottom - 0.5 && p.bottom > s.top + 0.5, cubukOrter: p.left < b.right && p.right > b.left && p.top < b.bottom && p.bottom > b.top,
    kesisen, kesik, satirSayisi: siralar.length, tasma: Math.max(...siralar.map((r) => r.tasma)), farkliSira: new Set(siralar.map((r) => Math.round(r.ust))).size,
    en: innerWidth, boy: innerHeight, renk: getComputedStyle(k).backgroundColor, yazi: getComputedStyle(k).fontSize,
    solTablo: (document.querySelector('.tc-pyq-tahta .tc-pyq-bas') as HTMLElement | null)?.getBoundingClientRect().right ?? 0,
    // Görünen alt kenar: tahtanın altı, ekranın ve kaydırma kaplarının altından aşağıda değil.
    serit: k.hasAttribute('data-serit'), tahtaAlt: ((t) => { let a = Math.min(t.getBoundingClientRect().bottom, document.documentElement.clientHeight); for (let e = t.parentElement; e && e !== document.body; e = e.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(e).overflowY)) a = Math.min(a, e.getBoundingClientRect().bottom); return a; })(document.querySelector<HTMLElement>('.tc-pyq-tahta')!),
    eksenAlt: document.querySelector('.tc-pyq-tahta .tc-pyq-eksen')?.getBoundingClientRect().bottom ?? 0,
  };
}, isId);
// 4344: kart tahtanın görünen alt kenarına oturur; seçili satır oradaysa saat ekseninin hemen altına; ikisine de sığmazsa çubuğun satırına bitişik.
type KartOlcu = NonNullable<Awaited<ReturnType<typeof kartOlc>>>;
const kartYeri = (o: KartOlcu): 'alt' | 'eksen' | 'bitisik' | null =>
  Math.abs(o.b - (o.tahtaAlt - 8)) <= 2 ? 'alt' : Math.abs(o.y - (o.eksenAlt + 8)) <= 2 ? 'eksen' : Math.min(Math.abs(o.y - o.satirB), Math.abs(o.satirY - o.b)) <= 8 ? 'bitisik' : null;
// Geniş Gantt alanında kart tek satırlık şerittir (sığmazsa en çok iki satıra kırılır); dar alanda bugünkü üç satırlık kart.
const kartSatiriUygun = (o: KartOlcu): boolean => o.satirSayisi === 3 && (o.serit ? o.farkliSira <= 2 : o.farkliSira === 3);

for (const buyukYazi of [false, true]) {
  test(`Kokpit 3808: seçili adımın kartı çubuğun satırını örtmez, en çok 2 satırla kesişir, 3 satırdır; ipucu, Esc / boş tık kuralı, Ayrıntı kenarı, sürükleme${buyukYazi ? ' (%130 yazı)' : ''}; yatay taşma yok`, async ({ page, ac, ag }, bilgi) => {
    const proje: string = bilgi.project.name;
    if (buyukYazi && proje !== 'g1280') return;
    if (buyukYazi) await yazi130(page);
    const t = await taslakSunucusu(page);
    await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
      const q = new URL(r.request().url()).searchParams;
      const id = q.get('isId') ?? '', S = Number(q.get('baslangic')), x = t.gorunum().ops[id];
      return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: x ? [{ isId: id, tezgah: q.get('tezgah'), S, C: S + (x.C - x.S), eskiTezgah: x.m, eskiS: x.S, tur: 'tasinan' }] : [] });
    });
    await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
    await ac('/plan/kokpit?duzen=klasik');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    // Telefonda tahta yok: kart alt sayfadır (aşağıdaki 360 testi) ve bu akışta (liste kapalı) görünmez.
    if (proje === 'g360') { await expect(page.locator('.tc-pyq-pano[data-kip="kart"]')).toBeHidden(); expect(ag.hatalar).toEqual([]); return; }

    const tahta = kokpit.locator('.tc-pyq-tahta');
    await tahta.evaluate((el) => { el.scrollTo({ left: 0 }); });
    const is = tahta.locator('[data-is="S3.a1"]');
    await is.scrollIntoViewIfNeeded();
    // İpucu: fare gelince tek satır (çubuğun aria-label metniyle aynı), yarı saydam; kart açılınca çıkmaz; title yok.
    await is.hover();
    const ipucu = page.locator('.tc-pyq-bar-ipucu');
    await expect(ipucu).toBeVisible();
    expect(await ipucu.textContent()).toBe(await is.getAttribute('aria-label'));
    expect(await is.getAttribute('title')).toBeNull();
    expect(await ipucu.evaluate((el) => ({ renk: getComputedStyle(el).backgroundColor, olay: getComputedStyle(el).pointerEvents, satir: el.getBoundingClientRect().height < parseFloat(getComputedStyle(el).lineHeight) * 1.9 }))).toMatchObject({ olay: 'none', satir: true });
    expect(await ipucu.evaluate((el) => /rgba|\//.test(getComputedStyle(el).backgroundColor))).toBe(true);
    await is.click();
    const pano = page.locator('.tc-pyq-pano[data-kip="kart"]');
    await expect(pano).toBeVisible();
    await expect(ipucu).toHaveCount(0);
    await expect(pano.locator('dt')).toHaveCount(0);
    const kutu = await pano.boundingBox(), ekran = page.viewportSize();
    // Küçük görünen düğmelerin tıklanabilir alanı en az 24x24 px'tir (::after); kart yüksekliği değişmez.
    for (const ad of ['Adım bilgisini kapat', 'Ayrıntı']) {
      const dg = pano.getByRole('button', { name: ad }), k = (await dg.boundingBox())!;
      const vurus = await dg.evaluate((el, sagUc) => [[-11, 0], [sagUc ? 0 : 11, 0], [0, -11], [0, 11]].map(([dx = 0, dy = 0]) => { const r = el.getBoundingClientRect(), h = document.elementFromPoint(r.x + r.width / 2 + dx, r.y + r.height / 2 + dy); return h === el || el.contains(h); }), ad === 'Adım bilgisini kapat');
      expect(vurus.filter((v) => !v).length, `${ad} ${JSON.stringify(k)}`).toBe(0);
    }
    if (!kutu || !ekran) throw new Error('kart görünmüyor');
    expect(kutu.x).toBeGreaterThanOrEqual(0);
    expect(kutu.x + kutu.width).toBeLessThanOrEqual(ekran.width);
    await expect.poll(async () => {
      const o = await kartOlc(page, 'S3.a1');
      if (!o) return 'yok';
      if (/rgba|\//.test(o.renk)) return 'opak değil';
      if (o.satirOrter || o.cubukOrter) return 'seçili satırı örtüyor';
      if (o.kesisen > 2) return `${String(o.kesisen)} satırla kesişiyor`;
      if (o.h > 2 * o.satirH + 1) return `kart ${String(o.h)} px, satır ${String(o.satirH)} px`;
      if (!kartSatiriUygun(o)) return `içerik düzeni bozuk ${JSON.stringify([o.serit, o.satirSayisi, o.farkliSira])}`;
      if (!kartYeri(o)) return `kart alt kenarda / eksen altında değil ${JSON.stringify([o.y, o.b, o.tahtaAlt, o.eksenAlt])}`;
      if (o.tasma > 0) return 'satırda yatay taşma';
      if (o.kesik > 0) return 'satırda kesilmiş yazı';
      if ((o.x < o.solTablo - 1 && o.r < o.en - 9) || o.r > o.en || o.b > o.boy || o.y < 0) return 'ekran dışı veya sol tabloyu örtüyor';
      return 'tamam';
    }, { timeout: 5_000 }).toBe('tamam');
    const resim = async (ad: string): Promise<void> => { const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim(); if (klasor) await page.screenshot({ path: `${klasor}/kart-${ad}-${proje}${buyukYazi ? '-yazi130' : ''}.png` }); };
    await resim('kart');
    // Tek kapatma kuralı: Esc yalnız kartı kapatır, seçim kalır; ikinci Esc seçimi bırakır. Çubuğa yeniden basmak kartı yeniden açar.
    await page.keyboard.press('Escape');
    await expect(pano).toHaveCount(0);
    await expect(is).toHaveAttribute('aria-pressed', 'true');
    await is.click();
    await expect(pano).toBeVisible();
    await expect(is).toHaveAttribute('aria-pressed', 'true');
    // Boş yere basmak da yalnız kartı kapatır (sayfanın sol üst köşesi).
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await expect(pano).toHaveCount(0);
    await expect(is).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(is).toHaveAttribute('aria-pressed', 'false');
    // Ayrıntı: bugünkü tam içerik sağ kenarda sabit; ekranın içinde, tahtayı daraltmaz.
    await is.click();
    const tahtaEni = (await tahta.boundingBox())!.width;
    await pano.getByRole('button', { name: 'Ayrıntı' }).click();
    const kenar = page.locator('.tc-pyq-pano[data-kip="kenar"]');
    await expect(kenar).toBeVisible();
    await expect(pano).toHaveCount(0);
    await expect(kenar.locator('dt')).toHaveText(['Zaman', 'Etki', 'İlerleme', 'Tezgâh']);
    const kk = (await kenar.boundingBox())!;
    expect(kk.x + kk.width).toBeLessThanOrEqual(ekran.width);
    expect(kk.y).toBeGreaterThanOrEqual(0);
    expect(kk.y + kk.height).toBeLessThanOrEqual(ekran.height);
    expect(Math.abs((await tahta.boundingBox())!.width - tahtaEni)).toBeLessThanOrEqual(1);
    await resim('kenar');
    await kenar.getByRole('button', { name: 'Adım bilgisini kapat' }).click();
    await expect(kenar).toHaveCount(0);
    await expect(is).toHaveAttribute('aria-pressed', 'true');
    // Sürüklerken kart kapanır, sabit köşedeki sürükleme panosu açılır (fareyi tutmaz); vazgeçince kart geri gelmez.
    await is.click();
    await expect(pano).toBeVisible();
    const c = await is.boundingBox();
    if (!c) throw new Error('iş görünmüyor');
    const y = c.y + c.height / 2, x0 = c.x + 6;
    await page.mouse.move(x0, y);
    await page.mouse.down();
    await page.mouse.move(x0 - 60, y, { steps: 6 });
    const suruk = page.locator('.tc-pyq-pano[data-kip="surukle"]');
    await expect(suruk).toBeVisible();
    await expect(pano).toHaveCount(0);
    expect(await suruk.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    const k2 = await suruk.boundingBox(), gorunum = page.viewportSize();
    if (!k2 || !gorunum) throw new Error('pano görünmüyor');
    expect(k2.x + k2.width).toBeLessThanOrEqual(gorunum.width);
    expect(k2.y + k2.height).toBeLessThanOrEqual(gorunum.height);
    await expect(suruk.locator('[data-pano="etki"]')).toContainText(/tahmin|sunucu doğruladı/);
    await resim('surukle');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(suruk).toHaveCount(0);
    await expect(pano).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
}

// Erişilebilirlik: planlama çalışması açıkken Kokpit (tahta ve tablo) kritik ihlal vermez. erisilebilirlik.spec.ts çalışması olmayan
// boş sayfayı tarar; tablo rolü Gantt düğmelerini ve sütun ayracını kapsarsa aria-required-children yalnız dolu planda çıkar.
test('Kokpit erişilebilirlik: çalışma açıkken tahta ve tablo kritik ihlal vermez; tablo rolü yalnız satırlara bağlıdır', async ({ page, ac }, bilgi) => {
  await taslakSunucusu(page, (d) => calismaKur(d));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const telefon = bilgi.project.name === 'g360';
  const sahip = kokpit.locator('[role="table"].tc-pyq-tablo-sahip');
  if (!telefon) {
    await expect(kokpit.getByRole('region', { name: 'Emirler' }).locator('.tc-pyq-tahta')).toBeVisible();
    await expect(sahip).toHaveCount(1);
  }
  const tarama = async () => {
    const sonuc = await new AxeBuilder({ page }).include('.tc-pyq').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    return sonuc.violations.filter((v) => v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  };
  expect(await tarama()).toEqual([]);
  if (!telefon) {
    expect(await sahip.evaluate((e) => e.children.length)).toBe(0);
    expect(await sahip.evaluate((e) => (e.getAttribute('aria-owns') ?? '').split(' ').every((id) => document.getElementById(id)?.getAttribute('role') === 'row'))).toBe(true);
  }
});

// 3808: tablo kipinde (adım satırına basınca) kart çubuğun satırının altında ya da üstünde açılır; seçili çubuğu ve sol tabloyu örtmez, ekranın içindedir. Çubuk sol tablonun altına
// kayarsa kart gizlenir (görünmeyen çubuğa bağlı kalmaz); çubuk dönünce geri gelir. Çubuk tahtanın kendi kaydırmasıyla yeniden yerleşirken kart satırı örtmez.
async function tabloKartiniSina(page: Page, ac: (yol: string) => Promise<void>, bilgi: { project: { name: string } }, resimAdi: string, kayaninaBak: boolean): Promise<void> {
  await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  // Telefonda tahta yok (kart alt sayfa).
  if (bilgi.project.name === 'g360') return;
  let satir = kokpit.locator('[data-adim-satiri]').first();
  if (await satir.count() === 0) { await kokpit.locator('button[data-agac]').first().click(); satir = kokpit.locator('[data-adim-satiri]').first(); }
  const id = (await satir.getAttribute('data-adim-satiri'))!;
  await satir.click();
  const pano = page.locator('.tc-pyq-pano[data-kip="kart"]');
  await expect(pano).toBeVisible();
  // Düzgün kaydırma bitince çubuk sol tablonun sağında görünür; kart opaktır, tahtanın alt kenarında ya da eksenin altındadır (4344), çubuğu, satırı ve sol tabloyu örtmez, ekranın içindedir.
  await expect.poll(async () => {
    const o = await kartOlc(page, id);
    if (!o) return 'yok';
    if (/rgba|\//.test(o.renk)) return 'opak değil';
    if (o.satirOrter || o.cubukOrter) return 'çubuğu ya da satırı örtüyor';
    if (!kartYeri(o)) return `kart alt kenarda / eksen altında değil ${JSON.stringify([o.y, o.b, o.tahtaAlt, o.eksenAlt, o.satirY, o.satirB])}`;
    // Kart Gantt alanına sığmazsa (768) ekranın sağ kenarına yaslanır ve tablonun sağ kenarına biner; sığıyorsa tabloyu örtmez.
    if (o.cubuk.x < o.solTablo - 1 || (o.x < o.solTablo - 1 && o.r < o.en - 9)) return `sol tabloyu örtüyor ${JSON.stringify([o.cubuk.x, o.x, o.solTablo])}`;
    if (o.r > o.en || o.b > o.boy || o.y < 0) return 'ekran dışı';
    if (o.kesisen > 2 || !kartSatiriUygun(o) || o.tasma > 0 || o.kesik > 0) return `kesişen ${String(o.kesisen)}, satır ${String(o.satirSayisi)}/${String(o.farkliSira)}, taşma ${String(o.tasma)}, kesik ${String(o.kesik)}`;
    return 'tamam';
  }, { timeout: 5_000 }).toBe('tamam');
  // Çubuk sol tablonun altına kayarsa kart gizlenir; çubuk dönünce geri gelir.
  const tahtaKay = (d: number) => page.locator('.tc-pyq-tahta').evaluate((el, dx) => { el.scrollLeft += dx; }, d);
  await tahtaKay(2000);
  await expect(pano).toBeHidden();
  await tahtaKay(-2000);
  await expect(pano).toBeVisible();
  if (kayaninaBak) {
    // Kaydırma sırasında kart satırı hiç örtmez (kare kare ölçülür).
    const orten = await page.evaluate(async (isId) => {
      const k = document.querySelector('.tc-pyq-tahta') as HTMLElement;
      let orten = 0, kare = 0;
      k.scrollTo({ left: Math.max(0, k.scrollLeft - 480), behavior: 'smooth' });
      const bit = performance.now() + 1500;
      await new Promise<void>((coz) => { const olc = (): void => {
        const e = document.querySelector<HTMLElement>('.tc-pyq-pano[data-kip="kart"]'), s = document.querySelector(`.tc-pyq-tahta [data-is="${isId}"]`)?.closest('.tc-pyq-satir')?.getBoundingClientRect();
        const p = e?.getBoundingClientRect();
        if (e && p && s && !e.hidden) { kare += 1; if (p.top < s.bottom - 0.5 && p.bottom > s.top + 0.5) orten += 1; }
        if (performance.now() < bit) requestAnimationFrame(olc); else coz();
      }; requestAnimationFrame(olc); });
      return { orten, kare };
    }, id);
    expect(orten.orten).toBe(0);
  }
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  if (klasor) await page.screenshot({ path: `${klasor}/${resimAdi}-${bilgi.project.name}.png` });
  expect(await pano.getAttribute('aria-label')).toMatch(/bilgisi$/);
  await page.keyboard.press('Escape');
  await expect(pano).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
}

test('Kokpit 3808: tablo kipinde adım satırına basınca kart tahtanın alt kenarında (seçili satır oradaysa eksenin altında) açılır, çubuğu ve sol tabloyu örtmez; çubuk sol tablonun altında kalırsa gizlenir', async ({ page, ac }, bilgi) => {
  await tabloKartiniSina(page, ac, bilgi, 'kart-tablo', false);
});

test('Kokpit 3808: 1611 genişlikte de kart sol tabloyu ve seçili satırı örtmez; kaydırırken satırı hiç örtmez', async ({ page, ac }, bilgi) => {
  const proje: string = bilgi.project.name;
  if (proje !== 'g1280') return;
  await page.setViewportSize({ width: 1611, height: 853 });
  await tabloKartiniSina(page, ac, bilgi, 'kart-tablo-g1611', true);
});

test('Kokpit 3808: kısa ekranda kaydırma kabı kayınca kart üst çubuğu ve sekme şeridini örtmez', async ({ page, ac }, bilgi) => {
  const proje: string = bilgi.project.name;
  if (proje !== 'g768') return;
  await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await page.setViewportSize({ width: 768, height: 700 });
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  // Tüm emirler açılır; en alttaki adım satırı seçilir: çubuk tahtanın içinde aşağıdadır, kart üstte açılır.
  for (const d of await kokpit.locator('button[data-agac]').all()) { if (await d.getAttribute('aria-expanded') === 'false') await d.click(); }
  const satirlar = kokpit.locator('[data-adim-satiri]');
  const satir = satirlar.nth(Math.min(await satirlar.count(), 4) - 1);
  await satir.click();
  const pano = page.locator('.tc-pyq-pano[data-kip="kart"]');
  await expect(pano).toBeVisible();
  // Kaydırma kabı (tc-py-gorunum) aşağı kayar: kart hiçbir kaydırma kabının üstünün yukarısına çıkmaz.
  const kapUst = () => page.evaluate(() => {
    let ust = 0;
    for (let a = document.querySelector('.tc-pyq-pano[data-kip="kart"]') ? document.querySelector('.tc-pyq-tahta')!.parentElement : null; a && a !== document.body; a = a.parentElement) {
      const oy = getComputedStyle(a).overflowY;
      if (oy === 'auto' || oy === 'scroll' || oy === 'hidden') ust = Math.max(ust, a.getBoundingClientRect().top);
    }
    return ust;
  });
  // Gerçek planda satır çok olur; kaydırma kabı uzatılarak tahtanın üstü kabın üstünün yukarısına çıkarılır (en çok 120 px kalana kadar).
  await page.locator('.tc-py-gorunum').evaluate((el) => { const bosluk = document.createElement('div'); bosluk.style.height = '2000px'; bosluk.setAttribute('data-bosluk', ''); el.append(bosluk); });
  const t0 = await page.locator('.tc-pyq-tahta').evaluate((e) => e.getBoundingClientRect().top + (e.closest('.tc-py-gorunum')?.scrollTop ?? 0));
  let denenen = 0;
  for (const hedef of [300, 200, 120, 60]) {
    await page.locator('.tc-py-gorunum').evaluate((el, d) => { el.scrollTop = d; }, Math.max(0, t0 - hedef));
    await page.waitForTimeout(400);
    if (await pano.isVisible()) {
      denenen += 1;
      const kutu = await pano.boundingBox(), ust = await kapUst();
      expect(kutu).not.toBeNull();
      expect(kutu!.y).toBeGreaterThanOrEqual(ust - 1);
      expect(kutu!.y + kutu!.height).toBeLessThanOrEqual(700);
    }
  }
  expect(denenen).toBeGreaterThanOrEqual(2);
});

// 3529 (karar 3505-2): üst çubuk 1280 ve 768'de iki satır (5518: görünüm ve eylemler, altında süzgeç ve arama), 360'ta en çok beş satır; büyük yazıda (%130) da. Canlıya al yalnız
// taslakta değişiklik varken birincildir (sayfada tek birincil, 2155-9 a); Engeller sıfırken düğme çizilmez. Satır, çubuğun görünen doğrudan
// çocuklarının dikey konumundan sayılır (telefonda bakış ve kip kendi kutusu olmayan bir sarmalayıcının içindedir).
const ustSatirSayisi = (kokpit: Locator) => kokpit.locator('.tc-pyq-ust').evaluate((ust) => {
  const kutular = [...ust.children].flatMap((e) => (getComputedStyle(e).display === 'contents' ? [...e.children] : [e])).map((e) => e.getBoundingClientRect()).filter((k) => k.width > 0 && k.height > 0).sort((a, b) => a.top - b.top);
  let satir = 0, alt = -Infinity;
  for (const k of kutular) { if (k.top >= alt - 2) { satir += 1; alt = k.bottom; } else alt = Math.max(alt, k.bottom); }
  return satir;
});
const EN_COK_SATIR: Record<string, number> = { g360: 5, g768: 2, g1280: 2 };
for (const buyukYazi of [false, true]) {
  test(`Kokpit 3529: üst çubuk satır sayısı, Canlıya al yalnız değişiklik varken birincil, sıfır Engeller yer kaplamaz${buyukYazi ? ' (büyük yazı)' : ''}; yatay taşma yok`, async ({ page, ac, ag }, bilgi) => {
    const proje: string = bilgi.project.name;
    if (buyukYazi && proje !== 'g360') return;
    if (buyukYazi) await yazi130(page);
    const t = await taslakSunucusu(page);
    await temizOnizleme(page);
    await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    const ad = `${proje}${buyukYazi ? '-yazi130' : ''}`;
    const cek = async (adim: string) => { await page.waitForTimeout(600); await page.screenshot({ path: `/tmp/tmiv2-ekran/3529-${adim}-${ad}.png` }); };
    const ust = kokpit.locator('.tc-pyq-ust');
    const enCok = EN_COK_SATIR[proje] ?? 1;
    // Değişiklik yok: kapı canlı sürümü yazar ve ikincildir, sayfada birincil düğme yok; uydurma planda engel yok, Engeller düğmesi çizilmez.
    const canli = kapi(kokpit);
    await expect(canli).toHaveText('Canlı · sürüm 3');
    await expect(canli).not.toHaveClass(/tc-dugme-birincil/);
    await expect(page.locator('.tc-dugme-birincil:visible')).toHaveCount(0);
    await expect(ust.locator('.tc-pyq-engel-dugme')).toHaveCount(0);
    await expect(ust.getByRole('button', { name: 'Plan', exact: true })).toBeVisible();
    for (const b of await ust.locator('.tc-pyq-kg button').all()) await expect(b).toBeVisible();
    const bos = await ustSatirSayisi(kokpit);
    console.log(`3529 ${ad} degisiklik-yok satir=${String(bos)}`);
    expect(bos).toBeLessThanOrEqual(enCok);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek('1-degisiklik-yok');
    // Taslakta bir değişiklik: kapı Canlıya al ve sayıdır, sayfanın tek birincil düğmesidir.
    t.s.satirlar.push({ komut: { tur: 'tasi', isId: 'S2.a1', tezgah: 'M2', baslangic: 33 }, ne: 'tasi S2.a1', t: 0, hata: null });
    t.s.taslakSurumu += 1;
    await page.reload();
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    if (await karsilama.isVisible()) await karsilama.click();
    await expect(canli).toHaveText('Canlıya al · 1');
    await expect(canli).toHaveClass(/tc-dugme-birincil/);
    await expect(page.locator('.tc-dugme-birincil:visible')).toHaveCount(1);
    const taslakli = await ustSatirSayisi(kokpit);
    console.log(`3529 ${ad} degisiklik-var satir=${String(taslakli)}`);
    expect(taslakli).toBeLessThanOrEqual(enCok);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek('2-degisiklik-var');
    expect(ag.hatalar).toEqual([]);
  });
}

// 4132 (karar D, fark kartı 4132-2 a): sade düzende ölçek şeridi genel bakışın satırındadır; Bugün tahtayı şimdiye getirir; sürgü masaüstünde
// vardır, tablette (768-1023) gizlidir. Bakış düğmeleri (5518) her genişlikte yazısıyla görünür (yazının kutusu ölçülür: gizli yazı 1 px'tir). Saatli eksende gün başlığı
// dokunma yüksekliğindedir (32 px). Kokpit'te 12 px'ten küçük yazı yoktur (ilerleme halkası, plansız fişin termini dahil). Telefonda tahta ve
// şerit yoktur, orada yalnız taşma ve yazı boyu ölçülür.
const kucukYazilar = (kok: Locator) => kok.evaluate((k) => {
  const l: string[] = [];
  for (const el of k.querySelectorAll('*')) {
    if (el.children.length > 0 || !(el.textContent ?? '').trim()) continue;
    const b = el.getBoundingClientRect();
    if (b.width === 0 || b.height === 0) continue;
    const f = parseFloat(getComputedStyle(el).fontSize);
    if (f < 12) l.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class'))} ${String(f)}px`);
  }
  return l;
});
test('Kokpit 4132: sade düzende ölçek şeridi ve Bugün, Bakış yazısı, gün başlığı 32 px, 12 px altında yazı yok; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const proje: string = bilgi.project.name;
  await taslakSunucusu(page);
  await temizOnizleme(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await kucukYazilar(kokpit)).toEqual([]);
  if (proje === 'g360') { expect(ag.hatalar).toEqual([]); return; }
  const bakisYazi = await kokpit.locator('.tc-pyq-kg-bakis > button > span').first().boundingBox();
  expect(bakisYazi?.width ?? 0).toBeGreaterThan(20);
  const serit = kokpit.locator('[data-genel-kap]').getByRole('group', { name: 'Ölçek' });
  const surgu = serit.getByRole('slider', { name: 'Yakınlaştırma' });
  if (proje === 'g768') await expect(surgu).toBeHidden(); else await expect(surgu).toBeVisible();
  await serit.getByRole('button', { name: 'Gün', exact: true }).click();
  await expect(serit.getByRole('button', { name: 'Gün', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const gun = kokpit.locator('.tc-pyq-eksen[data-saatli] .tc-pyq-gun').first();
  await expect(gun).toBeVisible();
  const kutu = await gun.boundingBox();
  expect(kutu?.height ?? 0).toBeGreaterThanOrEqual(31.5);
  // Bugün: tahta en sağa kaydırılınca şimdi çizgisi görünümden çıkar; Bugün onu tahtanın görünen alanına geri getirir.
  const tahta = kokpit.locator('.tc-pyq-tahta').first();
  const simdi = kokpit.locator('.tc-pyq-simdi-et').first();
  const gorunurMu = async () => {
    const [t, s] = await Promise.all([tahta.boundingBox(), simdi.boundingBox()]);
    return t !== null && s !== null && s.x + s.width > t.x && s.x < t.x + t.width;
  };
  await tahta.evaluate((t) => { t.scrollLeft = t.scrollWidth; });
  await expect.poll(gorunurMu).toBe(false);
  await serit.getByRole('button', { name: 'Bugün' }).click();
  await expect.poll(gorunurMu).toBe(true);
  // İstasyonlar: plansız fişler ve halkalar bu görünümde de 12 px'ten küçük değildir.
  await bakisSec(kokpit, 'İstasyonlar');
  await page.waitForTimeout(600);
  expect(await kucukYazilar(kokpit)).toEqual([]);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4132-sade-${proje}.png` });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 4140: telefonda büyük yazıda (%130) Görünüm seçimi (5518: Bakış ve Kip düğmeleri) üst çubuğun içinde kalır, düğmeleri kesilmez. Saatli eksende
// tahta kaydırılınca gün yazısı ad sütununun sağında durur (kesilmez); Şimdi etiketi saat yazısının üstüne binmez (altında kalan saat gizlenir).
for (const buyukYazi of [false, true]) {
  test(`Kokpit 4140: Görünüm seçimi taşmaz, gün yazısı kayınca okunur, Şimdi etiketi saate binmez${buyukYazi ? ' (büyük yazı)' : ''}`, async ({ page, ac, ag }, bilgi) => {
    const proje: string = bilgi.project.name;
    if (buyukYazi && proje !== 'g360') return;
    if (buyukYazi) await yazi130(page);
    await taslakSunucusu(page);
    await temizOnizleme(page);
    await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    // Seçim kutusu, dört bakış ve üç kip düğmesi üst çubuğun içinde; bakışın adı sığar (kip dar yerde yalnız simgedir, adı ipucunda).
    const olc = () => kokpit.locator('.tc-pyq-kg').evaluate((g) => {
      const kap = g.closest('.tc-pyq-ust')!.getBoundingClientRect();
      const dugmeler = [...g.querySelectorAll<HTMLElement>('button')];
      return {
        disari: dugmeler.filter((b) => { const r = b.getBoundingClientRect(); return r.right > kap.right + 0.5 || r.left < kap.left - 0.5; }).length,
        adlar: [...g.querySelectorAll<HTMLElement>('.tc-pyq-kg-bakis button')].map((b) => b.scrollWidth <= b.clientWidth),
        sayi: dugmeler.length,
      };
    });
    const ilk = await olc();
    expect(ilk.sayi).toBe(7);
    expect(ilk.disari, 'Görünüm seçimi ya da düğmesi kutunun dışında').toBe(0);
    expect(ilk.adlar, 'bakış adı düğmesine sığmıyor').toEqual([true, true, true, true]);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    if (proje === 'g360') {
      // 360'ta %130 yakınlaştırma = 277 px; büyük yazıda 320 px: seçim yine taşmaz.
      await page.setViewportSize(buyukYazi ? { width: 320, height: 640 } : { width: 277, height: 600 });
      await page.waitForTimeout(300);
      const dar = await olc();
      expect(dar.disari, 'dar ekranda görünüm seçimi taşıyor').toBe(0);
      expect(dar.adlar, 'dar ekranda bakış adı sığmıyor').toEqual([true, true, true, true]);
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    }
    if (proje === 'g360') { expect(ag.hatalar).toEqual([]); return; }
    const serit = kokpit.locator('[data-genel-kap]').getByRole('group', { name: 'Ölçek' });
    await serit.getByRole('button', { name: 'Gün', exact: true }).click();
    const tahta = kokpit.locator('.tc-pyq-tahta').first();
    await expect(tahta.locator('.tc-pyq-eksen[data-saatli]')).toBeVisible();
    // Şimdi etiketinin altında görünen saat yazısı yok.
    const binen = () => tahta.evaluate((t) => {
      const e = t.querySelector('.tc-pyq-simdi-et')!.getBoundingClientRect();
      return [...t.querySelectorAll<HTMLElement>('.tc-pyq-eksen .tc-pyq-saat')].filter((s) => {
        const b = s.getBoundingClientRect();
        return getComputedStyle(s).visibility !== 'hidden' && b.right > e.left && b.left < e.right;
      }).length;
    });
    await expect.poll(binen).toBe(0);
    // Gün yazısı: ad sütununun sağ kenarına denk gelen günün yazısı kenarın sağında başlar ve görünür.
    await tahta.evaluate((t) => { t.scrollLeft += t.clientWidth / 3; });
    const gunYazisi = () => tahta.evaluate((t) => {
      const bas = t.querySelector('.tc-pyq-eksen > .tc-pyq-bas')!.getBoundingClientRect().right;
      const gun = [...t.querySelectorAll<HTMLElement>('.tc-pyq-eksen .tc-pyq-gun')].find((g) => { const r = g.getBoundingClientRect(); return r.left < bas && r.right > bas + 40; });
      if (!gun) return null;
      return Math.round(gun.querySelector('span')!.getBoundingClientRect().left - bas);
    });
    await expect.poll(gunYazisi).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/4140-${proje}${buyukYazi ? '-yazi130' : ''}.png` });
    expect(ag.hatalar).toEqual([]);
  });
}

// 4567: dar ekranda Ay ve Yıl ekseninde tarih yazıları birbirine ve Şimdi etiketine binmez (Yıl'da hafta başlığı seyrekleşir,
// Şimdi etiketi tarihin alt sırasındadır).
test('Kokpit 4567: Ay ve Yıl ekseninde tarih yazıları ve Şimdi etiketi üst üste binmez', async ({ page, ac, ag }, bilgi) => {
  const proje: string = bilgi.project.name;
  if (proje === 'g360') return;
  await taslakSunucusu(page);
  await temizOnizleme(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const serit = kokpit.locator('[data-genel-kap]').getByRole('group', { name: 'Ölçek' });
  const binen = () => kokpit.locator('.tc-pyq-tahta .tc-pyq-eksen').first().evaluate((e) => {
    const yazilar = [...e.querySelectorAll<HTMLElement>('.tc-pyq-gun > span, .tc-pyq-simdi-et')].filter((y) => getComputedStyle(y).visibility !== 'hidden')
      .map((y) => ({ ad: y.textContent ?? '', r: y.getBoundingClientRect() })).filter((y) => y.r.width > 0);
    const l: string[] = [];
    for (const [i, a] of yazilar.entries()) for (const b of yazilar.slice(i + 1)) {
      if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) l.push(`${a.ad} / ${b.ad}`);
    }
    return l;
  });
  for (const olcek of ['Ay', 'Yıl']) {
    await serit.getByRole('button', { name: olcek, exact: true }).click();
    await expect(kokpit.locator('.tc-pyq-tahta .tc-pyq-eksen .tc-pyq-simdi-et').first()).toBeVisible();
    await expect.poll(binen, `${olcek}: üst üste binen eksen yazısı`).toEqual([]);
  }
  expect(ag.hatalar).toEqual([]);
});

// 3746: plan şeridindeki değişiklik özetinin "Aç" düğmesi dar ekranda büyük yazıda (%130) kırpılmamalı. Ölçü: düğmenin kutusu, taşanı
// kırpan her atanın (overflow görünür değil) ve pencerenin içinde. Özet tek satırda nowrap kalınca 360 %130'da düğme 28 px dışarıda kalıyordu.
for (const buyukYazi of [false, true]) {
  test(`Kokpit 3746: değişiklik özetinin Aç düğmesi kırpılmaz${buyukYazi ? ' (büyük yazı)' : ''}; yatay taşma yok`, async ({ page, ac, ag }, bilgi) => {
    const proje: string = bilgi.project.name;
    if (buyukYazi && proje !== 'g360') return;
    if (buyukYazi) await yazi130(page);
    await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: { ...calisma({ ...ILK }, {}), dataVer: 4 }, surum: 1 }));
    await page.route('**/api/plan/surum', (r) => json(r, {
      planSurumu: 3, sonCanliyaAlma: { zaman: '2026-10-19T05:00:00Z', kisi: 'ORN-Mudur' },
      bayat: { bayat: true, sonCanliyaAlma: '2026-10-19T05:00:00Z', olaylar: [
        { neden: 'durus', zaman: '2026-10-19T06:00:00Z', uretimEmriId: null, emirNo: null, makineId: 1, makineKod: 'F-01' },
        { neden: 'satin-alma-termini', zaman: '2026-10-19T06:30:00Z', uretimEmriId: 3, emirNo: 'S3', makineId: null, makineKod: null },
      ] },
    }));
    await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    const ozet = page.getByRole('toolbar', { name: 'Plan çubuğu' }).locator('[data-degisiklik-ozeti]');
    await expect(ozet.locator('b')).toHaveText('4 değişiklik');
    const dugme = ozet.getByRole('button', { name: 'Değişiklikleri aç' });
    await expect(dugme).toBeVisible();
    const kirpik = async () => dugme.evaluate((d) => {
      const k = d.getBoundingClientRect();
      let sol = 0, sag = window.innerWidth;
      for (let e = d.parentElement; e && e !== document.documentElement; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.overflowX === 'visible') continue;
        const a = e.getBoundingClientRect();
        sol = Math.max(sol, a.left); sag = Math.min(sag, a.right);
      }
      return Math.max(0, Math.round(sol - k.left), Math.round(k.right - sag));
    });
    const ad = `${proje}${buyukYazi ? '-yazi130' : ''}`;
    const once = await kirpik();
    console.log(`3746 ${ad} kirpik=${String(once)}`);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/3746-ozet-${ad}.png` });
    expect(once).toBe(0);
    if (proje === 'g360') expect((await dugme.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await dugme.click();
    await expect(page.getByRole('region', { name: 'Planı etkileyen değişiklikler' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
}

// 4233 D1: geç emirde terminden plan bitişine kırmızı kuyruk ve "+N" rozeti (S1: termin 20.10 21:00, plan bitişi 21.10 17:00, 20 sa geç);
// zamanında emirde kuyruk yok. Tek kısaltma: emir no sondan kısalır (…10-032), tamamı ipucunda; iki emir aynı kısaltmaya düşerse (S1 ve S4,
// "…10-031") ikisi de ayrılana kadar uzar. Çubuk yazısı yalnız çubuğun içindedir: dışarı yazılmaz, termin çizgisine binmez; sığmazsa kodun
// başı görünür. Telefonda kart emir no'yu aynı kuralla kısaltır, fark kısa yazılır. Emir numaraları uydurmadır (ORN-).
test('Kokpit 4233 D1: gecikme kuyruğu ve rozeti; tek kısaltma; çubuk yazısı içeride ve termine binmez; telefonda kısa no; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await taslakSunucusu(page);
  const no = (i: number) => (i === 4 ? 'MM-ORN-00007-26-10-031' : `MM-ORN-00002-26-10-03${String(i)}`);
  const sp = { siparis: '901', no: 'MM-ORN-00009-26-10-001', musteri: 'Deneme Müşteri A' };
  await page.route('**/api/plan/planlama-kaynagi', (r) => json(r, kaynakCevabi({ emirler: { orders: [1, 2, 3, 4].map((i) => ({ id: `S${String(i)}`, no: no(i) })) }, siparisBaglari: { S1: { ...sp, kalem: 1 }, S2: { ...sp, kalem: 2 } } })));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/4233-d1-${ad}-${bilgi.project.name}.png` }); };
  const bolum = kokpit.getByRole('region', { name: 'Emirler' });
  if (bilgi.project.name === 'g360') {
    const kart = bolum.locator('li[data-liste-satir="S1"]');
    await expect(kart.locator('.tc-pyq-kart-ust > b')).toHaveText('…00002-26-10-031');
    await expect(kart.locator('.tc-pyq-kart-ust > b')).toHaveAttribute('title', no(1));
    await expect(bolum.locator('li[data-liste-satir="S2"] .tc-pyq-kart-ust > b')).toHaveText('…10-032');
    await expect(kart.locator('.tc-pyq-fark[data-ton="gec"]')).toHaveAttribute('data-kisa', '');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek('0-telefon');
    expect(ag.hatalar).toEqual([]);
    return;
  }
  const tahta = bolum.locator('.tc-pyq-tahta');
  await tahta.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  const kuyruk = tahta.locator('[data-gecikme="S1"]');
  await expect(kuyruk).toBeVisible();
  await expect(kuyruk).toHaveText('+20 sa');
  await expect(tahta.locator('[data-gecikme="S2"], [data-gecikme="S3"], [data-gecikme="S4"]')).toHaveCount(0);
  // Kuyruk termin işaretinde başlar, emrin son adımının bitişinde biter; rozet kuyruğun hemen sağındadır.
  const yer = await tahta.evaluate((k) => {
    const r = (s: string) => k.querySelector<HTMLElement>(s)?.getBoundingClientRect() ?? null;
    const q = r('[data-satir="S1"] [data-gecikme="S1"]'), t = r('[data-satir="S1"] .tc-pyq-satir-termin'), c = r('[data-satir="S1"] [data-is="S1.a2"]'), b = r('[data-gecikme="S1"] > b');
    return q && t && c && b ? { bas: q.left - (t.left + t.width / 2), son: q.right - c.right, rozet: b.left - q.right } : null;
  });
  expect(yer).not.toBeNull();
  expect(Math.abs(yer!.bas)).toBeLessThan(3);
  expect(Math.abs(yer!.son)).toBeLessThan(3);
  expect(yer!.rozet).toBeGreaterThanOrEqual(0);
  // Termini olan satırda görünen çubuk yazısı termin işaretine (çizgi ve elmas) binmez; çubuk dışına yazı yoktur.
  const terminCakismasi = () => tahta.evaluate((t) => {
    const l: string[] = [];
    for (const satir of t.querySelectorAll<HTMLElement>('.tc-pyq-satir')) {
      const te = satir.querySelector<HTMLElement>('.tc-pyq-satir-termin'), tr = te?.getBoundingClientRect();
      if (!te || !tr) continue;
      // Elmas döndürülmüş karedir: köşegeni kenarın √2 katı.
      const x = tr.left + tr.width / 2, elmas = Math.max(tr.width, (parseFloat(getComputedStyle(te, '::before').width) || 0) * Math.SQRT2) / 2;
      for (const c of satir.querySelectorAll<HTMLElement>('.tc-pyq-is')) {
        for (const y of c.querySelectorAll<HTMLElement>(':scope > b, :scope > span')) {
          const r = y.getBoundingClientRect(), cr = c.getBoundingClientRect();
          if (getComputedStyle(y).display === 'none' || r.width === 0) continue;
          const sag = Math.min(r.right, cr.right), solY = Math.max(r.left, cr.left);
          if (sag > x - elmas && solY < x + elmas && sag - solY > 0) l.push(`${c.dataset['is'] ?? c.dataset['kademeId'] ?? c.dataset['kume'] ?? '?'} ${y.tagName} ${String(Math.round(solY))}-${String(Math.round(sag))} termin ${String(Math.round(x))}±${String(Math.round(elmas))}`);
        }
      }
    }
    return l;
  });
  expect(await terminCakismasi()).toEqual([]);
  await expect(tahta.locator('.tc-pyq-is-etiket')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('1-kuyruk');
  // Ay: emir çubuğu kodu sondan kısalır; yazısı sığmayan çubukta kodun başı görünür (boş kutu yok).
  const k = await tahta.boundingBox();
  if (!k) throw new Error('tahta yok');
  await page.mouse.move(k.x + k.width * 0.7, k.y + 60);
  await page.keyboard.down('Control');
  for (let i = 0; i < 8 && (await tahta.getAttribute('data-olcek')) !== 'A'; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(150); }
  await page.keyboard.up('Control');
  await expect(tahta).toHaveAttribute('data-olcek', 'A');
  const kodlar = await tahta.locator('[data-kademe] > b').allTextContents();
  expect(kodlar).toContain('…10-001');
  for (const x of kodlar) expect(x).toMatch(/^…(\d{5}-\d\d-)?\d\d-\d+$/);
  expect(await terminCakismasi()).toEqual([]);
  await expect(tahta.locator('.tc-pyq-is-etiket')).toHaveCount(0);
  // Bu veride yazısı hiç sığmayan çubuk çıkmayabilir: ilk çubuk o duruma alınır (yalnız biçim kuralı ölçülür, çizim kararı etiketYeri testinde):
  // "bas"ta kodun başı alan içinde kesik görünür, "yok"ta kutu yazısızdır.
  const bas = await tahta.evaluate((t) => {
    const c = t.querySelector<HTMLElement>('.tc-pyq-is[data-kademe]'), b = c?.querySelector<HTMLElement>(':scope > b');
    if (!c || !b) return null;
    c.setAttribute('data-etiket', 'bas');
    c.style.setProperty('--etiket-en', '30px');
    const r = b.getBoundingClientRect(), gorunur = getComputedStyle(b).display !== 'none' && r.width > 0 && r.width <= 30;
    c.setAttribute('data-etiket', 'yok');
    return gorunur && getComputedStyle(b).display === 'none';
  });
  expect(bas).toBe(true);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('2-ay');
  expect(ag.hatalar).toEqual([]);
});

// 4233 D1 (Arayüz tur 3): büyük yazıda (%130) da emir no ayırt eden parçalarını kaybetmez. S1 ve S4 kısaltmada çakışır ("…00002-26-10-031",
// "…00007-26-10-031"): tabloda, Ay çubuğunda ve telefon kartında ilk ve son parça ("00002-", "031") tam görünür; yer yoksa ortadaki parçalar
// ve ön ek "…" ile kısalır. Emir numaraları uydurmadır (ORN-).
test('Kokpit 4233 D1 b: büyük yazıda emir no ayırt eden parçaları korur; tablo, Ay çubuğu, telefon kartı; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await taslakSunucusu(page);
  const no = (i: number) => (i === 4 ? 'MM-ORN-00007-26-10-031' : `MM-ORN-00002-26-10-03${String(i)}`);
  await page.route('**/api/plan/planlama-kaynagi', (r) => json(r, kaynakCevabi({ emirler: { orders: [1, 2, 3, 4].map((i) => ({ id: `S${String(i)}`, no: no(i) })) } })));
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await yazi130(page);
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/4233-d1b-${ad}-${bilgi.project.name}.png` }); };
  // Kutudaki her kısaltmanın tutulan parçaları kutunun içinde tam görünür; dönen değer görünen tutulan parçaların yazısıdır.
  const tutulan = (kap: Locator, sec: string) => kap.evaluate((k, s) => [...k.querySelectorAll<HTMLElement>(s)].filter((b) => getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0).map((b) => {
    const r = b.getBoundingClientRect();
    return [...b.querySelectorAll<HTMLElement>('[data-kno="tut"]')].map((t) => { const q = t.getBoundingClientRect(); return q.left >= r.left - 0.5 && q.right <= r.right + 0.5 && t.scrollWidth <= t.clientWidth + 1 ? t.textContent : `KESIK:${t.textContent ?? ''}`; }).join('');
  }), sec);
  const bolum = kokpit.getByRole('region', { name: 'Emirler' });
  if (bilgi.project.name === 'g360') {
    const kart = (i: number) => bolum.locator(`li[data-liste-satir="S${String(i)}"] .tc-pyq-kart-ust > b`);
    expect(await tutulan(kart(1).locator('xpath=..'), ':scope > b')).toEqual(['00002-031']);
    expect(await tutulan(kart(4).locator('xpath=..'), ':scope > b')).toEqual(['00007-031']);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek('0-telefon');
    expect(ag.hatalar).toEqual([]);
    return;
  }
  const tahta = bolum.locator('.tc-pyq-tahta');
  await tahta.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  const hucre = (i: number) => tahta.locator(`.tc-pyq-satir[data-satir="S${String(i)}"] .tc-pyq-agac-ac`);
  const s1 = await tutulan(hucre(1), 'b.tc-pyq-emir-no'), s4 = await tutulan(hucre(4), 'b.tc-pyq-emir-no');
  expect(s1).toEqual(['00002-031']);
  expect(s4).toEqual(['00007-031']);
  // Sütun daha da daralınca önce ön ek, sonra ortadaki parça kısalır; ilk ve son parça kesilmez.
  const dar = hucre(1).locator('b.tc-pyq-emir-no');
  await dar.evaluate((b) => { b.style.maxWidth = '6em'; });
  expect(await tutulan(hucre(1), 'b.tc-pyq-emir-no')).toEqual(['00002-031']);
  expect(await dar.locator('[data-kno="orta"]').evaluate((o) => o.scrollWidth > o.clientWidth + 1)).toBe(true);
  await dar.evaluate((b) => { b.style.maxWidth = ''; });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('1-tablo');
  // Ay: sol tablodaki sipariş satırı ve tam yazılı ya da yalnız kodlu çubuklarda tutulan parçalar kesilmez.
  const k = await tahta.boundingBox();
  if (!k) throw new Error('tahta yok');
  await page.mouse.move(k.x + k.width * 0.7, k.y + 60);
  await page.keyboard.down('Control');
  for (let i = 0; i < 8 && (await tahta.getAttribute('data-olcek')) !== 'A'; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(150); }
  await page.keyboard.up('Control');
  await expect(tahta).toHaveAttribute('data-olcek', 'A');
  const ay = await tutulan(tahta, '.tc-pyq-bas b:has(> .tc-kno), .tc-pyq-is[data-kademe]:is([data-etiket="ic"], [data-etiket="kod"]) > b');
  expect(ay).toContain('00002-031');
  expect(ay).toContain('00007-031');
  for (const x of ay) expect(x).not.toContain('KESIK');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('2-ay');
  expect(ag.hatalar).toEqual([]);
});

// 4233 D3: satır tek şerittir (3365 a değişti). 3 gün'de yanında yer olmayan kısa işler "N iş" kümesidir; kümeye basınca o saatte Gün açılır
// ve işler tek tek, aynı şeritte görünür (Gün'de küme yok). Tezgâhlar gözünde istasyon başlıkları; işi olmayan tezgâh grubunda katlıdır,
// başlıktaki düğmeyle açılıp katlanır. Veri uydurmadır: T-01'de iki kısa iş (S3, S4) art arda; F-02'nin işi yok.
test('Kokpit 4233 D3: tek şerit; 3 gün kümesi Gün\'de tek tek iş; istasyon başlığı boş tezgâhı açar ve katlar; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const ops: Record<string, Is> = { ...ILK, 'S3.a1': { job: 'S3', m: 'M1', S: 20, C: 20.4 }, 'S4.a1': { job: 'S4', m: 'M1', S: 20.5, C: 20.9 } };
  await taslakSunucusu(page, (d) => {
    const c = calismaKur({ ...d, ops });
    c.D.tezgahlar = c.D.tezgahlar.map((t) => ({ ...t, grup: t.id === 'M1' ? '10' : '11', grupAd: t.id === 'M1' ? 'Deneme torna' : 'Deneme freze' }));
    return c;
  });
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/4233-d3-${ad}-${bilgi.project.name}.png` }); };
  if (bilgi.project.name === 'g360') {
    await expect(kokpit.locator('.tc-pyq-tahta')).toBeHidden();
    await expect(kokpit.getByRole('region', { name: 'Emirler' }).locator('li[data-liste-satir="S4"]')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek('0-telefon');
    expect(ag.hatalar).toEqual([]);
    return;
  }
  await bakisSec(kokpit, 'İstasyonlar');
  const olcek = kokpit.getByRole('group', { name: 'Ölçek' }).first();
  await olcek.getByRole('button', { name: '3 gün', exact: true }).click();
  await expect(olcek.getByRole('button', { name: '3 gün', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const tahta = kokpit.getByRole('region', { name: 'Tezgâhlar' }).locator('.tc-pyq-tahta');
  await tahta.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  // İstasyon başlıkları: torna önce, freze sonra; F-02 (işsiz) katlı, düğme açar ve katlar.
  await expect(tahta.locator('.tc-pyq-satir[data-grup]')).toHaveCount(2);
  await expect(tahta.locator('.tc-pyq-satir[data-grup] .tc-pyq-grup-ac > b')).toHaveText(['Deneme torna', 'Deneme freze']);
  // Başlık iki satırdır: ad üstte, sayı ve ortalama yük altta; ikisi de kesilmez.
  const baslikYeri = await tahta.locator('.tc-pyq-satir[data-grup] .tc-pyq-grup-ac').evaluateAll((l) => l.map((g) => {
    const b = g.querySelector('b')!, k = g.querySelector('small')!, br = b.getBoundingClientRect(), kr = k.getBoundingClientRect();
    // Kesik: yazı kendi kutusundan ya da başlığın görünen alanından (düğme ve Tezgâh sütunu) taşar.
    const sinir = Math.min(g.getBoundingClientRect().right, g.closest('.tc-pyq-bas')?.getBoundingClientRect().right ?? Infinity);
    return { altta: kr.top >= br.bottom - 1, kesik: [b, k].some((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > sinir + 1), solda: Math.abs(kr.left - br.left) < 1 };
  }));
  expect(baslikYeri).toEqual([{ altta: true, kesik: false, solda: true }, { altta: true, kesik: false, solda: true }]);
  const ac2 = tahta.locator('.tc-pyq-satir[data-grup="Deneme freze"] button.tc-pyq-grup-ac');
  await expect(ac2).toHaveAttribute('aria-expanded', 'false');
  await expect(ac2).toHaveAccessibleName(/1 boş tezgâhı göster$/);
  await expect(tahta.locator('.tc-pyq-satir[data-grup="Deneme torna"] button')).toHaveCount(0);
  await expect(tahta.locator('.tc-pyq-satir[data-satir="M3"]')).toHaveCount(0);
  await expect(tahta.locator('.tc-pyq-satir[data-satir="M2"]')).toBeVisible();
  // Tek şerit: hiçbir satır şeritlenmez; tezgâh satırları eşit boydadır.
  await expect(tahta.locator('.tc-pyq-satir[data-seritli]')).toHaveCount(0);
  const boy = async (id: string) => (await tahta.locator(`.tc-pyq-satir[data-satir="${id}"]`).boundingBox())?.height ?? 0;
  expect(Math.abs((await boy('M1')) - (await boy('M2')))).toBeLessThan(1);
  // 3 gün: S3 ve S4 tek "2 iş" kümesidir, tek çubukları yoktur.
  const kume = tahta.locator('.tc-pyq-satir[data-satir="M1"] [data-kume]');
  await expect(kume).toHaveCount(1);
  await expect(kume).toHaveAccessibleName(/^2 iş/);
  await expect(tahta.locator('[data-is="S3.a1"], [data-is="S4.a1"]')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('1-uc-gun');
  await ac2.click();
  await expect(ac2).toHaveAttribute('aria-expanded', 'true');
  await expect(ac2).toHaveAccessibleName(/1 boş tezgâhı gizle$/);
  await expect(tahta.locator('.tc-pyq-satir[data-satir="M3"]')).toBeVisible();
  expect(Math.abs((await boy('M3')) - (await boy('M1')))).toBeLessThan(1);
  await cek('2-bos-acik');
  await ac2.click();
  await expect(tahta.locator('.tc-pyq-satir[data-satir="M3"]')).toHaveCount(0);
  // Kümeye basınca Gün açılır: işler tek tek, aynı şeritte; Gün'de küme yok.
  await kume.click();
  await expect(olcek.getByRole('button', { name: 'Gün', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(tahta.locator('[data-kume]')).toHaveCount(0);
  for (const id of ['S3.a1', 'S4.a1']) {
    const is = tahta.locator(`[data-is="${id}"]`);
    await expect(is).toBeVisible();
    expect(await is.evaluate((e) => e.style.getPropertyValue('--serit'))).toBe('0');
  }
  await expect(tahta.locator('.tc-pyq-satir[data-seritli]')).toHaveCount(0);
  const yer = await tahta.evaluate((t) => {
    const r = (id: string) => t.querySelector<HTMLElement>(`[data-is="${id}"]`)?.getBoundingClientRect();
    const a = r('S3.a1'), b = r('S4.a1');
    return a && b ? { ust: Math.abs(a.top - b.top), arka: b.left - a.right } : null;
  });
  expect(yer).not.toBeNull();
  expect(yer!.ust).toBeLessThan(1);
  expect(yer!.arka).toBeGreaterThanOrEqual(-0.5);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('3-gun');
  expect(ag.hatalar).toEqual([]);
});

// 4236 K1: süren işte plan ve gerçek. Dolgu sayılan/adet; olması gereken adedin yerinde işaret; fark eşiği max(2, adedin %5'i); bu hızla plandan
// geç bitecekse çubuk sonunda kesik kuyruk ve yazıda tahmini saat; Tezgâhlar künyesinde "18/50" ve rozet; üst çubukta "N adet geride · M iş"
// rozeti basınca yalnız o emirleri gösterir. Saat sabittir (Pzt 19.10 11:00); sayım sunucunun çalışma kaydındaki gibi uydurmadır (gercek).
// S1.a1 (T-01): 08:00'den beri 18/50, birim 0,1 sa: 3 açık saatte 30 olmalıydı, 12 geride; bu hızla 16:20, planda 14:12.
// S2.a1 (F-01): 09:00'dan beri 18/60: 20 olmalıydı, fark 2 eşiğin (3) altında, planında.
test('Kokpit 4236 K1: süren işte sayım dolgusu, plan işareti, geride rozeti ve süzgeci, bu hızla kuyruğu; telefonda sayım; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  const ops: Record<string, Is & { act?: 1; pin?: 1 }> = { ...ILK, 'S1.a1': { job: 'S1', m: 'M1', S: 8, C: 14.2, act: 1, pin: 1 }, 'S2.a1': { job: 'S2', m: 'M2', S: 9, C: 15.2, act: 1, pin: 1 } };
  const gercek = {
    'S1.a1': { m: 'M1', S: 8, kalan: 3.2, sayim: 11, n: 18, A: 50, sunucu: 1, planC: 16 },
    'S2.a1': { m: 'M2', S: 9, kalan: 4.2, sayim: 11, n: 18, A: 60, sunucu: 1, planC: 15 },
  };
  await taslakSunucusu(page, (d) => ({ ...calismaKur({ ...d, ops }), gercek }));
  await page.clock.setSystemTime(new Date('2026-10-19T11:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k1-${ad}-${bilgi.project.name}.png` }); };
  const rozet = kokpit.locator('.tc-pyq-geride-rozet');
  // 4662: rozet Süz menüsünün Dikkat bölümündedir.
  await digerMenusu(kokpit);
  await expect(rozet).toBeVisible();
  await expect(rozet).toHaveAccessibleName('12 adet geride, 1 süren iş sayımda plana göre geride');
  if (bilgi.project.name === 'g360') {
    await bakisSec(kokpit, 'İstasyonlar');
    const baslik = kokpit.locator('h3 [data-plan-gercek]');
    await expect(baslik).toHaveCount(2);
    await expect(baslik.filter({ hasText: '18/50' })).toHaveText('Çalışıyor: 18/50 · 12 geride');
    await expect(baslik.filter({ hasText: '18/60' })).toHaveText('Çalışıyor: 18/60 · planında');
    await digerMenusu(kokpit);
    await expect(rozet.locator('.tc-pyq-ok-kisa')).toBeVisible();
    await expect(rozet.locator('.tc-pyq-ok-kisa')).toHaveText('geride');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek('0-telefon');
    expect(ag.hatalar).toEqual([]);
    return;
  }
  await bakisSec(kokpit, 'İstasyonlar');
  const olcek = kokpit.getByRole('group', { name: 'Ölçek' }).first();
  await olcek.getByRole('button', { name: 'Gün', exact: true }).click();
  const tez = kokpit.getByRole('region', { name: 'Tezgâhlar' });
  const tahta = tez.locator('.tc-pyq-tahta');
  await tahta.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  const cubuk = (id: string) => tahta.locator(`[data-is="${id}"]`);
  const deger = (l: Locator, ad: string) => l.evaluate((e, a) => (e as HTMLElement).style.getPropertyValue(a), ad);
  // Dolgu sayımdan (18/50), zamandan değil ((11-8)/(14,2-8) olurdu); işaret olması gereken adette (30/50).
  await expect(cubuk('S1.a1').locator('.tc-pyq-ilerleme')).toHaveAttribute('data-plan-gercek', 'geride');
  expect(Number(await deger(cubuk('S1.a1').locator('.tc-pyq-ilerleme'), '--oran'))).toBeCloseTo(0.36, 2);
  expect(Number(await deger(cubuk('S1.a1').locator('.tc-pyq-plan-isaret'), '--plan'))).toBeCloseTo(0.6, 2);
  await expect(cubuk('S1.a1')).toContainText('18/50 · bu hızla 16:20');
  await expect(cubuk('S2.a1').locator('.tc-pyq-ilerleme')).toHaveAttribute('data-plan-gercek', 'planinda');
  await expect(cubuk('S2.a1')).toContainText('18/60');
  // Bu hızla kuyruğu: çubuğun sonundan tahmini bitişe.
  const kuyruk = tahta.locator('[data-tahmin="S1.a1"]');
  await expect(kuyruk).toBeAttached();
  const yer = await tahta.evaluate((t) => {
    const c = t.querySelector<HTMLElement>('[data-is="S1.a1"]')?.getBoundingClientRect(), k = t.querySelector<HTMLElement>('[data-tahmin="S1.a1"]')?.getBoundingClientRect();
    return c && k ? { bas: k.left - c.right, en: k.width } : null;
  });
  expect(yer).not.toBeNull();
  expect(Math.abs(yer!.bas)).toBeLessThan(2);
  expect(yer!.en).toBeGreaterThan(10);
  // Künye: sayım ve rozet; durum yazısı ekran okuyucuya gizli metin.
  const kunye = (m: string) => tez.locator(`.tc-pyq-pg-rozet[data-pg-tezgah="${m}"]`);
  await expect(kunye('M1')).toHaveText('12 geride');
  await expect(kunye('M1')).toHaveAttribute('data-plan-gercek', 'geride');
  await expect(kunye('M2')).toHaveText('planında');
  await expect(kunye('M1').locator('xpath=..')).toContainText('Çalışıyor: 18/50');
  // Çubuk görünür alanın solunda başlasa da yazının başı Tezgâh sütununun altında kalmaz (tahta "Şimdi"den önce 80 px'e açılır).
  await expect(rozet.locator('.tc-pyq-ok-kisa')).toBeHidden();
  const yazi = await tahta.evaluate((t) => {
    const c = t.querySelector<HTMLElement>('[data-is="S1.a1"]')!, bas = c.closest('.tc-pyq-satir')!.querySelector<HTMLElement>('.tc-pyq-bas')!.getBoundingClientRect();
    const ilk = c.querySelector<HTMLElement>(':scope > b')!.getBoundingClientRect();
    return { solda: c.getBoundingClientRect().left < bas.right - 4, gorunur: ilk.left >= bas.right - 1 };
  });
  expect(yazi).toEqual({ solda: true, gorunur: true });
  await expect(cubuk('S1.a1').locator(':scope > span')).toContainText('18/50');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('1-tezgahlar');
  // Rozet süzgeci: Emirler gözünde yalnız sayımda geride işin emri (S1) kalır; yeniden basınca hepsi.
  await bakisSec(kokpit, 'Emirler');
  const emirTahta = kokpit.getByRole('region', { name: 'Emirler' }).locator('.tc-pyq-tahta');
  await expect(emirTahta.locator('.tc-pyq-satir[data-satir="S2"]')).toHaveCount(1);
  await digerMenusu(kokpit);
  await rozet.click();
  await expect(rozet).toHaveAttribute('aria-pressed', 'true');
  await expect(emirTahta.locator('.tc-pyq-satir[data-satir="S1"]')).toHaveCount(1);
  await expect(emirTahta.locator('.tc-pyq-satir[data-satir="S2"], .tc-pyq-satir[data-satir="S3"]')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('2-suzgec');
  await digerMenusu(kokpit);
  await rozet.click();
  await expect(emirTahta.locator('.tc-pyq-satir[data-satir="S2"]')).toHaveCount(1);
  expect(ag.hatalar).toEqual([]);
});

// 4233 D2: açılış yeri ve Genel bakış katlı. Saat cumartesi 20:00 (pazar kapalı, vardiya pazartesi 08:00'de açılır):
// Gün ölçeğinde tahta pazartesi 08:00'in biraz soluna kayar, "Şimdi" çizgisi ad sütununun altında kalır. Genel bakış katlı gelir.
// 4662: Plan sırası artık Gantt'ın üstünde katlı liste değildir; Emirler · Tablo görünümünün kendisidir (Gantt'ta çizilmez).
test('Kokpit 4233 D2: kapalı saatte açılış ilk vardiyaya; Gantt görünümünde Plan sırası yok, Genel bakış katlı; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await taslakSunucusu(page);
  await page.clock.setSystemTime(new Date('2026-10-24T20:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/4233-d2-${ad}-${bilgi.project.name}.png` }); };
  await expect(kokpit.getByRole('region', { name: 'Plan sırası' })).toHaveCount(0);
  if (bilgi.project.name !== 'g360') await expect(kokpit.locator('.tc-pyq-genel-ac')).toHaveAttribute('aria-expanded', 'false');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('1-katli');
  if (bilgi.project.name === 'g360') { expect(ag.hatalar).toEqual([]); return; }
  // Gün: tahta pazartesi 08:00'in ODAK_PAYI kadar solundan başlar; "Şimdi" (cumartesi 20:00) ad sütununun altında kalır.
  const olcek = kokpit.getByRole('group', { name: 'Ölçek' }).first();
  await olcek.getByRole('button', { name: 'Gün', exact: true }).click();
  const tahta = kokpit.getByRole('region', { name: 'Emirler' }).locator('.tc-pyq-tahta');
  await expect(tahta).toHaveAttribute('data-olcek', 'G');
  await page.waitForTimeout(300);
  const yer = await tahta.evaluate((t) => {
    const ad = t.querySelector<HTMLElement>('.tc-pyq-satir:not(.tc-pyq-eksen) .tc-pyq-bas')?.getBoundingClientRect();
    const simdi = t.querySelector<HTMLElement>('.tc-pyq-simdi')?.getBoundingClientRect();
    const gun = [...t.querySelectorAll<HTMLElement>('.tc-pyq-eksen .tc-pyq-gun')].find((s) => (s.textContent ?? '').includes('26.10'))?.getBoundingClientRect();
    const sekiz = gun ? [...t.querySelectorAll<HTMLElement>('.tc-pyq-eksen .tc-pyq-saat')].map((s) => ({ s, r: s.getBoundingClientRect() })).find((x) => x.s.textContent?.trim() === '08' && x.r.left >= gun.left)?.r : undefined;
    return ad && simdi && sekiz && gun ? { simdi: simdi.left - ad.right, sekiz: sekiz.left + sekiz.width / 2 - ad.right, gun: gun.left - ad.right } : null;
  });
  expect(yer).not.toBeNull();
  expect(yer!.simdi).toBeLessThan(0);
  // ODAK_PAYI (80 px) kadar sol pay.
  expect(Math.abs(yer!.sekiz - 80)).toBeLessThan(4);
  expect(yer!.gun).toBeLessThan(yer!.sekiz);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('3-acilis-gun');
  expect(ag.hatalar).toEqual([]);
});

// 4236 K2: başlamamış işte hazırlık. Plan siparişleri üretim emri kimliğiyle gelir (900011-900014); hazırlık özeti uydurmadır (page.route), sunucuya gidilmez.
// 900011: üç durduran (CNC, çizim, terminale gönderim) ve dört uyaran eksik; 900012: yalnız malzeme (uyaran); 900013: hazır. Saat Pzt 19.10 11:00; 24 açık saat
// salı 19:00'da biter: 900011.a1 (bugün) sayılır, 900011.a2 (çarşamba 09:00) sayılmaz; 900012 yalnız uyarıdır. Üst rozet "1 iş hazırlıksız" der, basınca yalnız 900011 kalır.
// Çubukta rozet, adım kartında çip; çip ayrıntıyı açar: ilk beş eksik (durduranlar önce), "+2 daha", sahibinin sayfası ve Emre git.
// Telefonda emir kartında çip. Hazırlık okunamazsa hiçbir rozet çizilmez.
// Numaralar gerçek emirlerin çok üstündedir: önceki testlerin açtığı, hatta iptal ettiği bir emirle aynı numara durumunu plandan alıp rozeti gizlerdi.
const HZ_MADDE: Record<string, Record<string, string>> = {
  '900011': { cnc: 'eksik', cizim: 'eksik', yayin: 'eksik', malzeme: 'eksik', rota: 'eksik', aparat: 'eksik', makine: 'eksik', talimat: 'tamam' },
  '900012': { cnc: 'tamam', malzeme: 'eksik' },
  '900013': { cnc: 'tamam', cizim: 'tamam', malzeme: 'gerekmez' },
};
const hazirlikOzeti = (page: Page) => page.route('**/api/adimli-emirler/hazirlik-ozeti**', (r) => {
  const ids = (new URL(r.request().url()).searchParams.get('emirler') ?? '').split(',').filter((x) => x !== '');
  return json(r, { emirler: ids.map((id) => ({ emirId: Number(id), hazirlik: { maddeler: Object.entries(HZ_MADDE[id] ?? {}).map(([madde, durum]) => ({ madde, durum, muafTutulur: false, isEmriDuzeyi: false })), muafiyetler: [], isEmirleri: [] } })) });
});
const numarali = (c: Record<string, unknown>) => JSON.parse(JSON.stringify(c).replace(/"S([1-4])(?=["."])/g, '"90001$1')) as Record<string, unknown>;

test('Kokpit 4236 K2: başlamamış işte hazırlık rozeti, üst süzgeç, kart çipi ve ayrıntı listesi; telefonda kart çipi; okunamazsa sessiz; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await taslakSunucusu(page, (d) => numarali(calismaKur(d)));
  await hazirlikOzeti(page);
  await page.clock.setSystemTime(new Date('2026-10-19T11:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  const cek = async (ad: string) => { await page.waitForTimeout(800); await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k2-${ad}-${bilgi.project.name}.png` }); };
  const rozet = kokpit.locator('.tc-pyq-hazirlik-rozet');
  await digerMenusu(kokpit);
  await expect(rozet).toBeVisible();
  await expect(rozet.locator('b')).toHaveText('1');
  const telefon = bilgi.project.name === 'g360';
  await expect(rozet.locator(telefon ? '.tc-pyq-ok-kisa' : ':scope > span')).toBeVisible();
  await expect(rozet.locator(telefon ? '.tc-pyq-ok-kisa' : ':scope > span')).toHaveText(telefon ? 'hazırlıksız' : 'iş hazırlıksız');
  if (!telefon) await expect(rozet.locator('.tc-pyq-ok-kisa')).toBeHidden();
  expect(await rozet.getAttribute('aria-label')).toMatch(/^1 iş hazırlıksız: başlatmayı durduran hazırlık maddesi .* önümüzdeki 24 açık saatte başlayacak/);
  const yazi = async () => { await yazi130(page); expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); await digerMenusu(kokpit); await expect(rozet).toBeVisible(); };
  if (bilgi.project.name === 'g360') {
    const kart = (id: string) => kokpit.locator(`[data-liste-satir="${id}"] .tc-pyq-kart-hz`);
    await expect(kart('900011').locator('[data-hz-kart="900011"]')).toHaveText('Hazırlık: 7 eksik');
    await expect(kart('900011').locator('[data-hz-kart="900011"]')).toHaveAttribute('data-hz', 'durduran');
    await expect(kart('900012').locator('[data-hz-kart="900012"]')).toHaveAttribute('data-hz', 'uyaran');
    await expect(kart('900013')).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek('0-telefon');
    await rozet.click();
    await expect(rozet).toHaveAttribute('aria-pressed', 'true');
    await expect(kokpit.locator('[data-liste-satir="900011"]')).toHaveCount(1);
    await expect(kokpit.locator('[data-liste-satir="900012"], [data-liste-satir="900013"]')).toHaveCount(0);
    await rozet.click();
    await yazi();
    await cek('1-telefon-yazi130');
    expect(ag.hatalar).toEqual([]);
    return;
  }
  await bakisSec(kokpit, 'İstasyonlar');
  await kokpit.getByRole('group', { name: 'Ölçek' }).first().getByRole('button', { name: 'Gün', exact: true }).click();
  const tahta = kokpit.getByRole('region', { name: 'Tezgâhlar' }).locator('.tc-pyq-tahta');
  await tahta.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  const cubuk = (id: string) => tahta.locator(`[data-is="${id}"]`);
  // Çubuk: tür ve ekran okuyucu yazısı.
  await expect(cubuk('900011.a1')).toHaveAttribute('data-hazirlik', 'durduran');
  expect(await cubuk('900011.a1').getAttribute('aria-label')).toContain('Hazırlık: 3 durduran eksik, 4 uyarı');
  await expect(cubuk('900012.a1')).toHaveAttribute('data-hazirlik', 'uyaran');
  await expect(cubuk('900013.a1')).not.toHaveAttribute('data-hazirlik');
  await expect(tahta.locator('[data-hz-is="900013.a1"]')).toHaveCount(0);
  // 4344: çubukta rozet yok (üstüne gelince de; kullanıcı 09.12); hazırlık çubuğun adında, ipucunda ve kartta.
  await cubugaGel(page, cubuk('900011.a1'));
  await expect(page.locator('.tc-pyq-bar-ipucu')).toContainText('Hazırlık: 3 durduran eksik, 4 uyarı');
  await expect(tahta.locator('[data-hz-is]')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('1-cubuk');
  // Adım kartında çip; basınca ayrıntı: ilk beş eksik (durduranlar önce), kalan "+2 daha", sahibinin sayfası ve Emre git.
  await cubuk('900011.a1').click();
  const pano = page.locator('.tc-pyq-pano[data-kip="kart"]');
  await expect(pano).toBeVisible();
  const cip = pano.locator('[data-hz-kart="900011.a1"]');
  await expect(cip).toHaveText('Hazırlık: 7 eksik');
  await cip.click();
  const kenar = page.locator('.tc-pyq-pano[data-kip="kenar"]');
  await expect(kenar).toBeVisible();
  const liste = kenar.locator('[data-pano="hazirlik"]');
  await expect(liste.locator('li[data-hz-madde]')).toHaveCount(5);
  expect(await liste.locator('li[data-hz-madde]').evaluateAll((l) => l.map((e) => `${e.getAttribute('data-hz-madde') ?? ''}:${e.getAttribute('data-hz') ?? ''}`))).toEqual(['cnc:durduran', 'cizim:durduran', 'yayin:durduran', 'malzeme:uyaran', 'rota:uyaran']);
  await expect(liste.locator('[data-hz-daha]')).toContainText('+2 daha');
  await expect(liste.locator('li[data-hz-madde="cnc"]')).toContainText('CNC kurulumu eksik · durdurur');
  await expect(liste.locator('li[data-hz-madde="cnc"]').getByRole('link', { name: "CNC Kurulum'da aç" })).toHaveAttribute('href', '/cnc-kurulum');
  await expect(liste.getByRole('link', { name: 'Emre git' })).toHaveAttribute('href', '/uretim-emirleri/900011');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cek('2-ayrinti');
  await page.keyboard.press('Escape');
  // Üst rozet süzgeci: Emirler gözünde yalnız 900011 kalır; yeniden basınca hepsi.
  await bakisSec(kokpit, 'Emirler');
  const emirTahta = kokpit.getByRole('region', { name: 'Emirler' }).locator('.tc-pyq-tahta');
  await expect(emirTahta.locator('.tc-pyq-satir[data-satir="900012"]')).toHaveCount(1);
  await digerMenusu(kokpit);
  await rozet.click();
  await expect(rozet).toHaveAttribute('aria-pressed', 'true');
  await expect(emirTahta.locator('.tc-pyq-satir[data-satir="900011"]')).toHaveCount(1);
  await expect(emirTahta.locator('.tc-pyq-satir[data-satir="900012"], .tc-pyq-satir[data-satir="900013"]')).toHaveCount(0);
  await cek('3-suzgec');
  await digerMenusu(kokpit);
  await rozet.click();
  await expect(emirTahta.locator('.tc-pyq-satir[data-satir="900012"]')).toHaveCount(1);
  await yazi();
  await expect(emirTahta.locator('[data-is="900011.a1"]')).toHaveAttribute('data-hazirlik', 'durduran');
  await cek('4-yazi130');
  expect(ag.hatalar).toEqual([]);
  // Hazırlık okunamazsa (sunucu hatası) rozet, çip ve çubuk işareti çizilmez; plan açılır.
  await page.unroute('**/api/adimli-emirler/hazirlik-ozeti**');
  await page.route('**/api/adimli-emirler/hazirlik-ozeti**', (r) => r.fulfill({ status: 503, json: { hata: 'ORN-kapali' } }));
  await page.reload();
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  await expect(emirTahta.locator('.tc-pyq-satir[data-satir="900011"]')).toHaveCount(1);
  await page.waitForTimeout(800);
  await expect(rozet).toHaveCount(0);
  await expect(kokpit.locator('[data-hazirlik], [data-hz], [data-hz-kart]')).toHaveCount(0);
});

// 4236 K3: sürüklerken tezgâh satırında neden. S1.a2 (Freze) yalnız F-01 (M2) ve F-02 (M3) aday; T-01 (M1) "bu adımı yapmaz". Uydurma veri:
// aparat ORN-APR-07 tek adet, S2.a1 (F-01, Pzt 16-24) ve S1.a2 ister; kişi p1 yalnız M1 ve M3'ü çalıştırır. Saat Pzt 19.10 11:00, S1.a1 16:00'da
// biter: F-02'de ilk boş Pzt 16:00 ama aparat S2.a1'de (uyarı); F-01'de ilk boş Sal 08:00, operatör yok (uyarı). Neden durum yazısının yerine
// gelir, satır boyu değişmez. Geçersiz satırda "buraya olmaz" hayaleti nedeni ikinci satırda yazar; alt satır hedef tezgâhın uzun nedenini yazar.
// Taşınacak yerler listesinde uyarı satırı (uyarısızlar önce) ve katlı "Uygun olmayan" bölümü vardır.
const k3Kur = (d: Durum) => {
  const c = calismaKur({ ...d, ops: { ...d.ops, 'S2.a1': { job: 'S2', m: 'M2', S: 16, C: 24 } } });
  // Kişi kısıtı açık (kisitSurum 2, kapalı liste boş): yoksa eski çalışma sayılır ve kişi kısıtı kapalıdır, uyarı çıkmaz.
  return {
    ...c, kapali: [], kisitSurum: 2,
    D: {
      ...c.D,
      personel: [{ id: 'p1', ad: 'ORN Kişi', gruplar: [], makineler: ['M1', 'M3'] }],
      ikincilKaynaklar: [{ id: 'k7', kart: 'APR-07', kod: 'ORN-APR-07', ad: 'ORN aparat', istasyon: null, adet: 1, tur: 'aparat' }],
      opKaynak: { 'S1.a2': [{ kart: 'APR-07', adet: 1 }], 'S2.a1': [{ kart: 'APR-07', adet: 1 }] },
    },
  };
};

// Üç görünüm ayrı testtir: her biri tahtayı yeniden açıp bir kez sürükler, üçü yavaş makinede tek testin süresine sığmaz.
for (const gorunum of ['klasik', 'tablo', 'tablo, %130 yazı'] as const) test(`Kokpit 4236 K3 (${gorunum}): sürüklerken satırda neden ve ilk boş yer, satır boyu sabit, buraya olmaz nedeni, alt satır; taşınacak yerlerde uyarı ve uygun olmayan; yatay taşma yok`, async ({ page, ac, ag }, bilgi) => {
  test.skip(gorunum !== 'klasik' && bilgi.project.name === 'g360', 'telefonda tahta yok, tek taşıma yolu taşınacak yerlerdir');
  await temizOnizleme(page);
  const t = await taslakSunucusu(page, k3Kur);
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const id = q.get('isId') ?? '', S = Number(q.get('baslangic')), x = t.gorunum().ops[id];
    return json(r, { calismaSurumu: t.s.surum, gecerli: true, ileti: null, isler: x ? [{ isId: id, tezgah: q.get('tezgah'), S, C: S + (x.C - x.S), eskiTezgah: x.m, eskiS: x.S, tur: 'tasinan' }] : [] });
  });
  await page.clock.setSystemTime(new Date('2026-10-19T11:00:00+03:00'));
  const kokpit = page.locator('.tc-pyq');
  const cek = async (ad: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `/tmp/tmiv2-ekran/4236-k3-${ad}-${bilgi.project.name}.png` }); };
  const tasma = async () => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };
  const tahta = kokpit.getByRole('region', { name: 'Tezgâhlar' }).locator('.tc-pyq-tahta');
  const cubuk = tahta.locator('[data-is="S1.a2"]');
  const goster = async () => { await cubuk.evaluate((el) => { el.scrollIntoView({ block: 'center', inline: 'center' }); }); await expect(cubuk).toBeVisible(); };
  const satir = (id: string) => tahta.locator(`.tc-pyq-satir[data-satir="${id}"]`);
  // Satırların tahtanın içindeki yeri ve boyu (sayfa kayması ayrı ölçülmez; sürükleme tahtayı kaydırmaz).
  const olc = () => tahta.evaluate((el) => { const u = el.getBoundingClientRect().top - el.scrollTop; return [...el.querySelectorAll<HTMLElement>('.tc-pyq-satir[data-satir]')].map((s) => { const r = s.getBoundingClientRect(); return `${s.dataset.satir ?? ''}:${String(Math.round(r.top - u))}:${String(Math.round(r.height))}`; }).join(' '); });
  const dene = async (yazi: boolean, tablolu = false, genis = false) => {
    const once = await olc();
    const c = (await cubuk.boundingBox())!;
    const y = c.y + c.height / 2, x0 = c.x + 6;
    await page.mouse.move(x0, y);
    await page.mouse.down();
    await page.mouse.move(x0 - 40, y, { steps: 5 });
    const neden = (id: string) => tahta.locator(`[data-kisit-tezgah="${id}"]`);
    await expect(neden('M1')).toHaveAttribute('data-kisit', 'degil');
    await expect(neden('M2')).toHaveAttribute('data-kisit', 'uyari');
    await expect(neden('M3')).toHaveAttribute('data-kisit', 'uyari');
    await expect(satir('M3')).toHaveAttribute('data-kisit', 'uyari');
    await expect(neden('M1').locator(genis ? '.tc-pyq-kisit-tam' : '.tc-pyq-kisit-dar')).toHaveText('bu adımı yapmaz');
    await expect(neden('M2').locator(genis ? '.tc-pyq-kisit-tam' : '.tc-pyq-kisit-dar')).toHaveText(genis ? 'ilk boş Sal 08:00 · operatör yok' : '08:00 · kişi');
    await expect(neden('M3').locator(genis ? '.tc-pyq-kisit-tam' : '.tc-pyq-kisit-dar')).toHaveText(genis ? 'ilk boş Pzt 16:00 · aparat başka işte' : '16:00 · aparat');
    await expect(neden('M3').locator(genis ? '.tc-pyq-kisit-dar' : '.tc-pyq-kisit-tam')).toBeHidden();
    await expect(neden('M3')).toHaveAttribute('aria-label', 'İlk boş yer Pzt 16:00 (en erken). Aparat ORN-APR-07 o saatte başka işte (F-01, S2); plan yeniden çözülünce iş kayabilir.');
    // Tabloda neden Yük sütununun yerini de alır ve kesilmez; bırakınca Yük geri gelir.
    if (tablolu) {
      await expect(satir('M3').locator('.tc-pyq-h[data-sutun]:not([data-sutun="tezgah"])').first()).toBeHidden();
      for (const id of ['M2', 'M3']) expect(await neden(id).locator(genis ? '.tc-pyq-kisit-tam' : '.tc-pyq-kisit-dar').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${id} nedeni kesilmedi`).toBe(true);
    }
    // Satır boyu ve yeri sürüklemeden önceki gibi (tahta imlecin altında kaymaz).
    expect(await olc()).toBe(once);
    // Aday olmayan satırın başı saydam değil (okunur kontrast); yalnız şeritteki işler soluk.
    expect(await satir('M1').evaluate((el) => [getComputedStyle(el).opacity, getComputedStyle(el.querySelector('.tc-pyq-bas')!).opacity].join())).toBe('1,1');
    if (!yazi) await cek(genis ? '6-tablo-genis' : tablolu ? '4-tablo-surukle' : '1-surukle');
    if (yazi) await cek('5-tablo-yazi130');
    // Geçersiz satır: "buraya olmaz" ve neden.
    const r1 = (await satir('M1').boundingBox())!;
    await page.mouse.move(x0 - 40, r1.y + r1.height / 2, { steps: 5 });
    const hayalet = satir('M1').locator('.tc-pyq-hayalet[data-gecersiz]');
    await expect(hayalet).toContainText('buraya olmaz');
    await expect(hayalet.locator('.tc-pyq-hayalet-neden')).toHaveText('Bu adımı yapmaz');
    if (!yazi) await cek('2-buraya-olmaz');
    // Uyarılı satır: alt satır uzun nedeni yazar.
    const r3 = (await satir('M3').boundingBox())!;
    await page.mouse.move(x0 - 40, r3.y + r3.height / 2, { steps: 5 });
    await expect(kokpit.locator('[data-kisit-ipucu="M3"]')).toContainText('F-02: İlk boş yer Pzt 16:00 (en erken). Aparat ORN-APR-07 o saatte başka işte');
    // Bırakma ipucu "Taşınıyor" kartının altına girmez.
    const pano = page.locator('.tc-pyq-pano[data-kip="surukle"]');
    if (await pano.isVisible()) {
      const ip = (await kokpit.locator('.tc-pyq-ipucu[role="status"]').filter({ has: page.locator('[data-kisit-ipucu]') }).boundingBox())!, pk = (await pano.boundingBox())!;
      expect(ip.x + ip.width <= pk.x || ip.y + ip.height <= pk.y, 'ipucu kartın altında kalmadı').toBe(true);
    }
    await tasma();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(tahta.locator('.tc-pyq-kisit')).toHaveCount(0);
    if (tablolu) await expect(satir('M3').locator('.tc-pyq-h[data-sutun]:not([data-sutun="tezgah"])').first()).toBeVisible();
  };
  if (gorunum === 'klasik') {
    await ac('/plan/kokpit?duzen=klasik');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    // Taşınacak yerler (bütün genişliklerde; telefonda tek taşıma yolu).
    await kokpit.getByRole('region', { name: 'Siparişler, sırasıyla' }).locator('[data-kart="S1"]').click();
    const bolum = kokpit.getByRole('region', { name: 'Emirler ve operasyonlar' });
    await bolum.locator('[data-adim="S1.a2"]').click();
    const yerler = bolum.getByRole('group', { name: 'Freze için taşınacak yerler' });
    await expect(yerler.locator('[data-tasi-tezgah]')).toHaveCount(2);
    await expect(yerler.locator('[data-yer-uyari="M3"]')).toHaveText('Aparat ORN-APR-07 o saatte başka işte (F-01, S2); plan yeniden çözülünce iş kayabilir.');
    await expect(yerler.locator('[data-yer-uyari="M2"]')).toHaveText('Bu tezgâhı çalıştıran kişi tanımlı değil (Kişiler); plan yeniden çözülünce iş kayabilir.');
    const olmayan = yerler.locator('[data-uygun-olmayan]');
    await expect(olmayan.locator('summary')).toHaveText('Uygun olmayan 1 tezgâh');
    await expect(olmayan.locator('p')).toBeHidden();
    await olmayan.locator('summary').click();
    await expect(olmayan.locator('p')).toContainText('T-01');
    await expect(olmayan.locator('p')).toContainText('Bu adımı yapmaz: rotada bu tezgâhlar aday değil.');
    await tasma();
    await cek('0-yerler');
    if (bilgi.project.name === 'g360') {
      await yazi130(page);
      await tasma();
      await expect(yerler.locator('[data-yer-uyari="M3"]')).toBeVisible();
      await cek('1-yerler-yazi130');
      expect(ag.hatalar).toEqual([]);
      return;
    }
    await gorunumAc(kokpit);
    await kokpit.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Tezgâh' }).click();
    await kokpit.getByRole('group', { name: 'Ölçek' }).first().getByRole('button', { name: '3 gün', exact: true }).click();
    await goster();
    await dene(false);
    expect(t.tasinan()).toEqual([]);
    expect(ag.hatalar).toEqual([]);
    return;
  }
  // Tablolu Tezgâhlar görünümü (varsayılan düzen): neden künyede durum yazısının yerinde.
  const tabloluDene = async (yazi: boolean) => {
    await page.goto('/plan/kokpit');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    const karsilama = page.getByRole('button', { name: 'Başlayalım' });
    if (await karsilama.isVisible()) await karsilama.click();
    await bakisSec(kokpit, 'İstasyonlar');
    await kokpit.getByRole('group', { name: 'Ölçek' }).first().getByRole('button', { name: '3 gün', exact: true }).click();
    await expect(tahta.locator('.tc-pyq-tezgah-kunye').first()).toBeVisible();
    await goster();
    await dene(yazi, true);
  };
  if (gorunum === 'tablo') await tabloluDene(false);
  if (gorunum === 'tablo' && bilgi.project.name === 'g1280') {
    // Genişletilmiş tezgâh başında tam yazı (ayraç ok tuşuyla); çift tık doğal ene döndürür.
    const ayrac = kokpit.getByRole('region', { name: 'Tezgâhlar' }).getByRole('separator', { name: 'Tablo genişliği' });
    for (let i = 0; i < 12 && ((await satir('M3').locator('.tc-pyq-bas').boundingBox())?.width ?? 0) < 300; i += 1) { await ayrac.focus(); await page.keyboard.press('ArrowRight'); }
    await goster();
    await dene(false, true, true);
    await ayrac.dblclick();
  }
  if (gorunum === 'tablo, %130 yazı') {
    await yazi130(page);
    await tabloluDene(true);
    await cek('3-yazi130');
  }
  expect(t.tasinan()).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});
