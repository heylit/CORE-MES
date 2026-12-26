import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc, tamamlayanAlanlari } from '../../../sunucu/moduller/smartes/sahte-smartes.ts';
import type { SahteCevap, SahteSmartes } from '../../../sunucu/moduller/smartes/sahte-smartes.ts';
import { alan } from '../senaryolar/uretim.ts';
import { disVeriAc } from './dis-veri.ts';
import { durumOku } from './durum.ts';
import type { KopyaVt } from './kopya.ts';
import { durulupDenetle, kurallariKos, lotlariOku, ortamAc } from './kosucu.ts';
import type { Ihlal, Ortam, Sinanan } from './kosucu.ts';
import { durumOzeti, ozetFarki } from './ozet.ts';

type Satir = Record<string, string>;
type Okuma = Satir[] | Exclude<SahteCevap, { tur: 'tablo' }>;
type SatirKur = (saglam: number, ek?: { biten?: boolean; kimlik?: string }) => Satir;

// Makine bir işte 1, 3, 6, 10 parça sayar ve bitirir. Her bozukluk aynı gerçeğin başka türlü gelen hâlidir; sonuç düzgün gelenle aynı olmalıdır.
export const BOZUKLUKLAR: Readonly<Record<string, (s: SatirKur) => Okuma[]>> = {
  duzgun: (s) => [[s(1)], [s(3)], [s(6)], [s(10)], [s(10, { biten: true })]],
  gec: (s) => [[], [], [], [s(10, { biten: true })], []],
  'iki-kez': (s) => [[s(1)], [s(1)], [s(3)], [s(3)], [s(10)], [s(10)], [s(10, { biten: true })], [s(10, { biten: true })]],
  'ayni-okumada-iki-satir': (s) => [[s(1), s(1)], [s(3), s(6)], [s(10), s(10)], [s(10, { biten: true }), s(10, { biten: true })]],
  eksik: (s) => [[s(1)], [], [s(6)], [], [], [s(10, { biten: true })]],
  sirasiz: (s) => [[s(1)], [s(6)], [s(3)], [s(10)], [s(6)], [s(10, { biten: true })]],
  'bitenden-sonra-eski-satir': (s) => [[s(3)], [s(10, { biten: true })], [s(6)], [s(10, { biten: true })]],
  'okuma-hatasi': (s) => [[s(1)], { tur: 'fault', ileti: 'BNZ zaman aşımı' }, { tur: 'kopar' }, [s(6)], { tur: 'http', durum: 200, govde: '<yarim' }, [s(10)], [s(10, { biten: true })]],
};
export type Bozukluk = keyof typeof BOZUKLUKLAR;

export interface BozukVeriSonucu { ad: string; ihlaller: Ihlal[]; ozet: Record<string, string> | null; iz: string[]; denenmedi: string | null; denetlenen: Record<string, number>; sureMs: number }

// SmartES anı saat dilimsiz, Türkiye saatiyle yazar.
const yerelAn = (an: number): string => new Date(an + 3 * 3_600_000).toISOString().slice(0, 19);
const bekle = (ms: number): Promise<void> => new Promise((coz) => { setTimeout(coz, ms); });
const OPERATOR_KODU = 'BNZ-OP1';
const tablo = (satirlar: Satir[]): SahteCevap => ({ tur: 'tablo', satirlar });

async function cagir(o: Ortam, yontem: 'GET' | 'POST', yol: string, govde?: unknown, hesap: 'ornek.yonetici' | 'ornek.operator1' = 'ornek.yonetici'): Promise<unknown> {
  const c = await o.istemci.istek(hesap, yontem, yol, govde);
  if (c.durum !== 200) throw new Error(`${yontem} ${yol}: ${String(c.durum)} ${JSON.stringify(c.govde).slice(0, 300)}`);
  return c.govde;
}

// İlk emrin torna işi SmartES'e verilir: istasyon, tezgâh ve kişi eşlenir, üretim kaynağı SmartES olur.
async function baglantiyiKur(o: Ortam, sahte: SahteSmartes): Promise<{ istasyonId: number; makineId: number; makineKodu: string }> {
  await cagir(o, 'POST', '/api/ayarlar/smartes.gonderim-kipi/degistir', { deger: 'otomatik' });
  await cagir(o, 'POST', '/api/ayarlar/smartes.baglanti/degistir', { deger: true });
  await cagir(o, 'POST', '/api/ayarlar/smartes.sayim-aktarimi/degistir', { deger: true });
  const is = (await o.vt.sorgu<{ istasyonId: number; makineId: number; tip: string }>(`SELECT i.istasyon_id AS "istasyonId", i.makine_id AS "makineId", t.kod AS tip
    FROM uretim_emirleri_is_emri i JOIN istasyonlar_operasyon_tipi t ON t.id = i.operasyon_tipi_id JOIN uretim_emri e ON e.id = i.uretim_emri_id
    WHERE i.op_no = 10 AND e.malzeme_no = (SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'bnz-zorla-mamul') AND e.durum <> 'taslak' ORDER BY e.id LIMIT 1`))[0];
  if (is === undefined) throw new Error('SmartES işi için torna adımı yok');
  const kisiId = alan(await cagir(o, 'GET', '/api/oturum', undefined, 'ornek.operator1'), 'kullanici', 'id');
  const makineKodu = 'BNZCNC1';
  for (const [tur, tmiId, smartesKod] of [['istasyon', is.istasyonId, 'BNZIST1'], ['makine', is.makineId, makineKodu], ['kullanici', kisiId, OPERATOR_KODU]] as const) {
    await cagir(o, 'POST', '/api/smartes/eslemeler/ata', { tur, tmiId, smartesKod, surum: null });
  }
  await cagir(o, 'POST', '/api/smartes/gecis/degistir', { istasyonId: is.istasyonId, makineId: is.makineId, kaynak: 'smartes' });
  const tipler = await o.vt.sorgu<{ kod: string }>('SELECT kod FROM istasyonlar_operasyon_tipi');
  sahte.isleyiciler.set('OperationList', () => tablo(tipler.flatMap((t) => [10, 20, 30].map((op) => ({ CODE: `${t.kod}${String(op)}`, NAME: 'BNZ' })))));
  return { istasyonId: is.istasyonId, makineId: is.makineId, makineKodu };
}

export async function bozukVeriKos(a: { sinanan: Sinanan; kopya: KopyaVt; ad: string; bozukluk: string }): Promise<BozukVeriSonucu> {
  const bas = Date.now();
  const s: BozukVeriSonucu = { ad: a.bozukluk, ihlaller: [], ozet: null, iz: [], denenmedi: null, denetlenen: {}, sureMs: 0 };
  const kur = BOZUKLUKLAR[a.bozukluk];
  if (kur === undefined) throw new Error(`Tanınmayan bozukluk: ${a.bozukluk}`);
  const o = await ortamAc(a.sinanan, a.kopya, a.ad);
  const sahte = await sahteSmartesAc();
  const dis = await disVeriAc({ kok: a.sinanan.kok, veritabani: o.veritabani });
  try {
    const lotlar = await lotlariOku(o);
    const m = await baglantiyiKur(o, sahte);
    acanAlanlari(OPERATOR_KODU);
    sahte.isleyiciler.set('UsersList', () => tablo(sahteKullaniciListesi()));
    const tur = async (t: 'gonderim' | 'okuma' | 'liste'): Promise<void> => { s.iz.push(`${t}: ${JSON.stringify(await dis.tur(t, new Date(), sahte.adres))}`); };
    await tur('liste');
    await tur('gonderim');
    const [giden] = await o.vt.sorgu<{ no: string }>(`SELECT g.smartes_is_emri_no AS no FROM smartes_giden g JOIN uretim_emirleri_is_emri i ON i.id = g.is_emri_id WHERE i.makine_id = ${String(m.makineId)} AND i.op_no = 10 ORDER BY i.id LIMIT 1`);
    if (giden === undefined) { s.denenmedi = `iş SmartES'e gitmedi: ${s.iz.join(' ')}`; return s; }
    // Aktarım, SmartES istasyonunun ilk satırı okununca açılır; ondan önce başlamış iş bilerek alınmaz. O satır başka zamanda bitmiş eski iştir.
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([{ WORKORDER_STATUS_ID: '990000', WORKORDER_NO: giden.no, MACHINE_CODE: m.makineKodu, OK: '0', START_DATETIME: yerelAn(Date.now() - 3_600_000), ...acanAlanlari(OPERATOR_KODU) }]));
    await tur('okuma');
    // Sunucu ilerideki anı kabul etmez, kaynak değişiminden önce başlamış işi de almaz; SmartES anı saniyelidir.
    const baslangic = (Math.floor(Date.now() / 1000) + 1) * 1000;
    await bekle(baslangic - Date.now() + 1000);
    const basladi = yerelAn(baslangic);
    const satir: SatirKur = (saglam, ek = {}) => ({
      WORKORDER_STATUS_ID: ek.kimlik ?? '990001', WORKORDER_NO: giden.no, MACHINE_CODE: m.makineKodu, OK: String(saglam), START_DATETIME: basladi, ...acanAlanlari(OPERATOR_KODU),
      ...(ek.biten === true ? { END_DATETIME: yerelAn(Date.now()), ...tamamlayanAlanlari(OPERATOR_KODU) } : {}),
    });
    for (let i = 0; ; i += 1) {
      // Satırın bitiş anı okumanın saatidir; bu yüzden okuma o anda kurulur.
      const okuma = kur(satir)[i];
      if (okuma === undefined) break;
      sahte.isleyiciler.set('WorkOrdersStatusList', () => (Array.isArray(okuma) ? tablo(okuma) : okuma));
      await tur('okuma');
      s.ihlaller.push(...await kurallariKos(o, 'her-adim', { susan: new Set(), lotlar, denetlenen: s.denetlenen }));
    }
    s.iz.push(...(await o.vt.sorgu<{ iz: string }>("SELECT concat_ws(' ', 'hareket', tur, durum, hata) AS iz FROM smartes_hareket ORDER BY sira")).map((x) => x.iz),
      ...(await o.vt.sorgu<{ iz: string }>("SELECT concat_ws(' ', 'sayım', adet, durum, bekleme, hata) AS iz FROM smartes_adet_onayi ORDER BY id")).map((x) => x.iz));
    s.ozet = durumOzeti(await durumOku(o.vt));
    // Düzgün gelen sayım işlenmediyse karşılaştırılacak bir şey yoktur; iki boş kayıt eşit çıkıp geçti sanılmasın.
    if (!(await o.vt.sorgu<{ n: number }>("SELECT count(*)::int AS n FROM smartes_adet_onayi WHERE durum = 'yazildi'")).some((x) => x.n > 0)) s.denenmedi = 'SmartES sayımı kayda geçmedi';
    let sira = 0;
    if (s.ihlaller.length === 0) s.ihlaller.push(...(await durulupDenetle(o, { kimlik: (x) => `bnz-${x}-${String(sira += 1)}`, susan: new Set(), lotlar, denetlenen: s.denetlenen })).ihlaller);
  } finally {
    s.sureMs = Date.now() - bas;
    await dis.kapat();
    await sahte.kapat();
    await o.kapat();
  }
  return s;
}

export const BOZUK_VERI = 'DIŞ VERİ';
// Bozuk gelen veri, düzgün gelenle aynı kaydı bırakır; fark, kaydın yanına iki sonuçla yazılır.
export const duzgunleKarsilastir = (duzgun: BozukVeriSonucu, s: BozukVeriSonucu): Ihlal[] =>
  (duzgun.ozet === null || s.ozet === null ? [] : ozetFarki(duzgun.ozet, s.ozet).map((f) => ({ kural: BOZUK_VERI, ...f })));
