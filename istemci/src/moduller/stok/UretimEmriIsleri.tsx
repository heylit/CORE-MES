import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FASON_SIPARISI_YOK } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { EmirMalzemeHazirlaCevabi, EmirYoluEylemi, EmirYoluSatiri, IsSatiri, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Rozet, Tablo, useIzgaraListesi, type Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EYLEM, IsPenceresiAc, PENCERELER, PENCERE_PARAMETRELERI, eylemEtiketi, type IsHedefi } from './Isler.tsx';
import { SayfaBasi, hataMetni, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { paneliAc } from './panel-olayi.ts';
import { useSevkiyataBirak } from './SevkiyataBirak.tsx';
import './stok.css';

// 4655 (sürüm 3, karar a): Stok Merkezi > Üretim emri işleri. Ortak tablo: her açık emir bir satır, altında operasyon operasyon iş
// emirleri (hazır adet, hurda, adetlerin yeri). Eylemler Depo işleriyle aynı uç ve penceredir: hangi sayfadan yapılırsa öbüründe de kapanır.
type Suzgec = '' | 'malzeme' | 'fason' | 'sevk';
const SUZGEC: Record<Exclude<Suzgec, ''>, (s: EmirYoluSatiri) => boolean> = {
  malzeme: (s) => s.asama.tur === 'malzeme',
  fason: (s) => s.operasyonlar.some((o) => o.fason && (o.durum === 'Gidecek' || o.durum === 'Fasonda')),
  // Depodan çıkacak ürün sevki işi olan emir de (Sevk et düğmesi) sevk bekler.
  sevk: (s) => (s.sevk !== null && s.sevk.durum !== 'Tamamlandı') || s.isler.length > 0,
};
const OKUNAMAYAN_ADI: Record<UretimEmriIsleriCevabi['okunamayanlar'][number], string> = {
  malzeme: 'malzeme', siparis: 'sipariş ve firma', sevk: 'sevk', konum: 'adetlerin yeri', depo: 'fason ve sevk işleri',
};

export function UretimEmriIsleri() {
  const [p, setP] = useSearchParams();
  const yonlendir = useNavigate();
  const [suzgec, setSuzgec] = useState<Suzgec>('');
  const istemci = useQueryClient();
  const l = useQuery({ queryKey: anahtarlar.liste('uretim-emri-isleri', {}), queryFn: () => api.get<UretimEmriIsleriCevabi>('/stok/uretim-emri-isleri') });
  // Pencere Depo işlerindekiyle aynıdır ve seçim adreste durur (pencere, istek, kabulSatiri, bakiye, sevkKalemi).
  const pencere = PENCERELER.find((x) => x === p.get('pencere')) ?? null;
  const sayi = (ad: string): number | null => { const n = Number(p.get(ad)); return Number.isInteger(n) && n > 0 ? n : null; };
  // 4711: `?emir=` ile gelen (Hazırlık listesi) yalnız o emri görür; seçim pencere açılıp kapanırken durur.
  const emirId = sayi('emir');
  const yaz = (d: Record<string, string>) => setP({ ...(emirId === null ? {} : { emir: String(emirId) }), ...d }, { replace: true });
  // Pencerede iş başkası tarafından yapılmış olabilir (409): kapanışta liste her durumda tazelenir.
  const pencereyiKapat = () => {
    const y = new URLSearchParams(p);
    for (const k of PENCERE_PARAMETRELERI) y.delete(k);
    setP(y, { replace: true });
    void istemci.invalidateQueries({ queryKey: anahtarlar.liste('uretim-emri-isleri', {}) });
  };
  // Depo işlerindeki "Malzeme hazırla" ile aynı: istek açılır açılmaz hazırlık (teslim) penceresi gelir.
  const hazirlanan = useRef<number | null>(null);
  const hazirla = useStokKomutu((g: { emirId: number }) => korumaliPost<EmirMalzemeHazirlaCevabi>(`/stok/uretim-emirleri/${g.emirId}/malzeme-hazirla`, { kaynakKimligi: yeniIstekKimligi() })
    .then((c) => { hazirlanan.current = c.istekler[0]?.id ?? null; return c; }),
  null, () => { if (hazirlanan.current !== null) yaz({ pencere: 'teslim', istek: String(hazirlanan.current) }); });
  // D4: depo emre bağlı ürün ve fason gidişini sevkiyatı beklemeden bırakır (Depo işleriyle aynı pencere).
  const sevkiyataBirak = useSevkiyataBirak(() => yaz({ pencere: 'sevk' }));
  const git = (h: IsHedefi) => {
    if ('birak' in h) sevkiyataBirak.ac(h.birak);
    else if ('hazirla' in h) hazirla.komut.mutate({ emirId: h.hazirla });
    else if ('pencere' in h) yaz({ pencere: h.pencere, ...h.ek });
    else if ('panel' in h) paneliAc(h.panel);
    else void yonlendir(h.yol);
  };
  const transfer = useIslem('stok.transfer');
  const ister = useIslem('stok.istek');
  const c = l.data;
  const tekEmir = emirId === null ? null : c?.satirlar.find((s) => s.emirId === emirId) ?? null;
  const say = (f: (s: EmirYoluSatiri) => boolean) => (c === undefined ? '' : ` (${c.satirlar.filter(f).length})`);
  return (
    <section className="tc-stok tc-stok-isler">
      <SayfaBasi baslik="Üretim emri işleri" alt="Açık üretim emirleri ve operasyonları: malzeme, fason, sevk, hazır adet ve adetlerin yeri."
        sag={<Link className="tc-dugme" to="/stok">Depo işleri</Link>} />
      {/* Sayılar çipte: 360 %130'da ilk emir satırı ilk ekranda kalsın. */}
      {emirId !== null && c !== undefined ? (
        <p className="tc-stok-bilgi" role="status">
          <span>{tekEmir === null ? 'Emir açık değil ya da listede yok.' : `Yalnız ${tekEmir.emirNo} gösteriliyor.`}</span>
          {/* Depoya giremeyen kişi (stok.transfer yok) malzemeyi Okut panelinden ister. */}
          {tekEmir?.asama.tur === 'malzeme' && !transfer && ister && <Dugme tur="birincil" simge="box" onClick={() => paneliAc({ sekme: 'iste' })}>Depodan iste</Dugme>}
          <Dugme onClick={() => setP({}, { replace: true })}>Bütün emirleri göster</Dugme>
        </p>
      ) : <FiltreCipleri etiket="Üretim emri işleri süzgeci" secili={suzgec} sec={setSuzgec} secenekler={[
        { deger: '', baslik: `Hepsi${c ? ` (${c.satirlar.length})` : ''}`, simge: 'list' },
        { deger: 'malzeme', baslik: `Malzeme bekleyen${say(SUZGEC.malzeme)}`, simge: 'box' },
        { deger: 'fason', baslik: `Fason${say(SUZGEC.fason)}`, simge: 'building' },
        { deger: 'sevk', baslik: `Sevk bekleyen${say(SUZGEC.sevk)}`, simge: 'route' },
      ]} />}
      {c && c.okunamayanlar.length > 0 && (
        <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Okunamadı: {c.okunamayanlar.map((t) => OKUNAMAYAN_ADI[t]).join(', ')}. Emirler aşağıda.</p>
      )}
      {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
        : c === undefined ? <DurumKutusu durum="yukleniyor" />
        : <Liste satirlar={emirId !== null ? (tekEmir === null ? [] : [tekEmir]) : suzgec ? c.satirlar.filter(SUZGEC[suzgec]) : c.satirlar} suzuluyor={suzgec !== '' || emirId !== null} git={git} />}
      {hazirla.onayPenceresi}
      {sevkiyataBirak.pencere}
      {pencere && <IsPenceresiAc pencere={pencere} kabulSatiri={sayi('kabulSatiri')} istek={sayi('istek')} bakiye={sayi('bakiye')} verilecek={p.get('verilecek')} kapat={pencereyiKapat} ac={git} />}
    </section>
  );
}

// Satırdaki bir eylem: malzeme eylemi (emrin kendi okuması), Depo işleri satırının eylemi (aynı EYLEM tanımı, aynı hedef) ya da
// ürünü sevkiyata bırakma (D4, taşıma penceresi).
interface Eylem { anahtar: string; etiket: string; simge: SimgeAdi; birincil: boolean; hedef: IsHedefi }
const birakEylemi = (anahtar: string | null, baslik: string): Eylem[] => (anahtar === null ? []
  : [{ anahtar: `birak:${anahtar}`, etiket: 'Sevkiyata bırak', simge: 'route', birincil: true, hedef: { birak: { anahtar, baslik, fason: false } } }]);
const emirBasligi = (s: EmirYoluSatiri) => `${s.emirNo}${s.urun ? ` · ${s.urun}` : ''}${s.firma ? ` → ${s.firma}` : ''}`;
const EYLEM_ADI: Record<EmirYoluEylemi['anahtar'], string> = { 'malzeme-hazirla': 'Malzeme hazırla', 'teslim-et': 'Malzeme teslim et' };
const malzemeEylemi = (e: EmirYoluEylemi): Eylem => ({
  anahtar: `malzeme:${e.anahtar}:${e.kayitId}`, etiket: EYLEM_ADI[e.anahtar], simge: 'box', birincil: true,
  hedef: e.anahtar === 'malzeme-hazirla' ? { hazirla: e.kayitId } : { pencere: 'teslim', ek: { istek: String(e.kayitId) } },
});
const isEylemleri = (l: readonly IsSatiri[]): Eylem[] => l.flatMap((s) => s.eylemler.flatMap((e) => {
  const t = EYLEM[e.anahtar];
  const h = t.hedef(s, e.kayitId);
  return h === null ? [] : [{ anahtar: `${s.anahtar}:${e.anahtar}:${e.kayitId ?? ''}`, etiket: eylemEtiketi(s, e.anahtar), simge: t.simge, birincil: t.birincil === true, hedef: h }];
}));
// Emrin sıradaki işi: önce malzeme, sonra OP sırasıyla ilk adım işi (Fasona gönder, Gönder ya da Kabul et), en son ürün
// sevki (Sevk et, yoksa Sevkiyata bırak). Emir satırında tek yazılı düğme (Arayüz notu); ürün sevki sıradaki değilse yanında yalnız simge.
// OP satırı emir satırındaki eylemi tekrar yazmaz.
const opEylemleri = (o: Op): Eylem[] => isEylemleri(o.isler);
const emirEylemleri = (s: EmirYoluSatiri): Eylem[] => [...isEylemleri(s.isler), ...birakEylemi(s.birak, emirBasligi(s))];
const siradaki = (s: EmirYoluSatiri, malzemeYetkisi: boolean): Eylem | null =>
  [...(malzemeYetkisi && s.siradaki ? [malzemeEylemi(s.siradaki)] : []), ...s.operasyonlar.flatMap((o) => opEylemleri(o)), ...emirEylemleri(s)]
    .find((e) => e.birincil) ?? null;
function Dugmeler({ l, ana, git }: { l: readonly Eylem[]; ana: Eylem | null; git: (h: IsHedefi) => void }) {
  if (l.length === 0) return null;
  return (
    <span className="tc-stok-eylem">
      {l.map((e) => (e === ana
        ? <Dugme key={e.anahtar} tur="birincil" simge={e.simge} onClick={() => git(e.hedef)}>{e.etiket}</Dugme>
        : <Dugme key={e.anahtar} simge={e.simge} aria-label={e.etiket} title={e.etiket} onClick={() => git(e.hedef)} />))}
    </span>
  );
}
type Op = EmirYoluSatiri['operasyonlar'][number];
type Satir = { tur: 'emir'; s: EmirYoluSatiri } | { tur: 'op'; s: EmirYoluSatiri; o: Op };
const bos = <span className="tc-stok-alt">—</span>;
const sayi = (m: string) => m.replace('.', ',');
const konumMetni = (l: readonly { yer: string; adet: number }[]) => l.map((k) => `${k.yer} ${k.adet}`).join(' · ');
const opHurdasi = (s: EmirYoluSatiri): number | null => (s.operasyonlar.some((o) => o.hurda !== null) ? s.operasyonlar.reduce((t, o) => t + (o.hurda ?? 0), 0) : null);
const siparisMetni = (x: Satir): string | null => {
  if (x.tur === 'op' && x.o.siparisler !== null) {
    if (x.o.siparisler.length === 0) return x.o.durum === 'Döndü' ? null : FASON_SIPARISI_YOK;
    return x.o.siparisler.map((s) => [s.no ?? 'Siparişin nosu yok', s.firma, s.miktar === null ? null : `${sayi(s.miktar)} ${s.birim ?? 'adet'}`].filter(Boolean).join(' · ')).join('; ');
  }
  const m = x.tur === 'emir' || x.s.malzeme?.opNo === x.o.opNo ? x.s.malzeme?.siparis : null;
  return m ? [m.no, m.durum, m.termin].filter(Boolean).join(' · ') : null;
};
// Emir satırında sıradaki fasonun firması ve sipariş nosu: Firma sütunu müşteridir, OP satırı kapalıyken de düğmenin yanında okunur.
const fasonMetni = (s: EmirYoluSatiri): string | null => {
  const o = s.asama.tur === 'fason' ? s.operasyonlar.find((x) => x.fason && (x.durum === 'Fasonda' || x.durum === 'Gidecek')) : undefined;
  if (o === undefined) return null;
  const nolar = o.siparisler === null ? null : o.siparisler.length === 0 ? 'sipariş yok' : o.siparisler.map((x) => x.no ?? 'siparişin nosu yok').join(', ');
  return [o.yer ?? 'Firma seçilmedi', nolar].filter(Boolean).join(' · ');
};
const kalemMetni = (k: NonNullable<EmirYoluSatiri['malzeme']>['kalemler'][number], f: (x: typeof k) => string) => `${sayi(f(k))}${k.birim ? ` ${k.birim}` : ''}`;

function Liste({ satirlar, suzuluyor, git }: { satirlar: readonly EmirYoluSatiri[]; suzuluyor: boolean; git: (h: IsHedefi) => void }) {
  const transfer = useIslem('stok.transfer');
  const ana = satirlar.map((s): Satir => ({ tur: 'emir', s }));
  // Malzeme bilgisi ilk hammadde adımınındır: emir satırında ve o OP'nin satırında yazar, öteki OP'lerde boş (tekrar yok).
  const malzemeSatiri = (x: Satir) => (x.tur === 'emir' || x.s.malzeme?.opNo === x.o.opNo ? x.s.malzeme : null);
  const tek = (x: Satir) => { const m = malzemeSatiri(x); return m !== null && m.kalemler.length === 1 ? m.kalemler[0]! : null; };
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'no', baslik: 'Emir / OP', mono: true, kirilmaz: true, sabit: 'sol', sirala: true, csv: (x) => (x.tur === 'op' ? `${x.s.emirNo} OP ${x.o.opNo}` : x.s.emirNo),
      hucre: (x) => (x.tur === 'op' ? <span className="tc-stok-alt">OP {x.o.opNo} · {x.o.ad}</span> : x.s.emirNo) },
    // Emir satırında sıradaki iş (yazılı) ve ürün sevki; OP satırında o adımın fason ya da sevk işi, emir satırındaki tekrar edilmez.
    // Malzeme düğmesi yalnız stok.transfer ile; Depo işleri eylemleri sunucuda yetkiye göre süzülür (uç da 403 verir).
    { anahtar: 'islem', baslik: 'Sıradaki iş', eylem: true, kartta: true, kartTamSatir: true, csv: false,
      hucre: (x) => {
        const ana = siradaki(x.s, transfer);
        if (x.tur === 'emir') return <Dugmeler l={[...(ana ? [ana] : []), ...emirEylemleri(x.s).filter((e) => e.anahtar !== ana?.anahtar)]} ana={ana} git={git} />;
        const l = opEylemleri(x.o).filter((e) => e.anahtar !== ana?.anahtar);
        return <Dugmeler l={l} ana={l.find((e) => e.birincil) ?? null} git={git} />;
      } },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, csv: (x) => (x.tur === 'op' ? x.o.durumMetni : x.s.asama.metin),
      hucre: (x) => (x.tur === 'op' ? <Rozet ton={x.o.ton}>{x.o.durumMetni}</Rozet> : <Rozet ton={x.s.asama.ton}>{x.s.asama.metin}</Rozet>) },
    { anahtar: 'ad', baslik: 'Ürün / operasyon', kes: true, sirala: true, kartta: true, csv: (x) => (x.tur === 'op' ? x.o.ad : [x.s.urun, fasonMetni(x.s)].filter(Boolean).join(' · ')),
      hucre: (x) => {
        if (x.tur === 'op') return x.o.ad;
        const fason = fasonMetni(x.s);
        return fason === null ? <strong>{x.s.urun ?? '—'}</strong>
          : <span className="tc-stok-islenen-hucre"><strong>{x.s.urun ?? '—'}</strong><small title={`Fason: ${fason}`}>{fason}</small></span>;
      } },
    { anahtar: 'yer', baslik: 'Firma / istasyon', kes: true, sirala: true, kartta: true, csv: (x) => (x.tur === 'op' ? x.o.yer : x.s.firma),
      hucre: (x) => (x.tur === 'op' ? (x.o.fason ? `Fason · ${x.o.yer ?? 'firma seçilmedi'}` : x.o.yer ?? bos) : x.s.firma ?? bos) },
    // Payda her satırda emir adedidir: OP'nin hazırı emrin adedine göre okunur.
    { anahtar: 'hazir', baslik: 'Hazır / adet', hizala: 'sag', kirilmaz: true, kartta: true, csv: (x) => (x.tur === 'op' ? x.o.hazir : x.s.uretilen),
      hucre: (x) => `${(x.tur === 'op' ? x.o.hazir : x.s.uretilen) ?? '—'} / ${x.s.adet}` },
    { anahtar: 'hurda', baslik: 'Hurda', hizala: 'sag', kirilmaz: true, kartta: true, csv: (x) => (x.tur === 'op' ? x.o.hurda : opHurdasi(x.s)),
      hucre: (x) => { const h = x.tur === 'op' ? x.o.hurda : opHurdasi(x.s); return h ? h : bos; } },
    { anahtar: 'konum', baslik: 'Adetlerin yeri', kartta: true, csv: (x) => konumMetni(x.tur === 'op' ? x.o.konumlar : x.s.konumlar),
      hucre: (x) => { const k = x.tur === 'op' ? x.o.konumlar : x.s.konumlar; return k.length === 0 ? bos : konumMetni(k); } },
    // 360 kartında durum rozeti aşamayı söyler; malzemenin kendi durumu burada etiketiyle (Arayüz notu).
    { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, kartta: true,
      csv: (x) => (x.tur === 'op' ? x.o.malzeme : x.s.malzeme === null ? 'Tanımsız' : `${x.s.malzeme.kalemler.map((k) => k.ad ?? '—').join(', ')} (${x.s.malzeme.durum})`),
      hucre: (x) => {
        if (x.tur === 'op') return x.o.malzeme ?? bos;
        const m = x.s.malzeme;
        if (m === null) return <span className="tc-stok-alt">Tanımsız</span>;
        return <span title={`OP ${m.opNo}${m.istasyon ? ` · ${m.istasyon}` : ''}`}>{m.kalemler.length === 1 ? m.kalemler[0]!.ad ?? '—' : `${m.kalemler.length} malzeme`} · {m.durum}</span>;
      } },
    { anahtar: 'verilen', baslik: 'Verilen / ihtiyaç', hizala: 'sag', kirilmaz: true, kartta: true,
      csv: (x) => { const k = tek(x); return k ? `${k.verilen}/${k.ihtiyac}` : null; },
      hucre: (x) => { const k = tek(x); return k ? `${sayi(k.verilen)} / ${kalemMetni(k, (y) => y.ihtiyac)}` : null; } },
    { anahtar: 'rezerve', baslik: 'Rezerve', kirilmaz: true, kartta: true, csv: (x) => malzemeSatiri(x)?.rezerveFisNo ?? null,
      hucre: (x) => { const m = malzemeSatiri(x); const k = tek(x); if (m === null || (k !== null && k.rezerve === '0')) return null;
        return k === null ? m.rezerveFisNo : `${kalemMetni(k, (y) => y.rezerve)}${m.rezerveFisNo ? ` · ${m.rezerveFisNo}` : ''}`; } },
    { anahtar: 'istek', baslik: 'İstek', kirilmaz: true, kartta: true, csv: (x) => malzemeSatiri(x)?.istek?.no ?? null,
      hucre: (x) => { const i = malzemeSatiri(x)?.istek; return i ? `${i.no} · ${i.durum}` : null; } },
    // 4699: fason adımında o adımın siparişleri (no, firma, adet); sipariş verilmemişse yazar.
    { anahtar: 'siparis', baslik: 'Sipariş · termin', kes: true, kartta: true, csv: siparisMetni, hucre: siparisMetni },
    { anahtar: 'sevk', baslik: 'Sevk', kartta: true, csv: (x) => (x.tur === 'emir' ? x.s.sevk?.durum ?? null : null),
      hucre: (x) => { if (x.tur === 'op' || x.s.sevk === null) return null; const v = x.s.sevk;
        return [v.durum, v.tarih, v.adet === null ? null : `${v.adet} adet`, v.nokta].filter(Boolean).join(' · '); } },
  ];
  const izgara = useIzgaraListesi<Satir>({ anahtar: 'stok-uretim-emri-isleri', sutunlar, satirlar: ana, arama: { yerTutucu: 'Emir, ürün, firma, malzeme, sipariş' } });
  return (
    <Tablo etiket="Üretim emri işleri" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} izgara={izgara.izgara}
      satirAnahtari={(x) => (x.tur === 'op' ? `${x.s.emirId}:${x.o.isEmriId}` : String(x.s.emirId))}
      altSatirlar={(x) => (x.tur === 'emir' && x.s.operasyonlar.length > 0 ? x.s.operasyonlar.map((o): Satir => ({ tur: 'op', s: x.s, o })) : null)}
      siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
      bosMesaj={izgara.suzuluyor || suzuluyor ? 'Aramaya ya da süzgece uyan emir yok.' : 'Açık üretim emri yok.'}
      arac={{ ...(izgara.arama ? { arama: izgara.arama } : {}), csv: { ad: 'uretim-emri-isleri' }, gorunum: izgara.gorunum }} />
  );
}
