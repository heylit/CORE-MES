import { useEffect, useState, type ReactNode } from 'react';
import { emirDurumuGosterimi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { IsAcmaCevabi, IsAcmaEmri } from '#paylasilan/sozlesme/is-acma.ts';
import { AramaliSecim, Bant, BilgiListesi, DurumKutusu, GrupluSecim, Pencere, Secim, type SecimDugmesi } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { adetMetni, useIsAcmaAramasi, useIsAcmaDurumu, type IsAcmaTuru, type IsAcmaYuvalari } from './ortak.tsx';
import { ReworkAlani, ReworkKayitlari } from './ReworkAlani.tsx';
import { TelafiAlani } from './TelafiAlani.tsx';
import './is-acma.css';

const TURLER: readonly SecimDugmesi<IsAcmaTuru>[] = [
  { deger: 'yeni', baslik: 'Yeni emir', alt: 'Yeni ürün, yeni hammadde', simge: 'plus' },
  { deger: 'rework', baslik: 'Rework', alt: 'Hatalı parça yeniden işlenir', simge: 'wrench' },
  { deger: 'telafi', baslik: 'Telafi', alt: 'Hurdanın yerine yeni parça', simge: 'rotate' },
  { deger: 'ek', baslik: 'Ek adım', alt: 'Emre rotada olmayan operasyon', simge: 'layers' },
];
export const IS_ACMA_BASLIGI: Readonly<Record<IsAcmaTuru, string>> = {
  yeni: 'Yeni üretim emri', rework: 'Rework aç', telafi: 'Telafi emri aç', ek: 'Ek adım ekle',
};
const ARAMA_BEKLEMESI_MS = 250;
const durumMetni = (e: Pick<IsAcmaEmri, 'durum' | 'arsiv'>): string => (e.arsiv ? 'Arşivde' : emirDurumuGosterimi({ durum: e.durum }).etiket);
const secenek = (e: IsAcmaEmri) => ({
  deger: String(e.id), baslik: `${e.emirNo} · ${e.parcaNo} ${e.parcaAd}`,
  alt: [durumMetni(e), adetMetni(e.adet), e.ustEmirNo && `${e.ustEmirNo} partisi`, e.siparis && [e.siparis.no, e.siparis.musteri].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
});

function EmirSecimi({ secili, sec }: { secili: IsAcmaEmri | null; sec: (id: number) => void }) {
  const [yazilan, yazilanYaz] = useState('');
  const [aranan, arananYaz] = useState('');
  useEffect(() => {
    const sure = setTimeout(() => { arananYaz(yazilan.trim()); }, yazilan === '' ? 0 : ARAMA_BEKLEMESI_MS);
    return () => { clearTimeout(sure); };
  }, [yazilan]);
  const arama = useIsAcmaAramasi(aranan, true);
  const gelen = arama.data?.emirler ?? [];
  const gelenler = new Set(gelen.map((e) => String(e.id)));
  const bekliyor = arama.isPending || arama.isPlaceholderData || yazilan.trim() !== aranan;
  // Seçili emir aramanın dışında kalsa da düğmede adıyla durur; arama sonucuna karışmaz.
  const secenekler = [...(secili !== null && !gelenler.has(String(secili.id)) ? [secili] : []), ...gelen].map(secenek);
  return (
    <div className="tc-alan">
      <span className="tc-alan-etiket">Üretim emri</span>
      <AramaliSecim
        etiket="Üretim emri" deger={secili === null ? '' : String(secili.id)} secenekler={secenekler} sec={(v) => { sec(Number(v)); }}
        yerTutucu="Emir seçin" araYerTutucu="Emir no, malzeme ya da sipariş no" araDegisti={yazilanYaz} uyar={(v) => gelenler.has(v)}
        ek={arama.isError ? <p className="tc-ksecici-ipucu" role="alert">{hataIletisi(arama.error, 'Emirler alınamadı.')}</p>
          : bekliyor ? <p className="tc-ksecici-ipucu">Aranıyor…</p>
            : arama.data?.dahaVar === true ? <p className="tc-ksecici-ipucu">Daha çok emir var; aramayı daraltın.</p> : undefined}
      />
    </div>
  );
}

// Hatalı parçanın ayrıldığı parti sağlam partiyle karışmasın. Dar ekranda kutunun sonu kesilir; hâl bu yüzden adetten önce yazılır.
const partiHali = (d: IsAcmaCevabi, id: number): string | null => {
  const k = d.rework.kayitlar.find((x) => x.hedefEmir.id === id);
  return k === undefined ? null : k.karar === null ? 'hatalı, karar bekliyor' : 'hatalı, rework yapılacak';
};

// Bir işin alanı: emir seçilmeden, bölünmüş emirde parti seçilmeden ve kapalıysa nedeni yazılmadan form çizilmez.
function IsAlani({ tur, d, partiId, partiSec, ilkYer, alt, yuvalar, kapat, yazildi }: {
  tur: Exclude<IsAcmaTuru, 'yeni'>; d: IsAcmaCevabi; partiId: number | null; partiSec: (id: number | null) => void; ilkYer: number | null;
  alt: HTMLElement | null; yuvalar: IsAcmaYuvalari; kapat: () => void; yazildi: (dolu: boolean) => void;
}) {
  const parti = useIsAcmaDurumu(partiId);
  // Kayıttan sonra form boşalır.
  const yenile = () => { yazildi(false); yuvalar.yenile?.(); };
  const sar = (g: ReactNode) => <div className="tc-isa-alan" onChange={() => { yazildi(true); }}>{g}</div>;
  if (tur === 'telafi') return sar(<TelafiAlani emirId={d.emir.id} alt={alt} kapat={kapat} yenile={yenile} />);
  const secim = (x: IsAcmaCevabi) => (tur === 'rework' ? x.rework : x.ekAdim);
  const partiSorulur = secim(d).yol === 'parti';
  const hedef = partiSorulur ? parti.data ?? null : d;
  let govde: ReactNode = null;
  if (partiSorulur && partiId === null) govde = null;
  else if (hedef === null) govde = parti.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(parti.error, 'Parti alınamadı.')} yenile={() => { void parti.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />;
  else if (tur === 'rework') govde = <ReworkAlani key={hedef.emir.id} d={hedef} alt={alt} kapat={kapat} yenile={yenile} />;
  else if (hedef.ekAdim.yol !== 'form') govde = <Bant ton="uyari" rol="note">{hedef.ekAdim.engel ?? 'Partinin partileri var; ek adım en alttaki partiye eklenir.'}</Bant>;
  else govde = yuvalar.ekAdim?.({ emirId: hedef.emir.id, ilkYer, alt, kapat }) ?? null;
  return (
    <>
      {tur === 'rework' && <ReworkKayitlari kayitlar={d.rework.kayitlar} yuvalar={yuvalar} />}
      {partiSorulur && (
        <p className="tc-emir-not">
          {tur === 'rework' ? 'Emir partilere bölünmüş; rework hangi partiye açılacaksa onu seçin.' : 'Emirden ayrılmış parça var; ana emre ek adım eklenmez, adım seçtiğiniz partiye girer.'}
        </p>
      )}
      {partiSorulur && (
        <Secim
          etiket="Parti" required bosSecenek="Seçin" value={partiId === null ? '' : String(partiId)}
          secenekler={d.partiler.map((p) => ({ deger: String(p.id), baslik: `${p.emirNo} · ${partiHali(d, p.id) ?? emirDurumuGosterimi({ durum: p.durum }).etiket} · ${adetMetni(p.adet)}` }))}
          onChange={(o) => { partiSec(o.target.value === '' ? null : Number(o.target.value)); }}
        />
      )}
      {govde !== null && sar(govde)}
    </>
  );
}

// Yeni emir, rework, telafi ve ek adımın tek penceresi. Son üçü var olan bir emre bağlı açılır; hangi emirde neyin açıldığını ve açılmayanın
// nedenini sunucu söyler. Bir işte yazılan, öteki işe geçilince silinmez: açılan alan pencere kapanana dek gizli kalır.
export function IsAcmaPenceresi({ ilk, emirId = null, ilkYer = null, turler, yuvalar, kapat }: {
  ilk: IsAcmaTuru | null; emirId?: number | null; ilkYer?: number | null; turler: readonly IsAcmaTuru[]; yuvalar: IsAcmaYuvalari; kapat: () => void;
}) {
  const acilis = ilk ?? (turler.length === 1 ? turler[0]! : null);
  const [tur, turYaz] = useState<IsAcmaTuru | null>(acilis);
  const [acilan, acilanYaz] = useState<ReadonlySet<IsAcmaTuru>>(() => new Set(acilis === null ? [] : [acilis]));
  const [secilen, secilenYaz] = useState<number | null>(emirId);
  const [partiId, partiYaz] = useState<number | null>(null);
  const [alt, altYaz] = useState<HTMLElement | null>(null);
  // Form emre ve partiye bağlıdır: değişince yazılan taşınmaz, silindiği söylenir. Telafi formu partiye bağlı değildir.
  const [yazilan, yazilanYaz] = useState<ReadonlySet<IsAcmaTuru>>(new Set());
  const [silinen, silinenYaz] = useState<string | null>(null);
  const durum = useIsAcmaDurumu(secilen);
  const d = durum.data;
  const turSec = (t: IsAcmaTuru) => { turYaz(t); acilanYaz((o) => new Set(o).add(t)); };
  const partiNo = (id: number | null) => d?.partiler.find((p) => p.id === id)?.emirNo;
  const formSil = (no: string, silinenler: readonly IsAcmaTuru[]) => {
    silinenYaz(silinenler.some((t) => yazilan.has(t)) ? no : null);
    yazilanYaz(new Set([...yazilan].filter((t) => !silinenler.includes(t))));
  };
  const partiSec = (id: number | null) => { formSil(partiNo(partiId) ?? '', ['rework', 'ek']); partiYaz(id); };
  const emirde = tur !== null && tur !== 'yeni';
  return (
    <Pencere acik tur="yan" formlu simge={TURLER.find((t) => t.deger === tur)?.simge ?? 'plus'} baslik={tur === null ? 'Emre iş ekle' : IS_ACMA_BASLIGI[tur]} kapat={kapat} alt={emirde ? <div ref={altYaz} className="tc-isa-alt" /> : undefined}>
      <div className="tc-isa">
        {/* İş seçilince şerit tek satıra iner: yer forma kalır, iş yine tek dokunuşla değişir. */}
        <div className="tc-isa-serit" data-secili={tur === null ? undefined : ''}>
          <GrupluSecim etiket="Ne açılacak" secili={tur} sec={turSec} gruplar={[{ anahtar: 'tur', baslik: 'Ne açılacak', secenekler: TURLER.filter((t) => turler.includes(t.deger)) }]} />
        </div>
        {acilan.has('yeni') && <div className="tc-isa-yeni" hidden={tur !== 'yeni'}>{yuvalar.yeniEmir?.(kapat)}</div>}
        <div className="tc-isa-emir" hidden={!emirde}>
          <EmirSecimi secili={d?.emir ?? null} sec={(id) => {
            if (id === secilen) return;
            if (d !== undefined) formSil(partiNo(partiId) ?? d.emir.emirNo, ['rework', 'telafi', 'ek']);
            secilenYaz(id); partiYaz(null);
          }} />
          {silinen !== null && <p className="tc-emir-not" role="status">{silinen} için yazdıklarınız silindi.</p>}
          {durum.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(durum.error, 'Emir alınamadı.')} yenile={() => { void durum.refetch(); }} />}
          {secilen !== null && durum.isPending && <DurumKutusu durum="yukleniyor" />}
          {d !== undefined && (
            <>
              <BilgiListesi satirlar={[
                ['Durum', durumMetni(d.emir)],
                ['Malzeme', `${d.emir.parcaNo} ${d.emir.parcaAd}, ${adetMetni(d.emir.adet)}`],
                ...(d.emir.siparis === null ? [] : [['Sipariş', [d.emir.siparis.no, d.emir.siparis.musteri].filter(Boolean).join(' · ')] as const]),
              ]} />
              {(['rework', 'telafi', 'ek'] as const).filter((t) => acilan.has(t)).map((t) => (
                <div key={`${t}-${String(d.emir.id)}`} className="tc-isa-alan" hidden={tur !== t} role="group" aria-label={IS_ACMA_BASLIGI[t]}>
                  <IsAlani
                    tur={t} d={d} partiId={partiId} partiSec={partiSec} ilkYer={d.emir.id === emirId ? ilkYer : null}
                    alt={tur === t ? alt : null} yuvalar={yuvalar} kapat={kapat}
                    yazildi={(dolu) => { yazilanYaz((o) => (o.has(t) === dolu ? o : new Set(dolu ? [...o, t] : [...o].filter((x) => x !== t)))); if (dolu) silinenYaz(null); }}
                  />
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </Pencere>
  );
}
