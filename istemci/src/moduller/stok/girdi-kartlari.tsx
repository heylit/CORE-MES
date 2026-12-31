import { useEffect, useRef, type ReactNode } from 'react';
import type { GelecekSepetCevabi, IsMalzemeleriCevabi, IsMalzemesiIsteGovdesi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { birimliMiktar, istekDurumu } from './gorunum.ts';
import { acikIstek, eldekiMalzeme, isteMiktari, yerdenAlinacak } from './is-malzeme-durumu.ts';
import { depodanIsteIsi, isKalemi, isteYolla } from './iste-isi.ts';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';
import type { KontrolIsi } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { BURADA, EKSIK, girdiHali, ISTENDI, YOLDA } from './malzeme-isleri.ts';
import type { MalzemeKartiCizimi } from './MalzemeIsleri.tsx';
import { turSimgesi } from './malzeme-takibi.ts';
import { useStokKomutu } from './ortak.tsx';
import { Kalem } from './okut-parcalari.tsx';
import { adetMetni, adetSayisi, girdiOlcusu } from './parca-adedi.ts';
import { useIstasyonAdi } from './sepet-satirlari.tsx';
import { YolHucresi } from './SikSatir.tsx';
import { useIstekYolu } from './Takip.tsx';

type IsSatiri = IsMalzemeleriCevabi['isler'][number];
type IsMalzemesi = IsSatiri['malzemeler'][number];
// Terminalden gelinince eksik malzeme işaretlenir ve görünür alana kaydırılır.
export function IsMalzemesiSatiri({ istasyonId, is, m, secili }: { istasyonId: number; is: IsSatiri; m: IsSatiri['malzemeler'][number]; secili: boolean }) {
  const satir = useRef<HTMLLIElement | null>(null);
  useEffect(() => { if (secili) satir.current?.scrollIntoView?.({ block: 'center' }); }, [secili]);
  const yolu = useIstekYolu(m.istek !== null)(m.istek?.no);
  const olcu = girdiOlcusu(m);
  // 4562: terminal kartı. Ad solda, istasyondaki / gereken sağda büyük; tek durum satırı (emir, OP, yer); tek eylem.
  const yer = m.yerler.slice(0, 4).map((y) => `${y.konum} · ${adetSayisi(y.miktar, olcu)}`).join(', ');
  const verilen = m.emreVerilen === undefined ? '' : `, emre verilen ${adetMetni(m.emreVerilen, olcu)}`;
  const eldeki = m.emreVerilen === undefined ? m.istasyonda : eldekiMalzeme(m).toFixed(3);
  const yolda = m.eksik && Number(isteMiktari(m)) === 0;
  return (
    <li className="tc-stok-kart tc-stok-is-kart" data-eksik={m.eksik && !yolda ? '' : undefined} data-yolda={yolda ? '' : undefined} aria-current={secili ? 'true' : undefined} ref={satir}>
      <span className="tc-stok-kart-ust">
        <strong className="tc-stok-kart-ad">{m.ad ?? m.kod ?? `Malzeme #${m.malzemeId}`}</strong>
        <span className="tc-stok-kart-adet" aria-label={`İstasyonda ${adetMetni(m.istasyonda, olcu)}${verilen}, gereken ${adetMetni(m.gereken, olcu)}`}>
          {adetSayisi(eldeki, olcu)}<small>/{adetSayisi(m.gereken, olcu)}</small>
        </span>
      </span>
      <span className="tc-stok-kart-durum">
        {yolda ? <Rozet ton="bilgi">Yolda</Rozet> : m.eksik ? <Rozet ton="hata">Eksik</Rozet> : (m.emreVerilen === undefined || Number(m.istasyonda) > 0) && <Rozet ton="tamam">İstasyonda</Rozet>}
        {m.emreVerilen !== undefined && <Rozet ton="tamam">{Number(m.emreVerilen) < Number(m.gereken) ? `Emre verilen ${adetSayisi(m.emreVerilen, olcu)}` : 'Emre verildi'}</Rozet>}
        {/* 3987: önceki adımın parçası rotada hammaddenin adım statülü hâlidir; kart adı tek başına "hammadde istiyor" diye okunuyordu. */}
        {m.tasinan && <Rozet ton="bilgi" gorunum="cizgi">Önceki adımın parçası</Rozet>}
        <span className="tc-stok-mono">{is.emirNo} · OP {is.opNo}</span>
        {is.calisiyor && <span className="tc-stok-calisiyor" role="img" aria-label="Çalışıyor" title="Çalışıyor"><Simge ad="play" boyut="k" /></span>}
      </span>
      {m.tasinan && yer === '' && <span className="tc-stok-kart-durum">Önceki adımdan gelir; önceki istasyon bitirince Bana gelen'de görünür</span>}
      {(yer !== '' || (m.istek && !yolu) || m.yolda !== undefined) && (
        <span className="tc-stok-kart-durum">
          {yer !== '' && <span><Simge ad="pin" boyut="k" /> {yer}</span>}
          {m.yolda !== undefined && <span>Yolda {adetMetni(m.yolda, olcu)}</span>}
          {m.istek && !yolu && <span>İstek {m.istek.no} · {istekDurumu(m.istek).etiket}</span>}
        </span>
      )}
      {yolu && <YolHucresi t={yolu} />}
      <IsMalzemesiIste istasyonId={istasyonId} is={is} m={m} />
    </li>
  );
}

// Eksik malzemeyi iste (kart #1418): depodaysa eksik miktarla istek açılır, emrin rotasındaki başka istasyondaysa oradan alınır.
// Önceki adımın parçası depodan istenmez (sunucu reddeder): onda bulunduğu istasyondan, fason dönüşüyse mal kabulden alma düğmeleri çizilir.
function useGirdiIsteme(istasyonId: number, is: IsSatiri, m: IsMalzemesi) {
  const kartiSoyle = useAcilanKartBildirimi('geliyor');
  const buradaki = useIstasyonAdi(istasyonId);
  // Başka istasyondan alma teslim kaydıdır ve emrin kartını açabilir (2931 a); açılan kart cevapta gelir.
  const yolla = async (g: IsMalzemesiIsteGovdesi) => {
    const c = await isteYolla(g);
    kartiSoyle(c.acilanKartlar);
    return c;
  };
  const iste = useStokKomutu(yolla, 'Malzeme istendi.');
  const al = useStokKomutu(yolla, 'Malzeme teslim alındı.');
  // Yolda gelen eksiği kapatıyorsa istenecek ya da başka yerden alınacak bir şey yoktur (sunucu da reddeder).
  const yeter = Number(isteMiktari(m)) === 0;
  const istekAcik = m.istek !== null && acikIstek(m.istek.durum);
  // 3941: önceki adımın parçası depo tarafında yalnız mal kabulden (fason dönüşü) alınır; raf ya da üretim çıkışı sunucuda reddedilir.
  const kabul = m.yerler.find((y) => y.tur === 'kabul') ?? null;
  const istasyonlar = m.yerler.filter((y) => y.istasyonId !== null).slice(0, 4);
  const depodan = yeter || istekAcik || m.tasinan ? [] : [depodanIsteIsi(istasyonId, buradaki, is, m, (g) => iste.komut.mutateAsync(g))];
  const alma = (konumId: number, konum: string, buEmrin: boolean | null): KontrolIsi => {
    const miktar = yerdenAlinacak(m, konumId, buEmrin);
    return { ...isKalemi(is, m), anahtar: `y${konumId}-${String(buEmrin)}`, miktar: adetMetni(miktar, girdiOlcusu(m)), nereden: konum, nereye: buradaki,
      yaz: (kaynakKimligi) => al.komut.mutateAsync({ istasyonId, uretimEmriId: is.uretimEmriId, opNo: is.opNo, malzemeId: m.malzemeId, kaynakKonumId: konumId, buEmrin, beklenenMiktar: miktar, kaynakKimligi }) };
  };
  // 3919: fasondan dönen önceki adım parçası GKK'dan sonra mal kabuldedir; oradan statüsüyle alınır (sunucu yalnız mal kabulü kabul eder).
  const kabulden = !yeter && m.tasinan && kabul !== null ? alma(kabul.konumId, kabul.konum, null) : null;
  const istasyondan = yeter ? [] : istasyonlar.map((y) => ({ y, isi: alma(y.konumId, y.konum, y.buEmrin) }));
  const istekKontrolu = useKontrol({ baslik: 'Depodan istiyor musunuz?', dugme: 'İste', isler: depodan });
  const almaKontrolu = useKontrol({ baslik: 'Teslim alıyor musunuz?', dugme: 'Teslim al', isler: [...(kabulden ? [kabulden] : []), ...istasyondan.map((x) => x.isi)] });
  return {
    yeter, depodan: depodan[0] ?? null, kabulden, istasyondan, bekliyor: iste.komut.isPending || al.komut.isPending,
    isteSor: () => istekKontrolu.sor(), alSor: (isi: KontrolIsi) => almaKontrolu.sor([isi]), sorulan: Boolean(istekKontrolu.pencere ?? almaKontrolu.pencere),
    pencereler: <>{istekKontrolu.pencere}{almaKontrolu.pencere}{iste.onayPenceresi}{al.onayPenceresi}</>,
  };
}
const almaDugmeleri = (g: ReturnType<typeof useGirdiIsteme>): ReactNode => (
  <>
    {g.kabulden && <Dugme tur="birincil" simge="download" yukleniyor={g.bekliyor} onClick={() => g.alSor(g.kabulden!)}>{g.kabulden.nereden} yerinden al</Dugme>}
    {g.istasyondan.map(({ y, isi }) => (
      <Dugme key={isi.anahtar} tur="ikincil" simge="download" yukleniyor={g.bekliyor} onClick={() => g.alSor(isi)}>
        {y.konum} istasyonundan al · {y.buEmrin ? 'bu emrin' : 'emirsiz'}
      </Dugme>
    ))}
  </>
);
function IsMalzemesiIste({ istasyonId, is, m }: { istasyonId: number; is: IsSatiri; m: IsMalzemesi }) {
  const g = useGirdiIsteme(istasyonId, is, m);
  if (g.yeter && !g.sorulan) return null;
  return (
    <span className="tc-stok-eylem" role="group" aria-label="Malzemeyi iste">
      {g.depodan && <Dugme tur="birincil" simge="download" yukleniyor={g.bekliyor} onClick={g.isteSor}>Depodan iste</Dugme>}
      {almaDugmeleri(g)}
      {g.pencereler}
    </span>
  );
}

// Malzeme iste'de işin eksik girdisi tek satırdır: ne, hangi iş, kaç; başka istasyonda duran varsa oradan alma düğmesi altındadır.
export function EksikGirdi({ istasyonId, is, m }: { istasyonId: number; is: IsSatiri; m: IsMalzemesi }) {
  const g = useGirdiIsteme(istasyonId, is, m);
  const ad = m.ad ?? m.kod ?? `Malzeme #${m.malzemeId}`, alinir = g.kabulden !== null || g.istasyondan.length > 0;
  return (
    <li className="tc-okp-eksik">
      <Kalem simge={turSimgesi(m.tur)} ad={ad} alt={<>{is.calisiyor && <Simge ad="play" boyut="k" />}{is.urunAd ?? is.emirNo}, OP {is.opNo}</>}
        sag={g.depodan ? <Dugme tur="birincil" aria-label={`${ad}: ${g.depodan.miktar} iste`} yukleniyor={g.bekliyor} onClick={g.isteSor}>{g.depodan.miktar} iste</Dugme> : <b>{adetMetni(isteMiktari(m), girdiOlcusu(m))}</b>} />
      {m.tasinan && !alinir && <small>Önceki operasyonun parçası; istasyonu bitirince Gelen'de görünür.</small>}
      {m.yolda !== undefined && <small>{adetMetni(m.yolda, girdiOlcusu(m))} yolda, bu sayıya katılmadı.</small>}
      {alinir && <div className="tc-okp-yerler">{almaDugmeleri(g)}</div>}
      {g.pencereler}
    </li>
  );
}
export interface EksikKalem { anahtar: string; is: IsSatiri; m: IsMalzemesi }
// Çalışan işin eksiği başta; istenen, yolda olan ve gelenlerde bekleyen girdi eksik sayılmaz.
export function eksikGirdiler(isler: IsMalzemeleriCevabi['isler'], gelenler: readonly Teslim[], bekleyenler: GelecekSepetCevabi['satirlar']): EksikKalem[] {
  return isler.flatMap((is) => is.malzemeler.filter((m) => girdiHali(m, is.uretimEmriId, gelenler, bekleyenler).hal === 'eksik')
    .map((m) => ({ anahtar: `${is.uretimEmriId}-${is.opNo}-${m.malzemeId}`, is, m }))).sort((a, b) => Number(b.is.calisiyor) - Number(a.is.calisiyor));
}

export const isBilgisi = (id: number | null, x: { urunAd?: string | null | undefined; emirNo?: string | null | undefined }) => ({ isId: id, isAd: x.urunAd ?? null, isNo: x.emirNo ?? null });
const GIRDI_ROZETI = {
  tamam: { durum: BURADA, ton: 'tamam' }, istendi: { durum: ISTENDI, ton: 'uyari' }, yolda: { durum: YOLDA, ton: 'bilgi' }, eksik: { durum: EKSIK, ton: 'hata' },
} as const;
// İşlerin girdileri (kart #1289): bitmemiş her adımın girdisi adım bitene kadar durur. Gelen teslimin karşıladığı girdi ayrıca çizilmez.
export function girdiKartlari(isler: IsMalzemeleriCevabi['isler'], istasyonId: number, buradaki: string, gelenler: readonly Teslim[], bekleyenler: GelecekSepetCevabi['satirlar']): MalzemeKartiCizimi[] {
  return isler.flatMap((is) => is.malzemeler.flatMap((m): MalzemeKartiCizimi[] => {
    const { hal } = girdiHali(m, is.uretimEmriId, gelenler, bekleyenler);
    if (hal === 'gelende') return [];
    const isi = hal === 'eksik' && !m.tasinan ? depodanIsteIsi(istasyonId, buradaki, is, m) : null;
    return [{
      anahtar: `g${is.uretimEmriId}-${is.opNo}-${m.malzemeId}`, ...isBilgisi(is.uretimEmriId, is), yer: m.yerler[0]?.konum ?? '', ad: m.ad ?? m.kod ?? `Malzeme #${m.malzemeId}`,
      miktar: adetMetni(m.gereken, girdiOlcusu(m)), ...GIRDI_ROZETI[hal],
      eylem: isi === null ? null : 'iste', isi: isi === null || m.yolda === undefined ? isi : { ...isi, not: `Yolda ${birimliMiktar(m.yolda, m.birim)} daha var; bu sayıya katılmadı` },
      ciz: () => <IsMalzemesiSatiri istasyonId={istasyonId} is={is} m={m} secili={false} />,
    }];
  }));
}
