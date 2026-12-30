import { useMemo, useState, type ReactNode } from 'react';
import { csvHucresi, GorunumSekmeleri, Rozet, Simge, siraHucresi, sutunaGoreSirala, sutunSuzgeciUygula, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { Siralama } from '../../../../ortak/veri/liste-durumu.ts';
import { duzenCoz, useGizliSutunlar, useTabloDuzeni } from '../../../../ortak/veri/tablo-tercihi.ts';
import type { PatlatmaOnizlemeCevabi } from '#paylasilan/sozlesme/rota.ts';
import { muayeneTanimiMetni } from '#paylasilan/kaynakta-muayene.ts';
import { miktar as miktarMetni, sayi, YOK } from '../bicim.ts';
import { turKisa, yerelTur, type OnizlemeDugumu } from './kurallar.ts';
import { sureMetni } from './SureSeridi.tsx';
import '../../../../ortak/arayuz/gorunum-sekmeleri.css';

// 3960 a: patlamış rota ortak veri ızgarasıyla (3881) çizilir: adım başına bir satır, parça satırı katlanan grup başlığı. Sütunlar
// rotada adıma girilen her şeydir (operasyon, süre, girdi, çıktı, adet, kalite, talimat, şartname); kayıtlı görünümler (3927)
// sütun kümesini, süzgeci ve düzeni saklar. Sayılar sunucunundur; ekran hesaplamaz, yoksa "—" yazar.

export const PATLAMIS_IZGARA = 'rota:patlamis';
type Adim = OnizlemeDugumu['adimlar'][number];
type Anahtar = 'kokBasina' | 'siparis';
export interface PatlamisSatir { d: OnizlemeDugumu; a: Adim; bekler: string | null }

const sayiMi = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v));
const dk = (v: string | null | undefined) => { const n = sayiMi(v); return n === null ? YOK : sayi(n); };
// 4340: malzeme her yerde kodu ve adıyla yazılır (kodsuz kartta yalnız ad).
const kodu = (m: { stokKodu: string | null; ad: string }) => (m.stokKodu === null || m.stokKodu === m.ad ? m.ad : `${m.stokKodu} ${m.ad}`);
const EKIPMAN = { aparat: 'Aparat', olcu_aleti: 'Ölçü aleti', takim: 'Takım' } as const;

// 4340: ara hâlin adı: çıktı kartı ya da statüdeki taşınan malzeme (kodu ve adıyla), statü adı yanında.
function araHalAdi(a: Adim): string | null {
  const h = a.araHal;
  if (a.cikti !== 'ara-hal' || h === null) return null;
  if (h.kart) return `${kodu(h.kart)}${h.statu ? ` (${h.statu.ad})` : ''}`;
  return h.statu?.ad ?? null;
}
const komsu = (s: PatlamisSatir, fark: number): Adim | null => s.d.adimlar[s.d.adimlar.indexOf(s.a) + fark] ?? null;

// 4340: önceki adımın çıktısı (ara hâl, çıktıya eklenen yarı mamul dahil) bu adımın ilk girdisidir; rotadaki bileşenler ardından gelir.
// Varsayım: parça içinde önceki adım emir sırasındaki öncekidir (önizleme dal öncüllerini taşımaz).
export function girdiMetni(s: PatlamisSatir, dugumler: readonly OnizlemeDugumu[]): string {
  const p = komsu(s, -1);
  const gelen = p === null ? null : araHalAdi(p);
  return [...(gelen === null ? [] : [`${gelen} ← OP ${String(p!.emirOpNo)}`]), ...girenMetinleri(s.a, dugumler)].join(' · ');
}
const girenMetni = (g: Adim['girenler'][number], dugumler: readonly OnizlemeDugumu[]): string => {
  const alt = g.altDugum === null ? null : dugumler.find((x) => x.dugum === g.altDugum);
  const fire = Number(g.fireYuzde) > 0 ? ` fire %${sayi(Number(g.fireYuzde))}` : '';
  return alt ? `${kodu(g.malzeme)} (${alt.dal ?? 'Kök'} alt parça)` : `${kodu(g.malzeme)} ${miktarMetni(Number(g.miktar), g.malzeme.stokBirimi)}/ad${fire}`;
};
// 4309: seviye sınırında açılmayan alt parça tek kalem girdidir (sunucu `kesildi` işaretler); süzgeç ve CSV bu metni görür.
function girenMetinleri(a: Adim, dugumler: readonly OnizlemeDugumu[]): string[] {
  return a.girenler.map((g) => `${girenMetni(g, dugumler)}${g.kesildi ? ' · patlatılmadı, tek kalem' : ''}`);
}

// 4309: girdiler hücrede satır satır; açılmayan alt parça kısa "tek kalem" rozetiyle (metin kesilmez, ayrıntı ipucunda).
function GirdiHucresi({ s, dugumler }: { s: PatlamisSatir; dugumler: readonly OnizlemeDugumu[] }) {
  const p = komsu(s, -1);
  const gelen = p === null ? null : araHalAdi(p);
  if (gelen === null && s.a.girenler.length === 0) return <>{YOK}</>;
  return (
    <span className="tc-rr1-pr-girdi">
      {gelen !== null && <span>{`${gelen} ← OP ${String(p!.emirOpNo)}`}</span>}
      {s.a.girenler.map((g, i) => (
        <span key={`${String(i)}-${String(g.malzeme.id)}`}>
          {girenMetni(g, dugumler)}
          {g.kesildi && <span title="Seviye sınırında patlatılmadı: tek kalem girdi, stoktan gelir"><Rozet ton="uyari" gorunum="cizgi">tek kalem</Rozet></span>}
        </span>
      ))}
    </span>
  );
}

function ciktiMetni(s: PatlamisSatir): string {
  const t = s.d.tuketen;
  if (s.a.cikti === 'urun') return t === null ? 'Mamul çıkar' : `Parça çıkar → ${t.dal === null ? '' : `${t.dal} `}OP ${String(t.emirOpNo)}`;
  const ad = araHalAdi(s.a);
  const sonraki = komsu(s, 1);
  return `Ara hâl${ad === null ? '' : `: ${ad}`}${sonraki === null ? '' : ` → OP ${String(sonraki.emirOpNo)}`}`;
}

const ekipmanMetni = (a: Adim) => (a.ayrinti?.ekipman ?? []).map((e) => `${e.malzeme ? kodu(e.malzeme) : e.aletTuru?.ad ?? EKIPMAN[e.tur]}${e.adet > 1 ? ` x${String(e.adet)}` : ''}`).join(' · ');
const talimatMetni = (a: Adim) => {
  const t = a.ayrinti?.talimat ?? null;
  return t === null ? null : `Sürüm ${String(t.surum)}: ${t.metin.split('\n')[0] ?? ''}`;
};

function sutunlar(dugumler: readonly OnizlemeDugumu[], k: Anahtar): Sutun<PatlamisSatir>[] {
  const sayiSutunu = (anahtar: string, baslik: string, deger: (s: PatlamisSatir) => number | null, ipucu?: string): Sutun<PatlamisSatir> => ({
    anahtar, baslik, hizala: 'sag', mono: true, sirala: true, kirilmaz: true, csv: (s) => deger(s),
    hucre: (s) => { const v = deger(s); return <span title={ipucu}>{v === null ? YOK : sayi(v)}</span>; },
  });
  const dkSutunu = (anahtar: string, baslik: string, al: (s: PatlamisSatir) => string | null | undefined): Sutun<PatlamisSatir> => ({
    anahtar, baslik, hizala: 'sag', mono: true, sirala: true, kirilmaz: true, csv: (s) => sayiMi(al(s)), hucre: (s) => dk(al(s)),
  });
  const metin = (anahtar: string, baslik: string, al: (s: PatlamisSatir) => string | null, ek: Partial<Sutun<PatlamisSatir>> = {}): Sutun<PatlamisSatir> => ({
    anahtar, baslik, kes: true, sirala: true, csv: (s) => al(s) ?? '', hucre: (s) => al(s) ?? YOK, ...ek,
  });
  return [
    { anahtar: 'eop', baslik: 'Emir OP', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, sabit: 'sol', csv: (s) => s.a.emirOpNo, hucre: (s) => <b>{s.a.emirOpNo}</b> },
    metin('dal', 'Dal', (s) => s.d.dal ?? 'Kök', { kes: false, kirilmaz: true, hucre: (s) => <span className="tc-rr1-pr-dal" data-kok={s.d.dal === null ? '' : undefined}>{s.d.dal ?? 'Kök'}</span> }),
    metin('parca', 'Parça', (s) => `${kodu(s.d.malzeme)} Rev ${s.d.revizyon.harf}`, {
      hucre: (s) => <span className="tc-rr1-pr-ad"><span className={`tc-rr1-slot tc-rr1-slot-k tc-rr1-slot-${yerelTur(s.d.malzeme.tur)}`}>{turKisa(s.d.malzeme.tur)}</span>{kodu(s.d.malzeme)}</span>,
    }),
    { anahtar: 'op', baslik: 'Rotadaki OP', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, csv: (s) => s.a.kaynakOpNo, hucre: (s) => `OP ${String(s.a.kaynakOpNo)}` },
    metin('tip', 'Op. tipi', (s) => s.a.ayrinti?.operasyonTipi.kisaltma ?? null, { kes: false, kirilmaz: true, hucre: (s) => (s.a.ayrinti ? <span className="tc-rr1-kb" title={s.a.ayrinti.operasyonTipi.ad}>{s.a.ayrinti.operasyonTipi.kisaltma}</span> : YOK) }),
    metin('ad', 'Operasyon', (s) => s.a.ad, {
      hucre: (s) => (
        <span className="tc-rr1-pr-opad">
          <b>{s.a.ad}</b>
          {s.bekler !== null && <small className="tc-rr1-pr-not"><Simge ad="clock" boyut="k" /> bekler: {s.bekler}</small>}
        </span>
      ),
    }),
    metin('yer', 'İstasyon / fason', (s) => s.a.yer, { hucre: (s) => s.a.yer ?? <span className="tc-rr1-pr-eksik"><Simge ad="alert" boyut="k" /> Yer yok</span> }),
    dkSutunu('hazirlik', 'Hazırlık dk', (s) => s.a.ayrinti?.hazirlikDk),
    dkSutunu('ayar', 'Ayar dk', (s) => s.a.ayrinti?.ayarSuresiDk),
    dkSutunu('birim', 'Birim süre dk', (s) => s.a.ayrinti?.birimSureDk),
    dkSutunu('islem', 'İşlem dk', (s) => s.a.ayrinti?.islemSuresiDk),
    dkSutunu('degisim', 'Değişim dk', (s) => s.a.ayrinti?.degisimSuresiDk),
    {
      anahtar: 'teorik', baslik: 'Teorik süre', hizala: 'sag', kirilmaz: true, sirala: true, csv: (s) => sayiMi(s.a.ayrinti?.teorikSureDk),
      hucre: (s) => { const t = sayiMi(s.a.ayrinti?.teorikSureDk); const g = s.a.ayrinti?.terminGun ?? null; return t !== null ? sureMetni(t) : g !== null ? `${String(g)} gün` : YOK; },
    },
    // 4340: girdi ve çıktı kod ve adla uzundur; kesilmez, alt satıra iner (kullanıcı adı görmek istedi). Çıktı girdinin hemen yanındadır.
    metin('girdi', 'Girdiler', (s) => girdiMetni(s, dugumler) || null, { kes: false, hucre: (s) => <GirdiHucresi s={s} dugumler={dugumler} /> }),
    metin('cikti', 'Çıktı', ciktiMetni, { kes: false }),
    metin('yan', 'Yan ürün', (s) => s.a.yanUrunler.map((y) => `${kodu(y.malzeme)} ${miktarMetni(Number(y.miktar), y.malzeme.stokBirimi)}/ad`).join(' · ') || null),
    sayiSutunu('hedef', 'Planlı hedef', (s) => sayiMi(s.a.hedef?.[k]), 'Emrin bu adımdaki planlı hedef adedi (firesiz)'),
    sayiSutunu('fireli', 'Fire payıyla', (s) => sayiMi(s.a.adet?.[k]), 'Adıma giren parça: adımla ardıllarının fire payı dahil'),
    sayiSutunu('cikan', 'Çıkan', (s) => sayiMi(s.a.cikanAdet?.[k]), 'Adımın kendi firesinden sonra kalan sağlam parça'),
    sayiSutunu('fire', 'Fire payı %', (s) => sayiMi(s.a.ayrinti?.firePayiYuzde)),
    sayiSutunu('cevrim', 'Çevrimde parça', (s) => s.a.ayrinti?.cevrimdeParca ?? null),
    // 4298, 5526: muayenenin yeri, yapanı, haber günü ve belgeleri; atölye dışındaysa bekleme günü.
    metin('kontrol', 'Kaynağında muayene', (s) => [
      muayeneTanimiMetni(s.a.ayrinti?.muayene) ?? (s.a.ayrinti?.kontrolDisi === true ? 'Dış kontrol' : null),
      s.a.ayrinti?.kontrolDisi === true ? `bekleme ${s.a.ayrinti.terminGun === null ? 'varsayılan' : `${String(s.a.ayrinti.terminGun)} gün`}` : null,
    ].filter((x) => x !== null).join(', ') || null),
    metin('ilk', 'İlk parça', (s) => (s.a.ayrinti === null ? null : s.a.ayrinti.ilkParca === 'her_kurulum' ? 'Her kurulumda' : 'Yok')),
    metin('ekipman', 'Ekipman', (s) => ekipmanMetni(s.a) || null),
    metin('talimat', 'Talimat', (s) => talimatMetni(s.a)),
    metin('sartname', 'Şartname', (s) => (s.a.ayrinti?.sartnameler ?? []).map((x) => `${x.kod} ${x.ad}`).join(' · ') || null),
  ];
}

// Hazır görünümler sütun kümesidir; listede olmayan sütun gizlenir. Tümü ilk açılıştaki gibi bütün sütunlardır.
const TUM_ANAHTARLAR = sutunlar([], 'kokBasina').map((s) => s.anahtar);
const gorunen = (l: readonly string[]) => ({ gizli: TUM_ANAHTARLAR.filter((a) => !l.includes(a)) });
const HAZIR = [
  { ad: 'Tümü', deger: { gizli: [] } },
  { ad: 'Planlama', deger: gorunen(['eop', 'dal', 'op', 'ad', 'yer', 'hazirlik', 'ayar', 'birim', 'teorik', 'hedef', 'cikan']) },
  { ad: 'Malzeme', deger: gorunen(['eop', 'dal', 'op', 'ad', 'girdi', 'cikti', 'yan', 'hedef', 'fireli', 'fire']) },
  { ad: 'Kalite', deger: gorunen(['eop', 'dal', 'op', 'ad', 'yer', 'kontrol', 'ilk', 'ekipman', 'talimat', 'sartname']) },
] as const;

const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);
const metinKaydi = (d: unknown): d is Record<string, string> => nesneMi(d) && Object.values(d).every((v) => typeof v === 'string');
const BOS: Readonly<Record<string, string>> = {};

export function PatlamisTablo({ c, satirlar, k, ust }: { c: PatlatmaOnizlemeCevabi; satirlar: readonly PatlamisSatir[]; k: Anahtar; ust: ReactNode }) {
  const [gizli, gizle] = useGizliSutunlar(PATLAMIS_IZGARA);
  const [duzen, duzenYaz] = useTabloDuzeni(PATLAMIS_IZGARA);
  const [suzgec, suzgecYaz] = useState<Readonly<Record<string, string>>>(BOS);
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  // 4309 (Arayüz bakışı): patlatma sınırı varken Girdiler her genişlikte ilk ekranda, Emir OP'nin hemen yanında durur.
  const kesikVar = c.dugumler.some((d) => d.adimlar.some((a) => a.girenler.some((g) => g.kesildi)));
  const tum = useMemo(() => {
    const l = sutunlar(c.dugumler, k);
    const [ilk, ...kalan] = l;
    const girdi = l.find((x) => x.anahtar === 'girdi');
    if (!kesikVar || ilk === undefined || girdi === undefined) return l;
    return [ilk, girdi, ...kalan.filter((x) => x !== girdi)];
  }, [c.dugumler, k, kesikVar]);
  const suzulen = useMemo(() => {
    const l = sutunSuzgeciUygula(tum, satirlar, suzgec, (s, r) => String(csvHucresi(s, r) ?? ''));
    const sutun = siralama === null ? undefined : tum.find((s) => s.anahtar === siralama.alan);
    if (!sutun || siralama === null) return l;
    // Sıralama parça içinde yapılır: grup sırası (emir ya da ağaç) korunur.
    const grup = new Map(satirlar.map((x, i) => [x.d.dugum, i] as const));
    return sutunaGoreSirala(l, (x) => siraHucresi(sutun, x), siralama.yon)
      .sort((x, y) => (grup.get(x.d.dugum) ?? 0) - (grup.get(y.d.dugum) ?? 0));
  }, [tum, satirlar, suzgec, siralama]);
  const simdiki = () => ({ gizli: [...gizli], suzgec, duzen });
  const uygula = (d: unknown) => {
    if (!nesneMi(d)) return;
    if (Array.isArray(d.gizli)) {
      const g = new Set(d.gizli.filter((a): a is string => typeof a === 'string'));
      for (const a of TUM_ANAHTARLAR) gizle(a, g.has(a));
    }
    suzgecYaz(metinKaydi(d.suzgec) ? d.suzgec : BOS);
    if (nesneMi(d.duzen)) duzenYaz(duzenCoz(JSON.stringify(d.duzen)));
  };
  const dugum = new Map(c.dugumler.map((d) => [d.dugum, d] as const));
  return (
    <div className="tc-rr1-pr-izgara">
      <div className="tc-rr1-rt-cubuk">
        <GorunumSekmeleri etiket="Patlamış rota görünümleri" tablo={PATLAMIS_IZGARA} hazir={HAZIR} simdiki={simdiki} uygula={uygula} />
        <span className="tc-rr1-grow" />
        {ust}
      </div>
      <Tablo
        etiket="Patlamış rota"
        sutunlar={tum}
        satirlar={suzulen}
        satirAnahtari={(s) => `${s.d.dugum}|${String(s.a.kaynakOpNo)}`}
        kip="kaydir"
        siralama={siralama}
        siralamaDegistir={siralamaYaz}
        bosMesaj="Süzgece uyan adım yok."
        grup={{
          yol: (s) => [s.d.dugum],
          sayi: (yol) => satirlar.filter((s) => s.d.dugum === yol[0]).length,
          baslik: (yol) => {
            const d = dugum.get(yol[0] ?? '');
            if (!d) return yol[0];
            const kokBasina = Number(d.kokBasina);
            const tuketen = d.tuketen === null ? 'emrin çıktısı' : `${d.tuketen.dal ?? 'Kök'} OP ${String(d.tuketen.emirOpNo)} adımına girer, stoğa girmez`;
            return (
              <span className="tc-rr1-pr-gb">
                <span className={`tc-rr1-slot tc-rr1-slot-k tc-rr1-slot-${yerelTur(d.malzeme.tur)}`}>{turKisa(d.malzeme.tur)}</span>
                <b>{d.malzeme.stokKodu ?? ''} {d.malzeme.ad}</b>
                <span className="tc-rr1-pr-rev">Rev {d.revizyon.harf}</span>
                <span className="tc-rr1-pr-dal" data-kok={d.dal === null ? '' : undefined}>{d.dal ?? 'Kök'}</span>
                <small>kök başına {sayi(kokBasina)} · {tuketen}</small>
              </span>
            );
          },
        }}
        izgara={{
          anahtar: PATLAMIS_IZGARA,
          butunListe: true,
          gizle: (a) => { gizle(a, true); },
          suzgec: { degerler: suzgec, degistir: (a, v) => { suzgecYaz((o) => ({ ...o, [a]: v })); } },
        }}
        arac={{ gorunum: { anahtar: PATLAMIS_IZGARA }, csv: { ad: 'patlamis-rota', satirlar: suzulen } }}
      />
    </div>
  );
}
