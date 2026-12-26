import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DisFirmaIsi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import type { Harita as HaritaVerisi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, DurumRozeti, FiltreCipleri, Girdi, KuyrukKarti, Pencere, Rozet, Simge, useTelefon } from '../../ortak/arayuz/index.ts';
import { Harita, SOKAK_OLCEGI, type CevreVerisi, type HaritaGorunumu, type HaritaKolu, type Konum } from '../../ortak/harita/Harita.tsx';
import { useHarita } from '../../ortak/harita/veri.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { sayiMetni } from './kurallar.ts';
import {
  FABRIKA_GIRIS_OLCEGI, ayniYerde, disDurumu, disaridakiMiktar, fabrikayaOdakli, firmaAra, firmalariBirlestir, gecikme, gunAy, isMiktari, listeSirasi, rolAdi, suzgectenGecer, yerlestir, yerliMi,
  type Firma, type Kutu, type Suzgec, type Yerlesim, type YerliFirma,
} from './turkiye-kurallar.ts';
import turkiyeHam from '../../ortak/harita/turkiye.json';
import { useDisFirmalar, useFirmaHaritasi } from './veri.ts';
import './turkiye.css';

const cevre: CevreVerisi = turkiyeHam;
const TURKIYE: Konum[] = [[25.9, 36.1], [44.7, 41.9]];
const EN_KUCUK_OLCEK = 0.17;
const FIRMA_OLCEGI = 6;
// Sokak paketi yoksa ya da kişi Sevkiyat'ı okumuyorsa zemin yalnız il sınırlarıdır.
const SOKAKSIZ: HaritaVerisi = {
  sinir: [25.6, 35.8, 44.9, 42.2], olcek: 1, kentsel: [], sanayi: [], yesil: [], su: [], havalimani: [], demiryolu: [], araSokaklar: [], yerler: [],
  yolSinir: [25.6, 35.8, 44.9, 42.2], yolOlcek: 1, yolSiniflari: [], kenarSinifi: [], geometriBaslangici: [], geometriUzunlugu: [], geometri: [],
};
const BOS_YERLESIM: Yerlesim = { kutular: [], isaretler: [], iller: [] };
const LISTE_SINIRI = 60;
const SUZGECLER = [['fason', 'Fason'], ['musteri', 'Müşteri'], ['tedarikci', 'Tedarikçi']] as const;
const YER_ADI = { firmada: 'firmada', yolda: 'yolda', gidecek: 'gidecek' } as const;

function DisIs({ is: i, emirAcar }: { is: DisFirmaIsi; emirAcar: boolean }) {
  const adim = i.adim === null ? null : `${i.opNo === null ? '' : `OP ${String(i.opNo)} `}${i.adim}`;
  const tarih = i.tarih === null ? null : `${i.tur === 'fason' ? 'dönüş' : 'sevk'} ${gunAy(i.tarih)}`;
  const alt = [adim, tarih].filter(Boolean).join(' · ');
  return (
    <li>
      <span>
        {i.uretimEmriId === null ? 'Emri bilinmeyen parça' : emirAcar
          ? <Link to={`/uretim-emirleri/${String(i.uretimEmriId)}`}>{i.emirNo ?? `Emir ${String(i.uretimEmriId)}`}</Link>
          : <b>{i.emirNo ?? `Emir ${String(i.uretimEmriId)}`}</b>}
        {i.malzeme !== null && ` · ${i.malzeme}`}
      </span>
      {alt !== '' && <span className="tc-atolye-ipucu">{alt}</span>}
      <Rozet ton={i.yer === 'gidecek' ? 'bilgi' : i.gecikme === null ? 'tamam' : 'hata'}>
        {isMiktari(i)} {YER_ADI[i.yer]}{i.gecikme !== null && ` · ${String(i.gecikme)} gün geç`}
      </Rozet>
    </li>
  );
}

// Telefonda kart penceredir: ad ve kapatma pencerenin başlığındadır. sagda: seçilen kutu haritanın solundaysa kart onu örtmesin.
function FirmaKarti({ firma: f, kapat, pencerede, sagda }: { firma: Firma; kapat: () => void; pencerede: boolean; sagda: boolean }) {
  const yetki = useYetki();
  const durum = disDurumu(f);
  const fason = f.isler.filter((i) => i.tur === 'fason'), sevk = f.isler.filter((i) => i.tur === 'sevkiyat');
  const yer = [f.ilce, f.il].filter(Boolean).join(', ');
  const yerNotu = f.yurtDisi ? 'Yurt dışı' : f.yaklasik ? 'yaklaşık yer, kartında koordinat yok' : f.enlem === null ? 'haritada yeri yok' : '';
  const bolum = (baslik: string, isler: readonly DisFirmaIsi[]) => isler.length > 0 && (
    <section aria-label={baslik}>
      <h4>{baslik}</h4>
      <ul className="tc-turkiye-isler">
        {isler.map((i, sira) => <DisIs key={`${i.yer}-${String(i.uretimEmriId)}-${String(i.opNo)}-${String(sira)}`} is={i} emirAcar={yetki.var('sayfa.uretim-emirleri')} />)}
      </ul>
    </section>
  );
  return (
    <section className="tc-atolye-kart tc-turkiye-kart" aria-label={`${f.ad} firma kartı`} data-sagda={sagda || undefined}>
      <header className="tc-atolye-kart-ust">
        <Simge ad={f.fason ? 'truck' : 'building'} />
        <div>
          <p className="tc-atolye-ust-baslik">{rolAdi(f)}</p>
          <div className="tc-atolye-kart-kod">{!pencerede && <h3>{f.ad}</h3>}{durum && <DurumRozeti durum={durum.durum}>{durum.metin}</DurumRozeti>}</div>
        </div>
        {!pencerede && <Dugme simge="x" aria-label="Kartı kapat" onClick={kapat} />}
      </header>
      {(yer !== '' || yerNotu !== '') && <p className="tc-atolye-ipucu">{[yer, yerNotu].filter(Boolean).join(' · ')}</p>}
      {f.isler.length === 0 && <p className="tc-atolye-ipucu">Şu an dışarıda işi yok.</p>}
      {bolum('Fasondaki işler', fason)}
      {bolum('Müşteriye giden', sevk)}
      <div className="tc-atolye-kart-eylem">
        {yetki.var('sayfa.musteri-tedarikci') && <Link className="tc-dugme" to={`/musteri-tedarikci?firma=${String(f.id)}`}>Firma kartını aç</Link>}
        {fason.length > 0 && yetki.var('sayfa.stok') && <Link className="tc-dugme" to="/stok/depo?tur=fason">Stokta gör</Link>}
      </div>
    </section>
  );
}

// Firmanın işaretinden kutusunun en yakın kenarına çizgi.
function cizgi(k: Kutu, x: number, y: number) {
  return { x1: x, y1: y, x2: Math.min(Math.max(x, k.sol + 6), k.sol + k.en - 6), y2: Math.min(Math.max(y, k.ust + 4), k.ust + k.boy - 4) };
}

// 4707: firmalar kendi adresinde, dışarıda işi olan adlı kutudur. Kendi fabrikamıza yaklaşınca ya da basınca fabrika haritası açılır.
export function TurkiyeHaritasi({ fabrikayaGir }: { fabrikayaGir: () => void }) {
  const yetki = useYetki();
  const telefon = useTelefon();
  const harita = useHarita(yetki.var('sevkiyat.oku'));
  const kayitli = useFirmaHaritasi();
  const disarida = useDisFirmalar();
  const kol = useRef<HaritaKolu>(null);
  const katman = useRef<HTMLDivElement>(null);
  const [gorunum, gorunumYaz] = useState<HaritaGorunumu | null>(null);
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  const [secili, seciliYaz] = useState<number | null>(null);
  // idler null: süzgeçten geçen bütün firmalar.
  const [liste, listeYaz] = useState<{ baslik: string; idler: readonly number[] | null } | null>(null);
  const [ara, araYaz] = useState('');

  const fabrika = disarida.data?.fabrika ?? null;
  const tum = useMemo(() => firmalariBirlestir(kayitli.data?.firmalar ?? [], disarida.data?.firmalar ?? [], cevre.iller), [kayitli.data, disarida.data]);
  const suzulen = useMemo(() => tum.filter((f) => suzgectenGecer(f, suzgec)), [tum, suzgec]);
  const yerli = useMemo(() => suzulen.filter(yerliMi), [suzulen]);
  const yurtDisi = suzulen.filter((f) => f.yurtDisi), konumsuz = suzulen.filter((f) => !f.yurtDisi && !yerliMi(f));
  const { kutular, isaretler, iller } = useMemo(() => {
    if (gorunum === null) return BOS_YERLESIM;
    const yazi = Math.max(1, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16);
    return yerlestir(gorunum, yerli, fabrika, cevre.iller, yazi);
  }, [gorunum, yerli, fabrika]);

  const odakli = gorunum !== null && fabrika !== null && fabrikayaOdakli(gorunum, fabrika);
  useEffect(() => { if (odakli) fabrikayaGir(); }, [odakli, fabrikayaGir]);

  const cizilir = gorunum !== null;
  // Kutu haritanın üstündedir; imleç kutudayken de tekerlek haritayı yakınlaştırır.
  useEffect(() => {
    const k = katman.current;
    if (k === null) return undefined;
    const ilet = (o: WheelEvent) => {
      o.preventDefault();
      k.parentElement?.querySelector('canvas')?.dispatchEvent(new WheelEvent('wheel', { deltaY: o.deltaY, clientX: o.clientX, clientY: o.clientY, cancelable: true }));
    };
    k.addEventListener('wheel', ilet, { passive: false });
    return () => { k.removeEventListener('wheel', ilet); };
  }, [cizilir]);

  // Yer hesaptan gelir, stil sayfasına değişkenle verilir (satır içi stil yok).
  useLayoutEffect(() => {
    katman.current?.querySelectorAll<HTMLElement>('[data-x]').forEach((el) => {
      el.style.setProperty('--tc-turkiye-x', `${el.dataset.x ?? '0'}px`);
      el.style.setProperty('--tc-turkiye-y', `${el.dataset.y ?? '0'}px`);
      if (el.dataset.en !== undefined) el.style.setProperty('--tc-turkiye-en', `${el.dataset.en}px`);
    });
  }, [gorunum, kutular, isaretler, iller, fabrika]);

  const listeAc = (baslik: string, idler: readonly number[] | null) => { araYaz(''); seciliYaz(null); listeYaz({ baslik, idler }); };
  const ac = (u: readonly YerliFirma[], baslik: string) => {
    if (u.length === 1) { listeYaz(null); seciliYaz(u[0]!.id); return; }
    if (ayniYerde(u)) { listeAc(baslik, u.map((f) => f.id)); return; }
    seciliYaz(null);
    kol.current?.sigdir(u.map((f) => [f.boylam, f.enlem]));
  };
  const goster = (f: Firma) => {
    listeYaz(null);
    seciliYaz(f.id);
    // Fabrikanın yanındaki firmaya bakmak fabrikaya girmek değildir.
    if (yerliMi(f)) kol.current?.ortala(f.boylam, f.enlem, Math.min(FABRIKA_GIRIS_OLCEGI / 2, Math.max(FIRMA_OLCEGI, gorunum?.olcek ?? 0)));
  };

  if (harita.isLoading) return <DurumKutusu durum="yukleniyor" />;

  const seciliFirma = tum.find((f) => f.id === secili);
  const solda = gorunum !== null && seciliFirma !== undefined && yerliMi(seciliFirma) && gorunum.x(seciliFirma.boylam) < gorunum.en / 2;
  const kart = seciliFirma && <FirmaKarti firma={seciliFirma} kapat={() => seciliYaz(null)} pencerede={telefon} sagda={!telefon && solda} />;
  const kaynak = liste?.idler ? tum.filter((f) => liste.idler!.includes(f.id)) : suzulen;
  const listelenen = kaynak.filter((f) => firmaAra(f, ara)).sort(listeSirasi);
  const eksikYerler = (
    <>
      {konumsuz.length > 0 && <Dugme simge="pin" onClick={() => listeAc('Konumu olmayan firmalar', konumsuz.map((f) => f.id))}>Konumu yok {sayiMetni(konumsuz.length)}</Dugme>}
      {yurtDisi.length > 0 && <Dugme simge="list" onClick={() => listeAc('Yurt dışı', yurtDisi.map((f) => f.id))}>Yurt dışı {sayiMetni(yurtDisi.length)}</Dugme>}
    </>
  );
  const listeIci = liste && (
    <div className="tc-turkiye-liste-ic">
      <Girdi etiket="Firma ara" type="search" placeholder="Firma, il, emir, işlem" value={ara} onChange={(o) => araYaz(o.target.value)} />
      {telefon && liste.idler === null && <div className="tc-turkiye-ust-sag">{eksikYerler}</div>}
      <p className="tc-atolye-ipucu">{sayiMetni(listelenen.length)} firma{listelenen.length > LISTE_SINIRI && `; ilk ${String(LISTE_SINIRI)} tanesi görünür, aramayla daraltın`}</p>
      {listelenen.slice(0, LISTE_SINIRI).map((f) => {
        const d = disDurumu(f), miktar = disaridakiMiktar(f.isler), adimlar = [...new Set(f.isler.flatMap((i) => (i.adim === null ? [] : [i.adim])))];
        return (
          <KuyrukKarti key={f.id} no={[f.ilce, f.il].filter(Boolean).join(', ') || 'İli yazılmamış'} parca={f.ad} adet={miktar} ayrinti={adimlar.length > 0 ? adimlar : [rolAdi(f)]}
            durum={d?.durum ?? 'sirada'} durumMetni={d?.metin ?? 'Dışarıda işi yok'} secili={secili === f.id} sec={() => goster(f)} />
        );
      })}
    </div>
  );

  return (
    <div className="tc-turkiye">
      <div className="tc-turkiye-ust">
        <FiltreCipleri<Suzgec> etiket="Haritada göster" secili={suzgec} sec={suzgecYaz} secenekler={[
          { deger: 'hepsi', baslik: `Hepsi ${sayiMetni(tum.length)}` },
          { deger: 'isli', baslik: `Dışarıda işi olan ${sayiMetni(tum.filter((f) => f.isler.length > 0).length)}` },
          ...SUZGECLER.map(([deger, baslik]) => ({ deger, baslik })),
        ]} />
        <div className="tc-turkiye-ust-sag">
          {!telefon && eksikYerler}
          <Dugme simge="list" aria-pressed={liste?.idler === null} onClick={() => { if (liste?.idler === null) listeYaz(null); else listeAc('Firmalar', null); }}>Firma listesi</Dugme>
        </div>
      </div>
      {kayitli.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(kayitli.error, 'Firmaların yeri alınamadı')} yenile={() => { void kayitli.refetch(); }} />}
      {disarida.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(disarida.error, 'Dışarıdaki işler alınamadı')} yenile={() => { void disarida.refetch(); }} />}
      <div className="tc-turkiye-alan">
        <Harita ref={kol} harita={harita.data ?? SOKAKSIZ} trafik={null} cizgiler={[]} isaretler={[]} noktalar={[]} fabrika={null}
          cevre={cevre} enKucukOlcek={EN_KUCUK_OLCEK} ilkNoktalar={TURKIYE} onGorunum={gorunumYaz}
          etiket="Türkiye haritası: sürükleyerek kaydırın, tekerlek ya da iki parmakla yakınlaştırın; ok tuşları ve + / − da çalışır" />
        {gorunum !== null && (
          <div className="tc-turkiye-katman" ref={katman}>
            <svg aria-hidden="true">
              {kutular.flatMap((k) => k.uyeler.map((f) => {
                const i = isaretler.find((q) => q.uyeler.includes(f));
                return i && <line key={`${k.anahtar}:${String(f.id)}`} {...cizgi(k, i.x, i.y)} />;
              }))}
            </svg>
            {iller.map((i) => <span key={i.ad} className="tc-turkiye-il" data-x={i.x} data-y={i.y}>{i.ad}</span>)}
            {isaretler.map((n) => {
              const ad = n.uyeler.length > 1 ? `Burada ${String(n.uyeler.length)} firma` : n.uyeler[0]!.ad;
              return (
                <button key={n.uyeler[0]!.id} type="button" className="tc-turkiye-isaret" data-x={n.x} data-y={n.y} aria-label={ad} title={ad} onClick={() => ac(n.uyeler, ad)}
                  data-isli={n.uyeler.some((f) => f.isler.length > 0) || undefined} data-gec={n.uyeler.some((f) => gecikme(f) > 0) || undefined} data-coklu={n.uyeler.length > 1 || undefined}>
                  {n.uyeler.length > 1 && n.uyeler.length}
                </button>
              );
            })}
            {kutular.map((k) => (
              <button key={k.anahtar} type="button" className="tc-turkiye-kutu" data-durum={k.durum} data-yaklasik={k.yaklasik || undefined} aria-pressed={k.uyeler.length === 1 && k.uyeler[0]!.id === secili}
                data-x={k.sol} data-y={k.ust} data-en={k.en} onClick={() => ac(k.uyeler, k.baslik)}>
                <b>{k.baslik}</b>{k.alt !== '' && <small>{k.alt}</small>}
              </button>
            ))}
            {fabrika !== null && (
              <button type="button" className="tc-turkiye-fabrika" data-x={gorunum.x(fabrika.boylam)} data-y={gorunum.y(fabrika.enlem)} title="Fabrika haritasını aç" aria-label="Fabrikamız: fabrika haritasını aç" onClick={fabrikayaGir}>
                <Simge ad="home" boyut="k" /><b>Fabrikamız</b>
              </button>
            )}
          </div>
        )}
        <div className="tc-turkiye-arac">
          <Dugme className="tc-turkiye-genis" simge="zin" aria-label="Yakınlaştır" onClick={() => kol.current?.yakinlastir(1.6)} />
          <Dugme className="tc-turkiye-genis" simge="zout" aria-label="Uzaklaştır" onClick={() => kol.current?.yakinlastir(1 / 1.6)} />
          <Dugme simge="fit" aria-label="Türkiye'nin tamamı" title="Türkiye'nin tamamı" onClick={() => kol.current?.sigdir(TURKIYE)} />
        </div>
        {!telefon && kart}
        {!telefon && liste && (
          <aside className="tc-turkiye-liste" aria-label={liste.baslik}>
            <header><h3>{liste.baslik}</h3><Dugme simge="x" aria-label="Listeyi kapat" onClick={() => listeYaz(null)} /></header>
            {listeIci}
          </aside>
        )}
      </div>
      <div className="tc-turkiye-lejant">
        <span><i data-tur="sayi">12</i>firma sayısı</span>
        <span><i data-tur="kutu" />dışarıda işi olan</span>
        <span><i data-tur="kesik" />yaklaşık yer</span>
        {harita.data && (gorunum?.olcek ?? 0) >= SOKAK_OLCEGI && <span>© OpenStreetMap katkıcıları</span>}
      </div>
      {telefon && seciliFirma && <Pencere acik kapat={() => seciliYaz(null)} baslik={seciliFirma.ad}><div className="tc-turkiye-pencere">{kart}</div></Pencere>}
      {telefon && liste && <Pencere acik kapat={() => listeYaz(null)} baslik={liste.baslik}><div className="tc-turkiye-pencere">{listeIci}</div></Pencere>}
    </div>
  );
}
