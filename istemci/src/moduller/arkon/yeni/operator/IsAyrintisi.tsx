import { useId, useState } from 'react';
import { Dugme, FiltreCipleri, Pencere, Rozet, Sekmeler, Simge, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { IslerimSatiri, IsimOrtami } from '../../../../../../arkon/web/src/data/islerim.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { gorunenHal, kayitHali } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { durumAdi } from '../cekirdek/sabitler.ts';
import { eksikleGonderildi } from '../hazirlik/kurallar.ts';
import { AktifIs, type AktifIsBilgisi } from './AktifIs.tsx';
import { RotaSekmesi } from './RotaSekmesi.tsx';
import { BildirimSekmesi, type BildirimSekmesiBilgisi } from './BildirimSekmesi.tsx';
import { BenimIslerim, seritGerekir } from './BenimIslerim.tsx';
import { devamBilgisi, gelenParcaMetni, hazirlikMetni } from './kurallar.ts';
import { IsNo } from './IsNo.tsx';
import { BITEN_GRUBU, grupBasligi, isGrubu, isleriGrupla, makineyeGoreMi, type MakineGorunumu } from './is-gruplari.ts';
import { MakineSuzgeci } from './MakineSuzgeci.tsx';
import { IsimYokTusu } from './IsimYok.tsx';
import type { IsYeriBilgisi, KartEylemleri } from './Parcalar.tsx';
import type { Is, IsDurumu } from './tipler.ts';
import type { ListeSuzgeci } from './IsListesi.tsx';
import { useEmirRotalari } from './emir-rotalari.ts';
import './is-ayrintisi.css';

// 4240 a (kullanıcı kartı 06.12): terminalin satır başlıkları tek "İş ayrıntısı" penceresini kendi sekmesinde açar. Aktif iş (D2)
// ekrandaki işin salt okunur formudur. İşler (D1): istasyonun işleri tabloda, satıra dokunmak yalnız seçer; ekrandaki iş yalnız
// "Bu işe geç" ile ve bugünkü geçiş kuralıyla (çalışan iş varsa soru) değişir. Rota (D3, D4) emrin adımları; Bildirimler (D5) bugünkü
// Bilgiler penceresinin yerini alır. Pencere hiçbir şey yazmaz.
type RotaCevabi = AdimDurumuTerminalCevabi;
export type AyrintiSekmesi = 'aktif' | 'isler' | 'rota' | 'bildirim';

interface Satir { is: Is; i: number; sira: number | null }

const DURUM_TONU: Readonly<Record<IsDurumu, RozetTonu>> = {
  queued: 'pasif', setup: 'uyari', running: 'tamam', paused: 'uyari', stopped: 'hata', done: 'tamam',
};
const durumTonu = (s: string): RozetTonu => DURUM_TONU[s as IsDurumu] ?? 'pasif';
const terminYaz = (t: string | null | undefined): string | null => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t.split('-').reverse().join('.') : t || null);
const yok = <span className="tc-ay1-ia-yok" aria-label="Yok">—</span>;

// Rota sütunu: emrin biten adımı / adım sayısı; rotası okunmamış ya da TMI dışı işte boş kalır (sıfır uydurulmaz).
export const rotaOzeti = (r: RotaCevabi | null | undefined): string | null =>
  r && r.adimlar.length ? `${String(r.adimlar.filter((a) => a.statu === 'bitti').length)}/${String(r.adimlar.length)}` : null;

export function IsAyrintisi({ istasyon, isler, ekranda, siradaki, yer, rota, gec, kapat, onizleme, isimYok, benim, sekme, sekmeYaz, aktif, rotaIsi, bildirim, neden, makineler, eylemler }: {
  istasyon: string;
  sekme: AyrintiSekmesi;
  sekmeYaz: (s: AyrintiSekmesi) => void;
  // Aktif iş formunun verisi ve alt çubuğun bugünkü pencereleri (teknik resim, talimatlar, rota); pencere önce kapanır.
  aktif: { bilgi: AktifIsBilgisi; resim: () => void; talimat: () => void };
  // 4240 D3: Rota sekmesinde rotası gösterilen iş (isler sırası) ve ekrandaki emrin rota okuma hatası.
  rotaIsi: { secili: number; sec: (i: number) => void; ekranHatasi: boolean; malzeme?: boolean };
  // 4240 D5: ekrandaki işin bildirimleri ve bugünkü Bilgiler penceresinin öteki parçaları.
  bildirim: BildirimSekmesiBilgisi;
  isler: readonly Is[];
  ekranda: number;
  siradaki: string | undefined;
  yer: (i: number) => IsYeriBilgisi;
  makineler?: MakineGorunumu | undefined;
  // Seçilen iş buradan da başlar; kart listesiyle aynı kural ve aynı yol.
  eylemler?: Pick<KartEylemleri, 'dugme' | 'baslat'> | undefined;
  // Açık işin neden bu sırada olduğu; bilinmiyorsa null.
  neden: (i: number) => string | null;
  // Ekrandaki emrin rotası terminalde zaten okunmuştur; öteki emirler bilgi panelinin okuduğu uçtan pencere açıkken bir kez okunur.
  rota: { emirId: number | null; v: RotaCevabi | null };
  // Ekrandaki işi i yapar; bugünkü geçiş sorusu Operator'dadır. Pencere önce kapanır.
  gec: (i: number) => void;
  kapat: () => void;
  isimYok: () => void;
  // Önizlemede (salt okunur terminal) geçiş yoktur.
  onizleme: boolean;
  benim: { liste: readonly IslerimSatiri[]; ortam: IsimOrtami; gec: (s: IslerimSatiri) => void; suzgec: ListeSuzgeci; suzgecYaz: (s: ListeSuzgeci) => void };
}) {
  const [secili, seciliYaz] = useState<string | null>(null);
  const rotasi = useEmirRotalari(isler.map((x) => (x.empty ? null : tmiEmirId(x.pkg))), rota);
  const dolu = isler.map((is, i) => ({ is, i })).filter((x) => !x.is.empty);
  let n = 0;
  const satirlar: Satir[] = [
    ...dolu.filter((x) => x.is.state !== 'done').map((x) => ({ ...x, sira: ++n })),
    ...dolu.filter((x) => x.is.state === 'done').map((x) => ({ ...x, sira: null })),
  ];
  const secilen = satirlar.find((s) => siraAnahtari(s.is) === secili) ?? null;
  const gruplu = makineyeGoreMi(makineler) ? isleriGrupla(isler, (i) => yer(i).makine, makineler) : null;
  const gorunen = gruplu === null ? satirlar : gruplu.gruplar.flatMap((g) => g.siralar.map((i) => satirlar.find((s) => s.i === i)!));
  const nedenKimligi = useId();
  const gecilir = !onizleme && secilen !== null && secilen.i !== ekranda;
  const suzgecVar = seritGerekir(benim.liste, benim.ortam);
  const suzgec: ListeSuzgeci = suzgecVar ? benim.suzgec : 'istasyon';
  const acik = satirlar.filter((s) => s.sira !== null).length;

  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'sira', baslik: 'Sıra', mono: true, kartta: false, hucre: (s) => (s.sira === null ? yok : s.sira) },
    {
      anahtar: 'no', baslik: 'İş emri', kartTamSatir: true, hucre: (s) => {
        const k = siraAnahtari(s.is);
        return (
          <span className="tc-ay1-ia-no" data-ia-secili={k === secili || undefined}>
            <b className="tc-ay1-mono"><IsNo is={s.is} /></b>
            {s.i === ekranda ? <span className="tc-ay1-etiket tc-ay1-tcark-ekranda">Ekranda</span> : k === siradaki ? <span className="tc-ay1-etiket">Sıradaki</span> : null}
            {s.is.urgent ? <span className="tc-ay1-etiket" data-durum="durdu">Acil</span> : null}
            {/* 4212: sıra şeridi kalkınca (4637 F) eksikle gönderilen iş işaretini iş tablosunda taşır. */}
            {s.is.state !== 'done' && eksikleGonderildi(s.is.pkg) ? <span className="tc-ay1-etiket" data-durum="ayar">Eksikle gönderildi</span> : null}
            {k === secili ? <span className="tc-gizli-etiket"> · seçili</span> : null}
            {s.is.state !== 'done' && devamBilgisi(s.is.pkg) ? <span className="tc-ay1-etiket">{gelenParcaMetni(s.is.target)}</span> : null}
            {neden(s.i) === null ? null : <span className="tc-ay1-is-neden">{neden(s.i)}</span>}
          </span>
        );
      },
    },
    {
      anahtar: 'parca', baslik: 'Parça', hucre: (s) => (
        <span className="tc-ay1-ia-iki">
          <b>{s.is.part || '—'}</b>
          <small className="tc-ay1-mono">{[s.is.pkg?.partNo, s.is.pkg?.rev ? `Rev\u00a0${s.is.pkg.rev}` : null].filter(Boolean).join(' · ') || '—'}</small>
          {s.is.op ? <small className="tc-ay1-ia-op-alt">{s.is.op}</small> : null}
        </span>
      ),
    },
    { anahtar: 'op', baslik: 'Op', hucre: (s) => s.is.op || yok },
    { anahtar: 'proje', baslik: 'Proje', kirilmaz: true, kartta: false, hucre: (s) => s.is.pkg?.proje || yok },
    {
      anahtar: 'adet', baslik: 'Adet', hucre: (s) => (
        <span className="tc-ay1-ia-adet">
          <b className="tc-ay1-mono">{s.is.good} / {s.is.target}</b>
          <progress max={s.is.target > 0 ? s.is.target : 1} value={Math.min(s.is.good, s.is.target > 0 ? s.is.target : 0)} aria-label={`${s.is.no} ilerleme`} />
        </span>
      ),
    },
    { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <Rozet ton={durumTonu(kayitHali(s.is))}>{durumAdi(gorunenHal(s.is))}</Rozet> },
    { anahtar: 'termin', baslik: 'Termin', mono: true, kirilmaz: true, hucre: (s) => terminYaz(s.is.due) ?? yok },
    {
      anahtar: 'makine', baslik: 'Makine', kirilmaz: true, hucre: (s) => {
        const y = yer(s.i);
        return y.makine ? <span className="tc-ay1-mono" title={y.makineAd ?? undefined}>{y.makine}</span> : <span className="tc-ay1-ia-uyari">Seçilmedi</span>;
      },
    },
    {
      anahtar: 'hazirlik', baslik: 'Hazırlık', mono: true, kartta: false,
      hucre: (s) => (s.is.state === 'done' ? yok : hazirlikMetni(s.is) ?? yok),
    },
    { anahtar: 'rota', baslik: 'Rota', mono: true, kartta: false, hucre: (s) => rotaOzeti(rotasi(tmiEmirId(s.is.pkg))) ?? yok },
  ];

  const git = (f: () => void) => () => { kapat(); f(); };
  const aktifAlt = aktif.bilgi.is.empty ? null : (
    <>
      <Dugme tur="ikincil" simge="ruler" onClick={git(aktif.resim)}>Teknik resim</Dugme>
      <Dugme tur="ikincil" simge="flag" onClick={git(aktif.talimat)}>Talimatlar</Dugme>
      <Dugme tur="ikincil" simge="route" onClick={() => { rotaIsi.sec(ekranda); sekmeYaz('rota'); }}>Rotayı gör</Dugme>
    </>
  );
  const secilenEylem = secilen ? eylemler?.dugme(secilen.i) ?? null : null, baslatma = secilenEylem?.tur === 'baslat' ? secilenEylem : null;
  const islerAlt = sekme !== 'isler' || suzgec === 'benim' || onizleme ? null : (
    <>
      {/* Telefonda yazı yalnız düğme kapalıyken nedenini söyler ("Bir iş seç", "zaten ekranda"); seçili iş satırda işaretlidir (Arayüz bakışı 4240-D3). */}
      <span className="tc-ay1-ia-alt-yazi" id={nedenKimligi} role="status" data-neden={!secilen || secilen.i === ekranda || !!baslatma?.engel || undefined}>
        {secilen ? (
          <>
            <Simge ad="check" boyut="k" />
            <span className="tc-ay1-ia-alt-uzun">Seçili: <b className="tc-ay1-mono">{secilen.is.no}</b>{secilen.is.op ? ` · ${secilen.is.op}` : ''}{secilen.i === ekranda ? ' · zaten ekranda' : ''}{baslatma?.engel ? ` · ${baslatma.engel}` : ''}</span>
            {secilen.i === ekranda ? <span className="tc-ay1-ia-alt-kisa">Zaten ekranda</span> : baslatma?.engel ? <span className="tc-ay1-ia-alt-kisa">{baslatma.engel}</span> : null}
          </>
        ) : <span>Bir iş seç</span>}
      </span>
      <Dugme tur={baslatma ? 'ikincil' : 'birincil'} simge="chev-right" aria-describedby={nedenKimligi} disabled={!gecilir} onClick={() => { if (secilen && gecilir) { kapat(); gec(secilen.i); } }}>Bu işe geç</Dugme>
      {baslatma && secilen ? <Dugme tur="birincil" simge="play" aria-describedby={nedenKimligi} disabled={baslatma.engel !== null} onClick={() => { kapat(); eylemler?.baslat(secilen.i); }}>Başlat</Dugme> : null}
    </>
  );

  // Başlık ortak pencere başlığıyla aynı; istasyon kodu tireden bölünmez (sığmazsa bütün olarak alt satıra iner). Pencerenin adı aynı.
  const ust = (
    <header className="tc-pencere-ust">
      <h2 className="tc-pencere-baslik">İş ayrıntısı · <span className="tc-ay1-kod-butun">{istasyon}</span></h2>
      <button type="button" className="tc-pencere-kapat" onClick={kapat} aria-label="Kapat"><Simge ad="x" /></button>
    </header>
  );
  return (
    <Pencere acik kapat={kapat} baslik={`İş ayrıntısı · ${istasyon}`} tur="yan" ust={ust} alt={sekme === 'aktif' ? aktifAlt : islerAlt}>
      <div className="tc-ay1-ia" data-sekme={sekme}>
        <Sekmeler etiket="İş ayrıntısı bölümü" secili={sekme} sec={sekmeYaz}
          sekmeler={[
            { anahtar: 'aktif', baslik: 'Aktif iş', simge: 'clipboard-check' },
            { anahtar: 'isler', baslik: 'İşler', simge: 'list', sayi: acik },
            { anahtar: 'rota', baslik: 'Rota', simge: 'route' },
            { anahtar: 'bildirim', baslik: 'Bildirimler', simge: 'bell', sayi: bildirim.satirlar.length },
          ]} />
        {sekme === 'aktif' ? <AktifIs bilgi={aktif.bilgi} /> : null}
        {sekme === 'bildirim' ? <BildirimSekmesi bilgi={bildirim} kapat={kapat} /> : null}
        {sekme === 'rota' ? <RotaSekmesi bilgi={{ isler, ekranda, secili: rotaIsi.secili, sec: rotaIsi.sec, rotasi, ekranHatasi: rotaIsi.ekranHatasi, malzeme: rotaIsi.malzeme }} /> : null}
        {sekme === 'isler' && suzgecVar ? (
          // İkinci düzey sekme değil süzgeç çipi (Arayüz ön bakışı 4240-D2): üst sekmeyle karışmaz, 360'ta kesilmez.
          <FiltreCipleri etiket="İş listesi süzgeci" secili={suzgec} sec={benim.suzgecYaz}
            secenekler={[{ deger: 'istasyon', baslik: `Bu istasyon · ${String(acik)}`, simge: 'list' }, { deger: 'benim', baslik: `Benim işlerim · ${String(benim.liste.length)}`, simge: 'layers' }]} />
        ) : null}
        {sekme !== 'isler' ? null : suzgec === 'benim' ? <BenimIslerim liste={benim.liste} ortam={benim.ortam} gec={(s) => { kapat(); benim.gec(s); }} /> : (
          <>
            {onizleme ? null : <p className="tc-ay1-ia-ipucu"><Simge ad="eye" boyut="k" />Satıra dokun, seç; ekrandaki iş yalnız {eylemler ? '“Bu işe geç” ya da “Başlat”' : '“Bu işe geç”'} ile değişir.</p>}
            {gruplu ? <MakineSuzgeci gorunum={makineler!} gizli={gruplu.gizli} bos={!gruplu.gruplar.some((g) => g.anahtar !== BITEN_GRUBU)} /> : null}
            <Tablo<Satir>
              etiket={`${istasyon} işleri`}
              sutunlar={sutunlar}
              satirlar={gorunen}
              satirAnahtari={(s) => `${siraAnahtari(s.is)}:${String(s.i)}`}
              satirSec={(s) => seciliYaz(siraAnahtari(s.is))}
              bosMesaj="Bu istasyonda iş yok"
              grup={gruplu
                ? { yol: (s) => [isGrubu(s.is, yer(s.i).makine)], baslik: (yol) => grupBasligi(yol.at(-1)!, makineler!.makineler) }
                : { yol: (s) => (s.sira === null ? ['biten'] : []), baslik: () => 'Biten işler' }}
            />
          </>
        )}
        {sekme !== 'isler' || onizleme ? null : <IsimYokTusu ac={isimYok} />}
      </div>
    </Pencere>
  );
}
