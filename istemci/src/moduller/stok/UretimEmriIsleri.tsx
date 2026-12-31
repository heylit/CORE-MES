import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { EmirMalzemeHazirlaCevabi, EmirMalzemeHazirlaGovdesi, EmirYoluEylemi, EmirYoluSatiri, IsSatiri, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Rozet, Tablo, useIzgaraListesi, type Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EMIR_MALZEME_EYLEMI, EmirDetayi, isEylemiAnahtari } from './EmirDetayi.tsx';
import { useFasonGonder } from './FasonGonder.tsx';
import { EYLEM, IsPenceresiAc, PENCERELER, PENCERE_PARAMETRELERI, eylemEtiketi, type IsHedefi } from './Isler.tsx';
import { SayfaBasi, hataMetni, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { paneliAc } from './panel-olayi.ts';
import { YolHucresi } from './SikSatir.tsx';
import { useIstekYolu } from './Takip.tsx';
import './stok.css';

// 4655 (sürüm 3, karar a): Stok Merkezi > Üretim emri işleri. Ortak tablo: her açık emir bir satır; satır açılınca
// adım adım yapılacak işler, malzemenin yeri ve siparişler (4746, EmirDetayi). Eylemler Depo işleriyle aynı uç ve penceredir: hangi sayfadan yapılırsa öbüründe de kapanır.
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
  const hazirla = useStokKomutu(({ emirId: e, ...g }: { emirId: number } & Pick<EmirMalzemeHazirlaGovdesi, 'opNo' | 'malzemeId'>) => korumaliPost<EmirMalzemeHazirlaCevabi>(`/stok/uretim-emirleri/${String(e)}/malzeme-hazirla`, { ...g, kaynakKimligi: yeniIstekKimligi() })
    .then((c) => { hazirlanan.current = c.istekler[0]?.id ?? null; return c; }),
  null, () => { if (hazirlanan.current !== null) yaz({ pencere: 'teslim', istek: String(hazirlanan.current) }); });
  // D4: depo emre bağlı ürün ve fason gidişini sevkiyatı beklemeden gönderir (Depo işleriyle aynı pencere).
  const gonderim = useFasonGonder();
  const git = (h: IsHedefi) => {
    if ('gonder' in h) gonderim.ac(h.gonder);
    else if ('hazirla' in h) { const { hazirla: e, ...g } = h; hazirla.komut.mutate({ emirId: e, ...g }); }
    else if ('pencere' in h) yaz({ pencere: h.pencere, ...h.ek });
    else if ('panel' in h) paneliAc(h.panel);
    // Firmada hurda üretim emri olmayan gönderimin eylemidir; bu listenin satırı hep emirlidir.
    else if ('yol' in h) void yonlendir(h.yol);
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
      {gonderim.pencere}
      {pencere && <IsPenceresiAc pencere={pencere} kabulSatiri={sayi('kabulSatiri')} istek={sayi('istek')} bakiye={sayi('bakiye')} parcaEmri={sayi('parcaEmri')} fasonIsEmri={sayi('fasonIsEmri')} verilecek={p.get('verilecek')} fazlaSatiri={sayi('fazlaSatiri')} fazlaIsi={sayi('fazlaIsi')} kapat={pencereyiKapat} ac={git} />}
    </section>
  );
}

// Satırdaki bir eylem: malzeme eylemi (emrin kendi okuması) ya da Depo işleri satırının eylemi (aynı EYLEM tanımı, aynı hedef).
interface Eylem { anahtar: string; etiket: string; simge: SimgeAdi; birincil: boolean; hedef: IsHedefi }
const malzemeEylemi = (e: EmirYoluEylemi): Eylem => ({
  anahtar: `malzeme:${e.anahtar}:${e.kayitId}`, etiket: EMIR_MALZEME_EYLEMI[e.anahtar], simge: 'box', birincil: true,
  hedef: e.anahtar === 'malzeme-hazirla' ? { hazirla: e.kayitId } : { pencere: 'teslim', ek: { istek: String(e.kayitId) } },
});
const isEylemleri = (l: readonly IsSatiri[]): Eylem[] => l.flatMap((s) => s.eylemler.flatMap((e) => {
  const t = EYLEM[e.anahtar];
  const h = t.hedef(s, e.kayitId);
  return h === null ? [] : [{ anahtar: isEylemiAnahtari(s, e), etiket: eylemEtiketi(s, e.anahtar), simge: t.simge, birincil: t.birincil === true, hedef: h }];
}));
// Emrin sıradaki işi: önce malzeme, sonra OP sırasıyla ilk adım işi (Gönder ya da Kabul et), en son ürün
// sevki (Sevk et). Emir satırında tek yazılı düğme (Arayüz notu); ürün sevki sıradaki değilse yanında yalnız simge.
const emirEylemleri = (s: EmirYoluSatiri): Eylem[] => isEylemleri(s.isler);
const siradaki = (s: EmirYoluSatiri, malzemeYetkisi: boolean): Eylem | null =>
  [...(malzemeYetkisi && s.siradaki ? [malzemeEylemi(s.siradaki)] : []), ...s.operasyonlar.flatMap((o) => isEylemleri(o.isler)), ...emirEylemleri(s)]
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
const bos = <span className="tc-stok-alt">—</span>;
const sayi = (m: string) => m.replace('.', ',');
const konumMetni = (l: readonly { yer: string; adet: number }[]) => l.map((k) => `${k.yer} ${k.adet}`).join(' · ');
const opHurdasi = (s: EmirYoluSatiri): number | null => (s.operasyonlar.some((o) => o.hurda !== null) ? s.operasyonlar.reduce((t, o) => t + (o.hurda ?? 0), 0) : null);
const siparisMetni = (s: EmirYoluSatiri): string | null => {
  const m = s.malzeme?.siparis ?? null;
  return m === null ? null : [m.no, m.durum, m.termin].filter(Boolean).join(' · ');
};
// Emir satırında sıradaki fasonun firması ve sipariş nosu: Firma sütunu müşteridir, satır kapalıyken de düğmenin yanında okunur.
const fasonMetni = (s: EmirYoluSatiri): string | null => {
  const o = s.asama.tur === 'fason' ? s.operasyonlar.find((x) => x.fason && (x.durum === 'Fasonda' || x.durum === 'Gidecek')) : undefined;
  if (o === undefined) return null;
  const nolar = o.siparisler === null ? null : o.siparisler.length === 0 ? 'sipariş yok' : o.siparisler.map((x) => x.no ?? 'siparişin nosu yok').join(', ');
  return [o.yer ?? 'Firma seçilmedi', nolar].filter(Boolean).join(' · ');
};
const kalemMetni = (k: NonNullable<EmirYoluSatiri['malzeme']>['kalemler'][number], f: (x: typeof k) => string) => `${sayi(f(k))}${k.birim ? ` ${k.birim}` : ''}`;

function Liste({ satirlar, suzuluyor, git }: { satirlar: readonly EmirYoluSatiri[]; suzuluyor: boolean; git: (h: IsHedefi) => void }) {
  const transfer = useIslem('stok.transfer');
  const yolu = useIstekYolu(useIslem('stok.istek') && satirlar.some((s) => s.malzeme?.istek != null));
  const tek = (s: EmirYoluSatiri) => (s.malzeme !== null && s.malzeme.kalemler.length === 1 ? s.malzeme.kalemler[0]! : null);
  const sutunlar: Sutun<EmirYoluSatiri>[] = [
    { anahtar: 'no', baslik: 'Emir', mono: true, kirilmaz: true, sabit: 'sol', sirala: true, csv: (s) => s.emirNo, hucre: (s) => s.emirNo },
    // Sıradaki iş (yazılı) ve ürün sevki (simge); bütün işler satır açılınca adım adım. Malzeme düğmesi yalnız stok.transfer ile;
    // Depo işleri eylemleri sunucuda yetkiye göre süzülür (uç da 403 verir).
    { anahtar: 'islem', baslik: 'Sıradaki iş', eylem: true, kartta: true, kartTamSatir: true, csv: false,
      hucre: (s) => { const ana = siradaki(s, transfer); return <Dugmeler l={[...(ana ? [ana] : []), ...emirEylemleri(s).filter((e) => e.anahtar !== ana?.anahtar)]} ana={ana} git={git} />; } },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, csv: (s) => s.asama.metin, hucre: (s) => <Rozet ton={s.asama.ton}>{s.asama.metin}</Rozet> },
    { anahtar: 'ad', baslik: 'Ürün', kes: true, sirala: true, kartta: true, csv: (s) => [s.urun, fasonMetni(s)].filter(Boolean).join(' · '),
      hucre: (s) => {
        const fason = fasonMetni(s);
        return fason === null ? <strong>{s.urun ?? '—'}</strong>
          : <span className="tc-stok-islenen-hucre"><strong>{s.urun ?? '—'}</strong><small title={`Fason: ${fason}`}>{fason}</small></span>;
      } },
    { anahtar: 'yer', baslik: 'Firma', kes: true, sirala: true, kartta: true, csv: (s) => s.firma, hucre: (s) => s.firma ?? bos },
    { anahtar: 'hazir', baslik: 'Hazır / adet', hizala: 'sag', kirilmaz: true, kartta: true, csv: (s) => s.uretilen, hucre: (s) => `${s.uretilen ?? '—'} / ${s.adet}` },
    { anahtar: 'hurda', baslik: 'Hurda', hizala: 'sag', kirilmaz: true, kartta: true, csv: opHurdasi, hucre: (s) => { const h = opHurdasi(s); return h ? h : bos; } },
    { anahtar: 'konum', baslik: 'Adetlerin yeri', kartta: true, csv: (s) => konumMetni(s.konumlar), hucre: (s) => (s.konumlar.length === 0 ? bos : konumMetni(s.konumlar)) },
    // 360 kartında durum rozeti aşamayı söyler; malzemenin kendi durumu burada etiketiyle (Arayüz notu).
    { anahtar: 'malzeme', baslik: 'Malzeme', kes: true, kartta: true,
      csv: (s) => (s.malzeme === null ? 'Tanımsız' : `${s.malzeme.kalemler.map((k) => k.ad ?? '—').join(', ')} (${s.malzeme.durum})`),
      hucre: (s) => {
        const m = s.malzeme;
        if (m === null) return <span className="tc-stok-alt">Tanımsız</span>;
        return <span title={`OP ${m.opNo}${m.istasyon ? ` · ${m.istasyon}` : ''}`}>{m.kalemler.length === 1 ? m.kalemler[0]!.ad ?? '—' : `${m.kalemler.length} malzeme`} · {m.durum}</span>;
      } },
    { anahtar: 'verilen', baslik: 'Verilen / ihtiyaç', hizala: 'sag', kirilmaz: true, kartta: true,
      csv: (s) => { const k = tek(s); return k ? `${k.verilen}/${k.ihtiyac}` : null; },
      hucre: (s) => { const k = tek(s); return k ? `${sayi(k.verilen)} / ${kalemMetni(k, (y) => y.ihtiyac)}` : null; } },
    { anahtar: 'rezerve', baslik: 'Rezerve', kirilmaz: true, kartta: true, csv: (s) => s.malzeme?.rezerveFisNo ?? null,
      hucre: (s) => { const m = s.malzeme; const k = tek(s); if (m === null || (k !== null && k.rezerve === '0')) return null;
        return k === null ? m.rezerveFisNo : `${kalemMetni(k, (y) => y.rezerve)}${m.rezerveFisNo ? ` · ${m.rezerveFisNo}` : ''}`; } },
    { anahtar: 'istek', baslik: 'İstek', kirilmaz: true, kartta: true, csv: (s) => s.malzeme?.istek?.no ?? null,
      hucre: (s) => { const i = s.malzeme?.istek, t = yolu(i?.no); return !i ? null : t ? <YolHucresi t={t} /> : `${i.no} · ${i.durum}`; } },
    { anahtar: 'siparis', baslik: 'Sipariş · termin', kes: true, kartta: true, csv: siparisMetni, hucre: siparisMetni },
    { anahtar: 'sevk', baslik: 'Sevk', kartta: true, csv: (s) => s.sevk?.durum ?? null,
      hucre: (s) => { const v = s.sevk; return v === null ? null : [v.durum, v.tarih, v.adet === null ? null : `${v.adet} adet`, v.nokta].filter(Boolean).join(' · '); } },
  ];
  const [ara, araYaz] = useAdresAramasi();
  const izgara = useIzgaraListesi<EmirYoluSatiri>({ anahtar: 'stok-uretim-emri-isleri', sutunlar, satirlar, arama: { deger: ara, degistir: araYaz, yerTutucu: 'Emir, ürün, firma, malzeme, sipariş' } });
  return (
    <Tablo etiket="Üretim emri işleri" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} izgara={izgara.izgara}
      satirAnahtari={(s) => String(s.emirId)} ayrinti={(s) => <EmirDetayi s={s} anaIs={siradaki(s, transfer)?.anahtar ?? null} git={git} />}
      siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
      bosMesaj={izgara.suzuluyor || suzuluyor ? 'Aramaya ya da süzgece uyan emir yok.' : 'Açık üretim emri yok.'}
      arac={{ ...(izgara.arama ? { arama: izgara.arama } : {}), csv: { ad: 'uretim-emri-isleri' }, gorunum: izgara.gorunum }} />
  );
}
