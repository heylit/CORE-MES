import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { NcDurumu, NcKutuphaneCevabi, NcProgramYazmaCevabi, ProsesNcProgrami, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import {
  DurumKutusu, Kart, MalzemeSecici, OnayPenceresi, Rozet, Tablo, useBildirim, type SeciliKayit, type Sutun, type TabloAraci, type TabloSuzgeci,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { eskiGovdesi } from './NcFormu.tsx';
import { NcSekmesi } from './NcSekmesi.tsx';
import { RevizyonSecici } from './ParcaDosyasi.tsx';
import { NC_DURUM, NC_KONTROL, TUM_REVIZYONLAR } from './nc.ts';
import { adrestekiParca, ncAdresi } from './yollar.ts';
import './proses.css';

type KutuphaneSatiri = NcKutuphaneCevabi['programlar'][number];

// Onay bekleyen ilk sırada: üretim müdürünün iş listesidir.
const SUZGECLER = [
  { deger: 'dogrulandi', baslik: 'Onay bekleyen' },
  { deger: 'taslak', baslik: 'Taslak' },
  { deger: 'onayli', baslik: 'Onaylı' },
  { deger: 'eski', baslik: 'Eski' },
  { deger: 'hepsi', baslik: 'Hepsi' },
] as const satisfies readonly { deger: NcDurumu | 'hepsi'; baslik: string }[];
type Suzgec = (typeof SUZGECLER)[number]['deger'];

const zaman = (t: string): string => new Date(t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

const SUTUNLAR: Sutun<KutuphaneSatiri>[] = [
  {
    anahtar: 'parca', baslik: 'Parça', csv: (p) => p.malzeme.kod,
    hucre: (p) => <span className="tc-proses-pano-parca"><b className="tc-proses-mono">{p.malzeme.kod}</b>{p.malzeme.ad !== null && <small>{p.malzeme.ad}</small>}</span>,
  },
  { anahtar: 'program', baslik: 'Program', mono: true, csv: (p) => p.ad, hucre: (p) => p.ad },
  { anahtar: 'op', baslik: 'Op', mono: true, kirilmaz: true, hucre: (p) => p.opNo },
  { anahtar: 'rev', baslik: 'Revizyon', kirilmaz: true, kartta: false, csv: (p) => p.revizyonKodu ?? '', hucre: (p) => (p.revizyonKodu === null ? TUM_REVIZYONLAR : `Rev ${p.revizyonKodu}`) },
  { anahtar: 'tezgah', baslik: 'Tezgâh', mono: true, csv: (p) => p.makine?.kod ?? '', hucre: (p) => `${p.makine?.kod ?? '—'}${p.kontrol === null ? '' : ` · ${NC_KONTROL[p.kontrol]}`}` },
  { anahtar: 'durum', baslik: 'Durum', csv: (p) => NC_DURUM[p.durum].metin, hucre: (p) => <Rozet ton={NC_DURUM[p.durum].ton} gorunum="cizgi">{NC_DURUM[p.durum].metin}</Rozet> },
  {
    anahtar: 'onay', baslik: 'Onay', kartta: false, csv: (p) => (p.onay === null ? '' : `${p.onaylayan ?? ''} ${p.onay}`),
    hucre: (p) => (p.onay === null ? '—' : `${p.onaylayan ?? '—'} · ${zaman(p.onay)}`),
  },
  { anahtar: 'guncelleme', baslik: 'Güncelleme', kirilmaz: true, kartta: false, csv: (p) => p.guncelleme, hucre: (p) => zaman(p.guncelleme) },
];

function Kutuphane() {
  const git = useNavigate();
  const sorgu = useQuery({ queryKey: anahtarlar.ncKutuphanesi(), queryFn: () => api.get<NcKutuphaneCevabi>('/proses/nc-programlari') });
  const [arama, aramaYaz] = useState('');
  const [suzgec, suzgecYaz] = useState<Suzgec>('dogrulandi');
  const programlar = useMemo(() => sorgu.data?.programlar ?? [], [sorgu.data]);
  const satirlar = useMemo(() => {
    const a = arama.trim().toLocaleLowerCase('tr');
    return programlar.filter((p) => (suzgec === 'hepsi' || p.durum === suzgec)
      && (a === '' || [p.malzeme.kod, p.malzeme.ad ?? '', p.ad, p.makine?.kod ?? ''].some((x) => x.toLocaleLowerCase('tr').includes(a))));
  }, [programlar, suzgec, arama]);
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  const say = (d: Suzgec) => (d === 'hepsi' ? programlar.length : programlar.filter((p) => p.durum === d).length);
  const secenekler: TabloSuzgeci[] = SUZGECLER.map((x) => ({ deger: x.deger, baslik: `${x.baslik} (${String(say(x.deger))})` }));
  const arac: TabloAraci<KutuphaneSatiri> = {
    arama: { deger: arama, degistir: aramaYaz, etiket: 'Program ara', yerTutucu: 'Parça, program ya da tezgâh' },
    suzgec: { etiket: 'Göster', secenekler, secili: suzgec, sec: (d) => { suzgecYaz(d as Suzgec); } },
    csv: { ad: 'nc-programlari' },
    gorunum: { anahtar: 'proses-nc-kutuphanesi' },
  };
  return (
    <>
      <Tablo etiket="NC program kütüphanesi" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(p) => p.id} arac={arac}
        satirSec={(p) => { void git(ncAdresi(p.malzeme.no, p.revizyonKodu)); }}
        bosMesaj={programlar.length === 0 ? 'Henüz NC programı yazılmadı.' : 'Bu süzgece uyan program yok.'} />
      <p className="tc-proses-not">
        Program parçanın rotasındaki operasyona yazılır. Doğrulanan programı üretim müdürü onaylar; onaylı program kaydedilince onay düşer.
      </p>
    </>
  );
}

const gonderSecenegi = (deneme: { istekKimligi: string; zamanAsimiMs: number; sinyal?: AbortSignal }) =>
  ({ istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}) });

function Parca({ no, veri, revSec }: { no: number; veri: ProsesParcaCevabi; revSec: (kod: string) => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [onaylanan, onaylananYaz] = useState<ProsesNcProgrami | null>(null);
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [istekKimligi, istekKimligiYaz] = useState(yeniIstekKimligi);
  const tazele = async () => {
    await istemci.invalidateQueries({ queryKey: anahtarlar.parca(no) });
    void istemci.invalidateQueries({ queryKey: anahtarlar.ncKutuphanesi() });
  };
  const eskiYap = (p: ProsesNcProgrami) => {
    void tekrarKorumaliGonder((deneme) => api.post<NcProgramYazmaCevabi>(`/proses/nc-programlari/${String(p.id)}/kaydet`, eskiGovdesi(p), gonderSecenegi(deneme)))
      .then(async () => { await tazele(); bildirim.bildir('tamam', `${p.ad} eski olarak işaretlendi.`); })
      .catch((e: unknown) => { bildirim.bildir('hata', hataIletisi(e, 'Program güncellenemedi.')); });
  };
  const onayla = async (p: ProsesNcProgrami) => {
    gonderiliyorYaz(true);
    try {
      await tekrarKorumaliGonder((deneme) => api.post<NcProgramYazmaCevabi>(`/proses/nc-programlari/${String(p.id)}/onayla`, { surum: p.surum }, gonderSecenegi(deneme)),
        { istekKimligi });
      await tazele();
      istekKimligiYaz(yeniIstekKimligi());
      onaylananYaz(null);
      bildirim.bildir('tamam', `${p.ad} onaylandı.`);
    } catch (e) {
      bildirim.bildir('hata', hataIletisi(e, 'Program onaylanamadı.'));
    } finally {
      gonderiliyorYaz(false);
    }
  };
  return (
    <>
      <RevizyonSecici veri={veri} sec={revSec} />
      <NcSekmesi veri={veri} eskiYap={eskiYap} onayla={(p) => { istekKimligiYaz(yeniIstekKimligi()); onaylananYaz(p); }} />
      <OnayPenceresi acik={onaylanan !== null} baslik={`${onaylanan?.ad ?? ''} onayla`} onayMetni="Onayla" yukleniyor={gonderiliyor}
        onayla={() => { if (onaylanan !== null) void onayla(onaylanan); }} vazgec={() => { onaylananYaz(null); }}>
        <p>Program üretimde kullanılmak üzere adınızla ve şimdiki zamanla onaylanır. Program sonradan kaydedilirse onay düşer ve yeniden onay ister.</p>
      </OnayPenceresi>
    </>
  );
}

// NC/CAM (3923-5): parçasız açılışta bütün programların kütüphanesi (onay bekleyen önce); parça seçilince operasyona göre programlar ve onay.
export function NcSayfasi() {
  const [arama, aramaYaz] = useSearchParams();
  const no = adrestekiParca(arama.get('malzemeNo'));
  const rev = arama.get('rev');
  const [secilen, secilenYaz] = useState<SeciliKayit | null>(null);
  const sorgu = useQuery({
    queryKey: anahtarlar.parca(no ?? 0, rev),
    queryFn: () => api.get<ProsesParcaCevabi>(`/proses/parca?${new URLSearchParams({ malzemeNo: String(no ?? 0), ...(rev === null ? {} : { rev }) }).toString()}`),
    enabled: no !== null,
  });
  const m = sorgu.data?.malzeme;
  const parca: SeciliKayit | null = no === null ? null
    : secilen?.id === no ? secilen : m !== undefined ? { id: m.no, kod: m.kod, ad: m.ad ?? '' } : null;
  const sec = (k: SeciliKayit | null) => { secilenYaz(k); aramaYaz(k === null ? {} : { malzemeNo: String(k.id) }); };
  const revSec = (kod: string) => { if (no !== null) aramaYaz({ malzemeNo: String(no), rev: kod }); };
  const baslik = parca === null ? 'NC/CAM programları' : `NC/CAM · ${parca.kod}`;
  return (
    <Kart baslik={baslik} simge="list">
      <div className="tc-proses">
        <div className="tc-proses-secim">
          <MalzemeSecici etiket="Parça" deger={parca} sec={(k) => sec(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad })} yerTutucu="Bütün programlar" />
        </div>
        {no === null ? <Kutuphane />
          : sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
          : <Parca no={no} veri={sorgu.data} revSec={revSec} />}
      </div>
    </Kart>
  );
}
