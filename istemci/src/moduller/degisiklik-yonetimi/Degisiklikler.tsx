import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  DEGISIKLIK_SUZGECLERI, KARAR_HEDEFI_ADLARI, LISTE_KAPSAMLARI, OGE_TURU_ADLARI, type DegisiklikSuzgeci, type KararHedefi, type ListeKapsami,
} from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type {
  DegisiklikListeCevabi, DegisiklikSatiri, EmirCevabi, EtkiOnizlemeCevabi, TalepCevabi,
} from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { Dugme, DurumKutusu, Kart, Rozet, SayfaBasligi, Secim, Tablo, kayitIziSutunu, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { sorguMetni, useListeDurumu } from '../../ortak/veri/liste-durumu.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { AKIS_ASAMALARI } from './akis.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AciliyetMetni, KOK, gecerlilikMetni, kayitYolu, malzemeMetni, sinifMetni } from './gosterim.tsx';
import { YeniTalep } from './talep/YeniTalep.tsx';
import './degisiklik-yonetimi.css';

const KAPSAM_ADLARI: Readonly<Record<ListeKapsami, string>> = { acik: 'Açık olanlar', kapali: 'Kapananlar', tumu: 'Tümü' };
const KAPSAM_SECENEKLERI = LISTE_KAPSAMLARI.map((k) => ({ deger: k, baslik: KAPSAM_ADLARI[k] }));
const SUZGEC_ADLARI: Readonly<Record<DegisiklikSuzgeci, string>> = { hepsi: 'Hepsi', benim: 'Benden bekleyen', geciken: 'Geciken' };

// Seçili kayıt adreste "talep-7" ya da "emir-9" olarak durur; yenilemede ve paylaşılan bağlantıda panel açık gelir.
type Secili = { tur: 'talep' | 'emir'; id: number };
const seciliOku = (m: string | null): Secili | null => {
  const e = /^(talep|emir)-(\d+)$/.exec(m ?? '');
  return e ? { tur: e[1] as Secili['tur'], id: Number(e[2]) } : null;
};
const seciliMetni = (s: Secili): string => `${s.tur}-${s.id}`;

export function OgeCipleri({ ogeler }: { ogeler: DegisiklikSatiri['ogeler'] }) {
  if (ogeler.length === 0) return <span className="tc-dy-soluk">—</span>;
  return (
    <span className="tc-dy-ogeler">
      {ogeler.map((o, i) => (
        <span key={`${o.tur}-${i}`} className="tc-dy-oge">
          {OGE_TURU_ADLARI[o.tur]}
          {(o.eski !== null || o.yeni !== null) && <span className="tc-dy-mono"> {o.eski ?? '?'} → {o.yeni ?? '?'}</span>}
        </span>
      ))}
    </span>
  );
}
const ogeMetni = (ogeler: DegisiklikSatiri['ogeler']): string =>
  ogeler.map((o) => `${OGE_TURU_ADLARI[o.tur]}${o.eski !== null || o.yeni !== null ? ` ${o.eski ?? '?'} > ${o.yeni ?? '?'}` : ''}`).join('; ');

// Yedi aşamalı küçük şerit: geçilen, bulunulan ve sıradaki aşamalar; aşama adı yanında yazar (renk tek başına anlam taşımaz).
function MiniSerit({ asama, durdu }: { asama: number; durdu: boolean }) {
  const ad = asama >= AKIS_ASAMALARI.length ? 'Kapandı' : AKIS_ASAMALARI[asama] ?? '';
  return (
    <span className="tc-dy-mini">
      <span className="tc-dy-mini-serit" aria-hidden="true">
        {AKIS_ASAMALARI.map((a, i) => (
          <span key={a} className={i < asama ? 'tc-dy-mini-gecti' : i === asama ? (durdu ? 'tc-dy-mini-durdu' : 'tc-dy-mini-burada') : undefined} />
        ))}
      </span>
      <span className="tc-dy-kucuk tc-dy-soluk">{durdu ? `${ad} (durdu)` : ad}</span>
    </span>
  );
}

function BeklemeRozeti({ s }: { s: DegisiklikSatiri }) {
  if (s.siradaki === null) return <span className="tc-dy-soluk">—</span>;
  const metin = `${s.yasIsGunu} / ${s.hedefIsGunu} gün`;
  const ton: RozetTonu = s.gecikti ? 'hata' : s.yasIsGunu >= s.hedefIsGunu - 1 ? 'uyari' : 'pasif';
  return <Rozet ton={ton}>{metin}</Rozet>;
}

const SUTUNLAR: readonly Sutun<DegisiklikSatiri>[] = [
  {
    anahtar: 'no', baslik: 'Kayıt', mono: true, kirilmaz: true, sabit: 'sol',
    hucre: (s) => <span className="tc-dy-kayit"><strong>{s.no}</strong>{s.ecnNo !== null && <span className="tc-dy-kucuk tc-dy-soluk">{s.ecnNo}</span>}</span>,
    csv: (s) => s.no,
  },
  { anahtar: 'baslik', baslik: 'Başlık', hucre: (s) => s.baslik, kes: true, kartta: true },
  { anahtar: 'parca', baslik: 'Parça', mono: true, hucre: (s) => s.malzemeler.map(malzemeMetni).join(', ') || '—', kartta: true },
  { anahtar: 'oge', baslik: 'Ne değişiyor', hucre: (s) => <OgeCipleri ogeler={s.ogeler} />, csv: (s) => ogeMetni(s.ogeler), kartTamSatir: true, kartta: true, suzgecsiz: true },
  { anahtar: 'asama', baslik: 'Aşama', hucre: (s) => <MiniSerit asama={s.asama} durdu={s.durdu} />, csv: (s) => s.durumAdi, kartta: true, suzgecsiz: true },
  {
    anahtar: 'siradaki', baslik: 'Sıradaki adım',
    hucre: (s) => (s.siradaki === null ? <span className="tc-dy-soluk">—</span>
      : <span className={s.siradaki.benim ? 'tc-dy-benim' : undefined}>{s.siradaki.adim}</span>),
    csv: (s) => s.siradaki?.adim ?? '', kartta: true,
  },
  { anahtar: 'sinif', baslik: 'Tip', hucre: (s) => sinifMetni(s.sinif) },
  { anahtar: 'aciliyet', baslik: 'Aciliyet', hucre: (s) => <AciliyetMetni aciliyet={s.aciliyet} />, csv: (s) => s.aciliyet },
  {
    anahtar: 'gecerlilik', baslik: 'Yürürlük',
    hucre: (s) => (s.gecerlilik === null ? <span className="tc-dy-soluk">{s.tur === 'emir' ? 'Yayında belirlenecek' : '—'}</span> : gecerlilikMetni(s.gecerlilik)),
    csv: (s) => (s.gecerlilik === null ? '' : gecerlilikMetni(s.gecerlilik)), kes: true,
  },
  { anahtar: 'durum', baslik: 'Bekleme', hizala: 'sag', kirilmaz: true, hucre: (s) => <BeklemeRozeti s={s} />, csv: (s) => `${s.yasIsGunu}/${s.hedefIsGunu}`, kartRozet: true },
  kayitIziSutunu((s) => s.iz),
];

// Panel açıkken liste daralır: ayrıntısı panelde olan sütunlar gizlenir.
const PANELDE_GIZLI = new Set(['sinif', 'aciliyet', 'gecerlilik', 'kayitIzi']);
const PANELLI_SUTUNLAR = SUTUNLAR.filter((x) => !PANELDE_GIZLI.has(x.anahtar));

const HEDEF_SIRASI: readonly KararHedefi[] = ['emir', 'stok', 'partisiz_stok', 'siparis_satiri'];

function EtkiSayilari({ sayilar }: { sayilar: readonly { ad: string; adet: number | null }[] }) {
  return (
    <dl className="tc-dy-etki">
      {sayilar.map((s) => (
        <div key={s.ad}><dt>{s.ad}</dt><dd>{s.adet === null ? '—' : s.adet}</dd></div>
      ))}
    </dl>
  );
}

function TalepPaneli({ id }: { id: number }) {
  const t = useQuery({ queryKey: anahtarlar.talep(id), queryFn: () => api.get<TalepCevabi>(`${KOK}/talepler/${id}`) });
  const malzemeler = t.data?.malzemeler.map((m) => m.malzemeId) ?? [];
  const etki = useQuery({
    queryKey: ['degisiklik-yonetimi', 'etki-onizleme', malzemeler] as const,
    queryFn: () => api.get<EtkiOnizlemeCevabi>(`${KOK}/etki-onizleme?malzeme=${malzemeler.join(',')}`),
    enabled: malzemeler.length > 0,
  });
  if (t.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(t.error, 'Talep alınamadı')} />;
  if (!t.data) return <DurumKutusu durum="yukleniyor" />;
  const e = etki.data;
  return (
    <>
      <p className="tc-dy-metin tc-dy-soluk">{t.data.malzemeler.map(malzemeMetni).join(', ')}</p>
      <p className="tc-dy-kucuk tc-dy-soluk">Bugün değişirse etkilenecekler (yayında karar satırı olur):</p>
      {etki.isError ? <p className="tc-dy-kucuk tc-dy-soluk">Etki okunamadı.</p> : (
        <EtkiSayilari sayilar={[
          { ad: 'Açık üretim emri', adet: e?.uretimEmri ?? null }, { ad: 'Stok partisi', adet: e?.stokPartisi ?? null },
          { ad: 'Satın alma satırı', adet: e?.siparisSatiri ?? null },
        ]} />
      )}
    </>
  );
}

function EmirPaneli({ id }: { id: number }) {
  const e = useQuery({ queryKey: anahtarlar.emir(id), queryFn: () => api.get<EmirCevabi>(`${KOK}/emirler/${id}`) });
  if (e.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(e.error, 'Değişiklik emri alınamadı')} />;
  if (!e.data) return <DurumKutusu durum="yukleniyor" />;
  const d = e.data;
  const yayinda = d.gecerlilik !== null;
  const ecnBekleyen = d.ecn?.teyitler.filter((t) => t.hal !== 'uygulandi').length ?? null;
  return (
    <>
      {yayinda ? (
        <EtkiSayilari sayilar={HEDEF_SIRASI.map((h) => ({ ad: KARAR_HEDEFI_ADLARI[h], adet: d.kararlar.filter((k) => k.hedef === h).length }))} />
      ) : <p className="tc-dy-kucuk tc-dy-soluk">Etkilenen kayıtlar yayında belirlenir.</p>}
      <dl className="tc-dy-dl">
        <dt>Yürürlük</dt><dd>{d.gecerlilik === null ? 'Yayında belirlenecek' : gecerlilikMetni(d.gecerlilik)}</dd>
        <dt>Talep</dt><dd className="tc-dy-mono">{d.talep?.no ?? '—'}</dd>
        <dt>Müşteri onayı</dt><dd className="tc-dy-mono">{d.musteriReferansi ?? '—'}</dd>
        <dt>Bekleyen karar</dt><dd>{d.kararlar.filter((k) => k.verilenKod === null).length}</dd>
        <dt>İlk parça</dt><dd>{d.fai.length === 0 ? '—' : `${d.fai.filter((f) => f.durum === 'bekliyor').length} bekliyor`}</dd>
        <dt>Bildirim</dt><dd>{ecnBekleyen === null ? '—' : ecnBekleyen === 0 ? 'Bütün bölümler uyguladı' : `${ecnBekleyen} bölüm bekliyor`}</dd>
        {d.kapanis !== null && <><dt>Kapanış</dt><dd>{tarihMetni(d.kapanis)}</dd></>}
      </dl>
    </>
  );
}

function YanPanel({ satir, kapat }: { satir: DegisiklikSatiri; kapat: () => void }) {
  const gezin = useNavigate();
  const kap = useRef<HTMLDivElement>(null);
  // Dar ekranda panel listenin altındadır: seçilince görünür yere kayar.
  useEffect(() => {
    if (window.matchMedia?.('(max-width: 1023px)').matches) kap.current?.scrollIntoView({ block: 'start' });
  }, [satir.tur, satir.id]);
  return (
    <div ref={kap}>
    <Kart
      baslik={satir.no} simge={satir.tur === 'talep' ? 'edit' : 'layers'}
      sag={<Dugme simge="x" aria-label="Paneli kapat" title="Paneli kapat" onClick={kapat} />}
    >
      <section className="tc-dy-panel" aria-label={`${satir.no} özeti`}>
        <div className="tc-dy-satir-ic"><Rozet ton="bilgi">{satir.durumAdi}</Rozet><BeklemeRozeti s={satir} /></div>
        <p className="tc-dy-metin">{satir.baslik}</p>
        <OgeCipleri ogeler={satir.ogeler} />
        {satir.tur === 'talep' ? <TalepPaneli id={satir.id} /> : <EmirPaneli id={satir.id} />}
        {satir.siradaki !== null && (
          <p className={`tc-dy-not ${satir.siradaki.benim ? 'tc-dy-not-uyari' : ''}`}>
            <strong>Sıradaki: {satir.siradaki.adim}</strong>
            <span className="tc-dy-kucuk tc-dy-soluk">{satir.siradaki.benim ? ' Bu adım sizde.' : ' Bu adım başka rolde.'}</span>
          </p>
        )}
        <Dugme tur="ikincil" simge="next" onClick={() => { void gezin(kayitYolu(satir.tur, satir.id)); }}>Kaydı aç</Dugme>
      </section>
    </Kart>
    </div>
  );
}

export function Degisiklikler() {
  const oturum = useOturum();
  const [adres, adresYaz] = useSearchParams();
  const [yeni, yeniYaz] = useState(false);
  const talepAcabilir = oturum.data?.islemler.includes('degisiklik-yonetimi.talep-ac') === true;
  const liste = useListeDurumu({
    suzgecler: { kapsam: 'acik' as ListeKapsami, suzgec: 'hepsi' as DegisiklikSuzgeci, ara: '' },
    suzgecDegerleri: { kapsam: LISTE_KAPSAMLARI, suzgec: DEGISIKLIK_SUZGECLERI }, adres: { onek: 'dg' },
  });
  const s = useQuery({
    queryKey: ['degisiklik-yonetimi', 'degisiklikler', liste.sorgu] as const,
    queryFn: () => api.get<DegisiklikListeCevabi>(`${KOK}/degisiklikler${sorguMetni(liste.sorgu)}`),
    placeholderData: keepPreviousData,
  });
  useEffect(() => { if (s.data) liste.sayfaEsitle(s.data.sayfa, liste.sorgu.sayfa); }, [s.data]);
  const secili = seciliOku(adres.get('sec'));
  const sec = (x: Secili | null) => {
    adresYaz((a) => { const y = new URLSearchParams(a); if (x) y.set('sec', seciliMetni(x)); else y.delete('sec'); return y; }, { replace: true });
  };
  const satirlar = s.data?.satirlar ?? [];
  const seciliSatir = secili === null ? undefined : satirlar.find((x) => x.tur === secili.tur && x.id === secili.id);
  const sayilar = s.data?.sayilar;
  return (
    <section className="tc-dy">
      <SayfaBasligi
        baslik="Değişiklikler" simge="list"
        alt="Talep, değişiklik emri ve bölüm bildirimi tek listede. Satırı seçince etkisi ve sıradaki adım yanda açılır."
        birincil={talepAcabilir ? { etiket: 'Yeni değişiklik talebi', simge: 'plus', yap: () => { yeniYaz(true); } } : undefined}
      />
      {s.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(s.error, 'Değişiklikler alınamadı')} yenile={() => { void s.refetch(); }} /> : (
        <div className={seciliSatir ? 'tc-dy-liste-panel' : undefined}>
          <Kart>
            <Tablo
              etiket="Değişiklikler" sutunlar={seciliSatir ? PANELLI_SUTUNLAR : SUTUNLAR} satirlar={satirlar} satirAnahtari={(x) => `${x.tur}-${x.id}`}
              satirSec={(x) => { sec({ tur: x.tur, id: x.id }); }} mesgul={s.isPending || s.isPlaceholderData} yukleniyor={s.isPending}
              kip="kayit" izgara={{ anahtar: 'degisiklik-yonetimi-degisiklikler' }}
              serit={(x) => (x.gecikti ? 'hata' : x.siradaki?.benim ? 'uyari' : null)}
              bosMesaj={liste.suzgecler.suzgec === 'benim' ? 'Sizden bekleyen değişiklik işi yok.' : 'Bu süzgeçte değişiklik yok.'}
              arac={{
                suzgec: {
                  etiket: 'Hızlı süzgeç', secili: liste.suzgecler.suzgec,
                  secenekler: DEGISIKLIK_SUZGECLERI.map((d) => ({ deger: d, baslik: sayilar ? `${SUZGEC_ADLARI[d]} (${sayilar[d]})` : SUZGEC_ADLARI[d] })),
                  sec: (d) => { liste.suzgecDegistir({ suzgec: d as DegisiklikSuzgeci }); },
                },
                arama: { deger: liste.suzgecler.ara, degistir: (ara) => { liste.suzgecDegistir({ ara }); }, yerTutucu: 'Kayıt no ya da başlık' },
                sag: <Secim etiket="Durum" value={liste.suzgecler.kapsam} secenekler={KAPSAM_SECENEKLERI} onChange={(e) => { liste.suzgecDegistir({ kapsam: e.target.value as ListeKapsami }); }} />,
                csv: { ad: 'degisiklikler' },
                gorunum: { anahtar: 'degisiklik-yonetimi-degisiklikler' },
              }}
              {...(s.data ? { sayfalama: { sayfa: s.data.sayfa, sayfaBoyu: s.data.sayfaBoyu, toplam: s.data.toplam, degistir: liste.sayfaDegistir } } : {})}
            />
          </Kart>
          {seciliSatir && <YanPanel satir={seciliSatir} kapat={() => { sec(null); }} />}
        </div>
      )}
      {yeni && <YeniTalep kapat={() => { yeniYaz(false); }} />}
    </section>
  );
}
