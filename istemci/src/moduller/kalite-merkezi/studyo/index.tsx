import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { KmParcaKaynagi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmMerkezBelgesi, KmNumune, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { DurumKutusu, Dugme, OnayPenceresi, Rozet, Secim, Simge, useBildirim } from '../../../ortak/arayuz/index.ts';
import type { Balon } from '../../../ortak/cizim/kurallar.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../ortak/veri/zaman-metni.ts';
import { useParcaKaynaklari } from '../yeni/parcalar/kaynak.ts';
import { MalzemeSecici } from '../yeni/parcalar/MalzemeSecici.tsx';
import type { EkranOzellikleri, KmSayaci } from '../yeni/sekmeler.ts';
import { Resim, useKaliteFormu, type OlcumYazici } from './KaliteFormu.tsx';
import { NUMUNE_DURUMU, planGirdileri, uretimEmriKimligi } from './kurallar.ts';
import { NumunePlani } from './NumunePlani.tsx';
import { CmmPlani } from './CmmPlani.tsx';
import { CmmYukle } from './CmmYukle.tsx';
import { GrupPaneli } from './GrupPaneli.tsx';
import { KarakteristikMatrisi } from './KarakteristikMatrisi.tsx';
import { KontrolPlani } from './KontrolPlani.tsx';
import { MsaPenceresi } from './MsaPenceresi.tsx';
import { YeterlilikPenceresi } from './YeterlilikPenceresi.tsx';
import { grupKodu } from './gruplar.ts';
import { MerkezdenAl } from './MerkezdenAl.tsx';
import { OkumaAyarlari, useOkumaAyari } from './OkumaAyarlari.tsx';
import { SagTutamak } from './SagTutamak.tsx';
import { useBalonPlaniYaz, useEmirNumuneleri, useMerkezdenEsitle, useOlcumYaz, usePlanKopyala, useResimAl, useResimKaldir, useStudyoParcasi } from './veri.ts';
import './studyo.css';

// Resim ve modeller (597 a): Arkon çizim stüdyosunun düzeni; solda parça, resimler ve üretim emri, ortada Arkon'la ortak teknik resim
// görüntüleyicisi (616 b), sağda numune planı ve numuneler. Kontrol planını onay yetkisi olan düzenler ve kaydeder; seçili emre ölçüm
// yazma yetkisiyle yazılır (603 a).
// Telefonda üç sütun sekmeyle değişir.
type MobilGorunum = 'dosya' | 'resim' | 'gruplar' | 'plan';

// Geniş ekranda yan sütunlar katlanır, resim tam genişliğe çıkar (1738 c): üç sütunda resim balonlanamayacak kadar küçük kalır. Varsayılan
// kapalıdır; tercih yalnız bu tarayıcıda tutulur, depolama kullanılamıyorsa varsayılan geçerlidir.
const YAN_PANEL_ANAHTARI = 'kalite-merkezi:studyo-yan-panel';
function yanPanelOku(): boolean {
  try { return window.localStorage.getItem(YAN_PANEL_ANAHTARI) === 'acik'; } catch { return false; }
}
function yanPanelYaz(acik: boolean): void {
  try { window.localStorage.setItem(YAN_PANEL_ANAHTARI, acik ? 'acik' : 'kapali'); } catch { /* depolama yok: yalnız bu açılışta geçerli */ }
}

// Sağda çalışırken sol sütun simge şeridine iner, sağ sütun genişler; sağ sütunun kenarı sürüklenir (3796 b). Yalnız geniş ekranda
// (1200 ve üstü) etkilidir; tercihler bu tarayıcıda tutulur, depolama yoksa varsayılan (sol açık, sağ varsayılan genişlik) geçerlidir.
const SOL_DAR_ANAHTARI = 'kalite-merkezi:studyo-sol-dar';
const SAG_GENIS_ANAHTARI = 'kalite-merkezi:studyo-sag-genis';
function solDarOku(): boolean {
  try { return window.localStorage.getItem(SOL_DAR_ANAHTARI) === 'dar'; } catch { return false; }
}
function sagGenisOku(): number | null {
  try { const n = Number(window.localStorage.getItem(SAG_GENIS_ANAHTARI)); return n > 0 ? n : null; } catch { return null; }
}
function tercihYaz(anahtar: string, deger: string | null): void {
  try {
    if (deger === null) window.localStorage.removeItem(anahtar); else window.localStorage.setItem(anahtar, deger);
  } catch { /* depolama yok: yalnız bu açılışta geçerli */ }
}

function NumuneSatiri({ n }: { n: KmNumune }) {
  const d = NUMUNE_DURUMU[n.durum];
  return (
    <li className="km-st-numune">
      <div className="km-st-numune-ust"><b>{n.neden}</b><Rozet ton={d.ton}>{d.ad}</Rozet>{n.kritik ? <Rozet ton="hata">Kritik</Rozet> : null}</div>
      <span className="km-st-soluk">Op {n.opNo} · {n.balonlar.length} ölçü{n.parcaSayisi !== null ? ` · ${String(n.parcaSayisi)}. parça` : ''} · {tarihSaatMetni(n.istendi)}</span>
      {n.karar ? <span className="km-st-soluk">{n.karar.kisi ?? '—'} · {tarihSaatMetni(n.karar.zaman)}{n.karar.not ? ` · ${n.karar.not}` : ''}</span> : null}
    </li>
  );
}

const yerKontrolSayisi = (r: KmResim): number => r.balonlar.filter((b) => b.yerKontrol === true).length;

export const ResimVeModellerSayaci: KmSayaci = null;

export function ResimVeModeller({ veri, yetki, gecis, gecisTamam }: EkranOzellikleri) {
  const [adres, adresYaz] = useSearchParams();
  const malzemeNo = Number(adres.get('parca')) || null;
  const emirKimligi = adres.get('emir');
  const [resimId, resimIdYaz] = useState<number | null>(null);
  const [secici, seciciYaz] = useState(false);
  const [mobil, mobilYaz] = useState<MobilGorunum>('resim');
  const [cmm, cmmYaz] = useState<'yukle' | 'plan' | null>(null);
  const [matrisAcik, matrisAcikYaz] = useState(false);
  const [kontrolAcik, kontrolAcikYaz] = useState(false);
  const [msaAcik, msaAcikYaz] = useState(false);
  const [yeterlilikAcik, yeterlilikAcikYaz] = useState(false);
  const [secili, seciliYaz] = useState<readonly number[]>([]);
  const [secimAnahtari, secimAnahtariYaz] = useState(0);
  const [yanAcik, yanAcikYaz] = useState(yanPanelOku);
  const yanDegistir = () => { const y = !yanAcik; yanAcikYaz(y); yanPanelYaz(y); };
  const [solDar, solDarYaz] = useState(solDarOku);
  const [solAcilir, solAcilirYaz] = useState<string | null>(null);
  const solDegistir = () => { const d = !solDar; solDarYaz(d); solAcilirYaz(null); tercihYaz(SOL_DAR_ANAHTARI, d ? 'dar' : null); };
  const [sagGenis, sagGenisYaz] = useState(sagGenisOku);
  const sagGenisDegistir = (px: number | null, bitti: boolean) => { sagGenisYaz(px); if (bitti) tercihYaz(SAG_GENIS_ANAHTARI, px === null ? null : String(px)); };
  const kokRef = useRef<HTMLDivElement>(null);
  const solRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const k = kokRef.current;
    if (!k) return;
    if (sagGenis === null) k.style.removeProperty('--km-st-sag'); else k.style.setProperty('--km-st-sag', `${String(sagGenis)}px`);
  }, [sagGenis]);
  // Şeritten açılan sol içerik resmin üstündedir: Esc ya da dışarı tıklama kapatır.
  useEffect(() => {
    if (!solAcilir) return;
    const tus = (e: KeyboardEvent) => { if (e.key === 'Escape') solAcilirYaz(null); };
    const tik = (e: PointerEvent) => { if (!(e.target instanceof Node && solRef.current?.contains(e.target))) solAcilirYaz(null); };
    document.addEventListener('keydown', tus);
    document.addEventListener('pointerdown', tik);
    return () => { document.removeEventListener('keydown', tus); document.removeEventListener('pointerdown', tik); };
  }, [solAcilir]);

  const parcaSec = (no: number) => {
    const y = new URLSearchParams(adres);
    y.set('parca', String(no));
    y.delete('emir');
    adresYaz(y, { replace: true });
    resimIdYaz(null);
  };

  // Başka görünümden "şu parçanın resmi" geçişi (malzeme kartı numarasıyla) bir kez işlenir.
  useEffect(() => {
    if (!gecis) return;
    const no = gecis.on?.malzemeNo;
    if (typeof no === 'number') parcaSec(no);
    gecisTamam();
  }, [gecis]);

  const kart: KmParcaKaynagi | undefined = useParcaKaynaklari(malzemeNo === null ? [] : [malzemeNo]).get(malzemeNo ?? 0);
  const parca = useStudyoParcasi(malzemeNo);
  const resimler = useMemo(() => (parca.data?.resimler ?? []).filter((r) => r.aktif), [parca.data]);
  // Eski revizyon (1995 a) seçilmedikçe güncel resim açılır.
  const resim = resimler.find((r) => r.id === resimId) ?? resimler.find((r) => !r.eski) ?? resimler[0] ?? null;
  const eskiKaynak = resim && !resim.eski && resim.balonlar.length === 0
    ? resimler.find((r) => r.eski && r.merkezBelgeId === resim.merkezBelgeId && r.balonlar.length > 0) ?? null : null;

  // Parçanın iş emirleri: Üretim emirleri'nden gelen satırlar, stok kodu kartınkiyle aynı olanlar (596).
  const emirler = useMemo(
    () => (kart ? veri.emir.filter((e) => e.tip === 'İş emri' && e.parcaNo === kart.kod && uretimEmriKimligi(e._id) !== null) : []),
    [veri.emir, kart],
  );
  const emir = emirler.find((e) => e._id === emirKimligi) ?? emirler.find((e) => e.durum === 'Açık') ?? emirler[0] ?? null;
  const uretimEmriId = emir ? uretimEmriKimligi(emir._id) : null;
  const numuneler = useEmirNumuneleri(uretimEmriId);
  const { bildir } = useBildirim();

  // Görüntüleyicideki plan değişikliği kaydedilene dek taslaktır; resim ya da sürümü değişince düşer.
  const duzenler = yetki.onayla;
  const planDuzenler = duzenler && resim?.eski !== true;
  // Okuma ayarları çekmecesi (2038 a): resim değişince yeniden okuma isteği ve tanı sıfırlanır (eski resmin sonucu yenisine karışmasın).
  const okuma = useOkumaAyari();
  const [okumaAcik, okumaAcikYaz] = useState(false);
  const okumaSifirla = okuma.sifirla;
  useEffect(() => { okumaSifirla(); }, [resim?.id, okumaSifirla]);
  const [taslak, taslakYaz] = useState<Balon[] | null>(null);
  useEffect(() => { taslakYaz(null); }, [resim?.id, resim?.surum]);
  // Balon kodu: resimde balonun yanında grubunun adı (aynı balon birden çok grupta olabilir).
  const grupKodlari = useMemo(() => {
    const k: Record<number, string> = {};
    (resim?.gruplar ?? []).forEach((g, sira) => { for (const no of g.balonlar) k[no] = k[no] ? `${k[no]}, ${grupKodu(sira)}` : grupKodu(sira); });
    return k;
  }, [resim?.gruplar]);
  const balonEkleNedeni = planDuzenler ? null : resim?.eski ? `Eski revizyon (Rev ${resim.revizyon ?? ''}) salt okunur; güncel revizyona geç.` : 'Planı düzenlemek için kalite onayı gerekir.';
  const planYaz = useBalonPlaniYaz(malzemeNo);
  const planKaydet = () => {
    if (!resim || !taslak) return;
    planYaz.mutate({ resim, balonlar: planGirdileri(resim.balonlar, taslak) }, {
      onSuccess: () => { taslakYaz(null); bildir('tamam', 'Kontrol planı kaydedildi.'); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Kontrol planı kaydedilemedi.')); },
    });
  };

  // Kartına bağlı yayındaki PDF ve 3B, kalite onayı olan açınca kendiliğinden alınır (1993 a); okuma yazmadığı için ayrı komuttur.
  // Parça başına bir kez denenir: hata olursa açılış başına tek bildirim.
  const esitle = useMerkezdenEsitle();
  const esitlenen = useRef(new Set<number>());
  const alinmamis = parca.data?.alinmamis ?? 0;
  useEffect(() => {
    if (malzemeNo === null || !duzenler || alinmamis === 0 || esitlenen.current.has(malzemeNo)) return;
    esitlenen.current.add(malzemeNo);
    esitle.mutate(malzemeNo, { onError: (h) => { bildir('hata', hataIletisi(h, 'Çizim Merkezi’ndeki resimler alınamadı.')); } });
  }, [malzemeNo, duzenler, alinmamis]);

  const kopyala = usePlanKopyala();
  const planiKopyala = () => {
    if (!resim || !eskiKaynak) return;
    kopyala.mutate({ hedef: resim, kaynak: eskiKaynak }, {
      onSuccess: () => { bildir('tamam', 'Eski revizyonun planı kopyalandı; işaretli balonların yerini kontrol edin.'); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Plan kopyalanamadı.')); },
    });
  };

  // Resim alma ve kaldırma kalite onayıdır (603 a).
  const [merkez, merkezYaz] = useState(false);
  const [kaldirilacak, kaldirilacakYaz] = useState<KmResim | null>(null);
  const resimAl = useResimAl();
  const resimKaldir = useResimKaldir();
  const al = (b: KmMerkezBelgesi) => {
    if (malzemeNo === null) return;
    resimAl.mutate({ malzemeNo, belge: b }, {
      onSuccess: ({ resim: r }) => { merkezYaz(false); resimIdYaz(r.id); bildir('tamam', `${r.ad} parçaya alındı.`); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Resim alınamadı.')); },
    });
  };
  const kaldir = () => {
    if (!kaldirilacak) return;
    resimKaldir.mutate(kaldirilacak, {
      onSuccess: ({ resim: r }) => { kaldirilacakYaz(null); resimIdYaz(null); bildir('tamam', `${r.ad} parçadan kaldırıldı.`); },
      onError: (h) => { kaldirilacakYaz(null); bildir('hata', hataIletisi(h, 'Resim kaldırılamadı.')); },
    });
  };

  // Ölçüm kalite formunun kaydıdır (798); stüdyo Kalite Merkezi ucuna yazar.
  const olcumYaz = useOlcumYaz();
  const yaz: OlcumYazici = useCallback((g) => olcumYaz.mutateAsync(g), [olcumYaz.mutateAsync]);
  const engel = useCallback(() => (taslak !== null ? 'Ölçümden önce kontrol planını kaydedin.' : yetki.yaz ? null : 'Ölçüm yazma yetkiniz yok.'), [taslak, yetki.yaz]);
  const { olcumler, balonlar, gosterilen, olcumlerYaz } = useKaliteFormu({ resim, uretimEmriId, yaz, engel });

  const emirSec = (kimlik: string) => {
    const y = new URLSearchParams(adres);
    if (kimlik) y.set('emir', kimlik); else y.delete('emir');
    adresYaz(y, { replace: true });
  };

  const bos = malzemeNo === null ? 'Parça seçin' : parca.isPending ? 'Yükleniyor' : parca.isError ? undefined : 'Bu parçaya alınmış resim ya da model yok.';

  return (
    <div ref={kokRef} className={`km-st km-st-m-${mobil}${yanAcik ? '' : ' km-st-genis'}${solDar ? ' km-st-sol-dar' : ''}${solDar && solAcilir !== null ? ' km-st-sol-acilir' : ''}`}>
      <div className="km-st-mseg" role="tablist" aria-label="Görünüm">
        {([['dosya', 'Parça'], ['resim', 'Resim'], ['gruplar', 'Gruplar'], ['plan', 'Plan']] as const).map(([k, ad]) => (
          <button key={k} type="button" role="tab" aria-selected={mobil === k} className={mobil === k ? 'on' : ''} onClick={() => { mobilYaz(k); }}>{ad}</button>
        ))}
      </div>

      <aside ref={solRef} id="km-st-sol" className="km-st-sol" aria-label="Parça ve resimler">
        {solDar && yanAcik ? (
          <nav className="km-st-serit" aria-label="Sol panel">
            <button type="button" onClick={solDegistir} aria-label="Sol paneli aç"><Simge ad="chev-right" boyut="k" /><span>Aç</span></button>
            {([['box', 'Parça'], ['file', 'Resim'], ['clipboard-check', 'Emir']] as const).map(([s, ad]) => (
              <button key={ad} type="button" aria-expanded={solAcilir === ad} aria-controls="km-st-sol-icerik" onClick={() => { solAcilirYaz((a) => (a === ad ? null : ad)); }}>
                <Simge ad={s} boyut="k" /><span>{ad}</span>
              </button>
            ))}
          </nav>
        ) : null}
        <div id="km-st-sol-icerik" className="km-st-sol-icerik">
        <section className="km-st-kart">
          <span className="km-st-baslik">Parça</span>
          {kart ? <div className="km-st-parca"><b className="km-st-kod">{kart.kod}</b><span>{kart.ad ?? '—'}</span></div>
            : malzemeNo !== null ? <span className="km-st-soluk">Kart yükleniyor</span> : <span className="km-st-soluk">Malzemeler kartından seçilir.</span>}
          <Dugme tur="ikincil" simge="box" onClick={() => { seciciYaz(true); }}>{malzemeNo === null ? 'Parça seç' : 'Parça değiştir'}</Dugme>
        </section>

        {malzemeNo !== null ? (
          <section className="km-st-kart">
            <span className="km-st-baslik">Resim ve modeller</span>
            {parca.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(parca.error, 'Resimler alınamadı')} yenile={() => { void parca.refetch(); }} />
              : resimler.length ? (
                <ul className="km-st-liste">{resimler.map((r) => (
                  <li key={r.id} className="km-st-belge-satir">
                    <button type="button" className={`km-st-belge${r.id === resim?.id ? ' cur' : ''}`} aria-pressed={r.id === resim?.id} onClick={() => { resimIdYaz(r.id); mobilYaz('resim'); }}>
                      <span className={`km-st-tur km-st-tur-${r.tur}`}><Simge ad={r.tur === 'resim' ? 'file' : 'cube'} boyut="k" /></span>
                      <span className="km-st-belge-ad"><b>{r.ad}</b><small>{[
                        r.revizyon ? `Rev ${r.revizyon}` : null, `${String(r.balonlar.length)} kontrol noktası`,
                        yerKontrolSayisi(r) ? `${String(yerKontrolSayisi(r))} yeri kontrol bekliyor` : null,
                      ].filter(Boolean).join(' · ')}</small></span>
                      {r.eski ? <Rozet ton="uyari">Eski revizyon</Rozet> : null}
                    </button>
                    {duzenler ? (
                      <button type="button" className="km-st-kaldir" aria-label={`${r.ad} resmini kaldır`} onClick={() => { kaldirilacakYaz(r); }}><Simge ad="trash" boyut="k" /></button>
                    ) : null}
                  </li>
                ))}</ul>
              ) : <span className="km-st-soluk">{parca.isPending ? 'Yükleniyor' : 'Belge merkezinden alınmış resim yok.'}</span>}
            {!duzenler && alinmamis > 0 ? (
              <span className="km-st-soluk">Çizim Merkezi’nde bu karta bağlı {String(alinmamis)} yayındaki belge var; kalite onayı olan biri açınca parçaya alınır.</span>
            ) : null}
            {duzenler && eskiKaynak ? (
              <Dugme tur="ikincil" simge="layers" disabled={kopyala.isPending || taslak !== null} onClick={planiKopyala}>Eski revizyondan planı kopyala</Dugme>
            ) : null}
            {resim && resim.tur === 'resim' ? (
              <>
                <Dugme tur="ikincil" simge="grid" onClick={() => { matrisAcikYaz(true); }}>Karakteristik matrisi</Dugme>
                <Dugme tur="ikincil" simge="clipboard-check" onClick={() => { kontrolAcikYaz(true); }}>Kontrol planı</Dugme>
                <Dugme tur="ikincil" simge="gauge" onClick={() => { msaAcikYaz(true); }}>MSA / GRR</Dugme>
                <Dugme tur="ikincil" simge="chart" onClick={() => { yeterlilikAcikYaz(true); }}>Cp / Cpk</Dugme>
              </>
            ) : null}
            {duzenler && kart ? <Dugme tur="ikincil" simge="plus" onClick={() => { merkezYaz(true); }}>Belge merkezinden al</Dugme> : null}
          </section>
        ) : null}

        {kart ? (
          <section className="km-st-kart">
            <span className="km-st-baslik">Üretim emri</span>
            {emirler.length ? (
              <Secim etiket="Ölçümleri gösterilen emir" value={emir?._id ?? ''} onChange={(o) => { emirSec(o.target.value); }}
                secenekler={emirler.map((e) => ({ deger: e._id, baslik: `${e.no ?? e._id} · ${e.durum ?? ''}` }))} />
            ) : <span className="km-st-soluk">Bu parçanın iş emri yok.</span>}
            {resim && uretimEmriId !== null && yetki.yaz ? (
              <Dugme tur="ikincil" simge="upload" disabled={taslak !== null} onClick={() => { cmmYaz('yukle'); }}>CMM sonucu yükle</Dugme>
            ) : null}
            {resim ? <Dugme tur="ikincil" simge="printer" onClick={() => { cmmYaz('plan'); }}>CMM ölçüm planı</Dugme> : null}
          </section>
        ) : null}
        </div>
      </aside>

      <section className="km-st-orta" aria-label="Teknik resim">
        <div className="km-st-orta-ust">
          <Dugme tur="ikincil" simge="kanban" aria-expanded={yanAcik} aria-controls="km-st-sol km-st-sag" onClick={yanDegistir}>
            {yanAcik ? 'Yan panelleri gizle' : 'Yan panelleri göster'}
          </Dugme>
          {resim && resim.tur === 'resim' ? (
            <Dugme tur="ikincil" simge="tag" className="km-st-gruplar-dugme" onClick={() => { if (!yanAcik) yanDegistir(); }} aria-label="Balon gruplarını göster">
              {`Gruplar · ${String(resim.gruplar?.length ?? 0)}`}
            </Dugme>
          ) : null}
          {yanAcik ? (
            <Dugme tur="ikincil" simge={solDar ? 'chev-right' : 'chev-left'} className="km-st-sol-dugme" aria-expanded={!solDar} aria-controls="km-st-sol-icerik" onClick={solDegistir}>
              {solDar ? 'Sol paneli aç' : 'Sol paneli daralt'}
            </Dugme>
          ) : null}
          <Dugme tur="ikincil" simge="gear" className="km-st-okuma-dugme" aria-expanded={okumaAcik} aria-controls="km-st-okuma" onClick={() => { okumaAcikYaz((a) => !a); }}>Okuma ayarları</Dugme>
          {(!yanAcik || solDar) && kart ? <span className={`km-st-soluk${yanAcik ? ' km-st-sol-ozet' : ''}`}><b className="km-st-kod">{kart.kod}</b>{resim ? ` · ${resim.ad}` : ''}{emir ? ` · ${emir.no ?? ''}` : ''}</span> : null}
        </div>
        {taslak !== null ? (
          <div className="km-st-taslak" role="status">
            <Simge ad="edit" boyut="k" />
            <span>Kontrol planında kaydedilmemiş değişiklik · {String(taslak.length)} nokta</span>
            <Dugme tur="ikincil" simge="x" disabled={planYaz.isPending} onClick={() => { taslakYaz(null); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="check" disabled={planYaz.isPending} onClick={planKaydet}>Planı kaydet</Dugme>
          </div>
        ) : null}
        <div className="km-st-resim">
          {resim ? (
            <Resim resim={resim} yerYaz={planDuzenler && taslak === null} okuma={okuma.okuma} kontrol={{
              ...okuma.kontrol(okumaAcik),
              grupKodlari, secimBildir: seciliYaz, secimAnahtari, saltOkunurNedeni: balonEkleNedeni,
              altSeritEylemi: taslak !== null ? <Dugme tur="birincil" simge="check" disabled={planYaz.isPending} onClick={planKaydet}>Planı kaydet</Dugme> : null,
              balonlar: taslak ?? balonlar, balonlarYaz: (b) => { taslakYaz(b); }, olcumler: gosterilen, olcumlerYaz, saltOkunur: !planDuzenler,
            }} />
          ) : <DurumKutusu durum="bos" mesaj={bos ?? 'Resimler alınamadı.'} />}
          {okumaAcik ? <OkumaAyarlari d={okuma} kapat={() => { okumaAcikYaz(false); }} degistirir={duzenler} dosyaVar={resim !== null} /> : null}
        </div>
      </section>

      {yanAcik ? <SagTutamak govde={() => kokRef.current} sol={() => solRef.current} sutun={() => document.getElementById('km-st-gr')} genislik={sagGenis} yaz={sagGenisDegistir} /> : null}

      <aside id="km-st-gr" className="km-st-gr" aria-label="Balon grupları">
        {resim && resim.tur === 'resim' ? (
          <GrupPaneli key={`${String(resim.id)}-${String(resim.gruplarSurum ?? 0)}`} resim={resim} rota={parca.data?.operasyonlar ?? []} duzenler={duzenler} secili={secili}
            secimTemizle={() => { secimAnahtariYaz((n) => n + 1); }} />
        ) : <span className="km-st-soluk">Gruplar yalnız teknik resimde tanımlanır.</span>}
      </aside>

      <aside id="km-st-sag" className="km-st-sag" aria-label="Numune planı ve numuneler">
        <section className="km-st-kart">
          <span className="km-st-baslik">Numune planı · ilk parça kaynağı</span>
          <NumunePlani malzemeNo={malzemeNo} veri={parca.data} gruplar={resim?.gruplar ?? []} duzenler={duzenler} />
        </section>
        <section className="km-st-kart">
          <span className="km-st-baslik">Numuneler{emir ? ` · ${emir.no ?? ''}` : ''}</span>
          {uretimEmriId === null ? <span className="km-st-soluk">Üretim emri seçilmedi.</span>
            : numuneler.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(numuneler.error, 'Numuneler alınamadı')} yenile={() => { void numuneler.refetch(); }} />
              : numuneler.data?.numuneler.length ? <ul className="km-st-liste">{numuneler.data.numuneler.map((n) => <NumuneSatiri key={n.id} n={n} />)}</ul>
                : <span className="km-st-soluk">{numuneler.isPending ? 'Yükleniyor' : 'Bu emirde numune isteği yok.'}</span>}
          {olcumler.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(olcumler.error, 'Ölçümler alınamadı')} yenile={() => { void olcumler.refetch(); }} /> : null}
        </section>
      </aside>

      <MerkezdenAl acik={merkez} kapat={() => { merkezYaz(false); }} al={al} alinan={resimAl.isPending ? resimAl.variables.belge.id : null} />
      <OnayPenceresi
        acik={kaldirilacak !== null} baslik="Resmi parçadan kaldır" onayMetni="Kaldır" tehlikeli yukleniyor={resimKaldir.isPending}
        onayla={kaldir} vazgec={() => { kaldirilacakYaz(null); }}
      >
        <p>{kaldirilacak?.ad} parçanın resimlerinden kaldırılır. Kontrol planı ve ölçümler silinmez; resim yeniden alınınca geri gelir.</p>
      </OnayPenceresi>
      {resim && uretimEmriId !== null ? (
        <CmmYukle acik={cmm === 'yukle'} kapat={() => { cmmYaz(null); }} uretimEmriId={uretimEmriId} emirAdi={emir?.no ?? emir?._id ?? ''} resim={resim} />
      ) : null}
      {resim ? <CmmPlani acik={cmm === 'plan'} kapat={() => { cmmYaz(null); }} resim={resim} /> : null}
      {resim && matrisAcik ? (
        <KarakteristikMatrisi key={`${String(resim.id)}-${String(resim.karakteristikSurum ?? 0)}`} acik kapat={() => { matrisAcikYaz(false); }} resim={resim}
          rota={parca.data?.operasyonlar ?? []} duzenler={duzenler} />
      ) : null}
      {resim && kontrolAcik ? (
        <KontrolPlani key={`${String(resim.id)}-${String(resim.kontrolTablosuSurum ?? 0)}`} acik kapat={() => { kontrolAcikYaz(false); }} resim={resim}
          rota={parca.data?.operasyonlar ?? []} planlar={parca.data?.numunePlanlari ?? []} duzenler={duzenler} />
      ) : null}
      {resim && msaAcik ? <MsaPenceresi key={resim.id} acik kapat={() => { msaAcikYaz(false); }} resim={resim} duzenler={duzenler} /> : null}
      {resim && yeterlilikAcik ? <YeterlilikPenceresi key={resim.id} acik kapat={() => { yeterlilikAcikYaz(false); }} resim={resim} /> : null}
      <MalzemeSecici acik={secici} kapat={() => { seciciYaz(false); }} sec={(k) => { seciciYaz(false); parcaSec(k.malzemeNo); }} />
    </div>
  );
}
