import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { OnRotaCevabi, OnRotaListeCevabi, OnRotaSecenekleriCevabi, OnRotaYazmaCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import {
  DurumKutusu, Dugme, Kart, OnayPenceresi, Rozet, Tablo, kayitIziSutunu, onaylayanSutunu, useBildirim, type Sutun, type TabloAraci, type TabloSuzgeci,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { OnRotaAktarPenceresi } from './OnRotaAktarPenceresi.tsx';
import { OnRotaFormu } from './OnRotaFormu.tsx';
import { OnRotaMaddeleri } from './OnRotaMaddeleri.tsx';
import { useParcaDuzeni } from './OnRotaParcalari.tsx';
import { OnRotaTekTablo } from './OnRotaTekTablo.tsx';
import { SureOnerisiPenceresi } from './SureOnerisiPenceresi.tsx';
import { TakimOnerisiPenceresi } from './TakimOnerisiPenceresi.tsx';
import { ilkDegerler } from './on-rota-taslak.ts';
import { APARAT_ADI, DIS_TUR_ADI, makineOzeti, OLCUM_ADI, ON_ROTA_DURUM, SERTIFIKA_ADI, SINIF_ADI, sureOzeti, TAKIM_ADI, TEMIN_ADI } from './on-rota.ts';
import { adrestekiParca } from './yollar.ts';
import './proses.css';

type Satir = OnRotaListeCevabi['onRotalar'][number];
type OnRota = OnRotaCevabi['onRota'];

const SUZGECLER = [
  { deger: 'hepsi', baslik: 'Hepsi' },
  { deger: 'taslak', baslik: 'Taslak' },
  { deger: 'onayli', baslik: 'Onaylı' },
  { deger: 'aktarildi', baslik: 'Rotaya aktarıldı' },
] as const;
type Suzgec = (typeof SUZGECLER)[number]['deger'];

const sayi = (n: number) => (n === 0 ? '—' : String(n));
const liste = (x: readonly string[]) => (x.length === 0 ? '—' : x.join(', '));
const dk = (x: string | null) => (x === null ? '—' : String(Number(x)).replace('.', ','));
const miktar = (x: string | null) => (x === null ? '' : `${String(Number(x)).replace('.', ',')} ad`);

// Matris (3958-4 a): parça satırı ağaç sırasında, sayılar operasyonlardan; boş sayı tire (sıfır uydurulmaz, "yok" demektir).
const SUTUNLAR: Sutun<Satir>[] = [
  {
    anahtar: 'parca', baslik: 'Parça', csv: (r) => `${'  '.repeat(r.seviye)}${r.tanim}`,
    hucre: (r) => (
      <span className="tc-proses-or-parca" data-seviye={String(Math.min(r.seviye, 5))}>
        <b>{r.balonNo === null ? '' : `${String(r.balonNo)} · `}{r.tanim}</b>
        <small>{[r.malzeme?.kod, `seviye ${String(r.seviye)}`, TEMIN_ADI[r.teminTipi], miktar(r.miktar)].filter((x) => x !== undefined && x !== '').join(' · ')}</small>
      </span>
    ),
  },
  { anahtar: 'malzeme', baslik: 'Malzeme', kartta: false, csv: (r) => [r.hamMalzeme, r.hamOlcu].filter(Boolean).join(' '), hucre: (r) => [r.hamMalzeme, r.hamOlcu].filter(Boolean).join(' · ') || '—' },
  { anahtar: 'torna', baslik: 'Torna', hizala: 'sag', kirilmaz: true, csv: (r) => r.ozet.torna, hucre: (r) => sayi(r.ozet.torna) },
  { anahtar: 'freze', baslik: 'Freze', hizala: 'sag', kirilmaz: true, csv: (r) => r.ozet.freze, hucre: (r) => sayi(r.ozet.freze) },
  { anahtar: 'bes', baslik: '5 eksen', hizala: 'sag', kirilmaz: true, csv: (r) => r.ozet.besEksen, hucre: (r) => sayi(r.ozet.besEksen) },
  { anahtar: 'dis', baslik: 'Dış operasyon', csv: (r) => r.ozet.dis.islemler.join(', '), hucre: (r) => (r.ozet.dis.sayi === 0 ? '—' : `${String(r.ozet.dis.sayi)}: ${liste(r.ozet.dis.islemler)}`) },
  { anahtar: 'isil', baslik: 'Isıl işlem', kartta: false, csv: (r) => r.ozet.isilIslem.join(', '), hucre: (r) => liste(r.ozet.isilIslem) },
  { anahtar: 'yuzey', baslik: 'Yüzey / kaplama', kartta: false, csv: (r) => r.ozet.yuzeyKaplama.join(', '), hucre: (r) => liste(r.ozet.yuzeyKaplama) },
  { anahtar: 'aparat', baslik: 'Yeni aparat', hizala: 'sag', kirilmaz: true, csv: (r) => r.ozet.yeniAparat, hucre: (r) => sayi(r.ozet.yeniAparat) },
  { anahtar: 'takim', baslik: 'Yeni takım', hizala: 'sag', kirilmaz: true, csv: (r) => r.ozet.yeniTakim, hucre: (r) => sayi(r.ozet.yeniTakim) },
  { anahtar: 'nc', baslik: 'Yeni NC', hizala: 'sag', kirilmaz: true, csv: (r) => r.ozet.yeniNc ?? '', hucre: (r) => (r.ozet.yeniNc === null ? 'Kart yok' : sayi(r.ozet.yeniNc)) },
  { anahtar: 'olcum', baslik: 'Özel ölçüm', hizala: 'sag', kirilmaz: true, kartta: false, csv: (r) => r.ozet.olcumAleti, hucre: (r) => sayi(r.ozet.olcumAleti) },
  { anahtar: 'makineler', baslik: 'Makineler', mono: true, csv: (r) => r.ozet.makineler.map((m) => m.kod).join(' '), hucre: (r) => makineOzeti(r.ozet.makineler) },
  { anahtar: 'sure', baslik: 'Tahmini süre', kartta: false, csv: (r) => sureOzeti(r.ozet), hucre: (r) => sureOzeti(r.ozet) },
  { anahtar: 'sertifika', baslik: 'Sertifika', kartta: false, csv: (r) => r.sertifikalar.join(' '), hucre: (r) => liste(r.sertifikalar.map((s) => SERTIFIKA_ADI[s])) },
  { anahtar: 'durum', baslik: 'Durum', csv: (r) => ON_ROTA_DURUM[r.durum].metin, hucre: (r) => <Rozet ton={ON_ROTA_DURUM[r.durum].ton} gorunum="cizgi">{ON_ROTA_DURUM[r.durum].metin}</Rozet> },
  kayitIziSutunu((r) => r.iz),
  { ...onaylayanSutunu<Satir>((r) => (r.onaylayan === null ? null : [{ ad: r.onaylayan, zaman: r.onay, vekaleten: null, ne: null }])), ilkGizli: true },
];

function Ayrinti({ id, liste: tumu, yazabilir, duzenle, altEkle, kapat }: {
  id: number; liste: Satir[]; yazabilir: boolean; duzenle: (r: OnRota) => void; altEkle: (ustId: number) => void; kapat: () => void;
}) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const sorgu = useQuery({ queryKey: anahtarlar.onRota(id), queryFn: () => api.get<OnRotaCevabi>(`/proses/on-rotalar/${String(id)}`) });
  const [onayAcik, onayAcikYaz] = useState(false);
  const [aktarAcik, aktarAcikYaz] = useState(false);
  const [sureAcik, sureAcikYaz] = useState(false);
  const [takimAcik, takimAcikYaz] = useState(false);
  const secenekler = useQuery({
    queryKey: anahtarlar.onRotaSecenekleri(), queryFn: () => api.get<OnRotaSecenekleriCevabi>('/proses/on-rota-secenekleri'), enabled: sureAcik,
  });
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [istekKimligi, istekKimligiYaz] = useState(yeniIstekKimligi);
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  const r = sorgu.data.onRota;
  const ust = r.ustId === null ? null : tumu.find((x) => x.id === r.ustId) ?? null;
  const onayla = async () => {
    gonderiliyorYaz(true);
    try {
      await tekrarKorumaliGonder((d) => api.post<OnRotaYazmaCevabi>(`/proses/on-rotalar/${String(r.id)}/onayla`, { surum: r.surum },
        { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }), { istekKimligi });
      await istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() });
      istekKimligiYaz(yeniIstekKimligi());
      onayAcikYaz(false);
      bildirim.bildir('tamam', `${r.tanim} onaylandı.`);
    } catch (e) {
      bildirim.bildir('hata', hataIletisi(e, 'Ön rota onaylanamadı.'));
    } finally {
      gonderiliyorYaz(false);
    }
  };
  const SUT: Sutun<OnRota['operasyonlar'][number]>[] = [
    { anahtar: 'op', baslik: 'OP', mono: true, kirilmaz: true, hucre: (o) => o.opNo },
    { anahtar: 'sinif', baslik: 'Sınıf', hucre: (o) => (o.sinif === 'dis' ? <Rozet ton="uyari" gorunum="cizgi">{SINIF_ADI[o.sinif]}</Rozet> : SINIF_ADI[o.sinif]) },
    { anahtar: 'islem', baslik: 'İşlem', hucre: (o) => [o.operasyonTipi?.ad, o.tanim, o.disIslem, o.disTur === null ? null : DIS_TUR_ADI[o.disTur]].filter(Boolean).join(' · ') || '—' },
    { anahtar: 'istasyon', baslik: 'İstasyon', mono: true, hucre: (o) => o.istasyon?.kod ?? '—' },
    { anahtar: 'makineler', baslik: 'Makineler', mono: true, hucre: (o) => (o.makineler.length === 0 ? '—' : o.makineler.map((m) => m.kod).join(', ')) },
    { anahtar: 'aparat', baslik: 'Aparat', hucre: (o) => (o.aparat === null ? '—' : APARAT_ADI[o.aparat]) },
    { anahtar: 'takim', baslik: 'Takım', hucre: (o) => (o.takim === null ? '—' : `${TAKIM_ADI[o.takim]}${o.takimNotu === null ? '' : ` · ${o.takimNotu}`}`) },
    { anahtar: 'olcum', baslik: 'Ölçüm aleti', kartta: false, hucre: (o) => (o.olcumAleti === null ? '—' : OLCUM_ADI[o.olcumAleti]) },
    { anahtar: 'standart', baslik: 'Standart', kartta: false, hucre: (o) => o.standart ?? '—' },
    { anahtar: 'sure', baslik: 'Ayar + birim', kirilmaz: true, hucre: (o) => (o.ayarDk === null && o.birimDk === null ? '—' : `${dk(o.ayarDk)} + ${dk(o.birimDk)} dk`) },
    { anahtar: 'nc', baslik: 'NC', kirilmaz: true, hucre: (o) => (o.onayliNc === null ? '—' : o.onayliNc ? 'Onaylı var' : 'Yeni gerekli') },
  ];
  return (
    <section className="tc-proses-or-ayrinti" aria-label={`${r.tanim} ön rotası`}>
      <div className="tc-proses-or-baslik">
        <h3>{r.tanim}</h3>
        <Rozet ton={ON_ROTA_DURUM[r.durum].ton} gorunum="cizgi">{ON_ROTA_DURUM[r.durum].metin}</Rozet>
        <div className="tc-proses-nc-eylem">
          {yazabilir && r.durum !== 'aktarildi' && r.teminTipi !== 'alim' && <Dugme simge="plus" onClick={() => { altEkle(r.id); }}>Alt parça ekle</Dugme>}
          {yazabilir && r.durum !== 'aktarildi' && <Dugme simge="edit" onClick={() => { duzenle(r); }}>Düzenle</Dugme>}
          {yazabilir && r.durum === 'taslak' && r.operasyonlar.length > 0 && (
            <Dugme tur="birincil" simge="check" onClick={() => { istekKimligiYaz(yeniIstekKimligi()); onayAcikYaz(true); }}>Onayla</Dugme>
          )}
          {/* Aktarılan ön rota donar (4407 T3): süre önerisi yalnız görüntülenir, uygulanmaz. */}
          {r.durum === 'aktarildi' && r.malzeme !== null && r.operasyonlar.length > 0 && (
            <Dugme simge="clock" onClick={() => { sureAcikYaz(true); }}>Süre önerisi</Dugme>
          )}
          {r.durum === 'aktarildi' && r.malzeme !== null && r.operasyonlar.length > 0 && (
            <Dugme simge="takim" onClick={() => { takimAcikYaz(true); }}>Takım önerisi</Dugme>
          )}
          {yazabilir && r.durum === 'onayli' && r.teminTipi !== 'alim' && (
            <Dugme tur="birincil" simge="route" onClick={() => { aktarAcikYaz(true); }}>Rotaya aktar</Dugme>
          )}
          <Dugme simge="x" aria-label="Ayrıntıyı kapat" onClick={kapat} />
        </div>
      </div>
      <dl className="tc-proses-or-kunye">
        <div><dt>Parça kartı</dt><dd>{r.malzeme === null ? 'Kart yok' : `${r.malzeme.kod}${r.malzeme.ad === null ? '' : ` · ${r.malzeme.ad}`}`}</dd></div>
        <div><dt>Ağaç</dt><dd>{ust === null ? 'Kök parça' : `${ust.tanim} altında · ${miktar(r.miktar)}${r.balonNo === null ? '' : ` · balon ${String(r.balonNo)}`}`}</dd></div>
        <div><dt>Temin</dt><dd>{TEMIN_ADI[r.teminTipi]}</dd></div>
        <div><dt>Malzeme</dt><dd>{[r.hamMalzeme, r.hamOlcu].filter(Boolean).join(' · ') || '—'}</dd></div>
        <div><dt>Sertifika</dt><dd>{liste(r.sertifikalar.map((s) => SERTIFIKA_ADI[s]))}</dd></div>
        <div><dt>Standart</dt><dd>{liste([...r.ozet.standartlar, ...(r.sartnameNotu === null ? [] : [r.sartnameNotu])])}</dd></div>
        <div><dt>Onay</dt><dd>{r.onay === null ? '—' : `${r.onaylayan ?? '—'} · ${new Date(r.onay).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}`}</dd></div>
        {r.notlar !== null && <div><dt>Notlar</dt><dd>{r.notlar}</dd></div>}
      </dl>
      {r.teminTipi !== 'alim' && yazabilir && r.durum !== 'aktarildi'
        ? <OnRotaTekTablo r={r} />
        : (
          <>
            {r.teminTipi === 'alim'
              ? <p className="tc-proses-not">Alım parçası: operasyonu yoktur, üst parçanın girdisidir.</p>
              : <Tablo etiket="Operasyon sırası" sabitSira sutunlar={SUT} satirlar={r.operasyonlar} satirAnahtari={(o) => o.opNo} bosMesaj="Operasyon yazılmadı." />}
            <OnRotaMaddeleri id={r.id} tanim={r.tanim} yazabilir={yazabilir} />
          </>
        )}
      <OnayPenceresi acik={onayAcik} baslik={`${r.tanim} onayla`} onayMetni="Onayla" yukleniyor={gonderiliyor}
        onayla={() => { void onayla(); }} vazgec={() => { onayAcikYaz(false); }}>
        <p>Ön rota adınızla onaylanır. Onaylı ön rota sonradan kaydedilirse taslağa döner. Gerçek rotayı bu sayfa yazmaz.</p>
      </OnayPenceresi>
      {aktarAcik && <OnRotaAktarPenceresi onRota={r} liste={tumu} kapat={() => { aktarAcikYaz(false); }} />}
      {sureAcik && r.malzeme !== null && (
        <SureOnerisiPenceresi baslik={r.malzeme.kod} malzemeNo={r.malzeme.id} operasyonlar={ilkDegerler(r, null).operasyonlar}
          tipler={secenekler.data?.operasyonTipleri ?? []} salt uygula={() => undefined} kapat={() => { sureAcikYaz(false); }} />
      )}
      {takimAcik && r.malzeme !== null && (
        <TakimOnerisiPenceresi baslik={r.malzeme.kod} malzemeNo={r.malzeme.id} operasyonlar={ilkDegerler(r, null).operasyonlar}
          tipler={secenekler.data?.operasyonTipleri ?? []} salt uygula={() => undefined} kapat={() => { takimAcikYaz(false); }} />
      )}
    </section>
  );
}

// Ön rota (3958): parçaların süreç profili tek tabloda (matris), satır açılınca operasyon sırası. Ağaç (3958-5 b) satırların
// girintisidir. Okuma proses.oku, yazma ve onay proses.on-rota-yaz; gerçek rota Reçete ve Rota'da kalır (3958-2 a).
export function OnRotaSayfasi() {
  const yetki = useYetki();
  const yazabilir = yetki.var('proses.on-rota-yaz');
  const [adres, adresYaz] = useSearchParams();
  const secili = adrestekiParca(adres.get('id'));
  const sorgu = useQuery({ queryKey: anahtarlar.onRotalar(), queryFn: () => api.get<OnRotaListeCevabi>('/proses/on-rotalar') });
  const [arama, aramaYaz] = useAdresAramasi();
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  const [form, formYaz] = useState<{ onRota: OnRota | null; ustId: number | null } | null>(null);
  const tumu = useMemo(() => sorgu.data?.onRotalar ?? [], [sorgu.data]);
  const satirlar = useMemo(() => {
    const a = arama.trim().toLocaleLowerCase('tr');
    return tumu.filter((r) => (suzgec === 'hepsi' || r.durum === suzgec)
      && (a === '' || [r.tanim, r.malzeme?.kod ?? '', r.hamMalzeme ?? '', ...r.ozet.makineler.map((m) => m.kod)].some((x) => x.toLocaleLowerCase('tr').includes(a))));
  }, [tumu, suzgec, arama]);
  const sec = (id: number | null) => { adresYaz(id === null ? {} : { id: String(id) }); };
  const say = (d: Suzgec) => (d === 'hepsi' ? tumu.length : tumu.filter((r) => r.durum === d).length);
  const parca = useParcaDuzeni({ tumu, satirlar, yazabilir, sutunlar: SUTUNLAR });
  const secenekler: TabloSuzgeci[] = SUZGECLER.map((x) => ({ deger: x.deger, baslik: `${x.baslik} (${String(say(x.deger))})` }));
  const arac: TabloAraci<Satir> = {
    arama: { deger: arama, degistir: aramaYaz, etiket: 'Ön rota ara', yerTutucu: 'Parça, malzeme ya da makine' },
    suzgec: { etiket: 'Göster', secenekler, secili: suzgec, sec: (d) => { suzgecYaz(d as Suzgec); } },
    csv: { ad: 'on-rota' },
    gorunum: { anahtar: 'proses-on-rota' },
  };
  return (
    <Kart baslik="Ön rota" simge="list" {...(yazabilir ? { sag: <Dugme tur="birincil" simge="plus" onClick={() => { formYaz({ onRota: null, ustId: null }); }}>Yeni ön rota</Dugme> } : {})}>
      <div className="tc-proses">
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
          : (
            <>
              {secili !== null && (
                <Ayrinti key={secili} id={secili} liste={tumu} yazabilir={yazabilir} kapat={() => { sec(null); }}
                  duzenle={(r) => { formYaz({ onRota: r, ustId: null }); }} altEkle={(ustId) => { formYaz({ onRota: null, ustId }); }} />
              )}
              {parca.cubuk}
              <Tablo etiket="Ön rota matrisi" sabitSira kip="kayit" sutunlar={parca.sutunlar} satirlar={satirlar} satirAnahtari={(r) => r.id} arac={arac}
                satirSec={(r) => { sec(r.id); }} serit={parca.serit}
                bosMesaj={tumu.length === 0 ? 'Henüz ön rota yazılmadı.' : 'Bu süzgece uyan ön rota yok.'} />
              <p className="tc-proses-not">
                Detay operasyon satırında bir kez girilir; torna, freze, dış operasyon, yeni aparat, takım ve NC sayıları ondan hesaplanır.
                Ön rota gerçek rotayı yazmaz; onaylı ön rota "Rotaya aktar" ile Reçete ve Rota'ya taslak olarak aktarılır, aktarılan ön rota donar.
              </p>
            </>
          )}
      </div>
      {form !== null && (
        <OnRotaFormu onRota={form.onRota} ustId={form.ustId} liste={tumu} kapat={() => { formYaz(null); }}
          kaydedildi={(id) => { formYaz(null); sec(id); }} />
      )}
    </Kart>
  );
}
