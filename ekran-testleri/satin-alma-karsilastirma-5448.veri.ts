import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { AYARLAR, TALEPLER } from './satin-alma-teklifler-4418.veri.ts';

// 5448 ekran testinin sentetik verisi (ORN-): kalem kalem farklı vadeli, terminli teklifler, önceki alış ve ayrı onaya gitmiş parça.
export const TALEP_ID = '00000000-0000-4000-8000-000054480001';
const PARCA_ID = '00000000-0000-4000-8000-000054480002', ESKI_ID = '00000000-0000-4000-8000-000054480003';
const kimlik = (tur: number, i: number, j = 0) => `00000000-0000-4000-8000-5448${String(tur)}${String(i).padStart(3, '0')}${String(j).padStart(4, '0')}`;
export const teklifId = (firma: number): string => kimlik(2, firma);
export const kalemId = (i: number): string => kimlik(1, i);
interface Kalem { ad: string; miktar: string; birim: string; son: number | null }
interface FiyatYazimi { fiyat: number; vade?: number | null; termin?: number | null; teslim?: string | null }
interface Firma { ad: string; fiyatlar: (FiyatYazimi | number | null)[]; ek?: Record<string, unknown> }

const KALEMLER: Kalem[] = [
  { ad: 'ORN 1.2379 Ø40 çubuk', miktar: '120', birim: 'kg', son: 96 }, { ad: 'ORN 7075 T6 plaka 30 mm', miktar: '85', birim: 'kg', son: 262 }, { ad: 'ORN 42CrMo4 Ø60 çubuk', miktar: '240', birim: 'kg', son: 71.5 },
  { ad: 'ORN 304 lama 40x10', miktar: '60', birim: 'kg', son: 148 }, { ad: 'ORN C45 blok 100x100', miktar: '90', birim: 'kg', son: 58 }, { ad: 'ORN bronz burç ham Ø50', miktar: '35', birim: 'kg', son: null },
];
const FIRMALAR: Firma[] = [
  { ad: 'ORN Çelik Ticaret', fiyatlar: [92, { fiyat: 268, vade: 60 }, 74, { fiyat: 141, vade: 60, termin: 21 }, 55, 610] },
  { ad: 'ORN Takım Sanayi', fiyatlar: [98.5, { fiyat: 249, vade: 0 }, null, 152, 61, { fiyat: 585, termin: 25, teslim: 'Fabrikamıza teslim' }], ek: { terminGun: 5, vadeGun: 0 } },
  { ad: 'ORN Alaşım', fiyatlar: [2.1, 5.4, 1.55, null, 1.3, null], ek: { paraBirimi: 'USD', kur: '45', terminGun: 18, vadeGun: 45, avansYuzdesi: '20' } },
  { ad: 'ORN Rulman Ltd.', fiyatlar: [] },
];
// 40 kalem, 8 tedarikçi, beş haneli fiyat, uzun ad.
const UZUN = ['ORN Isıl İşlem ve Çelik Sanayi Ticaret A.Ş.', 'ORN Metal', 'ORN Uluslararası Alaşım Pazarlama Ltd. Şti.', 'ORN Takım', 'ORN Boru Profil', 'ORN Paslanmaz', 'ORN Alüminyum Sanayi', 'ORN Döküm'];
const ZOR_KALEMLER: Kalem[] = Array.from({ length: 40 }, (_, i) => ({ ad: i % 3 === 0 ? `ORN ${String(i + 1)} 42CrMo4 ıslah çeliği yuvarlak çubuk Ø120x3000 taşlanmış` : `ORN ${String(i + 1)} mil Ø40`, miktar: '1200', birim: 'kg', son: 12500 + i * 10 }));
const ZOR_FIRMALAR: Firma[] = UZUN.map((ad, f) => ({ ad, fiyatlar: ZOR_KALEMLER.map((k, i) => ((i + f) % 7 === 0 ? null : { fiyat: k.son! * (0.9 + ((i * 3 + f * 5) % 20) / 100), vade: (i + f) % 3 ? null : 60 })) }));

const TABAN = TALEPLER[1]!;
function talep(id: string, no: string, durum: string, kalemler: [number, Kalem][], firmalar: Firma[], ek: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...TABAN, id, no, durum, baslik: 'ORN kalıp seti malzemesi', ihtiyacTarihi: '2026-12-30', rfqNo: null,
    kalemler: kalemler.map(([i, k]) => ({ id: kalemId(i), katalogId: kimlik(3, i), ad: k.ad, ozellik: '', miktar: k.miktar, birim: k.birim, kategori: '' })),
    teklifIstekleri: firmalar.map((_, f) => ({ firmaId: f + 11, gonderim: '2026-12-10', sonTarih: '2026-12-20' })),
    teklifler: firmalar.flatMap((f, n) => (f.fiyatlar.length === 0 ? [] : [{
      ...(TABAN.teklifler as Record<string, unknown>[])[0], id: teklifId(n + 1), firmaId: n + 11, tedarikciAdi: f.ad, teklifTarihi: '2026-12-14', teslimSekli: 'Tedarikçi deposu', terminGun: 10, vadeGun: 30, ...f.ek,
      fiyatlar: kalemler.flatMap(([i]) => {
        const x = f.fiyatlar[i - 1] ?? null, y = typeof x === 'number' ? { fiyat: x } : x;
        return y === null ? [] : [{ kalemId: kalemId(i), birimFiyat: y.fiyat.toFixed(2), iskontoYuzdesi: null, terminGun: y.termin ?? null, vadeGun: y.vade ?? null, teslimSekli: y.teslim ?? null, enAzMiktar: null, basamaklar: [], alternatif: null, alternatifSonucu: null }];
      }),
    }])),
    ...ek,
  };
}
const eski = (kalemler: Kalem[], firma: Firma) => talep(ESKI_ID, 'ST-ORN-0150', 'teslim_alindi', kalemler.flatMap((k, i): [number, Kalem][] => (k.son === null ? [] : [[i + 1, k]])), [{ ...firma, fiyatlar: kalemler.map((k) => k.son) }], {
  karar: { mod: 'tek', teklifId: kimlik(4, 1), bolunme: [], gerekce: '', kararVerenKisiId: 2, kararVerenAdi: 'ORN Alıcı', kararTarihi: '2026-10-02', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
  olusturma: '2026-10-01T08:00:00.000Z', guncelleme: '2026-10-02T08:00:00.000Z',
});
const eskiTeklifli = (t: Record<string, unknown>) => ({ ...t, teklifler: (t.teklifler as Record<string, unknown>[]).map((q) => ({ ...q, id: kimlik(4, 1), teklifTarihi: '2026-10-01' })) });
const hepsi = (l: Kalem[]) => l.map((k, i): [number, Kalem] => [i + 1, k]);

/** Bir kalemi önceden onaya gitmiş (ekli numaralı) talep; `onayda` verilirse bu talebin kararı da onaydadır. */
export function talepler(durum: { onayda?: boolean; /** Onaylayan 1. ve 5. kalemde ORN Takım Sanayi'yi önererek döndürdü. */ donen?: boolean } = {}): Record<string, unknown>[] {
  const karar = (atama: [number, number][]) => ({ mod: 'bolunmus', teklifId: null, bolunme: atama.map(([k, f]) => ({ kalemId: kalemId(k), teklifId: teklifId(f) })), gerekce: '', kararVerenKisiId: 90, kararVerenAdi: 'ORN Alıcı', kararTarihi: '2026-12-15', ogrenilenler: '', sabitKurlar: [], siparisler: [], oneriler: atama.map(([k, f]) => ({ kalemId: kalemId(k), teklifId: teklifId(f) })) });
  return [
    talep(TALEP_ID, 'ST-ORN-0302', durum.onayda ? 'onayda' : 'degerlendirme', hepsi(KALEMLER).slice(0, 5), FIRMALAR, {
      ayrilma: { ayrildigi: null, ayrilanlar: [{ id: PARCA_ID, no: 'ST-ORN-0302-2', kalemSayisi: 1 }] }, ...(durum.onayda || durum.donen ? { karar: { ...karar([[1, 1], [2, 2], [3, 1], [4, 1], [5, 1]]), ...(durum.donen ? { gerekce: 'ORN tek seferde geliyor' } : {}) } } : {}),
      ...(durum.donen ? { onaylar: [{ id: kimlik(5, 1), zaman: '2026-12-15T09:00:00.000Z', kisiId: 3, kisiAdi: 'ORN Onaylayan', sonuc: 'ret', dortGozsuz: false, notlar: 'ORN beş günde geliyor', oneri: {
        atama: [1, 5].map((i) => ({ kalemId: kalemId(i), teklifId: teklifId(2) })), gerekce: 'ORN beş günde geliyor',
        kosullar: [[1, '98.5'], [5, '61']].map(([i, birimFiyat]) => ({ kalemId: kalemId(i as number), birimFiyat, paraBirimi: 'TRY', masraf: '0', vadeGun: 0, avansYuzdesi: '0' })),
      } }] } : {}),
    }),
    talep(PARCA_ID, 'ST-ORN-0302-2', 'onayda', hepsi(KALEMLER).slice(5), FIRMALAR, { ayrilma: { ayrildigi: { id: TALEP_ID, no: 'ST-ORN-0302' }, ayrilanlar: [] }, karar: karar([[6, 2]]) }),
    eskiTeklifli(eski(KALEMLER, FIRMALAR[0]!)),
  ];
}
export const zorTalepler = (): Record<string, unknown>[] => [talep(TALEP_ID, 'ST-ORN-0303', 'degerlendirme', hepsi(ZOR_KALEMLER), ZOR_FIRMALAR), eskiTeklifli(eski(ZOR_KALEMLER, ZOR_FIRMALAR[1]!))];

export function acilis(liste: Record<string, unknown>[], ayar: Record<string, unknown> = {}): unknown {
  const adlar = [...new Map(liste.flatMap((t) => (t.teklifIstekleri as { firmaId: number }[]).map((x) => [x.firmaId, x.firmaId] as const))).keys()];
  const zor = (liste[0]!.kalemler as unknown[]).length > 10;
  return acilisCevabi.parse({
    kullanici: { id: 2, ad: 'ORN Kullanıcı' }, talepler: liste, firmaKartlari: [],
    katalog: [...new Map(liste.flatMap((t) => (t.kalemler as { katalogId: string; ad: string; birim: string }[]).map((k) => [k.katalogId, k] as const))).values()].map((k, i) => ({ id: k.katalogId, kod: `ORN-M${String(i + 1)}`, ad: k.ad, kategori: '', birim: k.birim, ozellik: '', notlar: '', takmaAdlari: [], malzemeNo: 90000 + i, surum: 1, olusturma: '2026-01-01T00:00:00Z' })),
    tedarikciler: adlar.map((id) => ({ firmaId: id, ad: (zor ? UZUN : FIRMALAR.map((f) => f.ad))[id - 11]!, vergiNo: null, yetkili: null, telefon: null, eposta: null, sehir: null, firmaAktif: true, firmaSurum: null, durum: 'onayli', kaliteDurumu: null, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: 1, olusturma: '2026-01-01T00:00:00Z' })),
    ayarlar: { ...AYARLAR, kurTarihi: '2026-12-14', kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }, { paraBirimi: 'USD', kur: '45', aylikFaizYuzdesi: '0.4' }], ...ayar },
  });
}

type Talep = Record<string, unknown>;
/** Uydurma sunucu: kaydedilen talebi saklar ve sonraki açılışta onu verir; gecikme ve ret dışarıdan açılır. */
export interface Sunucu { talepler: Talep[]; yazilan: { yol: string; govde: Record<string, unknown> }[]; gecikme: number; ret: 'surum' | 'kopma' | null; talep: () => Talep }
export async function sunucuKur(page: Page, liste: Talep[] = talepler(), ayar: Record<string, unknown> = {}): Promise<Sunucu> {
  const s: Sunucu = { talepler: liste, yazilan: [], gecikme: 0, ret: null, talep: () => s.talepler.find((t) => t.id === TALEP_ID)! };
  const ilk = acilis(liste, ayar) as object;
  await page.route('**/teklifler/*/ekler', (r) => r.fulfill({ json: { ekler: [] } }));
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: { ...ilk, talepler: s.talepler } }));
  await page.route(/\/api\/satin-alma-talepleri\/[^/]+\/(kaydet|parcali-onaya-gonder)$/, async (r) => {
    const yol = r.request().url().split('/').at(-1)!, govde = JSON.parse(r.request().postData() ?? '{}') as Record<string, unknown>;
    s.yazilan.push({ yol, govde });
    if (s.gecikme) await new Promise((c) => { setTimeout(c, s.gecikme); });
    const eski = s.talep(), surum = eski.surum as number;
    if (s.ret === 'kopma') { await r.abort(); return; }
    if (s.ret === 'surum' || govde.surum !== surum) { await r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Kayıt değişmiş', ayrinti: { neden: 'eski-surum' } } }); return; }
    if (yol === 'kaydet') {
      // Onay ve hareketin zamanı sunucunundur; istemci boş gönderir.
      const zamanli = (l: unknown) => (l as { zaman: string; kisiAdi: string | null }[]).map((x) => (x.zaman === '' ? { ...x, zaman: new Date().toISOString(), kisiAdi: x.kisiAdi ?? 'ORN Onaylayan' } : x));
      const yeni = { ...eski, ...govde, onaylar: zamanli(govde.onaylar), hareketler: zamanli(govde.hareketler), surum: surum + 1 };
      s.talepler = s.talepler.map((t) => (t.id === TALEP_ID ? yeni : t));
      await r.fulfill({ json: yeni });
      return;
    }
    const kalan = new Set(govde.kalanKalemIdleri as string[]), kalemler = eski.kalemler as { id: string }[], parca = (id: string, ek: Talep, alinan: (x: string) => boolean): Talep => ({
      ...eski, ...ek, id, kalemler: kalemler.filter((k) => alinan(k.id)),
      teklifler: (eski.teklifler as { fiyatlar: { kalemId: string }[] }[]).map((q) => ({ ...q, ...(id === TALEP_ID ? {} : { id: crypto.randomUUID() }), fiyatlar: q.fiyatlar.filter((f) => alinan(f.kalemId)) })),
    });
    // Tek işlem: ayıran gönderimin hareketi ile parçanın açılışı aynı andadır; onay kaydı ana talepte kalır.
    const an = new Date().toISOString(), hareket = { id: crypto.randomUUID(), zaman: an, kisiId: 2, kisiAdi: 'ORN Alıcı', metin: `Kalan ${String(kalan.size)} kalem ayrıldı; ${String(kalemler.length - kalan.size)} kalem onaya gönderildi.` };
    const kaynak = parca(TALEP_ID, { durum: 'onayda', hareketler: [...(eski.hareketler as unknown[]), hareket], karar: { ...(govde.karar as object), siparisler: [], sabitKurlar: [], kararVerenAdi: 'ORN Alıcı' }, surum: surum + 1 }, (x) => !kalan.has(x));
    const ayrilan = parca(govde.ayrilanTalepId as string, { no: 'ST-ORN-0302-3', surum: 1, karar: null, onaylar: [], hareketler: [], olusturma: an, ayrilma: { ayrildigi: { id: TALEP_ID, no: 'ST-ORN-0302' }, ayrilanlar: [] } }, (x) => kalan.has(x));
    s.talepler = [...s.talepler.map((t) => (t.id === TALEP_ID ? kaynak : t)), ayrilan];
    await r.fulfill({ json: { kaynak, ayrilan } });
  });
  return s;
}
/** Sayfa öne gelince merkez açılışı yeniden okur. */
export const arkadaYenile = async (page: Page): Promise<void> => {
  const cevap = page.waitForResponse('**/api/satin-alma-acilis');
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await cevap;
};
