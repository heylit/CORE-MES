import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { NcDurumu, NcKutuphaneCevabi, NcProgramYazmaCevabi, ProsesNcProgrami, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import {
  DurumKutusu, Dugme, Kart, MalzemeSecici, OnayPenceresi, Rozet, Sekmeler, Tablo, useBildirim, type SeciliKayit, type Sutun, type TabloAraci, type TabloSuzgeci,
} from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYururlukOnayi } from '../../ortak/yururluk/YururlukUyarisi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { eskiGovdesi, NcFormu } from './NcFormu.tsx';
import { OnRotaNc, ProgramDuzenle } from './OnRotaNc.tsx';
import { NcSekmesi } from './NcSekmesi.tsx';
import { RevizyonSecici } from './ParcaDosyasi.tsx';
import { NC_KONTROL, TUM_REVIZYONLAR, durumRozeti, sayilanDurum } from './nc.ts';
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

// Programın operasyonu (4077 a): rota OP'si (rotadan kalkanın numarası yazılmaz, 4996), yoksa ön rota (eBOM) OP'si, hiçbiri yoksa kütüphanede seçilmeyi bekler.
const opMetni = (p: KutuphaneSatiri): string =>
  (p.operasyonDurumu === 'kalkan' ? 'Rotadan kalktı' : p.opNo !== null ? p.operasyonDurumu === 'belirsiz' ? `Eski OP ${String(p.opNo)} · belirsiz` : `OP ${String(p.opNo)}` : p.onRota !== null ? `Ön rota OP ${String(p.onRota.opNo)}` : 'Seçilmedi');

const SUTUNLAR: Sutun<KutuphaneSatiri>[] = [
  {
    anahtar: 'kimlik', baslik: 'Kimlik', csv: (p) => p.programKimligi ?? '',
    hucre: (p) => (
      <span className="tc-proses-pano-parca">
        {p.programKimligi === null ? <Rozet ton="uyari" gorunum="cizgi">Kimlik yok</Rozet> : <b className="tc-proses-mono">{p.programKimligi}</b>}
        {p.ad !== p.programKimligi && <small className="tc-proses-mono">{p.ad}</small>}
      </span>
    ),
  },
  {
    anahtar: 'parca', baslik: 'Parça', csv: (p) => p.malzeme?.kod ?? p.onRota?.tanim ?? '',
    hucre: (p) => (p.malzeme === null
      ? <span className="tc-proses-pano-parca"><b>{p.onRota?.tanim ?? '—'}</b><small>kart yok · ön rota</small></span>
      : <span className="tc-proses-pano-parca"><b className="tc-proses-mono">{p.malzeme.kod}</b>{p.malzeme.ad !== null && <small>{p.malzeme.ad}</small>}</span>),
  },
  {
    anahtar: 'op', baslik: 'Operasyon', kirilmaz: true, csv: opMetni,
    hucre: (p) => (p.opNo === null && p.onRota === null ? <Rozet ton="uyari" gorunum="cizgi">Seçilmedi</Rozet> : opMetni(p)),
  },
  { anahtar: 'rev', baslik: 'Revizyon', kirilmaz: true, kartta: false, csv: (p) => p.revizyonKodu ?? '', hucre: (p) => (p.revizyonKodu === null ? TUM_REVIZYONLAR : `Rev ${p.revizyonKodu}`) },
  { anahtar: 'tezgah', baslik: 'Tezgâh', mono: true, csv: (p) => p.makine?.kod ?? '', hucre: (p) => `${p.makine?.kod ?? '—'}${p.kontrol === null ? '' : ` · ${NC_KONTROL[p.kontrol]}`}` },
  { anahtar: 'durum', baslik: 'Durum', csv: (p) => durumRozeti(p).metin, hucre: (p) => <Rozet ton={durumRozeti(p).ton} gorunum="cizgi">{durumRozeti(p).metin}</Rozet> },
  {
    anahtar: 'onay', baslik: 'Onay', kartta: false, csv: (p) => (p.onay === null ? '' : `${p.onaylayan ?? ''} ${p.onay}`),
    hucre: (p) => (p.onay === null ? '—' : `${p.onaylayan ?? '—'} · ${zaman(p.onay)}`),
  },
  { anahtar: 'guncelleme', baslik: 'Güncelleme', kirilmaz: true, kartta: false, csv: (p) => p.guncelleme, hucre: (p) => zaman(p.guncelleme) },
];

function Kutuphane({ onRotaSec }: { onRotaSec: (id: number) => void }) {
  const git = useNavigate();
  const yazabilir = useYetki().var('proses.nc-yaz');
  const [yeni, yeniYaz] = useState(false);
  const [duzenlenen, duzenlenenYaz] = useState<number | null>(null);
  const sorgu = useQuery({ queryKey: anahtarlar.ncKutuphanesi(), queryFn: () => api.get<NcKutuphaneCevabi>('/proses/nc-programlari') });
  const [arama, aramaYaz] = useAdresAramasi();
  const [suzgec, suzgecYaz] = useState<Suzgec>('dogrulandi');
  const programlar = useMemo(() => sorgu.data?.programlar ?? [], [sorgu.data]);
  const satirlar = useMemo(() => {
    const a = arama.trim().toLocaleLowerCase('tr');
    return programlar.filter((p) => (suzgec === 'hepsi' || sayilanDurum(p) === suzgec)
      && (a === '' || [p.programKimligi ?? '', p.malzeme?.kod ?? '', p.malzeme?.ad ?? '', p.onRota?.tanim ?? '', p.ad, p.makine?.kod ?? ''].some((x) => x.toLocaleLowerCase('tr').includes(a))));
  }, [programlar, suzgec, arama]);
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  const say = (d: Suzgec) => (d === 'hepsi' ? programlar.length : programlar.filter((p) => sayilanDurum(p) === d).length);
  const secenekler: TabloSuzgeci[] = SUZGECLER.map((x) => ({ deger: x.deger, baslik: `${x.baslik} (${String(say(x.deger))})` }));
  const arac: TabloAraci<KutuphaneSatiri> = {
    arama: { deger: arama, degistir: aramaYaz, etiket: 'Program ara', yerTutucu: 'Kimlik, parça ya da tezgâh' },
    suzgec: { etiket: 'Göster', secenekler, secili: suzgec, sec: (d) => { suzgecYaz(d as Suzgec); } },
    csv: { ad: 'nc-programlari' },
    gorunum: { anahtar: 'proses-nc-kutuphanesi' },
  };
  return (
    <>
      {yazabilir && (
        <div className="tc-proses-arac">
          <Dugme tur="birincil" simge="plus" onClick={() => { yeniYaz(true); }}>Yeni program</Dugme>
        </div>
      )}
      <Tablo etiket="NC program kütüphanesi" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(p) => p.id} arac={arac}
        satirSec={(p) => {
          if (p.malzeme !== null && p.opNo !== null) void git(ncAdresi(p.malzeme.no, p.revizyonKodu));
          else if (p.onRota !== null) onRotaSec(p.onRota.id);
          else if (yazabilir) duzenlenenYaz(p.id);
        }}
        bosMesaj={programlar.length === 0 ? 'Henüz NC programı yazılmadı.' : 'Bu süzgece uyan program yok.'} />
      <p className="tc-proses-not">
        Program önce kimliğiyle eklenir, sonra ön rotada (eBOM) ya da rotada operasyona seçilir. Doğrulanan programı üretim müdürü onaylar;
        onay için program rotadaki bir operasyona bağlı olmalıdır. Onaylı program kaydedilince onay düşer.
      </p>
      {yeni && (
        <NcFormu hedef={{ malzemeNo: null, operasyonId: null, onRota: null, parcaSec: true, baslik: 'Program kütüphaneye eklenir; operasyon ön rotada ya da rotada sonra seçilir.' }}
          program={null} revizyonlar={[]} seciliRevizyon={null} kapat={() => { yeniYaz(false); }} />
      )}
      {duzenlenen !== null && (
        <ProgramDuzenle id={duzenlenen} hedef={{ malzemeNo: null, operasyonId: null, onRota: null, baslik: 'Operasyon seçilmedi.' }} kapat={() => { duzenlenenYaz(null); }} />
      )}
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
  const yururlukOnayi = useYururlukOnayi((h) => (h instanceof ApiHatasi ? h.govde : null));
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
      const c = await yururlukOnayi.sor((emirsizOnay) => tekrarKorumaliGonder(
        (deneme) => api.post<NcProgramYazmaCevabi>(`/proses/nc-programlari/${String(p.id)}/onayla`, { surum: p.surum, ...(emirsizOnay && { emirsizOnay }) }, gonderSecenegi(deneme)),
        { istekKimligi: emirsizOnay ? yeniIstekKimligi() : istekKimligi }));
      onaylananYaz(null);
      if (c === null) return;
      await tazele();
      istekKimligiYaz(yeniIstekKimligi());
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
      {yururlukOnayi.pencere}
      <OnayPenceresi acik={onaylanan !== null && yururlukOnayi.pencere === null} baslik={`${onaylanan?.ad ?? ''} onayla`} onayMetni="Onayla" yukleniyor={gonderiliyor}
        onayla={() => { if (onaylanan !== null) void onayla(onaylanan); }} vazgec={() => { onaylananYaz(null); }}>
        <p>Program üretimde kullanılmak üzere adınızla ve şimdiki zamanla onaylanır. Program sonradan kaydedilirse onay düşer ve yeniden onay ister.</p>
      </OnayPenceresi>
    </>
  );
}

type Gorunum = 'parca' | 'ebom';
const GORUNUMLER = [{ anahtar: 'parca', baslik: 'Parça', simge: 'list' }, { anahtar: 'ebom', baslik: 'eBOM', simge: 'layers' }] as const;

// NC/CAM (3923-5): parçasız açılışta bütün programların kütüphanesi (onay bekleyen önce); parça seçilince operasyona göre programlar ve onay.
// eBOM görünümü (4077 a): ön rotanın serbest operasyon dizisinde program eklenir ya da kütüphaneden seçilir.
export function NcSayfasi() {
  const [arama, aramaYaz] = useSearchParams();
  const no = adrestekiParca(arama.get('malzemeNo'));
  const onRota = adrestekiParca(arama.get('onRota'));
  const gorunum: Gorunum = arama.get('gorunum') === 'ebom' || onRota !== null ? 'ebom' : 'parca';
  const rev = arama.get('rev');
  const [secilen, secilenYaz] = useState<SeciliKayit | null>(null);
  const sorgu = useQuery({
    queryKey: anahtarlar.parca(no ?? 0, rev),
    queryFn: () => api.get<ProsesParcaCevabi>(`/proses/parca?${new URLSearchParams({ malzemeNo: String(no ?? 0), ...(rev === null ? {} : { rev }) }).toString()}`),
    enabled: no !== null && gorunum === 'parca',
  });
  const m = sorgu.data?.malzeme;
  const parca: SeciliKayit | null = no === null ? null
    : secilen?.id === no ? secilen : m !== undefined ? { id: m.no, kod: m.kod, ad: m.ad ?? '' } : null;
  const sec = (k: SeciliKayit | null) => { secilenYaz(k); aramaYaz(k === null ? {} : { malzemeNo: String(k.id) }); };
  const revSec = (kod: string) => { if (no !== null) aramaYaz({ malzemeNo: String(no), rev: kod }); };
  const onRotaSec = (id: number | null) => { aramaYaz(id === null ? { gorunum: 'ebom' } : { onRota: String(id) }); };
  const baslik = gorunum === 'ebom' ? 'NC/CAM · eBOM' : parca === null ? 'NC/CAM programları' : `NC/CAM · ${parca.kod}`;
  return (
    <Kart baslik={baslik} simge="list">
      <div className="tc-proses">
        <Sekmeler etiket="NC/CAM görünümü" sekmeler={GORUNUMLER} secili={gorunum} sec={(g) => { aramaYaz(g === 'ebom' ? { gorunum: 'ebom' } : {}); }} />
        {gorunum === 'ebom' ? <OnRotaNc id={onRota} sec={onRotaSec} /> : (
          <>
            <div className="tc-proses-secim">
              <MalzemeSecici etiket="Parça" deger={parca} sec={(k) => sec(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad })} yerTutucu="Bütün programlar" />
            </div>
            {no === null ? <Kutuphane onRotaSec={onRotaSec} />
              : sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
              : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
              : <Parca no={no} veri={sorgu.data} revSec={revSec} />}
          </>
        )}
      </div>
    </Kart>
  );
}
