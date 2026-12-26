import type { MalzemeKalaniCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { AcikSiparisSatirlariCevabi, MalzemelerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { Malzeme, PlanVerisi } from '../tipler.ts';
import type { KalanMalzeme } from './kalan.ts';
import { belgedekiAlimlar, saatOku, tedarikciGecikmeleri, type AcikAlim } from './kurallar.ts';

// Stok ve açık satın alma sahiplerinin uçlarından okunur (224 a): bakiye stoktan (`/stok/malzemeler`, kullanılabilir = serbest), açık
// sipariş satırları stoktan (`/stok/acik-siparis-satirlari`, satın almanın siparişi ve kalan miktarı). Okunamayanın (yetki yok ya da uç
// hata verdi) yerine plan belgesinin kendi kopyası kullanılır ve ekran bunu söyler; sıfır uydurulmaz. Satın alma rolleri stoğu okur, açık
// sipariş ucunu okuyamaz: onlarda yalnız siparişler belgedendir.
// Plan belgesinde malzemenin kodu katalog malzeme numarasıdır (sunucu kurallar.ts malzemeCevir `id`, motor/girdi.betik `kod: it.id`); stok
// kodu değildir. Bakiye ve sipariş satırı bu yüzden malzeme numarasıyla eşlenir.

const SAYFA_BOYU = 200;
// Kart sayısının üst sınırı (200 x 50): sınırsız döngü olmasın.
const AZAMI_SAYFA = 50;

export interface StokKaynagi {
  // Malzeme numarası (plan belgesindeki kod) -> kullanılabilir miktar. Kartı olan ama stoğu olmayan malzeme 0'dır (kartlar kapsamı).
  bakiye: Map<string, number>;
  // 3485 a: kartın stok kodu ve stok birimi (talep taslağı kartın biriminde açılır).
  kartlar?: Map<string, { kod: string | null; birim: string | null }>;
  // null: açık siparişler okunamadı.
  satirlar: AcikSiparisSatirlariCevabi['satirlar'] | null;
  // 5195: işlerin verilmemiş malzemesi ve onunla aynı anın stoğu; okunamadıysa ya da kişi okuyamıyorsa yok.
  kalan?: { emirler: KalanMalzeme; stok: NonNullable<MalzemeKalaniCevabi['stok']> };
}

export interface Okuyucu { get: <T>(yol: string) => Promise<T> }

async function kalanOku(o: Okuyucu): Promise<StokKaynagi['kalan']> {
  try {
    const { emirler, stok } = await o.get<MalzemeKalaniCevabi>('/plan/malzeme-kalani');
    return emirler == null || stok == null ? undefined : { emirler, stok };
  } catch {
    return undefined;
  }
}

async function acikSiparisOku(o: Okuyucu): Promise<StokKaynagi['satirlar']> {
  try { return (await o.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari')).satirlar; } catch { return null; }
}

// Açık sipariş stoktan önce okunur: arada kabul edilen mal bir an iki yerde görünür, iki yerden birden düşüp yeniden istenmez.
export async function stokOku(o: Okuyucu = api): Promise<StokKaynagi | null> {
  try {
    const satirlar = await acikSiparisOku(o);
    const bakiye = new Map<string, number>();
    const kartlar = new Map<string, { kod: string | null; birim: string | null }>();
    for (let sayfa = 1; sayfa <= AZAMI_SAYFA; sayfa++) {
      const c = await o.get<MalzemelerCevabi>(`/stok/malzemeler?kapsam=kartlar&sayfa=${sayfa}&sayfaBoyu=${SAYFA_BOYU}`);
      for (const s of c.satirlar) {
        const kod = String(s.malzemeId);
        bakiye.set(kod, (bakiye.get(kod) ?? 0) + Number(s.serbest));
        if (!kartlar.has(kod)) kartlar.set(kod, { kod: s.stokKodu, birim: s.birim });
      }
      if (c.satirlar.length < c.sayfaBoyu || (c.toplam !== null && sayfa * c.sayfaBoyu >= c.toplam)) break;
    }
    const kalan = await kalanOku(o);
    return { bakiye, kartlar, satirlar, ...(kalan === undefined ? {} : { kalan }) };
  } catch {
    return null;
  }
}

export interface PlanKaynagi {
  malzemeler: Malzeme[];
  alimlar: AcikAlim[];
  // 'sahip': sahibinden; 'belge': planın kendi kopyası (sahibi okunamadı).
  nereden: 'sahip' | 'belge';
  alimNereden: 'sahip' | 'belge';
  // Planın malzemesi olup stokta kartı bulunamayan kodlar (stoğu bilinmiyor; 0 sayıldı).
  kartsiz: string[];
  // Malzeme kartına ya da plandaki bir koda bağlanamayan açık sipariş satırı sayısı.
  baglanamayan: number;
  // İşlerin verilmemiş malzemesi; null: okunamadı, ihtiyaç verileni düşmeden hesaplanır.
  kalan: KalanMalzeme | null;
  // Malzemenin stoğuna katılan ama elde olmayan kısmı: kabulde kalite bekleyen ve işin adıyla fasonda duran.
  yolda: (kod: string) => number;
}

export function kaynakKur(D: PlanVerisi, taban: number, stok: StokKaynagi | null): PlanKaynagi {
  const malzemeler = D.malzemeler ?? [];
  if (stok === null) return { malzemeler: [...malzemeler], alimlar: belgedekiAlimlar(D, taban), nereden: 'belge', alimNereden: 'belge', kartsiz: [], baglanamayan: 0, kalan: null, yolda: () => 0 };
  const planda = new Set(malzemeler.map((m) => m.kod));
  const gecikme = tedarikciGecikmeleri(D);
  // İhtiyacı olan malzemenin stoğu kalanla aynı okumadandır; ayrı okunan bakiye arada sayılan parçayı hem verilmiş hem stokta gösterirdi.
  const stogu = (kod: string): number => { const x = stok.kalan?.stok[kod]; return x === undefined ? stok.bakiye.get(kod) ?? 0 : x.serbest + x.yolda; };
  const alimlar: AcikAlim[] = stok.satirlar === null ? belgedekiAlimlar(D, taban) : [];
  let baglanamayan = 0;
  for (const s of stok.satirlar ?? []) {
    const kod = s.malzemeId === null ? undefined : String(s.malzemeId);
    const miktar = Number(s.kalanMiktar);
    if (!(miktar > 0)) continue;
    if (kod === undefined || !planda.has(kod)) { baglanamayan++; continue; }
    // Sipariş tarihi ve referans termin stokta yoktur: termini olmayanın tahmini gelişi bugünden sayılır (durum.betik tmUygula).
    alimlar.push({ kod, miktar, soz: saatOku(taban, s.beklenenTeslim), tedarikci: s.tedarikciAdi, gecikme: gecikme(s.tedarikciAdi), no: s.siparisNo, verildi: null, ref: null });
  }
  return {
    malzemeler: malzemeler.map((m) => ({ ...m, stok: stogu(m.kod) })),
    alimlar, nereden: 'sahip', alimNereden: stok.satirlar === null ? 'belge' : 'sahip', kartsiz: malzemeler.filter((m) => !stok.bakiye.has(m.kod)).map((m) => m.kod), baglanamayan,
    kalan: stok.kalan?.emirler ?? null, yolda: (kod) => stok.kalan?.stok[kod]?.yolda ?? 0,
  };
}
