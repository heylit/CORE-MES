import { useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { IsTakibiCevabi, TakipAdimi, TakipIsi } from '#paylasilan/sozlesme/is-takibi.ts';
import type { Pkg } from '../../../../../../arkon/shared/model.ts';
import { AramaKutusu, Dugme, DurumKutusu, Menu, Pencere, Simge, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { adimMalzemesiniIste, IstasyonSepetleri } from '../../baglanti.ts';
import { sayi } from '../cekirdek/bicim.ts';
import type { Tahmin } from '../pano/kurallar.ts';
import type { SiraIslemleri } from '../pano/useSiraIslemleri.tsx';
import { useTelefon } from '../pano/ortak.tsx';
import type { Yap } from './eylem.tsx';
import { IsAyrintisi } from './IsAyrintisi.tsx';
import { KisaKart, type KartBilgisi } from './KisaKart.tsx';
import { SiraBolumu } from './SiraBolumu.tsx';
import { SUTUNDA_ILK, SUTUNLAR, SUTUN_ADLARI, kapsamdaMi, yapilacakToplami, type Kapsam, type Yapilacak } from './kurallar.ts';
import { DIZILIMLER, durumIsleri, durumSozu, isNo, isSayisi, isYeri, kartAdi, kisaNumaralar, planSatiri, suzgeceUyar, type Dizilim, type TahtaIsi, type TahtaSutunu } from './tahta.ts';
import { useKayma } from './useKayma.ts';
import { IS_TAKIBI } from './veri.ts';
import './takip.css';
import './tahta.css';

// 5559: işlerin tek tahtası. Sayfadan bağımsız parça: veri, sıra tarafı ve süzgeç dışarıdan gelir. Sıra tarafı verilmezse (operatör) yalnız
// durum sütunları çizilir. Durum sahadan gelir, elle taşınmaz; istasyon, makine ve kişi sütunlarında kart sürüklenir.
const DIZILIM_ADLARI: Readonly<Record<Dizilim, readonly [string, SimgeAdi]>> = { istasyon: ['İstasyon', 'layers'], makine: ['Makine', 'cpu'], kisi: ['Kişi', 'user'], durum: ['Durum', 'kanban'] };
// Uzun basış: parmak titremesi (birkaç piksel) iptal etmez, kaydırma eder (Test1 G1).
const UZUN_BAS_MS = 550;
const UZUN_BAS_TOLERANS_PX = 10;

export interface SiraSutunu extends TahtaSutunu {
  // Başlıktaki süre ve bitiş; planla fark; istasyonun menüsü.
  not: string; fark: { kisa: string; tam: string } | null; durusta: boolean; menu: readonly MenuOgesi[];
}
export interface SiraTarafi {
  islem: SiraIslemleri;
  dizilim: Dizilim; dizilimYaz: (d: Dizilim) => void;
  // Bütün sıra sütunları (seçili dizilimin); Durum seçiliyken istasyon sütunları: ayrıntıdaki sıra düğmeleri onlarla çalışır.
  sutunlar: readonly SiraSutunu[];
  isler: readonly TahtaIsi[];
  istasyonSirasi: ReadonlyMap<string, number>; tahminler: ReadonlyMap<string, Tahmin>; geciken: ReadonlySet<string>;
  planIsaretleri: ReadonlyMap<string, { kisa: string; tam: string }>;
  istasyonlar: readonly string[]; menu: readonly MenuOgesi[]; karsilastir: boolean;
}

const YAPILACAKLAR: readonly { is: Yapilacak; ad: string; simge: SimgeAdi; ton: string }[] = [
  { is: 'teslim-al', ad: 'Teslim al', simge: 'download', ton: 'bilgi' },
  { is: 'iste', ad: 'Malzeme iste', simge: 'plus', ton: 'hata' },
  { is: 'teslim-et', ad: 'Teslim et', simge: 'upload', ton: 'tamam' },
  { is: 'hazirlik', ad: 'Hazırlık eksik', simge: 'clipboard-check', ton: 'uyari' },
];
// Bugün elle yapılacaklar. Basınca pano o işlere iner, yeniden basınca hepsi gelir.
function Yapilacaklar({ isler, secili, sec }: { isler: readonly TakipIsi[]; secili: Yapilacak | null; sec: (y: Yapilacak | null) => void }) {
  return (
    <div className="tc-ip-yapilacak" role="group" aria-label="Yapılacaklar">
      {YAPILACAKLAR.map((k) => {
        const d = yapilacakToplami(isler, k.is);
        return (
          <button key={k.is} type="button" data-ton={d.is > 0 ? k.ton : undefined} aria-pressed={secili === k.is} disabled={d.is === 0 && secili !== k.is} title={`${sayi(d.adet)} adet`} onClick={() => { sec(secili === k.is ? null : k.is); }}>
            <Simge ad={k.simge} boyut="k" />{k.ad} <b>{sayi(d.is)}</b>
          </button>
        );
      })}
    </div>
  );
}

function Secici<T extends string>({ etiket, secili, sec, secenekler }: { etiket: string; secili: T; sec: (x: T) => void; secenekler: readonly { deger: T; ad: string; simge?: SimgeAdi }[] }) {
  return (
    <div className="tc-ip-secici" role="group" aria-label={etiket}>
      {secenekler.map((x) => <button key={x.deger} type="button" aria-pressed={secili === x.deger} onClick={() => { sec(x.deger); }}>{x.simge === undefined ? null : <Simge ad={x.simge} boyut="k" />}{x.ad}</button>)}
    </div>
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

// Tahta ekranın kalan boyunu alır, uzun sütun kendi içinde kayar. Üstündeki satırlar sardıkça yeniden ölçülür.
function useKalanBoy(kok: { current: HTMLDivElement | null }): void {
  useLayoutEffect(() => {
    const t = kok.current;
    if (t === null) return undefined;
    const olc = () => {
      const kaydirilan = t.closest('main')?.scrollTop ?? 0;
      t.style.setProperty('--ip-boy', `${String(Math.max(0, Math.round(window.innerHeight - t.getBoundingClientRect().top - kaydirilan)))}px`);
    };
    olc();
    window.addEventListener('resize', olc);
    const ust = t.parentElement;
    const izle = typeof ResizeObserver === 'function' && ust ? new ResizeObserver(olc) : null;
    if (ust) izle?.observe(ust);
    return () => { window.removeEventListener('resize', olc); izle?.disconnect(); };
  });
}

const paketleri = (l: readonly TahtaIsi[]): Pkg[] => l.flatMap((i) => (i.p === null ? [] : [i.p]));

export interface IsPanosuOzellikleri {
  // null: iş takibi okunamadı, yalnız istasyon sırası çizilir.
  veri: IsTakibiCevabi | null;
  // Sayfanın kendi süzgeci (iş merkezi çipi, istasyon seçimi).
  suz?: ((s: TakipIsi) => boolean) | undefined;
  ilkKapsam?: Kapsam;
  sira?: SiraTarafi | undefined;
  uyari?: ReactNode;
}
export function IsPanosu({ veri, suz, ilkKapsam = 'benim', sira, uyari }: IsPanosuOzellikleri) {
  const dar = useTelefon();
  const [kapsam, kapsamYaz] = useState<Kapsam>(ilkKapsam);
  const [yapilacak, yapilacakYaz] = useState<Yapilacak | null>(null);
  const [ara, araYaz] = useState('');
  const [secili, seciliYaz] = useState<string | null>(null);
  const [acilan, acilanYaz] = useState<ReadonlySet<string>>(new Set());
  const [suruklenen, suruklenenYaz] = useState<string | null>(null);
  const [uzerinde, uzerindeYaz] = useState<string | null>(null);
  const { yap, pencere } = useEylemler();
  const rotalar = useMemo(() => new Map<number, TakipAdimi[]>((veri?.emirler ?? []).map((e) => [e.emirId, e.adimlar])), [veri]);
  const dizilim: Dizilim = sira?.dizilim ?? 'durum';
  const durumda = dizilim === 'durum';
  const islem = sira?.islem;

  const takip = suz === undefined ? veri?.isler ?? [] : (veri?.isler ?? []).filter(suz);
  const durumdakiler = durumIsleri(takip, islem?.paketler ?? [], islem?.sonuclar ?? {});
  const hepsi = sira?.isler ?? durumdakiler;
  const suzgec = { kapsam, yapilacak, ara };
  const uyar = (i: TahtaIsi): boolean => suzgeceUyar(i, suzgec);
  const say = (k: Kapsam): number => isSayisi(hepsi.filter((i) => suzgeceUyar(i, { kapsam: k, yapilacak: null, ara: '' })));
  const cizilecek = (durumda ? durumdakiler : hepsi).filter(uyar);
  const yalnizSirada = durumda ? isSayisi(hepsi.filter((i) => i.s === null && i.tur !== 'pay' && uyar(i))) : 0;
  const makinede = dizilim === 'kisi' ? isSayisi(cizilecek.filter((i) => isYeri(i).kisi === null && sira?.istasyonlar.includes(isYeri(i).istasyon))) : 0;
  const kisa = kisaNumaralar(durumda ? durumdakiler : hepsi);

  const sutunlar: readonly SiraSutunu[] = !durumda ? sira?.sutunlar ?? [] : SUTUNLAR.map((x) => ({ id: x, ad: SUTUN_ADLARI[x], alt: '', isler: durumdakiler.filter((i) => i.s?.sutun === x), not: '', fark: null, durusta: false, menu: [] }));
  // İşin sırasını paylaştığı kartlar: çizildiği sütun, Durum'da istasyonu. Süzgecin gizledikleri sayılmaz.
  const gorunenler = (i: TahtaIsi): Pkg[] => paketleri((sira?.sutunlar.find((x) => x.isler.some((y) => y.anahtar === i.anahtar))?.isler ?? []).filter(uyar));

  const oncekiOp = (s: TakipIsi | null): number | null => (s === null ? null : rotalar.get(s.emirId)?.findLast((a) => a.opNo < s.opNo)?.opNo ?? null);
  const surukleBitir = () => { suruklenenYaz(null); uzerindeYaz(null); };
  const oynar = (i: TahtaIsi): boolean => !durumda && islem !== undefined && i.p !== null && (islem.siralanir(i.p) || (dizilim !== 'istasyon' && islem.verilir(i.p)));
  const birak = (o: DragEvent, x: SiraSutunu, ustundeki: string | null) => {
    o.preventDefault();
    o.stopPropagation();
    const id = o.dataTransfer.getData('text/plain') || suruklenen;
    surukleBitir();
    const i = hepsi.find((y) => y.anahtar === id);
    if (islem === undefined || !i?.p || i.anahtar === ustundeki) return;
    const ayni = x.isler.some((y) => y.anahtar === i.anahtar);
    if (x.hedef !== undefined && !ayni) { islem.verYaDaDon(i.p, x.hedef); return; }
    if (x.istasyon === undefined && !ayni) return;
    islem.birak(i.p, x.istasyon ?? i.p.machine, paketleri(x.isler.filter(uyar)), ustundeki);
  };
  // Telefonda sürükleme yok: karta uzun basınca hedef listesi açılır; o basış ayrıntıyı açmaz.
  const uzunBas = useRef<{ sure: number; x: number; y: number } | null>(null);
  const uzunBasildi = useRef(false);
  const uzunBasBitir = () => { if (uzunBas.current !== null) { window.clearTimeout(uzunBas.current.sure); uzunBas.current = null; } };
  const kapsayici = (i: TahtaIsi, x: SiraSutunu) => {
    const p = i.p;
    if (p === null || durumda || islem === undefined) return undefined;
    const surer = oynar(i), uzun = dar && islem.verilir(p);
    return {
      'data-suruklenen': suruklenen === i.anahtar || undefined, 'data-uzerinde': (suruklenen !== null && suruklenen !== i.anahtar && uzerinde === i.anahtar) || undefined,
      ...(surer ? {
        draggable: true,
        onDragStart: (o: DragEvent) => { suruklenenYaz(i.anahtar); o.dataTransfer.setData('text/plain', i.anahtar); },
        onDragEnd: surukleBitir,
      } : {}),
      onDragOver: (o: DragEvent) => { if (suruklenen !== null) { o.preventDefault(); o.stopPropagation(); uzerindeYaz(i.anahtar); } },
      onDrop: (o: DragEvent) => { birak(o, x, i.anahtar); },
      ...(islem.siralanir(p) ? {
        'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown',
        onKeyDown: (o: KeyboardEvent) => {
          if (!o.altKey || (o.key !== 'ArrowUp' && o.key !== 'ArrowDown')) return;
          o.preventDefault();
          islem.adim(p, gorunenler(i), o.key === 'ArrowUp' ? -1 : 1);
        },
      } : {}),
      ...(uzun ? {
        'data-uzun': true,
        onPointerDown: (o: PointerEvent) => {
          uzunBasildi.current = false;
          if (o.pointerType === 'mouse') return;
          uzunBasBitir();
          uzunBas.current = { x: o.clientX, y: o.clientY, sure: window.setTimeout(() => { uzunBas.current = null; uzunBasildi.current = true; islem.ver(p); }, UZUN_BAS_MS) };
        },
        onPointerUp: uzunBasBitir, onPointerCancel: uzunBasBitir,
        onPointerMove: (o: PointerEvent) => { const y = uzunBas.current; if (y && Math.hypot(o.clientX - y.x, o.clientY - y.y) > UZUN_BAS_TOLERANS_PX) uzunBasBitir(); },
        onContextMenu: (o: { preventDefault: () => void }) => { o.preventDefault(); },
      } : {}),
    };
  };

  const kart = (i: TahtaIsi, x: SiraSutunu) => {
    const y = isYeri(i), n = durumda || i.tur === 'butun' ? -1 : x.isler.filter((k) => k.tur !== 'butun').indexOf(i);
    const e = i.s?.eylemler.find((k) => k === yapilacak) ?? i.s?.eylemler[0];
    const b: KartBilgisi = {
      soz: durumSozu(i, oncekiOp(i.s)), kisaNo: kisa(isNo(i)), sira: n < 0 ? null : n + 1, gec: i.s?.gecikecek === true || (!durumda && sira?.geciken.has(i.anahtar) === true),
      plan: durumda ? null : sira?.planIsaretleri.get(i.anahtar) ?? null, planSatiri: !durumda && sira?.karsilastir === true && i.p?.tmi !== undefined ? planSatiri(i.p) : null,
      yer: durumda ? y.makine ?? y.istasyon : dizilim === 'kisi' ? y.istasyon : null,
    };
    return (
      <KisaKart key={i.anahtar} i={i} b={b} kapsayici={kapsayici(i, x)} ac={() => { if (uzunBasildi.current) { uzunBasildi.current = false; return; } seciliYaz(i.anahtar); }}
        eylem={durumda && e !== undefined ? { e, yap, sozlu: sira === undefined } : undefined} />
    );
  };
  const kartlar = (x: SiraSutunu, l: readonly TahtaIsi[]) => {
    const cizilen = dar && !acilan.has(x.id) ? l.slice(0, SUTUNDA_ILK) : l;
    return (
      <>
        {cizilen.map((i) => kart(i, x))}
        {cizilen.length < l.length ? <Dugme onClick={() => { acilanYaz(new Set([...acilan, x.id])); }}>Hepsini göster ({sayi(l.length)})</Dugme> : null}
      </>
    );
  };
  const kartSayisi = (l: readonly TahtaIsi[]): number => l.filter((i) => i.tur !== 'butun').length;
  const baslik = (x: SiraSutunu, l: readonly TahtaIsi[]) => (
    <header>
      <h3><b title={x.ad}>{x.ad}</b> <small>{sayi(kartSayisi(l))}</small>{x.alt === '' ? null : <span title={x.alt}>{x.alt}</span>}</h3>
      {x.menu.length === 0 ? null : <Menu etiket={`${x.ad} sırası`} ogeler={x.menu} />}
      {x.not === '' ? null : <small className="tc-ip-not">{x.not}</small>}
      {x.fark === null ? null : <small className="tc-ip-fark" title={x.fark.tam}><Simge ad="gantt" boyut="k" />{x.fark.kisa}</small>}
      {x.durusta ? <small className="tc-ip-durus"><Simge ad="clock" boyut="k" />Planlı duruşta</small> : null}
    </header>
  );
  const gonderilmeyen = durumda ? sutunlar.find((x) => x.id === 'gonderilmedi') : undefined;
  const sutun = (x: SiraSutunu) => {
    const l = x.isler.filter(uyar);
    const alt = x.id === 'baslayabilir' && gonderilmeyen !== undefined ? gonderilmeyen.isler.filter(uyar) : [];
    return (
      <div key={x.id} className="tc-ip-sutun" data-uzerinde={(suruklenen !== null && uzerinde === `sutun:${x.id}`) || undefined}
        onDragOver={(o) => { if (suruklenen !== null) { o.preventDefault(); uzerindeYaz(`sutun:${x.id}`); } }} onDrop={(o) => { if (!durumda) birak(o, x, null); }}>
        <div className="tc-ip-kaydir" data-kaydirma="">
          <section aria-label={durumda ? x.ad : `Sütun ${x.ad}`}>
            {baslik(x, l)}
            {l.length === 0 ? <p className="tc-ip-yok">İş yok</p> : kartlar(x, l)}
          </section>
          {alt.length === 0 || gonderilmeyen === undefined ? null : <section aria-label={gonderilmeyen.ad} data-gonderilmedi="">{baslik(gonderilmeyen, alt)}{kartlar(gonderilmeyen, alt)}</section>}
        </div>
      </div>
    );
  };

  const kok = useKayma([dizilim, kapsam, yapilacak ?? '', ara, String(sira?.karsilastir), sutunlar.map((x) => x.id).join()].join('|'));
  useKalanBoy(kok);
  const acik = secili === null ? undefined : hepsi.find((i) => i.anahtar === secili) ?? durumdakiler.find((i) => i.anahtar === secili);
  const bosKapsam = say(kapsam) === 0;
  const sonraki: Kapsam | null = kapsam === 'benim' ? (say('istasyon') > 0 ? 'istasyon' : say('hepsi') > 0 ? 'hepsi' : null) : kapsam === 'istasyon' && say('hepsi') > 0 ? 'hepsi' : null;
  const bos = cizilecek.length > 0 ? null : bosKapsam ? (
    <DurumKutusu durum="bos" mesaj={kapsam === 'benim' ? 'Size atanmış açık iş yok.' : kapsam === 'istasyon' ? 'İstasyonunuzda açık iş yok.' : 'Açık iş yok.'}>
      {sonraki === null ? null : <Dugme onClick={() => { kapsamYaz(sonraki); }}>{sonraki === 'istasyon' ? 'İstasyonun işlerini göster' : 'Tüm işleri göster'}</Dugme>}
    </DurumKutusu>
  ) : <DurumKutusu durum="bos" mesaj="Bu süzgeçte iş yok."><Dugme onClick={() => { araYaz(''); yapilacakYaz(null); }}>Süzgeci kaldır</Dugme></DurumKutusu>;
  const cizilir = cizilecek.length > 0 || (!durumda && yapilacak === null && ara === '' && kapsam === 'hepsi');
  return (
    <section className="tc-ip" aria-label="İş panosu" data-dizilim={dizilim} data-sozlu={sira === undefined || undefined}>
      <div className="tc-ip-arac">
        {sira === undefined ? null : <Secici etiket="Sütunlar" secili={dizilim} sec={sira.dizilimYaz} secenekler={DIZILIMLER.map((d) => ({ deger: d, ad: DIZILIM_ADLARI[d][0], simge: DIZILIM_ADLARI[d][1] }))} />}
        <Secici<Kapsam> etiket="Hangi işler" secili={kapsam} sec={kapsamYaz} secenekler={[
          { deger: 'benim', ad: `İşlerim ${sayi(say('benim'))}` }, { deger: 'istasyon', ad: `İstasyonum ${sayi(say('istasyon'))}` }, { deger: 'hepsi', ad: `Tümü ${sayi(say('hepsi'))}` },
        ]} />
        <AramaKutusu etiket="Ara" yerTutucu="Emir, parça, makine" deger={ara} degistir={araYaz} />
        {sira === undefined ? null : <Menu etiket="Diğer" ogeler={sira.menu} />}
      </div>
      <Yapilacaklar isler={takip.filter((s) => kapsamdaMi(s, kapsam))} secili={yapilacak} sec={yapilacakYaz} />
      {uyari}
      {durumda && sira !== undefined ? (
        <p className="tc-ip-bilgi">Durum sahadan gelir; sırayı İstasyon&apos;da değiştirin.
          {yalnizSirada === 0 ? null : <> {sayi(yalnizSirada)} iş yalnız istasyon sırasında. <button type="button" onClick={() => { sira.dizilimYaz('istasyon'); }}>İstasyon sütunlarını aç</button></>}</p>
      ) : null}
      {makinede === 0 || sira === undefined ? null : <p className="tc-ip-bilgi">{sayi(makinede)} iş makinede. <button type="button" onClick={() => { sira.dizilimYaz('makine'); }}>Makine sütunlarını aç</button></p>}
      {bos}
      {cizilir ? (
        <div className="tc-ip-tahta" ref={kok}>
          {sutunlar.filter((x) => x.id !== 'gonderilmedi').map(sutun)}
        </div>
      ) : null}
      {acik === undefined ? null : (
        <Pencere acik kapat={() => { seciliYaz(null); }} baslik={kartAdi(acik).replace(' OP ', ' · OP ')} tur="yan">
          {islem === undefined || sira === undefined ? null : acik.p === null ? (
            hepsi.some((i) => i.tur === 'pay' && i.s?.isEmriId === acik.s?.isEmriId) ? <p className="tc-ip-bilgi">Bu iş paylara bölündü; her payın sırası Makine sütunlarında ayrı değişir.</p> : null
          ) : (
            <SiraBolumu i={acik} p={acik.p} islem={islem} sira={sira.istasyonSirasi.get(acik.anahtar) ?? null} gorunen={gorunenler(acik)} tahmin={sira.tahminler.get(acik.anahtar)} istasyonlar={sira.istasyonlar} />
          )}
          {acik.s === null ? null : <IsAyrintisi s={acik.s} rota={rotalar.get(acik.s.emirId) ?? []} malzemeOkunur={veri?.malzemeOkunur ?? false} yap={yap} />}
        </Pencere>
      )}
      {pencere}
    </section>
  );
}
