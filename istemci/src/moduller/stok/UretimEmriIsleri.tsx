import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { EmirMalzemeHazirlaCevabi, EmirYoluEylemi, EmirYoluSatiri, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Rozet, Tablo, useIzgaraListesi, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { IstekTeslimPenceresi } from './Isler.tsx';
import { SayfaBasi, hataMetni, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import './stok.css';

// 4655 (sürüm 3, karar a): Stok Merkezi > Üretim emri işleri. Ortak tablo: her açık emir bir satır, altında operasyon operasyon iş
// emirleri (hazır adet, hurda, adetlerin yeri). Eylemler Depo işleriyle aynı uç ve penceredir: hangi sayfadan yapılırsa öbüründe de kapanır.
type Suzgec = '' | 'malzeme' | 'fason' | 'sevk';
const SUZGEC: Record<Exclude<Suzgec, ''>, (s: EmirYoluSatiri) => boolean> = {
  malzeme: (s) => s.asama.tur === 'malzeme',
  fason: (s) => s.operasyonlar.some((o) => o.fason && (o.durum === 'Gidecek' || o.durum === 'Fasonda')),
  sevk: (s) => s.sevk !== null && s.sevk.durum !== 'Tamamlandı',
};
const OKUNAMAYAN_ADI: Record<UretimEmriIsleriCevabi['okunamayanlar'][number], string> = { malzeme: 'malzeme', siparis: 'sipariş ve firma', sevk: 'sevk', konum: 'adetlerin yeri' };

export function UretimEmriIsleri() {
  const [p, setP] = useSearchParams();
  const [suzgec, setSuzgec] = useState<Suzgec>('');
  const istemci = useQueryClient();
  const l = useQuery({ queryKey: anahtarlar.liste('uretim-emri-isleri', {}), queryFn: () => api.get<UretimEmriIsleriCevabi>('/stok/uretim-emri-isleri') });
  const istek = Number(p.get('istek'));
  const pencereAc = (id: number) => setP({ istek: String(id) }, { replace: true });
  // Pencerede iş başkası tarafından yapılmış olabilir (409): kapanışta liste her durumda tazelenir.
  const pencereyiKapat = () => {
    setP({}, { replace: true });
    void istemci.invalidateQueries({ queryKey: anahtarlar.liste('uretim-emri-isleri', {}) });
  };
  // Depo işlerindeki "Malzeme hazırla" ile aynı: istek açılır açılmaz hazırlık (teslim) penceresi gelir.
  const hazirlanan = useRef<number | null>(null);
  const hazirla = useStokKomutu((g: { emirId: number }) => korumaliPost<EmirMalzemeHazirlaCevabi>(`/stok/uretim-emirleri/${g.emirId}/malzeme-hazirla`, { kaynakKimligi: yeniIstekKimligi() })
    .then((c) => { hazirlanan.current = c.istekler[0]?.id ?? null; return c; }),
  null, () => { if (hazirlanan.current !== null) pencereAc(hazirlanan.current); });
  const eylem = (e: EmirYoluEylemi) => { if (e.anahtar === 'malzeme-hazirla') hazirla.komut.mutate({ emirId: e.kayitId }); else pencereAc(e.kayitId); };
  const c = l.data;
  const say = (f: (s: EmirYoluSatiri) => boolean) => (c === undefined ? '' : ` (${c.satirlar.filter(f).length})`);
  return (
    <section className="tc-stok tc-stok-isler">
      <SayfaBasi baslik="Üretim emri işleri" alt="Açık üretim emirleri ve operasyonları: malzeme, fason, sevk, hazır adet ve adetlerin yeri."
        sag={<Link className="tc-dugme" to="/stok">Depo işleri</Link>} />
      {/* Sayılar çipte: 360 %130'da ilk emir satırı ilk ekranda kalsın. */}
      <FiltreCipleri etiket="Üretim emri işleri süzgeci" secili={suzgec} sec={setSuzgec} secenekler={[
        { deger: '', baslik: `Hepsi${c ? ` (${c.satirlar.length})` : ''}`, simge: 'list' },
        { deger: 'malzeme', baslik: `Malzeme bekleyen${say(SUZGEC.malzeme)}`, simge: 'box' },
        { deger: 'fason', baslik: `Fason${say(SUZGEC.fason)}`, simge: 'building' },
        { deger: 'sevk', baslik: `Sevk bekleyen${say(SUZGEC.sevk)}`, simge: 'route' },
      ]} />
      {c && c.okunamayanlar.length > 0 && (
        <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Okunamadı: {c.okunamayanlar.map((t) => OKUNAMAYAN_ADI[t]).join(', ')}. Emirler aşağıda.</p>
      )}
      {l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => void l.refetch()} />
        : c === undefined ? <DurumKutusu durum="yukleniyor" />
        : <Liste satirlar={suzgec ? c.satirlar.filter(SUZGEC[suzgec]) : c.satirlar} suzuluyor={suzgec !== ''} eylem={eylem} />}
      {hazirla.onayPenceresi}
      {Number.isInteger(istek) && istek > 0 && <IstekTeslimPenceresi id={istek} kapat={pencereyiKapat} />}
    </section>
  );
}

type Op = EmirYoluSatiri['operasyonlar'][number];
type Satir = { tur: 'emir'; s: EmirYoluSatiri } | { tur: 'op'; s: EmirYoluSatiri; o: Op };
const bos = <span className="tc-stok-alt">—</span>;
const sayi = (m: string) => m.replace('.', ',');
const konumMetni = (l: readonly { yer: string; adet: number }[]) => l.map((k) => `${k.yer} ${k.adet}`).join(' · ');
const opHurdasi = (s: EmirYoluSatiri): number | null => (s.operasyonlar.some((o) => o.hurda !== null) ? s.operasyonlar.reduce((t, o) => t + (o.hurda ?? 0), 0) : null);
const EYLEM_ADI: Record<EmirYoluEylemi['anahtar'], string> = { 'malzeme-hazirla': 'Malzeme hazırla', 'teslim-et': 'Malzeme teslim et' };
const kalemMetni = (k: NonNullable<EmirYoluSatiri['malzeme']>['kalemler'][number], f: (x: typeof k) => string) => `${sayi(f(k))}${k.birim ? ` ${k.birim}` : ''}`;

function Liste({ satirlar, suzuluyor, eylem }: { satirlar: readonly EmirYoluSatiri[]; suzuluyor: boolean; eylem: (e: EmirYoluEylemi) => void }) {
  const transfer = useIslem('stok.transfer');
  const ana = satirlar.map((s): Satir => ({ tur: 'emir', s }));
  // Malzeme bilgisi ilk hammadde adımınındır: emir satırında ve o OP'nin satırında yazar, öteki OP'lerde boş (tekrar yok).
  const malzemeSatiri = (x: Satir) => (x.tur === 'emir' || x.s.malzeme?.opNo === x.o.opNo ? x.s.malzeme : null);
  const tek = (x: Satir) => { const m = malzemeSatiri(x); return m !== null && m.kalemler.length === 1 ? m.kalemler[0]! : null; };
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'no', baslik: 'Emir / OP', mono: true, kirilmaz: true, sabit: 'sol', sirala: true, csv: (x) => (x.tur === 'op' ? `${x.s.emirNo} OP ${x.o.opNo}` : x.s.emirNo),
      hucre: (x) => (x.tur === 'op' ? <span className="tc-stok-alt">OP {x.o.opNo} · {x.o.ad}</span> : x.s.emirNo) },
    // Tek düğme yalnız emir satırında (Arayüz notu: aynı eylem iki kez yazılmaz); yetkisi olmayana düğme yok, uç da 403 verir.
    { anahtar: 'islem', baslik: 'Sıradaki iş', eylem: true, kartta: true, kartTamSatir: true, csv: false,
      hucre: (x) => (x.tur === 'emir' && x.s.siradaki !== null && transfer
        ? <Dugme tur="birincil" simge="box" onClick={() => eylem(x.s.siradaki!)}>{EYLEM_ADI[x.s.siradaki.anahtar]}</Dugme> : null) },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, csv: (x) => (x.tur === 'op' ? x.o.durum : x.s.asama.metin),
      hucre: (x) => (x.tur === 'op' ? <Rozet ton={x.o.ton}>{x.o.durum}</Rozet> : <Rozet ton={x.s.asama.ton}>{x.s.asama.metin}</Rozet>) },
    { anahtar: 'ad', baslik: 'Ürün / operasyon', kes: true, sirala: true, kartta: true, csv: (x) => (x.tur === 'op' ? x.o.ad : x.s.urun),
      hucre: (x) => (x.tur === 'op' ? x.o.ad : <strong>{x.s.urun ?? '—'}</strong>) },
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
    { anahtar: 'siparis', baslik: 'Sipariş · termin', kes: true, kartta: true, csv: (x) => malzemeSatiri(x)?.siparis?.no ?? null,
      hucre: (x) => { const s = malzemeSatiri(x)?.siparis; return s ? [s.no, s.durum, s.termin].filter(Boolean).join(' · ') : null; } },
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
