import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { IsTakibiCevabi, TakipAdimi, TakipIsi, TakipSutunu } from '#paylasilan/sozlesme/is-takibi.ts';
import { AramaKutusu, Dugme, DurumKutusu, FiltreCipleri, Pencere, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { adimMalzemesiniIste, IstasyonSepetleri } from '../../baglanti.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { EylemDugmesi, IsDurumu, type Yap } from './eylem.tsx';
import { IsAyrintisi } from './IsAyrintisi.tsx';
import {
  SUTUNDA_ILK, SUTUNLAR, SUTUN_ADLARI, adetMetni, aramayaUyar, eksikHazirlik, kapsamdaMi, malzemeSozu, yapilacakToplami, yapilacakVarMi, type Kapsam, type Yapilacak,
} from './kurallar.ts';
import { IS_TAKIBI } from './veri.ts';
import './takip.css';

// 4705: işlerin dört sütunlu panosu. Sayfadan bağımsız parça: veri ve süzgeç dışarıdan gelir, başlık ve kabuk çizmez. Yeni yazma yolu yok:
// malzeme eylemleri var olan pencereleri, iş eylemi Üretim Terminali'ni açar.
// Hedefin ne kadarı bitti, elde ve yolda: tek çubukta. Sıra biten, hatalı, elde, yolda; boş kalan kısım eksiktir.
function IsCubugu({ s }: { s: TakipIsi }) {
  const elde = Math.min(s.malzeme?.elde ?? 0, s.kalan);
  const yolda = Math.min(s.malzeme?.gelecek ?? 0, s.kalan - elde);
  let x = 0;
  const parcalar = ([['biten', s.biten], ['hatali', s.hatali], ['elde', elde], ['yolda', yolda]] as const).map(([p, a]) => {
    const w = (a / Math.max(1, s.hedef)) * 100;
    const r = <rect key={p} data-p={p} x={`${String(x)}%`} width={`${String(w)}%`} height="100%" />;
    x += w;
    return r;
  });
  const malzeme = s.malzeme?.elde == null ? '' : `, ${sayi(elde)} elde, ${sayi(yolda)} yolda`;
  return <svg className="tc-it-cubuk" role="img" aria-label={`${sayi(s.hedef)} adedin ${sayi(s.biten)} adedi bitti${malzeme}`} preserveAspectRatio="none"><rect width="100%" height="100%" />{parcalar}</svg>;
}

function Ilerleyis({ s }: { s: TakipIsi }) {
  const soz = malzemeSozu(s);
  const m = s.malzeme;
  return (
    <span className="tc-it-ilerleyis">
      <span className="tc-it-ust">
        <span><b>{sayi(s.biten)}</b> / {sayi(s.hedef)}</span>
        {soz === null ? null : <small data-ton={soz.ton ?? undefined}>{soz.simge === null ? null : <Simge ad={soz.simge} boyut="k" />}{soz.metin}</small>}
      </span>
      <IsCubugu s={s} />
      <span className="tc-it-alt">
        {m !== null && m.durum === 'okundu' ? <span data-p="elde">Elde <b>{adetMetni(m.elde)}</b></span> : null}
        {(m?.gelecek ?? 0) > 0 ? <span data-p="yolda">Yolda <b>{adetMetni(m?.gelecek)}</b></span> : null}
        {(s.verilecek ?? 0) > 0 ? <span data-p="biten">Verilecek <b>{adetMetni(s.verilecek)}</b></span> : null}
      </span>
    </span>
  );
}

function IsKarti({ s, yap, ac }: { s: TakipIsi; yap: Yap; ac: () => void }) {
  const eksik = eksikHazirlik(s);
  const ad = `${s.emirNo} OP ${String(s.opNo)}`;
  return (
    <article className="tc-it-kart" data-sutun={s.sutun} data-is={s.isEmriId} aria-label={ad}>
      <button type="button" className="tc-it-kart-ac" onClick={ac} aria-label={`${ad} ayrıntısı`}>
        <span className="tc-it-op" data-sutun={s.sutun}><small>OP</small>{s.opNo}</span>
        <span className="tc-it-is"><b>{s.parcaAd ?? s.parcaNo ?? 'Adsız parça'}</b><small className="tc-it-satir"><span>{s.opAd}</span><span className="tc-it-mono">{s.emirNo}</span><span className="tc-it-mono">{s.makine ?? s.istasyon}</span></small></span>
        <Simge ad="chev-right" />
      </button>
      {s.sutun === 'simdi' || s.acil || s.gecikecek === true || eksik.length > 0 ? (
        <span className="tc-it-not">
          {s.sutun === 'simdi' ? <IsDurumu s={s} /> : null}
          {s.acil ? <Rozet ton="hata">Acil</Rozet> : null}
          {s.gecikecek === true ? <Rozet ton="uyari">Gecikecek</Rozet> : null}
          {s.bekleme === null ? null : <small>{s.bekleme}</small>}
          {eksik.length > 0 ? <small data-ton="hata"><Simge ad="alert" boyut="k" />{eksik.join(', ')} yok</small> : null}
        </span>
      ) : null}
      <Ilerleyis s={s} />
      {s.eylemler.length > 0 ? (
        <span className="tc-it-dugmeler" data-yan={s.eylemler.length < 3 || undefined}>{s.eylemler.map((e, i) => <EylemDugmesi key={e} e={e} s={s} yap={yap} ana={i === 0} />)}</span>
      ) : null}
    </article>
  );
}

const KUTULAR: readonly { is: Yapilacak; ad: string; simge: SimgeAdi; ton: string }[] = [
  { is: 'teslim-al', ad: 'Teslim al', simge: 'download', ton: 'bilgi' },
  { is: 'iste', ad: 'Malzeme iste', simge: 'plus', ton: 'hata' },
  { is: 'teslim-et', ad: 'Teslim et', simge: 'upload', ton: 'tamam' },
  { is: 'hazirlik', ad: 'Hazırlık eksik', simge: 'clipboard-check', ton: 'uyari' },
];
// Bugün elle yapılacaklar. Basınca pano o işlere iner, yeniden basınca hepsi gelir.
function Yapilacaklar({ isler, secili, sec }: { isler: readonly TakipIsi[]; secili: Yapilacak | null; sec: (y: Yapilacak | null) => void }) {
  return (
    <div className="tc-it-yapilacak" role="group" aria-label="Yapılacaklar">
      {KUTULAR.map((k) => {
        const d = yapilacakToplami(isler, k.is);
        return (
          <button key={k.is} type="button" data-ton={d.is > 0 ? k.ton : undefined} aria-pressed={secili === k.is} disabled={d.is === 0 && secili !== k.is} onClick={() => sec(secili === k.is ? null : k.is)}>
            <Simge ad={k.simge} /><b>{sayi(d.adet)}</b><span><strong>{k.ad}</strong><small>{d.is > 0 ? `${sayi(d.is)} iş` : 'Yok'}</small></span>
          </button>
        );
      })}
    </div>
  );
}

function Sutun({ sutun, isler, kart }: { sutun: TakipSutunu; isler: readonly TakipIsi[]; kart: (s: TakipIsi) => ReactNode }) {
  const [hepsi, hepsiYaz] = useState(false);
  const cizilen = hepsi ? isler : isler.slice(0, SUTUNDA_ILK);
  return (
    <section aria-label={SUTUN_ADLARI[sutun]} data-sutun={sutun}>
      <h3>{SUTUN_ADLARI[sutun]} <small>{sayi(isler.length)}</small></h3>
      {isler.length === 0 ? <p className="tc-it-yok">Yok</p> : cizilen.map(kart)}
      {cizilen.length < isler.length ? <Dugme onClick={() => hepsiYaz(true)}>Hepsini göster ({sayi(isler.length)})</Dugme> : null}
    </section>
  );
}

function useEylemler() {
  const git = useNavigate();
  const onbellek = useQueryClient();
  const [sepet, sepetYaz] = useState<TakipIsi | null>(null);
  const yap: Yap = (e, s) => {
    if (e === 'ac' || e === 'gec') { void git(`/uretim-terminali?is=${String(s.isEmriId)}`); return; }
    const g = s.malzeme?.istenecek ?? null;
    if (e === 'iste' && g !== null) {
      adimMalzemesiniIste({ malzemeId: g.malzemeId, kod: g.kod, birAdet: g.birAdet, birim: g.birim, istasyonId: s.istasyonId, adet: g.adet, etiket: `${s.emirNo} · OP ${String(s.opNo)}` });
      return;
    }
    sepetYaz(s);
  };
  const kapat = () => { sepetYaz(null); void onbellek.invalidateQueries({ queryKey: IS_TAKIBI }); };
  const pencere = sepet === null ? null : (
    <Pencere acik kapat={kapat} baslik={`${sepet.emirNo} · OP ${String(sepet.opNo)} malzemesi`} tur="yan">
      <IstasyonSepetleri istasyonId={sepet.istasyonId} uretimEmriId={sepet.emirId} />
    </Pencere>
  );
  return { yap, pencere };
}

export interface IsPanosuOzellikleri {
  veri: IsTakibiCevabi;
  // Sayfanın kendi süzgeci (iş merkezi çipi, istasyon seçimi).
  suz?: (s: TakipIsi) => boolean;
  ilkKapsam?: Kapsam;
}
export function IsPanosu({ veri, suz, ilkKapsam = 'benim' }: IsPanosuOzellikleri) {
  const [kapsam, kapsamYaz] = useState<Kapsam>(ilkKapsam);
  const [yapilacak, yapilacakYaz] = useState<Yapilacak | null>(null);
  const [ara, araYaz] = useState<string | null>(null);
  const [secili, seciliYaz] = useState<number | null>(null);
  const { yap, pencere } = useEylemler();
  const rotalar = useMemo(() => new Map<number, TakipAdimi[]>(veri.emirler.map((e) => [e.emirId, e.adimlar])), [veri]);
  const hepsi = suz === undefined ? veri.isler : veri.isler.filter(suz);
  const say = (k: Kapsam): number => hepsi.filter((s) => kapsamdaMi(s, k)).length;
  const kapsamda = hepsi.filter((s) => kapsamdaMi(s, kapsam));
  const isler = kapsamda.filter((s) => (yapilacak === null || yapilacakVarMi(s, yapilacak)) && (ara === null || aramayaUyar(s, ara)));
  const gonderilmeyen = isler.filter((s) => s.sutun === 'gonderilmedi');
  const acik = veri.isler.find((s) => s.isEmriId === secili);
  const kart = (s: TakipIsi) => <IsKarti key={s.isEmriId} s={s} yap={yap} ac={() => seciliYaz(s.isEmriId)} />;
  const sonraki: Kapsam | null = kapsam === 'benim' ? (say('istasyon') > 0 ? 'istasyon' : say('hepsi') > 0 ? 'hepsi' : null) : kapsam === 'istasyon' && say('hepsi') > 0 ? 'hepsi' : null;
  return (
    <section className="tc-it" aria-label="İş panosu">
      <div className="tc-it-bas">
        <FiltreCipleri etiket="Hangi işler" secili={kapsam} sec={kapsamYaz} secenekler={[
          { deger: 'benim', baslik: `İşlerim ${sayi(say('benim'))}` }, { deger: 'istasyon', baslik: `İstasyon ${sayi(say('istasyon'))}` }, { deger: 'hepsi', baslik: `Tümü ${sayi(say('hepsi'))}` },
        ]} />
        {ara === null ? <Dugme simge="search" aria-label="Ara" title="Ara" onClick={() => araYaz('')} /> : (
          <span className="tc-it-ara"><AramaKutusu etiket="Ara" yerTutucu="Emir, parça, makine" deger={ara} degistir={araYaz} /><Dugme simge="x" aria-label="Aramayı kapat" title="Aramayı kapat" onClick={() => araYaz(null)} /></span>
        )}
      </div>
      <Yapilacaklar isler={kapsamda} secili={yapilacak} sec={yapilacakYaz} />
      {kapsamda.length === 0 ? (
        <DurumKutusu durum="bos" mesaj={kapsam === 'benim' ? 'Size atanmış açık iş yok.' : kapsam === 'istasyon' ? 'İstasyonunuzda açık iş yok.' : 'Açık iş yok.'}>
          {sonraki === null ? null : <Dugme onClick={() => kapsamYaz(sonraki)}>{sonraki === 'istasyon' ? 'İstasyonun işlerini göster' : 'Tüm işleri göster'}</Dugme>}
        </DurumKutusu>
      ) : isler.length === 0 ? <DurumKutusu durum="bos" mesaj="Bu süzgeçte iş yok." /> : (
        <div className="tc-it-pano">
          {SUTUNLAR.filter((x) => x !== 'gonderilmedi').map((x) => (
            <div key={x} className="tc-it-sutun">
              <Sutun sutun={x} isler={isler.filter((s) => s.sutun === x)} kart={kart} />
              {x === 'baslayabilir' && gonderilmeyen.length > 0 ? <Sutun sutun="gonderilmedi" isler={gonderilmeyen} kart={kart} /> : null}
            </div>
          ))}
        </div>
      )}
      {acik === undefined ? null : (
        <Pencere acik kapat={() => seciliYaz(null)} baslik={`${acik.emirNo} · OP ${String(acik.opNo)}`} tur="yan">
          <IsAyrintisi s={acik} rota={rotalar.get(acik.emirId) ?? []} malzemeOkunur={veri.malzemeOkunur} yap={yap} />
        </Pencere>
      )}
      {pencere}
    </section>
  );
}
