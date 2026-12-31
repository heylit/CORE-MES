import type { Ornek, OrnekIstegi, OrnekKur } from '../../ortak/gosterim/ornek.ts';

// Üretim Terminali gösteriminin örnek sunucusu: bir istasyon, bir makine, üç iş. Alınan, sayılan ve gönderilen sonraki okumaya yansır.
type Nesne = Record<string, unknown>;
const ISTASYON = 'ORN-TORNA-1', SONRAKI = 'ORN-FREZE-1', MAKINE = 'ORN-CNC-T1', ATOLYE = 'ORN-TAL';
const EMIR = 9908, ANA = 'orn-is-1', HEDEF = 30;
const KISI: Ornek['kisi'] = {
  id: 4, ad: 'Örnek Operatör', roller: ['operator'],
  islemler: ['arkon.operator', 'etiket-merkezi.bas', 'stok.istek', 'terminal.uret', 'uretim-emirleri.ara-istasyon', 'sayfa.terminal', 'sayfa.uretim-terminali', 'sayfa.kuyruk', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};
// Her bölüm, kendinden öncekilerin bıraktığı hâlle açılır (izle.ts `son`).
const BASLANGIC = [
  { durum: 'queued', iyi: 0, elde: 0, yolda: HEDEF },
  { durum: 'running', iyi: 0, elde: HEDEF, yolda: 0 },
  { durum: 'running', iyi: 13, elde: 17, yolda: 0 },
  { durum: 'running', iyi: 13, elde: 17, yolda: 0 },
] as const;

interface Is { id: string; emir: number; isEmri: number; no: string; parca: string; kod: string; op: string; hedef: number; terminGun: number; cevrim: number }
const ISLER: readonly Is[] = [
  { id: ANA, emir: EMIR, isEmri: 99800, no: 'UE-ORN-BURC', parca: 'ORN burç', kod: 'ORN-PRC-4', op: 'Op 10 · Tornalama', hedef: HEDEF, terminGun: 2, cevrim: 30 },
  { id: 'orn-is-2', emir: 9909, isEmri: 99801, no: 'UE-ORN-FLANS', parca: 'ORN flanş', kod: 'ORN-PRC-7', op: 'Op 10 · Tornalama', hedef: 12, terminGun: 6, cevrim: 45 },
  { id: 'orn-is-3', emir: 9910, isEmri: 99802, no: 'UE-ORN-MIL', parca: 'ORN mil', kod: 'ORN-PRC-9', op: 'Op 10 · Tornalama', hedef: 50, terminGun: 10, cevrim: 45 },
];
// Tarihler açıldığı güne göredir: örnek iş hiçbir gün gecikmiş görünmez.
const GUN_MS = 86_400_000;
const an = (gun: number): string => new Date(Date.now() + gun * GUN_MS).toISOString();
const gunSonra = (gun: number): string => new Date(Date.now() + gun * GUN_MS).toLocaleDateString('sv-SE');
const paket = (i: Is, sira: number): Nesne => ({
  id: i.id, no: i.no, opType: 'cnc', st: {}, partNo: i.kod, part: i.parca, rev: 'A', op: i.op, machine: ISTASYON, mc: MAKINE, target: i.hedef, cycle: i.cevrim, due: gunSonra(i.terminGun), priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], samp: [], steps: [], tmi: { emirId: i.emir, isEmriId: i.isEmri, opNo: 10, hatali: 0 },
  seq: sira + 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Örnek',
});
const adet = (n: number): string => `${String(n)}.000`;
const belgeler = (l: readonly { id: string; surum: number; govde: unknown }[]) => ({ belgeler: l.map((b) => ({ kimlik: b.id, surum: b.surum, govde: b.govde })) });
const ayar = (v: unknown) => ({ belge: { surum: 1, govde: { v } } });

// Operatörün ilk gününde görmeyeceği kilitler örnekte kapalıdır; ekran yalnız anlatılan yolu sorar.
const GECEN_KURALLAR = ['terminal-kartsiz-baslatma', 'terminal-makine-ayrimi', 'terminal-atama-disi', 'terminal-kapsam-disi', 'terminal-yetkinlik', 'terminal-makine-yetkinligi', 'terminal-makine-secilmeli',
  'terminal-hedef-asimi', 'terminal-eksik-bitirme', 'terminal-talimat-eksigi', 'terminal-durusta-sayim', 'terminal-muayene-belgesi', 'terminal-kisi-karti', 'terminal-bekleme-bitmedi', 'terminal-malzeme-yok',
  'terminal-smartes-calisiyor', 'terminal-lotta-hurda', 'terminal-emir-makinesi-disi', 'terminal-ilk-parca-bitirme'];
const SECENEKLER = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'sor', etiket: 'Gerekçeyle geç' }, { deger: 'gec', etiket: 'Uyarır' }];
const kurallar = {
  ayarlar: GECEN_KURALLAR.map((k) => ({ ayar: { anahtar: `uretim-emirleri.${k}`, baslik: 'Örnek kural', aciklama: 'Örnek', tur: 'secim', deger: 'gec', secenekler: SECENEKLER }, guncelleyen: null, zaman: null })),
  maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0,
};
const SABIT: Readonly<Record<string, unknown>> = {
  '/stok/sepet': { satirlar: [] },
  '/stok/statuler': { statuler: [{ id: 2, malzemeNo: 'ORN-CBK-50', ad: 'Tornalandı', kaynakAdim: 'ORN-PRC-4 Op 10', urunKodu: 'ORN-PRC-4', revizyon: null, urunAd: 'ORN burç', renk: 'mavi', tur: 'YM', zaman: an(-4) }] },
  '/istasyonlar/secim': { gruplar: [] },
  '/stok/teslim-kutusu/sayac': { gelen: 0 },
  '/stok/teslim-kutusu/sepet/gelecek': { satirlar: [] },
  '/arkon/ben': { kisi: { kimlik: String(KISI.id), ad: KISI.ad, rol: 'operator', isMerkezleri: [], istasyon: ISTASYON, istasyonlar: [ISTASYON, SONRAKI], makineler: [MAKINE], aktif: true } },
  '/arkon/iletiler': { son: 0, iletiler: [] },
  '/arkon/islerim': { isler: [] },
  // Örnekte sonraki operasyona yalnız sayılmış parça gider: bitirirken eksik sorulmaz.
  '/arkon/bitis-eksigi': { eksik: null },
  '/arkon/makine-ayrimlari': { planMakinesi: MAKINE, ayrimlar: [], bozuklar: [] },
  '/arkon/refakat-kartlari': { kartlar: [] },
  '/arkon/is-takibi': { an: an(0), malzemeOkunur: true, isler: [], emirler: [] },
  '/arkon/belgeler/kv/shifts': ayar([['Örnek Gece', '00:00', '08:00'], ['Örnek Gündüz', '08:00', '16:00'], ['Örnek Akşam', '16:00', '00:00']].map(([name, start, end]) => ({ name, start, end, breaks: [], days: [1, 2, 3, 4, 5, 6, 7] }))),
  '/arkon/belgeler/kv/perms': ayar({ operator: ['page.op', 'prod.run', 'prod.fix', 'logi.req'], _known: ['page.op', 'prod.run', 'prod.fix', 'logi.req'] }),
  '/arkon/belgeler/kv/reasons': ayar(['Malzeme Bekleme', 'Makine Arızası', 'Takım Değişimi', 'Ayar', 'Program Bekleme', 'Mola'].map((l, i) => ({ code: `D-0${String(i + 1)}`, l, cat: 'u', active: true }))),
  '/arkon/belgeler/kv/scraps': ayar(['Ölçü dışı', 'Yüzey hatası', 'Ayar parçası', 'Malzeme kaynaklı'].map((l, i) => ({ code: `H-0${String(i + 1)}`, l, active: true }))),
  '/arkon/belgeler/kv/plant': ayar({
    wcs: [{ id: ATOLYE, name: 'Örnek Talaşlı İmalat', note: '', active: true }],
    sts: [{ id: ISTASYON, name: 'Örnek Torna', wc: ATOLYE, t: 'cnc', active: true, tmi: 11 }, { id: SONRAKI, name: 'Örnek Freze', wc: ATOLYE, t: 'cnc', active: true, tmi: 12 }],
    mcs: [{ id: MAKINE, name: 'Örnek CNC Torna', kind: 'CNC torna', make: '', serial: '', st: ISTASYON, conn: '', addr: '', active: true }],
  }),
  '/arkon/belgeler/gauges': { belgeler: [] },
  '/arkon/belgeler/downs': { belgeler: [] },
  '/arkon/belgeler/requests': { belgeler: [] },
  '/arkon/operator-hazirligi': { maddeler: [], isler: [] },
  '/bildirimler/cagri-yonlendirme/benim': { ekipler: [] },
  '/uretim-emirleri/sik-nedenler': { durus: [{ kod: 'D-02', kayit: 9 }], hatali: [] },
  '/uretim-emirleri/terminal-vardiyasi': { hatali: 0, is: null },
  '/uretim-emirleri/terminal-kurallari': kurallar,
  '/hatali-parcalar': { kayitlar: [] },
};

const terminal: OrnekKur = (bolum) => {
  const ilk = BASLANGIC[bolum] ?? BASLANGIC[0];
  let { iyi, elde, yolda } = ilk as { iyi: number; elde: number; yolda: number };
  let gonderilen = 0;
  const sonuclar = new Map(ISLER.map((i) => [i.id, {
    surum: 1,
    govde: { id: i.id, no: i.no, state: i.id === ANA ? ilk.durum : 'queued', good: i.id === ANA ? iyi : 0, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000, mc: MAKINE } as Nesne,
  }]));
  // Başlamış bölümde başlama ve sayım kaydı da vardır: ekran vardiya hedefini onlardan hesaplar, iş geride görünmez.
  const ortak = { orderNo: ISLER[0]?.no, pkgId: ANA, machine: ISTASYON, mc: MAKINE, by: KISI.ad };
  const parcaAni = (n: number): number => Date.now() - (ilk.iyi - n) * 30_000 - 20_000;
  const kayitlar: Record<string, Nesne[]> = {
    counts: Array.from({ length: ilk.iyi }, (_, n) => ({ ...ortak, id: `orn-sayim-${String(n + 1)}`, at: parcaAni(n + 1), kind: 'good', delta: 1 })),
    events: ilk.durum === 'queued' ? [] : [{ ...ortak, id: 'orn-olay-1', at: parcaAni(0), state: 'running' }],
  };
  const yer = (kod: string, istasyonId: number | null) => ({ konumId: 40, kod, ad: null, istasyonId });
  const teslim = (ek: Nesne): Nesne => ({
    id: 81, no: 'TS-000081', malzemeId: 901, malzemeAd: 'ORN çubuk Ø50', birim: 'adet', miktar: adet(yolda), surum: 1, durum: 'yolda', partiId: null, statuId: null, uretimEmriId: EMIR, emirNo: 'ORN-UE-009908',
    istekId: null, aciklama: null, alinan: null, redNedeni: null, gonderenAd: 'Örnek Depocu', kapatanAd: null, aliciAd: null, gonderim: an(-1), kapanis: null,
    kaynak: yer('ORN-DEPO', null), hedef: yer(ISTASYON, 11), kaliteDurumu: 'serbest', ...ek,
  });
  const gelenler = (): Nesne[] => (yolda > 0 ? [teslim({})] : []);
  const gidenTeslim = (n: number): Nesne => teslim({ id: 82, no: 'TS-000082', malzemeId: 905, malzemeAd: 'ORN burç', miktar: adet(n), kaynak: yer(ISTASYON, 11), hedef: yer(SONRAKI, 12) });
  const bitenler = (): Nesne[] => (iyi <= gonderilen ? [] : [{
    malzemeId: 905, kod: 'ORN-PRC-4', ad: 'ORN burç', partiId: 5, partiEtiketi: 'ORN-L5', statuId: 2, miktar: adet(iyi - gonderilen), yolda: '0', uretimEmriId: EMIR, emirNo: 'ORN-UE-009908', urunAd: 'ORN burç',
    getiren: null, gelis: null, koken: 'uretim', sonraki: { istasyonId: 12, kod: SONRAKI, ad: 'Örnek Freze', opNo: 20 }, sonrakiYok: null, sonrakiAdim: null, kaliteDurumu: 'serbest',
  }]);
  const istasyon = { id: 11, kod: ISTASYON, ad: 'Örnek Torna' };
  const malzemeli = () => ({
    isler: ISLER.map((i) => {
      const ana = i.id === ANA, kalan = ana ? Math.max(0, i.hedef - iyi) : i.hedef;
      return {
        uretimEmriId: i.emir, emirNo: i.no, opNo: 10, adimAd: 'Tornalama', urunAd: i.parca, urunKod: i.kod, calisiyor: ana, ...(ana ? { siradaki: true } : {}), kalanAdet: kalan,
        malzemeler: [{ malzemeId: 900 + i.isEmri % 10 + 1, kod: null, ad: 'ORN çubuk Ø50', birim: 'adet', birAdet: '1.000', gereken: adet(kalan), istasyonda: adet(ana ? elde : i.hedef), emreVerilen: '0', yolda: adet(ana ? yolda : 0), eksik: false, tasinan: false, yerler: [], istek: null }],
      };
    }),
  });

  const emirAyrintisi = (id: number): Nesne => {
    const i = ISLER.find((x) => x.emir === id) ?? ISLER[0]!;
    return {
      emir: {
        id, emirNo: i.no, parcaNo: i.kod, parcaAd: i.parca, adet: i.hedef, istasyon: { id: 11, ad: 'Örnek Torna' }, durum: 'basladi', acan: { id: 1, ad: 'Örnek Planlama' },
        acilma: an(-4), baslama: an(-1), bitis: null, iptal: null, saglamAdet: null,
      },
      kayitlar: [], adimlar: [],
    };
  };

  function oku(yol: string): unknown {
    if (yol in SABIT) return SABIT[yol];
    if (yol === '/arkon/belgeler/pkgs') return belgeler(ISLER.map((i, s) => ({ id: i.id, surum: 1, govde: paket(i, s) })));
    if (yol === '/arkon/belgeler/results') return belgeler([...sonuclar].map(([id, s]) => ({ id, ...s })));
    const tekPaket = /^\/arkon\/belgeler\/pkgs\/([^/]+)$/.exec(yol);
    if (tekPaket !== null) {
      const sira = ISLER.findIndex((i) => i.id === tekPaket[1]), i = ISLER[sira];
      return { belge: i === undefined ? null : { surum: 1, govde: paket(i, sira) } };
    }
    if (yol.startsWith('/arkon/belgeler/kv/')) return { belge: null };
    if (yol.startsWith('/arkon/kayitlar/')) return { satirlar: kayitlar[yol.slice('/arkon/kayitlar/'.length)] ?? [], okumaAni: Date.now() };
    if (yol.startsWith('/tezgah-baglantisi/makine-seridi/')) {
      return { esli: false, cihazAdi: null, durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null, durumSn: null, okunduSn: null, eski: false, sonCevrimSn: null, isEmriId: null, yazilabilir: false, dusulebilir: false, durus: null, smartesEmirsiz: null, smartesBaska: null };
    }
    if (yol.startsWith('/arkon/is-emirleri/') && yol.endsWith('/sahne')) return { sahne: null };
    const emir = /^\/(?:adimli-emirler|uretim-emirleri)\/(\d+)(\/.*)?$/.exec(yol);
    if (emir !== null) {
      const alt = emir[2] ?? '';
      if (alt === '') return emirAyrintisi(Number(emir[1]));
      if (alt === '/adim-durumu/terminal') return { emirId: Number(emir[1]), adimlar: [] };
      if (alt === '/hazirlik') return { maddeler: [], muafiyetler: [], isEmirleri: [] };
      if (alt.endsWith('/giren-siniri')) return { giren: null, sayilan: 0, kesin: false };
      if (alt === '/hatali-kayitlari/iptal-adayi') return { kayit: null, engel: null, bitis: null };
    }
    switch (yol) {
      case '/stok/teslim-kutusu': return { gelenler: gelenler(), gonderdiklerim: [], isteklerim: [], istasyonlar: [istasyon], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [], buradakiIstasyonId: 11, harita: null, zemin: null };
      case '/stok/teslim-kutusu/is-malzemeleri': return malzemeli();
      case '/stok/teslim-kutusu/sepet': return { istasyon, emirler: [], satirlar: bitenler() };
      case '/stok/teslim-kutusu/istasyon-sepetleri': return { istasyon, gelen: { bekleyen: [], yolda: gelenler() }, cikan: bitenler(), edilen: gonderilen > 0 ? [{ malzemeId: 905, kod: 'ORN-PRC-4', statuId: 2, miktar: adet(gonderilen) }] : [] };
      case '/stok/hatali-parcalar/teslim-bekleyenler': return { hataliParcalar: [] };
      default: return undefined;
    }
  }

  function yaz(yol: string, govde: Nesne): unknown {
    if (yol === '/stok/teslimler/81/teslim-al') {
      const alinan = adet(yolda);
      elde += yolda;
      const t = teslim({ durum: 'teslim', miktar: alinan, alinan, surum: 2 });
      yolda = 0;
      return { teslim: t };
    }
    if (yol === '/arkon/iletiler') return { tamam: true };
    if (yol === '/stok/teslimler/gonder') {
      const n = iyi - gonderilen;
      gonderilen = iyi;
      return { teslim: gidenTeslim(n) };
    }
    const sonuc = /^\/arkon\/belgeler\/results\/([^/]+)\/yaz$/.exec(yol);
    if (sonuc !== null) {
      const kayit = sonuclar.get(sonuc[1] ?? '');
      if (kayit === undefined) return undefined;
      kayit.surum += 1;
      kayit.govde = govde['govde'] as Nesne;
      return { sonuc: 'yazildi', surum: kayit.surum };
    }
    const ekle = /^\/arkon\/kayitlar\/(counts|events)\/ekle$/.exec(yol);
    if (ekle !== null) {
      const satirlar = govde['satirlar'] as Nesne[];
      kayitlar[ekle[1] ?? '']?.push(...satirlar);
      if (ekle[1] === 'counts') {
        for (const s of satirlar) {
          if (s['kind'] !== 'good' || s['pkgId'] !== ANA) continue;
          const n = Number(s['delta']);
          iyi += n;
          elde = Math.max(0, elde - n);
        }
      }
      return { eklenen: satirlar.length, reddedilen: [], uyarilar: [] };
    }
    return undefined;
  }

  return {
    kisi: KISI,
    depo: { 'arkon:station': JSON.stringify(ISTASYON) },
    cevapla: ({ yontem, yol, govde }: OrnekIstegi) => (yontem === 'GET' ? oku(yol) : yaz(yol, (govde ?? {}) as Nesne)),
  };
};

export const ornekler: Readonly<Record<string, OrnekKur>> = { 'uretim-terminali': terminal };
