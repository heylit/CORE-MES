import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KmKararOzetleriCevabi, KmKirmiziKalanlarCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { PpapDosyaOzeti } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { Bant, DurumKutusu, Dugme, Kart, kayitIziSutunu, kisaParca, onaylayanSutunu, Rozet, SayfaBasligi, Sekmeler, Tablo, useBildirim, useTelefon, type Sutun, type TabloAraci } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { rozetTonu, trd } from '../bicim.ts';
import { BelgeGoruntule, Ekler } from '../Ekler.tsx';
import { KAYIT_SUTUNLARI, kayitKisa } from '../kayitlar/Liste.tsx';
import { kayitlariKur, OZET_YOK, type KaliteKaydi } from '../kayitlar/satirlar.ts';
import { useKmMenusu } from '../KmMenusu.tsx';
import { useKurullar } from '../kurul/KurulPaneli.tsx';
import { bugun, kilitliMi, parcaAnahtari, parcaDurumu } from '../kurallar.ts';
import { PpapAcPenceresi, PpapKlasoru, pswRozeti } from '../ppap/index.tsx';
import { NEDEN_ADI } from '../ppap/ppap-kurallari.ts';
import { KOL_AD } from '../sabitler.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { EmirAnalizi } from '../spc/EmirAnalizi.tsx';
import { EskiSeriler } from '../spc/index.tsx';
import { seriler } from '../spc.ts';
import type { BelgeKaydi } from '../tipler.ts';
import { acikAsamalar, olayBul, olayGunu, olaylariKur, olayParcasi, type Olay } from '../uygunsuzluk/asama.ts';
import { BildirimFormu } from '../uygunsuzluk/BildirimFormu.tsx';
import { KayitPenceresi } from '../uygunsuzluk/KayitPenceresi.tsx';
import { olayKisa, olaySutunlari } from '../uygunsuzluk/Liste.tsx';
import { useStudyoParcasi } from '../../studyo/veri.ts';
import type { KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import type { ParcaSatiri } from './Liste.tsx';
import { Olculer } from './Olculer.tsx';
import { bagParcaNo, guncelRevizyon, PARCA_SEKMELERI, parcaBelgeleri, parcaKimligi, ppapAcikMi, type ParcaSekmesi } from './parca.ts';
import '../dof/dof.css';
import '../ncr/ncr.css';

const BOS: ReadonlyMap<string, string> = new Map();
const MUAYENE_TURLERI: ReadonlySet<string> = new Set(['muayene', 'fai', 'lot', 'giris', 'hatali']);

interface Ozellikler {
  parca: ParcaSatiri; veri: KmVerisi; yetki: KmYetkisi; git: EkranOzellikleri['git'];
  dosyalar: readonly PpapDosyaOzeti[]; ppapSorgusu: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; ilkDosya: number | null;
  sekme: ParcaSekmesi; sekmeYaz: (s: ParcaSekmesi) => void; studyo: () => void; geri: () => void; duzenle: () => void;
}

// Parçanın her şeyi tek sayfada, tek sekme sırasında.
export function ParcaSayfasi({ parca: p, veri, yetki, git, dosyalar, ppapSorgusu, ilkDosya, sekme, sekmeYaz, studyo, geri, duzenle }: Ozellikler) {
  const { bildir } = useBildirim();
  const menu = useKmMenusu();
  const kurullar = useKurullar();
  const [olay, olayYaz] = useState<string | null>(null);
  const [bildirim, bildirimYaz] = useState(false);
  // Giriş kontrolü ve hatalı parça kararları yalnız kararı verebilen kişinin okuduğu uçtadır.
  const ozetler = useQuery({ queryKey: ['kalite-merkezi', 'karar-ozetleri'], queryFn: () => api.get<KmKararOzetleriCevabi>('/kalite-merkezi/karar-ozetleri'), enabled: yetki.onayla });
  const kirmizi = useQuery({ queryKey: ['kalite-merkezi', 'kirmizi-kalanlar'], queryFn: () => api.get<KmKirmiziKalanlarCevabi>('/kalite-merkezi/kirmizi-kalanlar'), enabled: yetki.onayla });
  const kalanlar = useMemo(() => (kirmizi.data ? new Map(kirmizi.data.kalanlar.map((k) => [k.kimlik, k.miktar.replace('.', ',')])) : BOS), [kirmizi.data]);
  const kayitlar = useMemo(() => kayitlariKur(veri, ozetler.data ?? OZET_YOK).filter((k) => parcaAnahtari(k.parcaNo) === p.k), [veri, ozetler.data, p.k]);
  const olaylar = useMemo(() => olaylariKur(veri, kurullar.data?.kurullar ?? []), [veri, kurullar.data]);
  const kendi = useMemo(() => olaylar.filter((o) => parcaAnahtari(olayParcasi(o).no) === p.k).sort((a, b) => olayGunu(b).localeCompare(olayGunu(a))), [olaylar, p.k]);
  const eskiSeriler = useMemo(() => seriler(veri).filter((s) => parcaAnahtari(s.pn) === p.k), [veri, p.k]);
  const belgeler = parcaBelgeleri(veri, p);
  const durum = parcaDurumu(p);
  const tedarikci = p.tedarikci ? veri.sup.find((s) => s._id === p.tedarikci)?.ad : undefined;
  const cizimler = useStudyoParcasi(p.meta?.malzemeNo ?? null), rev = guncelRevizyon(cizimler.data?.resimler ?? []) || p.rev;
  const bilgi = [rev && `Rev ${rev}`, p.meta?.sinif, p.meta?.malzeme && `Malzeme: ${p.meta.malzeme}`, tedarikci && `Tedarikçi: ${tedarikci}`].filter(Boolean).join(' · ');
  const muayeneler = kayitlar.filter((k) => MUAYENE_TURLERI.has(k.tur)), formlar = kayitlar.filter((k) => k.tur === 'form');
  const suren = p.insp.filter((i) => !kilitliMi('insp', i));
  const acilan = olay === null ? undefined : olayBul(olaylar, olay);
  // Sekmedeki sayı bekleyen iştir; kayıt sayısı değildir.
  const sayi: Readonly<Partial<Record<ParcaSekmesi, number>>> = { ncr: kendi.filter((o) => acikAsamalar(o).length > 0).length, ppap: dosyalar.filter(ppapAcikMi).length };

  const olcumYap = () => {
    if (p.olcu === 0) { sekmeYaz('olcu'); bildir('hata', 'Bu parçanın ölçüsü yok; önce resimden ölçü alın.'); } else studyo();
  };
  // Biten kayıt da süren ölçüm de Kayıtlar'da açılır; geri tuşu bu sekmeye döner.
  const kayitAc = (k: KaliteKaydi) => { git('kayitlar', { ac: k.id }); };

  return (
    <>
      <SayfaBasligi
        baslik={`${p.no} ${p.ad}`.trim()} geri={{ etiket: 'Parçalar', yap: geri }} alt={<><Rozet ton={rozetTonu(durum.ton)}>{durum.metin}</Rozet>{bilgi && <span> {bilgi}</span>}</>}
        birincil={yetki.yaz ? { etiket: 'Ölçüm yap', yap: olcumYap } : undefined}
        eylemler={[
          ...(yetki.yaz ? [{ anahtar: 'ncr', baslik: 'Uygunsuzluk bildir', simge: 'alert' as const, sec: () => { bildirimYaz(true); } }] : []),
          { anahtar: 'studyo', baslik: 'Resim ve modeli aç', simge: 'cube' as const, sec: studyo },
          ...(yetki.yaz ? [{ anahtar: 'duzenle', baslik: 'Parça bilgisini düzenle', simge: 'edit' as const, sec: duzenle }] : []),
          ...menu,
        ]}
      />
      {suren.length > 0 && (
        <Bant ton="uyari">
          <b>{yetki.yaz ? 'Ölçüme devam:' : 'Süren ölçüm:'}</b> {suren.map((i, n) => <span key={i._id}>{n > 0 && ', '}<button type="button" className="tc-km1-baglanti" onClick={() => { git('kayitlar', { ac: i._id }); }}>{i.no}</button></span>)}
        </Bant>
      )}
      <Kart>
        <Sekmeler<ParcaSekmesi> etiket={`${p.no} bölümleri`} secili={sekme} sec={sekmeYaz} sekmeler={(Object.keys(PARCA_SEKMELERI) as ParcaSekmesi[]).map((s) => ({ anahtar: s, baslik: PARCA_SEKMELERI[s], ...(sayi[s] ? { sayi: sayi[s] } : {}) }))} />
        <div role="tabpanel" className="tc-km1-sekme-icerik" aria-label={PARCA_SEKMELERI[sekme]}>
          {sekme === 'olcu' && <Olculer parca={p} yazar={yetki.yaz} studyo={studyo} />}
          {sekme === 'muayene' && (
            <>
              {ozetler.isError && <Bant ton="uyari" eylem={<Dugme onClick={() => { void ozetler.refetch(); }}>Yeniden dene</Dugme>}>Giriş kontrolü ve hatalı parça kararları okunamadı; listede yok.</Bant>}
              <Tablo<KaliteKaydi> etiket="Muayeneler" kisa={kayitKisa} sutunlar={KAYIT_SUTUNLARI.filter((s) => s.anahtar !== 'parca')} satirlar={[...muayeneler].sort((a, b) => b.gun.localeCompare(a.gun))} satirAnahtari={(k) => k.id} satirSec={kayitAc} bosMesaj="Bu parçanın biten muayenesi yok." />
            </>
          )}
          {sekme === 'ncr' && (
            <Tablo<Olay> etiket="Parçanın uygunsuzlukları" kisa={olayKisa(bugun())} sutunlar={olaySutunlari(bugun(), kalanlar).filter((s) => s.anahtar !== 'parca')} satirlar={kendi} satirAnahtari={(o) => o.id} satirSec={(o) => { olayYaz(o.id); }}
              bosMesaj="Bu parçanın uygunsuzluğu yok." bosEylem={yetki.yaz && <Dugme simge="alert" onClick={() => { bildirimYaz(true); }}>Uygunsuzluk bildir</Dugme>} />
          )}
          {sekme === 'ppap' && <ParcaPpap parca={p} dosyalar={dosyalar} sorgu={ppapSorgusu} ilk={ilkDosya} yetki={yetki} />}
          {sekme === 'analiz' && (
            <div className="tc-km2-spc">
              {p.meta?.malzemeNo === undefined ? <p className="tc-km1-soluk">Parça malzeme kartına bağlı değil; emirlerde girilen ölçümler karttan bulunur.</p> : <EmirAnalizi veri={veri} parcaNo={p.meta.malzemeNo} />}
              <EskiSeriler veri={veri} seri={eskiSeriler} />
            </div>
          )}
          {sekme === 'belge' && <Belgeler parca={p} kayitlarda={belgeler.kayitlarda} formlar={formlar} formAc={kayitAc} veri={veri} yetki={yetki} />}
        </div>
      </Kart>
      {acilan && <KayitPenceresi key={olay} veri={veri} yetki={yetki} o={acilan} kapat={() => { olayYaz(null); }} />}
      {bildirim && <BildirimFormu veri={veri} yetki={yetki} on={{ parcaNo: p.no, parcaAdi: p.ad, tedarikci: p.tedarikci, rev }} kapat={() => { bildirimYaz(false); }} acildi={(kimlik) => { bildirimYaz(false); olayYaz(kimlik); }} />}
    </>
  );
}

const PPAP_SUTUNLARI: readonly Sutun<PpapDosyaOzeti>[] = [
  { anahtar: 'no', baslik: 'Dosya', kirilmaz: true, mono: true, csv: (d) => `PPAP-${String(d.id)}`, hucre: (d) => `PPAP-${String(d.id)}` },
  { anahtar: 'rev', baslik: 'Revizyon', hucre: (d) => d.revizyon },
  { anahtar: 'seviye', baslik: 'Seviye', hucre: (d) => String(d.seviye) },
  { anahtar: 'neden', baslik: 'Neden', hucre: (d) => NEDEN_ADI[d.neden] },
  { anahtar: 'durum', baslik: 'PSW', hucre: (d) => pswRozeti(d.pswDurumu) },
  { anahtar: 'acilis', baslik: 'Açılış', kirilmaz: true, hucre: (d) => trd(d.acilis) },
  kayitIziSutunu<PpapDosyaOzeti>((d) => d.iz),
];
// Telefon kartında onaylayan yoktur; seçenek düğmesi orada yalnız yer kaplardı.
const PPAP_MASAUSTU: readonly Sutun<PpapDosyaOzeti>[] = [...PPAP_SUTUNLARI, { ...onaylayanSutunu<PpapDosyaOzeti>((d) => d.onaylar), ilkGizli: true }];
const PPAP_ARACI: TabloAraci<PpapDosyaOzeti> = { gorunum: { anahtar: 'kalite-merkezi-ppap' } };

// Tek dosyası olan parçada klasör doğrudan açılır.
function ParcaPpap({ parca: p, dosyalar, sorgu, ilk, yetki }: { parca: ParcaSatiri; dosyalar: readonly PpapDosyaOzeti[]; sorgu: Ozellikler['ppapSorgusu']; ilk: number | null; yetki: KmYetkisi }) {
  const [secili, seciliYaz] = useState<number | 'liste' | null>(ilk);
  const [yeni, yeniYaz] = useState(false);
  const telefon = useTelefon();
  const acik = secili === null && dosyalar.length === 1 ? dosyalar[0]!.id : secili;
  if (typeof acik === 'number') return <PpapKlasoru key={acik} id={acik} yetki={yetki} kapat={() => { seciliYaz('liste'); }} />;
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  const no = p.meta?.malzemeNo;
  return (
    <div className="tc-km1-sekme-ic">
      <Tablo etiket="PPAP dosyaları" sutunlar={telefon ? PPAP_SUTUNLARI : PPAP_MASAUSTU} arac={telefon ? undefined : PPAP_ARACI} satirlar={dosyalar} satirAnahtari={(d) => d.id} satirSec={(d) => { seciliYaz(d.id); }}
        kisa={(d, sutun) => ({ baslik: kisaParca(`PPAP-${String(d.id)}`, 'no'), rozet: sutun('durum'), satirlar: [[d.revizyon ? kisaParca(`Rev ${d.revizyon}`, 'rev') : null, kisaParca(`Seviye ${String(d.seviye)}`, 'seviye'), kisaParca(NEDEN_ADI[d.neden], 'neden')]] })}
        bosMesaj="Bu parçanın PPAP dosyası yok." />
      {yetki.yaz && no !== undefined && <span className="tc-km-u-sira"><Dugme simge="plus" onClick={() => { yeniYaz(true); }}>PPAP dosyası aç</Dugme></span>}
      {no !== undefined && <PpapAcPenceresi acik={yeni} malzemeNo={no} kapat={() => { yeniYaz(false); }} acildi={(id) => { seciliYaz(id); }} />}
    </div>
  );
}

function belgeBagi(b: BelgeKaydi): string {
  const g = b.bagli;
  if (!g) return '—';
  return [(KOL_AD as Record<string, string>)[g.col] ?? g.col, g.no ?? '', bagParcaNo(b)].filter(Boolean).join(' ');
}

const BELGE_SUTUNLARI: readonly Sutun<BelgeKaydi>[] = [
  { anahtar: 'belge', baslik: 'Belge', hucre: (b) => b.belgeNo || b.ad || '' },
  { anahtar: 'tur', baslik: 'Tür', hucre: (b) => b.tur ?? '' },
  { anahtar: 'kayit', baslik: 'Kayıt', hucre: belgeBagi },
  { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, hucre: (b) => trd(b.tarih) },
];

function Belgeler({ parca: p, kayitlarda, formlar, formAc, veri, yetki }: { parca: ParcaSatiri; kayitlarda: BelgeKaydi[]; formlar: readonly KaliteKaydi[]; formAc: (k: KaliteKaydi) => void; veri: KmVerisi; yetki: KmYetkisi }) {
  const [acik, acikYaz] = useState<BelgeKaydi | null>(null);
  return (
    <div className="tc-km1-sekme-ic">
      <p className="tc-km1-soluk">
        Parçaya ait malzeme, özel proses ve test belgeleri. Lot, muayene ve uygunsuzluk kayıtlarına eklenen belgeler ve fotoğraflar da burada listelenir.
      </p>
      <Ekler veri={veri} yetki={yetki} kol="parca" kimlik={p.meta?._id || parcaKimligi(p.no)} no={p.no} parcaNo={p.no} tur="Malzeme sertifikası" />
      {kayitlarda.length > 0 && (
        <>
          <h3 className="tc-km1-ara-baslik">Kayıtlara eklenmiş belgeler</h3>
          <Tablo etiket="Kayıtlara eklenmiş belgeler" sutunlar={BELGE_SUTUNLARI} satirlar={kayitlarda} satirAnahtari={(b) => b._id} satirSec={acikYaz} />
        </>
      )}
      {formlar.length > 0 && (
        <>
          <h3 className="tc-km1-ara-baslik">Formlar</h3>
          <Tablo etiket="Formlar" kisa={kayitKisa} sutunlar={KAYIT_SUTUNLARI.filter((s) => !['tur', 'parca', 'firma'].includes(s.anahtar))} satirlar={formlar} satirAnahtari={(k) => k.id} satirSec={formAc} />
        </>
      )}
      {acik && <BelgeGoruntule belge={acik} veri={veri} yetki={yetki} kapat={() => { acikYaz(null); }} />}
    </div>
  );
}
