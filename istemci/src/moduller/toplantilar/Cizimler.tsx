import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { CIZIM_GOREN_ISLEMLER } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CizimSeciciCevabi, Toplanti, ToplantiCizimi, ToplantiCizimleriCevabi } from '#paylasilan/sozlesme/toplantilar.ts';
import { Dugme, DurumKutusu, Girdi, OnayPenceresi, Pencere, Rozet, Secim, Simge } from '../../ortak/arayuz/index.ts';
import type { Gorunum3B } from '../../ortak/cizim/model.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { ikiliOku } from '../../ortak/veri/dosya-aktarimi.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  IsaretAraclari, IsaretKatmani, IsaretNotlari, IsaretNotuPenceresi, IsaretSilPenceresi, Raptiye3BNotlari, Raptiye3BNotuPenceresi, isaretHatasi,
  raptiye3BAdi, useCizimIsaretleri, useIsaretKomutu, yeniKimlik, type Arac,
} from './Isaretler.tsx';
import { ISARET_TURU_ADI } from '../../ortak/cizim/isaret/isaret.ts';
import { raptiye3BReddi, type Kamera3B, type Raptiye3B, type Vektor3 } from '../../ortak/cizim/isaret/raptiye3b.ts';
import type { Isaret, IsaretRengi } from '../../ortak/cizim/isaret/isaret.ts';
import type { ToplantiIsaretiKaydi, ToplantiRaptiye3B, UcBoyutluRaptiye } from '#paylasilan/sozlesme/toplantilar.ts';

// 4129-2 (yerleşim D): toplantıya bağlı teknik resim ve 3B model yan yana açılır. Dosya Çizim Merkezi'nin revizyon ucundan okunur;
// bağlanan revizyon sabittir. Ağır kitaplıklar (pdf.js, geometri çekirdeği, three) yalnız çizim açılınca yüklenir.
const Model3B = lazy(async () => ({ default: (await import('../../ortak/cizim/Model3B.tsx')).Model3B }));

export const pdfMi = (c: Pick<ToplantiCizimi, 'dosyaTuru'>): boolean => c.dosyaTuru === 'pdf';
export const maddeAdi = (t: Pick<Toplanti, 'gundem'>, sira: number | null): string => (sira === null ? 'Genel' : `${String(sira)}. ${t.gundem[sira - 1] ?? ''}`);
const revMetni = (c: { revKodu: string | null }): string => (c.revKodu === null ? '' : ` · Rev ${c.revKodu}`);
const dosyaYolu = (c: Pick<ToplantiCizimi, 'belgeId' | 'revizyonId'>): string => `/cizimler/${String(c.belgeId)}/revizyonlar/${String(c.revizyonId)}/dosya`;

// Uç Çizim Merkezi okuma işlemi ister; işlemi olmayan istek atmaz (403 yerine yetki cümlesi).
export const useCizimGorur = (): boolean => useYetki().herhangi(...CIZIM_GOREN_ISLEMLER);

export function useToplantiCizimleri(id: number) {
  const gorur = useCizimGorur();
  return useQuery({ queryKey: anahtarlar.cizimler(id), queryFn: () => api.get<ToplantiCizimleriCevabi>(`/toplantilar/${String(id)}/cizimler`), enabled: gorur });
}

function useCizimKomutu(id: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: ({ yol, govde, kimlik }: { yol: string; govde?: unknown; kimlik?: string }) => (kimlik === undefined
      ? api.post<ToplantiCizimleriCevabi>(`/toplantilar/${String(id)}${yol}`, govde)
      : tekrarKorumaliGonder((d) => api.post<ToplantiCizimleriCevabi>(`/toplantilar/${String(id)}${yol}`, govde, d), { istekKimligi: kimlik })),
    onSuccess: (c) => { istemci.setQueryData(anahtarlar.cizimler(id), c); },
  });
}

export interface PdfOlcusu { en: number; boy: number; olcek: number }

function PdfPaneli({ c, sayfa, sayfaYaz, ust, katman }: {
  c: ToplantiCizimi; sayfa: number; sayfaYaz: (n: number) => void; ust?: ReactNode; katman?: (o: PdfOlcusu) => ReactNode;
}) {
  const kutu = useRef<HTMLDivElement>(null), tuval = useRef<HTMLCanvasElement>(null);
  const [sayfaSayisi, sayfaSayisiYaz] = useState(0), [hata, hataYaz] = useState<string | null>(null), [olcu, olcuYaz] = useState<PdfOlcusu | null>(null);
  const belge = useRef<{ getPage: unknown; numPages: number } | null>(null);
  useEffect(() => {
    let canli = true;
    olcuYaz(null); hataYaz(null);
    void (async () => {
      const p = await import('../../ortak/cizim/pdf.ts');
      const bayt = await ikiliOku(dosyaYolu(c));
      const pdf = await p.pdfAc(bayt);
      if (!canli) return;
      belge.current = pdf; sayfaSayisiYaz(pdf.numPages);
      const n = Math.min(Math.max(1, sayfa), pdf.numPages);
      const ilk = await pdf.getPage(n);
      const en = Math.max(320, kutu.current?.clientWidth ?? 800);
      const olcek = (en * Math.min(2, devicePixelRatio || 1)) / ilk.getViewport({ scale: 1 }).width;
      const resim = await p.pdfGoruntu(pdf, n, olcek);
      const t = tuval.current; if (!canli || !t) return;
      t.width = resim.width; t.height = resim.height;
      t.getContext('2d')?.putImageData(resim, 0, 0);
      olcuYaz({ en: resim.width, boy: resim.height, olcek });
    })().catch((e: unknown) => { if (canli) hataYaz(hataIletisi(e, 'Teknik resim açılamadı')); });
    return () => { canli = false; };
  }, [c.id, c.belgeId, c.revizyonId, sayfa]);
  return (
    <section className="tc-top-cizim-panel" aria-label="Teknik resim">
      <header className="tc-top-cizim-ust">
        <span className="tc-top-cizim-baslik"><Simge ad="file" boyut="k" />Teknik resim · {c.ad}{revMetni(c)}</span><Rozet ton="bilgi">PDF</Rozet>
        {sayfaSayisi > 1 && (
          <span className="tc-top-grup tc-top-cizim-sayfa">
            <Dugme simge="chev-left" disabled={sayfa <= 1} onClick={() => sayfaYaz(sayfa - 1)} aria-label="Önceki sayfa" />
            <span className="mono">{`${String(sayfa)} / ${String(sayfaSayisi)}`}</span>
            <Dugme simge="chev-right" disabled={sayfa >= sayfaSayisi} onClick={() => sayfaYaz(sayfa + 1)} aria-label="Sonraki sayfa" />
          </span>
        )}
      </header>
      {ust}
      <div ref={kutu} className="tc-top-cizim-alan tc-top-cizim-pdf">
        <div className="tc-top-pdf-sahne" id={`tc-top-pdf-${String(c.id)}`} hidden={olcu === null}>
          <canvas ref={tuval} role="img" aria-label={`${c.ad}${revMetni(c)}`} />
          {olcu !== null && katman?.(olcu)}
        </div>
        {olcu === null && hata === null && <DurumKutusu durum="yukleniyor" />}
        {hata !== null && <DurumKutusu durum="hata" mesaj={hata} />}
      </div>
    </section>
  );
}

const uc = (v: Vektor3): [number, number, number] => [v[0], v[1], v[2]];
const BOS_ONBELLEK = { Cache: { get: async () => undefined, put: async () => undefined } };

export interface ModelRaptiyeleri {
  raptiyeler: readonly Raptiye3B[];
  // Verilmezse raptiye kipi açılmaz (yazma izni yok). Nokta modelin kutusunda değilse çağrılmaz.
  koy?: (r: UcBoyutluRaptiye) => void;
  sec: (id: Raptiye3B['id']) => void;
  kamera: Kamera3B | null;
}

function ModelPaneli({ c, raptiye }: { c: ToplantiCizimi; raptiye?: ModelRaptiyeleri }) {
  const [gorunum, gorunumYaz] = useState<{ data: Gorunum3B; fa: number } | null>(null), [hata, hataYaz] = useState<string | null>(null);
  useEffect(() => {
    let canli = true;
    gorunumYaz(null); hataYaz(null);
    void (async () => {
      const [m, k] = await Promise.all([import('../../ortak/cizim/model.ts'), import('../../ortak/cizim/kurallar.ts')]);
      const bayt = await ikiliOku(dosyaYolu(c));
      const r = await m.modelIsle(BOS_ONBELLEK, bayt, `model.${c.dosyaTuru}`, () => undefined, { need: '3d', cfg: k.ayarDuzelt(null) });
      if (canli) gorunumYaz({ data: r.V, fa: r.fa });
    })().catch((e: unknown) => { if (canli) hataYaz(hataIletisi(e, '3B model açılamadı')); });
    return () => { canli = false; };
  }, [c.id, c.belgeId, c.revizyonId, c.dosyaTuru]);
  return (
    <section className="tc-top-cizim-panel" aria-label="3B model">
      <header className="tc-top-cizim-ust">
        <span className="tc-top-cizim-baslik"><Simge ad="cube" boyut="k" />3B model · {c.ad}{revMetni(c)}</span><Rozet ton="bilgi">3B</Rozet>
      </header>
      <div className="tc-top-cizim-alan tc-top-cizim-3b">
        {gorunum !== null && (
          <Suspense fallback={<DurumKutusu durum="yukleniyor" />}>
            <Model3B
              data={gorunum.data} fa={gorunum.fa}
              {...(raptiye === undefined ? {} : {
                raptiyeler: raptiye.raptiyeler, raptiyeSec: raptiye.sec, kamera: raptiye.kamera,
                ...(raptiye.koy === undefined ? {} : {
                  raptiyeKoy: (r: { nokta: Vektor3; normal: Vektor3; kamera: Kamera3B }) => {
                    if (raptiye3BReddi(r, gorunum.data.bbox) === null) raptiye.koy?.({ nokta: uc(r.nokta), normal: uc(r.normal), kamera: { konum: uc(r.kamera.konum), hedef: uc(r.kamera.hedef) } });
                  },
                }),
              })}
            />
          </Suspense>
        )}
        {gorunum === null && hata === null && <DurumKutusu durum="yukleniyor" />}
        {hata !== null && <DurumKutusu durum="hata" mesaj={hata} />}
      </div>
    </section>
  );
}

// Çizim Merkezi seçicisi: konunun önerileri ve arama; yalnız PDF ve 3B model listelenir. Bağ gündem maddesine ya da Genel'e kurulur.
export function CizimEklePenceresi({ t, kapat }: { t: Toplanti; kapat: () => void }) {
  const [ara, araYaz] = useState(''), [sira, siraYaz] = useState(''), [kimlik, kimlikYaz] = useState(yeniIstekKimligi);
  const [aranan, arananYaz] = useState('');
  const secici = useQuery({
    queryKey: anahtarlar.cizimSecici(t.id, aranan),
    queryFn: () => api.get<CizimSeciciCevabi>(`/toplantilar/${String(t.id)}/cizim-secici?ara=${encodeURIComponent(aranan)}`),
  });
  const komut = useCizimKomutu(t.id);
  const bagla = (c: CizimSeciciCevabi['oneriler'][number]) => {
    komut.mutate({ yol: '/cizimler', govde: { belgeId: c.belgeId, revizyonId: c.revizyonId, gundemSira: sira === '' ? null : Number(sira) }, kimlik }, {
      onSuccess: () => { kimlikYaz(yeniIstekKimligi()); },
    });
  };
  const satir = (c: CizimSeciciCevabi['oneriler'][number]) => (
    <li key={`${String(c.belgeId)}:${String(c.revizyonId)}`} className="tc-top-cizim-secenek">
      <Simge ad={c.dosyaTuru === 'pdf' ? 'file' : 'cube'} boyut="k" />
      <span className="tc-top-ad">{c.ad}{c.revKodu !== null && <span className="tc-top-soluk tc-top-tek-satir">{` · Rev ${c.revKodu}`}</span>}</span>
      <span className="tc-top-cizim-tur"><Rozet ton="bilgi">{c.dosyaTuru === 'pdf' ? 'PDF' : '3B'}</Rozet></span>
      <Dugme simge="plus" disabled={komut.isPending} onClick={() => bagla(c)} aria-label={`${c.ad} bağla`}>Bağla</Dugme>
    </li>
  );
  const veri = secici.data;
  return (
    <Pencere acik kapat={kapat} baslik="Çizim ekle" alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      <Secim
        etiket="Gündem maddesi" value={sira} onChange={(e) => siraYaz(e.target.value)}
        secenekler={[{ deger: '', baslik: 'Genel' }, ...t.gundem.map((g, i) => ({ deger: String(i + 1), baslik: `${String(i + 1)}. ${g}` }))]}
      />
      <form className="tc-top-ekle" role="search" onSubmit={(e) => { e.preventDefault(); arananYaz(ara.trim()); }}>
        <Girdi etiket="Çizim Merkezi'nde ara" type="search" value={ara} maxLength={60} onChange={(e) => araYaz(e.target.value)} placeholder="Ad ya da parça kodu" />
        <Dugme simge="search" type="submit">Ara</Dugme>
      </form>
      {secici.isPending && <DurumKutusu durum="yukleniyor" />}
      {secici.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(secici.error, 'Çizimler alınamadı')} />}
      {veri !== undefined && (
        <>
          {veri.oneriler.length > 0 && (<><h3 className="tc-top-madde-baslik">Konunun çizimleri</h3><ul className="tc-top-satirlar">{veri.oneriler.map(satir)}</ul></>)}
          {aranan !== '' && (veri.bulunanlar.length === 0
            ? <p className="tc-top-ipucu">Yayında PDF ya da 3B model bulunamadı.</p>
            : <><h3 className="tc-top-madde-baslik">Bulunanlar</h3><ul className="tc-top-satirlar">{veri.bulunanlar.map(satir)}</ul></>)}
          {aranan === '' && veri.oneriler.length === 0 && <p className="tc-top-ipucu">Yayındaki teknik resim ya da 3B modeli adıyla arayın.</p>}
        </>
      )}
      {komut.isError && <p className="tc-top-hata" role="alert">{hataIletisi(komut.error, 'Çizim bağlanamadı')}</p>}
      {komut.isSuccess && <p className="tc-top-ipucu" role="status">Çizim bağlandı.</p>}
    </Pencere>
  );
}

export type TutanakEylemi = (tur: 'karar' | 'aksiyon', sira: number | null, metin: string) => void;
type IsaretPenceresi = { tur: 'yeni'; isaret: Isaret } | { tur: 'degistir'; kayit: ToplantiIsaretiKaydi } | { tur: 'sil'; kayit: ToplantiIsaretiKaydi } | null;

// 4129-3: teknik resim, üstünde işaret araçları ve katmanı, altında işaret notları. Araçlar yalnız sunucu izniyle (izinler.yaz) görünür.
function PdfIsaretPaneli({ t, c, tutanakYaz, tutanakEylemi }: { t: Toplanti; c: ToplantiCizimi; tutanakYaz: boolean; tutanakEylemi?: TutanakEylemi }) {
  const sorgu = useCizimIsaretleri(t.id, c.id);
  const komut = useIsaretKomutu(t.id, c.id);
  const [sayfa, sayfaYaz] = useState(1), [arac, aracYaz] = useState<Arac>('sec'), [renk, renkYaz] = useState<IsaretRengi>('stop');
  const [secili, seciliYaz] = useState<number | null>(null), [pencere, pencereYaz] = useState<IsaretPenceresi>(null);
  const [kimlik, kimlikYaz] = useState(yeniKimlik);
  const veri = sorgu.data;
  const yaz = veri?.durum === 'tamam' && veri.izinler.yaz;
  const liste = veri?.durum === 'tamam' ? veri.isaretler : [];
  const sayfadakiler = liste.filter((i) => i.sayfa === sayfa);
  const kapat = () => { pencereYaz(null); komut.reset(); };
  const gonder = (ek: string, govde: unknown, yeniIstek: boolean) => komut.mutate(
    { ek, govde, ...(yeniIstek ? { kimlik } : {}) },
    { onSuccess: () => { pencereYaz(null); if (yeniIstek) kimlikYaz(yeniKimlik()); } },
  );
  const koy = (i: Isaret) => {
    if (i.tur === 'raptiye' || i.tur === 'yazi') pencereYaz({ tur: 'yeni', isaret: i });
    else gonder('', { sayfa, isaret: i, not: null }, true);
  };
  return (
    <>
      <PdfPaneli
        c={c} sayfa={sayfa} sayfaYaz={(n) => { sayfaYaz(n); seciliYaz(null); }}
        ust={yaz && <IsaretAraclari arac={arac} aracYaz={aracYaz} renk={renk} renkYaz={renkYaz} />}
        katman={(o) => (
          <IsaretKatmani {...o} liste={sayfadakiler} arac={yaz ? arac : 'sec'} renk={renk} secili={secili} sec={seciliYaz} koy={koy} />
        )}
      />
      <section className="tc-top-isaret-bolum" aria-label="İşaret notları">
        <h3 className="tc-top-isaret-baslik"><Simge ad="pin" boyut="k" />İşaret notları · {c.ad}</h3>
        {komut.isError && pencere === null && <p className="tc-top-hata" role="alert">{isaretHatasi(komut.error)}</p>}
        <IsaretNotlari
          c={c} liste={liste} secili={secili} tutanakYaz={tutanakYaz && tutanakEylemi !== undefined}
          sec={(i) => {
            sayfaYaz(i.sayfa); seciliYaz(i.id);
            // Seçilen işaret resimde çerçevelenir; resim ekran dışındaysa görünür yere kaydırılır (geri bildirim kaybolmasın).
            document.getElementById(`tc-top-pdf-${String(c.id)}`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
          }}
          kararYap={(m) => tutanakEylemi?.('karar', c.gundemSira, m)} aksiyonYap={(m) => tutanakEylemi?.('aksiyon', c.gundemSira, m)}
          degistir={(i) => pencereYaz({ tur: 'degistir', kayit: i })} sil={(i) => pencereYaz({ tur: 'sil', kayit: i })}
        />
      </section>
      {pencere?.tur === 'yeni' && (
        <IsaretNotuPenceresi
          isaret={pencere.isaret} notMetni={null} baslik={pencere.isaret.tur === 'yazi' ? 'Yazı ekle' : 'Raptiye notu'}
          yukleniyor={komut.isPending} hata={komut.isError ? isaretHatasi(komut.error) : null}
          kaydet={(i, not) => gonder('', { sayfa, isaret: i, not }, true)} kapat={kapat}
        />
      )}
      {pencere?.tur === 'degistir' && (
        <IsaretNotuPenceresi
          isaret={pencere.kayit.isaret as Isaret} notMetni={pencere.kayit.not} baslik="Notu değiştir"
          yukleniyor={komut.isPending} hata={komut.isError ? isaretHatasi(komut.error) : null}
          kaydet={(i, not) => gonder(`/${String(pencere.kayit.id)}/degistir`, { isaret: i, not, surum: pencere.kayit.surum }, false)} kapat={kapat}
        />
      )}
      {pencere?.tur === 'sil' && (
        <IsaretSilPenceresi
          ad={ISARET_TURU_ADI[pencere.kayit.isaret.tur]} yukleniyor={komut.isPending}
          sil={() => gonder(`/${String(pencere.kayit.id)}/sil`, { surum: pencere.kayit.surum }, false)} kapat={kapat}
        />
      )}
    </>
  );
}

type RaptiyePenceresi = { tur: 'yeni'; ucBoyut: UcBoyutluRaptiye } | { tur: 'degistir' | 'sil'; kayit: ToplantiRaptiye3B; no: number } | null;

// 4129-4: 3B model, araç çubuğunda raptiye kipi, altında 3B notları. Raptiye yalnız sunucu izniyle (izinler.yaz) konur; nota
// tıklayınca model raptiyenin konduğu açıya döner.
function ModelIsaretPaneli({ t, c, tutanakYaz, tutanakEylemi }: { t: Toplanti; c: ToplantiCizimi; tutanakYaz: boolean; tutanakEylemi?: TutanakEylemi }) {
  const sorgu = useCizimIsaretleri(t.id, c.id);
  const komut = useIsaretKomutu(t.id, c.id);
  const [kamera, kameraYaz] = useState<Kamera3B | null>(null), [pencere, pencereYaz] = useState<RaptiyePenceresi>(null);
  const [kimlik, kimlikYaz] = useState(yeniKimlik);
  const veri = sorgu.data;
  const yaz = veri?.durum === 'tamam' && veri.izinler.yaz;
  const liste = veri?.durum === 'tamam' ? veri.raptiyeler3B : [];
  const no = new Map(liste.map((r, k) => [r.id, k + 1]));
  const kapat = () => { pencereYaz(null); komut.reset(); };
  const gonder = (ek: string, govde: unknown, yeniIstek: boolean) => komut.mutate(
    { ek, govde, ...(yeniIstek ? { kimlik } : {}) },
    { onSuccess: () => { pencereYaz(null); if (yeniIstek) kimlikYaz(yeniKimlik()); } },
  );
  const goster = (r: ToplantiRaptiye3B) => {
    // Her seçimde yeni nesne: aynı nota ikinci tıklama da modeli o açıya geri döndürür.
    kameraYaz({ konum: [...r.ucBoyut.kamera.konum], hedef: [...r.ucBoyut.kamera.hedef] });
    document.getElementById(`tc-top-3b-${String(c.id)}`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };
  return (
    <>
      <div id={`tc-top-3b-${String(c.id)}`} className="tc-top-3b-sarmal">
        <ModelPaneli
          c={c}
          raptiye={{
            raptiyeler: liste.map((r) => ({ id: r.id, no: no.get(r.id) ?? 0, nokta: r.ucBoyut.nokta, normal: r.ucBoyut.normal, kamera: r.ucBoyut.kamera })),
            sec: (id) => { const r = liste.find((x) => x.id === id); if (r !== undefined) goster(r); },
            kamera,
            ...(yaz ? { koy: (u: UcBoyutluRaptiye) => pencereYaz({ tur: 'yeni', ucBoyut: u }) } : {}),
          }}
        />
      </div>
      <section className="tc-top-isaret-bolum" aria-label="3B notları">
        <h3 className="tc-top-isaret-baslik"><Simge ad="cube" boyut="k" />3B notları · {c.ad}</h3>
        {yaz && liste.length === 0 && <p className="tc-top-ipucu">Raptiye koymak için modelin altındaki raptiye düğmesine basıp yüzeye dokunun.</p>}
        {komut.isError && pencere === null && <p className="tc-top-hata" role="alert">{isaretHatasi(komut.error)}</p>}
        <Raptiye3BNotlari
          c={c} liste={liste} tutanakYaz={tutanakYaz && tutanakEylemi !== undefined} sec={goster}
          kararYap={(m) => tutanakEylemi?.('karar', c.gundemSira, m)} aksiyonYap={(m) => tutanakEylemi?.('aksiyon', c.gundemSira, m)}
          degistir={(r) => pencereYaz({ tur: 'degistir', kayit: r, no: no.get(r.id) ?? 0 })} sil={(r) => pencereYaz({ tur: 'sil', kayit: r, no: no.get(r.id) ?? 0 })}
        />
      </section>
      {pencere?.tur === 'yeni' && (
        <Raptiye3BNotuPenceresi
          baslik="3B raptiye notu" notMetni={null} yukleniyor={komut.isPending} hata={komut.isError ? isaretHatasi(komut.error) : null}
          kaydet={(not) => gonder('', { ucBoyut: pencere.ucBoyut, not }, true)} kapat={kapat}
        />
      )}
      {pencere?.tur === 'degistir' && (
        <Raptiye3BNotuPenceresi
          baslik="Notu değiştir" notMetni={pencere.kayit.not} yukleniyor={komut.isPending} hata={komut.isError ? isaretHatasi(komut.error) : null}
          kaydet={(not) => gonder(`/${String(pencere.kayit.id)}/degistir`, { ucBoyut: pencere.kayit.ucBoyut, not, surum: pencere.kayit.surum }, false)} kapat={kapat}
        />
      )}
      {pencere?.tur === 'sil' && (
        <IsaretSilPenceresi
          ad={raptiye3BAdi(pencere.no)} yukleniyor={komut.isPending}
          sil={() => gonder(`/${String(pencere.kayit.id)}/sil`, { surum: pencere.kayit.surum }, false)} kapat={kapat}
        />
      )}
    </>
  );
}

// Toplantı ayrıntısında çizim bölümü: bağlı çizimler, seçilen teknik resim ve 3B model yan yana (1280'de iki sütun, altında alt alta).
export function ToplantiCizimleri({ t, tutanakYaz = false, tutanakEylemi }: { t: Toplanti; tutanakYaz?: boolean; tutanakEylemi?: TutanakEylemi }) {
  const sorgu = useToplantiCizimleri(t.id);
  const komut = useCizimKomutu(t.id);
  const [pdfId, pdfIdYaz] = useState<number | null>(null), [modelId, modelIdYaz] = useState<number | null>(null);
  const [kaldirilacak, kaldirilacakYaz] = useState<ToplantiCizimi | null>(null);
  const gorur = useCizimGorur();
  const veri = sorgu.data;
  if (!gorur || veri?.durum === 'yetkisiz') return <p className="tc-top-ipucu">Toplantının çizimlerini görmek için Çizim Merkezi okuma yetkisi gerekir.</p>;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Çizimler alınamadı')} yenile={() => { void sorgu.refetch(); }} />;
  if (veri === undefined) return null;
  if (veri.cizimler.length === 0) return null;
  const pdfler = veri.cizimler.filter(pdfMi), modeller = veri.cizimler.filter((c) => !pdfMi(c));
  const pdf = pdfler.find((c) => c.id === pdfId) ?? pdfler[0], model = modeller.find((c) => c.id === modelId) ?? modeller[0];
  const sec = (c: ToplantiCizimi) => { if (pdfMi(c)) pdfIdYaz(c.id); else modelIdYaz(c.id); };
  return (
    <section className="tc-top-cizimler" aria-label="Çizimler">
      <ul className="tc-top-cizim-liste">
        {veri.cizimler.map((c) => {
          const secili = c.id === pdf?.id || c.id === model?.id;
          const ayrinti = [c.revKodu === null ? null : `Rev ${c.revKodu}`, maddeAdi(t, c.gundemSira)].filter((x) => x !== null).join(' · ');
          return (
            <li key={c.id} className="tc-top-cizim-oge" data-secili={secili ? '' : undefined}>
              <button type="button" className="tc-top-cizim-sec" aria-pressed={secili} aria-label={`${c.ad} · ${ayrinti}`} onClick={() => sec(c)}>
                <Simge ad={pdfMi(c) ? 'file' : 'cube'} boyut="k" />
                <span className="tc-top-ad">{c.ad}<span className="tc-top-soluk tc-top-cizim-ayrinti" title={ayrinti}>{ayrinti}</span></span>
              </button>
              {c.yeniRevKodu !== null && <span className="tc-top-cizim-yeni"><Rozet ton="uyari">{c.yeniRevKodu === '' ? 'Yeni revizyon var' : `Yeni: Rev ${c.yeniRevKodu}`}</Rozet></span>}
              {veri.izinler.ekle && (
                <Dugme simge="x" disabled={komut.isPending} aria-label={`${c.ad} çizimini kaldır`} onClick={() => kaldirilacakYaz(c)} />
              )}
            </li>
          );
        })}
      </ul>
      {komut.isError && <p className="tc-top-hata" role="alert">{hataIletisi(komut.error, 'Çizim kaldırılamadı')}</p>}
      {kaldirilacak !== null && (
        <OnayPenceresi
          acik baslik="Çizimi kaldır" tehlikeli onayMetni="Kaldır" yukleniyor={komut.isPending} vazgec={() => kaldirilacakYaz(null)}
          onayla={() => komut.mutate({ yol: `/cizimler/${String(kaldirilacak.id)}/kaldir` }, { onSuccess: () => kaldirilacakYaz(null) })}
        >
          <p className="tc-top-ipucu">{`${kaldirilacak.ad} toplantıdan kaldırılır. Dosya Çizim Merkezi'nde kalır; gerekirse yeniden bağlanır.`}</p>
        </OnayPenceresi>
      )}
      <div className={pdf !== undefined && model !== undefined ? 'tc-top-cizim-yan' : 'tc-top-cizim-tek'}>
        {/* Yerleşim D: PDF ve 3B yan yana, işaret notları altta tam genişlikte (notlar bölümü ızgarada iki sütunu kaplar). */}
        {pdf !== undefined && <PdfIsaretPaneli key={pdf.id} t={t} c={pdf} tutanakYaz={tutanakYaz} {...(tutanakEylemi ? { tutanakEylemi } : {})} />}
        {model !== undefined && <ModelIsaretPaneli key={model.id} t={t} c={model} tutanakYaz={tutanakYaz} {...(tutanakEylemi ? { tutanakEylemi } : {})} />}
      </div>
    </section>
  );
}
