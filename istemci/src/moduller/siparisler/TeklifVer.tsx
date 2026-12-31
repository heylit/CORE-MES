import { useEffect, useRef, useState, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { Dugme, DurumKutusu, GitBaglantisi, Kart, Rozet, SayfaIciForm } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { TEKLIF_DURUMU, miktarMetni, paraMetni, tarihMetni } from './gorunum.ts';
import { SayfaBasligi } from './SayfaBasligi.tsx';
import { TalepKademeleri, type TalepSonucu } from './TalepKademeleri.tsx';
import { TeklifFormuPenceresi } from './TeklifFormuPenceresi.tsx';
import { kabulSonrasiMi, onayNedenleri, surumOnayiBekler, surumVerilir } from './surum-kosullari.ts';
import { TerminFiyat } from './TerminFiyat.tsx';
import { useOdemeListeleri } from './OdemeSecici.tsx';
import { useFiyatGorur, useYazabilir } from './yazma.ts';
import './siparisler.css';

// Teklifin adresine geçerken gidilecek bölüm yolun durumunda taşınır (sayfa yenilenmez).
interface YolDurumu { bolum?: 'fiyat' }

const BOLUMLER = [
  { id: 'teklif-musteri', baslik: 'Müşteri ve konu' },
  { id: 'teklif-kalemler', baslik: 'Kalemler' },
  { id: 'teklif-fiyat', baslik: 'Fiyat ve termin' },
  { id: 'teklif-kosullar', baslik: 'Koşullar' },
] as const;

const bolumeGit = (id: string) => document.getElementById(id)?.scrollIntoView?.({ block: 'start' });

// Bulunulan bölüm: üstü yapışkan atlama satırının altındaki çizgiyi (satırın üstü + bölümün kaydırma payı) geçmiş son bölüm.
// Kaydırma sonunda alttaki bölümler çizgiye çıkamaz: tıklanan korunur, yoksa son bölüm seçilir. Kaydırma kabukta olur ve olay kabarmaz; belgede yakalanır, çerçeve başına bir kez hesaplanır. Tıklanan bölüm hemen seçilir.
function useGorunenBolum(kimlikler: string, satir: RefObject<HTMLElement | null>): [string | null, (id: string) => void] {
  const [secili, seciliYaz] = useState<string | null>(null);
  useEffect(() => {
    let cerceve = 0;
    let kabuk: Element | null = null;
    const hesapla = () => {
      cerceve = 0;
      const sonda = kabuk !== null && kabuk.scrollTop + kabuk.clientHeight >= kabuk.scrollHeight - 2;
      const ust = satir.current?.getBoundingClientRect().top ?? 0;
      const ids = kimlikler.split(' ').filter((id) => document.getElementById(id) !== null);
      let son: string | null = null;
      for (const id of ids) {
        const o = document.getElementById(id)!;
        const pay = Number.parseFloat(getComputedStyle(o).scrollMarginTop) || 0;
        if (o.getBoundingClientRect().top <= ust + pay + 2) son = id;
      }
      // Sonda çizgiyi geçen bölümden aşağıdaki seçim (tıklanan) korunur; değilse son bölüm seçilir.
      seciliYaz((onceki) => {
        if (!sonda) return son;
        const i = onceki === null ? -1 : ids.indexOf(onceki);
        return i > (son === null ? -1 : ids.indexOf(son)) ? onceki : (ids.at(-1) ?? son);
      });
    };
    const kaydi = (o: Event) => {
      const hedef = o.target instanceof Element ? o.target : document.scrollingElement;
      // Tablo ya da atlama satırı gibi iç kaydırıcılar sayfa kaydırması sayılmaz.
      if (hedef === null || satir.current === null || !hedef.contains(satir.current)) return;
      kabuk = hedef;
      if (cerceve === 0) cerceve = requestAnimationFrame(hesapla);
    };
    document.addEventListener('scroll', kaydi, { capture: true, passive: true });
    return () => { document.removeEventListener('scroll', kaydi, { capture: true }); if (cerceve !== 0) cancelAnimationFrame(cerceve); };
  }, [kimlikler, satir]);
  return [secili, seciliYaz];
}

// 3829 (A): teklif tek sayfada verilir; müşteri ve konu, kalemler, fiyat ve termin, koşullar alt alta, üstte bölüm atlama
// düğmeleri, altta tutar çubuğu. Termin denemesi kayıtlı talep ister: yeni talepte fiyat bölümü talep kaydedilince açılır.
// Kalemler ilk sürümden sonra bu sayfada değişmez ("Düzenle"den değişir, 4687); fiyatı yalnız fiyat yetkisi olan görür.
function Sayfa({ teklif, yol, kapat, tekForm = false }: { tekForm?: boolean; teklif: TeklifAyrintiCevabi | null; yol: YolDurumu; kapat?: () => void }) {
  const gezin = useNavigate();
  const yazabilir = useYazabilir();
  const fiyatGorur = useFiyatGorur();
  const odeme = useOdemeListeleri();
  const [verilen, verilenYaz] = useState<TeklifAyrintiCevabi | null>(null);
  const [formAcik, formAcikYaz] = useState(true);
  const [talepKirli, talepKirliYaz] = useState(false);
  const [talepSurumu, talepSurumuYaz] = useState(teklif?.surum ?? null);

  const talepAcik = yazabilir && (teklif === null || teklif.durum === 'yeni');
  // Talepte yazılmış değişiklik varken kayıt yenilenirse talep formu yeniden kurulmaz; kaydedince ya da değişiklik yokken kurulur.
  if (teklif !== null && !talepKirli && talepSurumu !== teklif.surum) talepSurumuYaz(teklif.surum);
  const fiyatVerir = yazabilir && fiyatGorur && (teklif === null || surumVerilir(teklif));
  const teklifYolu = teklif === null ? '/siparisler/teklifler' : `/siparisler/teklifler/${String(teklif.id)}`;
  const fiyatAcik = teklif !== null && fiyatVerir;
  useEffect(() => { if (yol.bolum === 'fiyat' && fiyatAcik) bolumeGit('teklif-fiyat'); }, []);
  // Yalnız sayfada çizilen bölümün düğmesi gösterilir: kilitli talepte müşteri bölümü, fiyatsız sayfada koşullar yoktur.
  const bolumler = BOLUMLER.filter((b) => (b.id === 'teklif-musteri' ? talepAcik : b.id === 'teklif-kosullar' ? fiyatAcik : true));
  const atlamaRef = useRef<HTMLElement>(null);
  const [secili, seciliYaz] = useGorunenBolum(bolumler.map((b) => b.id).join(' '), atlamaRef);

  if (verilen !== null) {
    const son = verilen.surumler.at(-1) ?? null;
    const bekleyenler = son === null || !surumOnayiBekler(verilen) ? [] : onayNedenleri(son, verilen.paraBirimi, verilen.surumler.slice(0, -1));
    const bekler = verilen.durum === 'onay-bekliyor' || surumOnayiBekler(verilen);
    return (
      <section className="tc-sp">
        <SayfaBasligi baslik={`Teklif ver: ${verilen.no}`} alt={verilen.baslik} geriYol={teklifYolu} geriMetni="Teklife dön" />
        <Kart baslik={bekler ? 'Onay bekliyor' : 'Teklif verildi'}>
          <div className="tc-sp-yigin">
            <p className={bekler ? 'tc-sp-bildirim tc-sp-bildirim-uyari' : 'tc-sp-bildirim tc-sp-bildirim-tamam'} role="status">
              <strong>{`Sürüm ${String(verilen.sonSurumNo ?? '')} ${bekler ? 'onay bekliyor' : 'verildi'}`}</strong>
              {bekler
                ? `${bekleyenler.length === 0 ? '' : ` Neden: ${bekleyenler.join('; ')}.`} Onay verilince teklif müşteriye gider; teklif formu onaydan sonra alınır.`
                : ` ${son === null ? '' : `Tutar ${paraMetni(son.toplam, verilen.paraBirimi)}${son.iskontoOrani === null ? '' : `, iskonto %${miktarMetni(son.iskontoOrani)}`}. `}Teklif formunu yazdırın ya da PDF alın.`}
              {kabulSonrasiMi(verilen) && ` Kabul edilen sürüm ${String(verilen.kabulSurumu ?? '')}${verilen.durum === 'siparis' ? ' ve sipariş' : ''} yerinde kalır; müşteri yeni sürümü kabul edince teklifte kaydedin.`}
            </p>
            <div className="tc-sp-alt-cubuk">
              {!bekler && son !== null && fiyatGorur && <Dugme simge="printer" onClick={() => formAcikYaz(true)}>Teklif formu</Dugme>}
              <Dugme tur="birincil" simge="next" onClick={() => { void gezin(teklifYolu); }}>Teklife git</Dugme>
            </div>
          </div>
        </Kart>
        {!bekler && son !== null && fiyatGorur && <TeklifFormuPenceresi acik={formAcik} kapat={() => formAcikYaz(false)} teklif={verilen} surum={son} />}
      </section>
    );
  }

  // 4457: yeni teklif tek formda açılır (bütün kalemler fiyatlıysa sürümüyle); kayıttan sonra teklifin sayfasına gidilir.
  const kaydedildi = ({ teklif: cevap }: TalepSonucu) => {
    if (teklif === null || !fiyatVerir) { void gezin(`/siparisler/teklifler/${String(cevap.id)}`, { replace: teklif === null }); return; }
    talepKirliYaz(false);
  };
  const durum = teklif === null ? null : TEKLIF_DURUMU[teklif.durum];
  const fiyatNedeni = !fiyatVerir ? 'Fiyatı fiyat yetkisi olan girip sürümü verir.' : null;

  // 4687: verilmiş teklif yeni teklifin tek formunda düzenlenir; son sürümün değerleriyle dolu açılır, kaydedince yeni sürüm olur.
  if (teklif !== null && tekForm && durum !== null) {
    if (!fiyatVerir) return <DurumKutusu durum="bos" mesaj="Verilmiş teklifi teklif yazma ve satış fiyatı görme yetkisi birlikte olan düzenler." />;
    return (
      <section className="tc-sp">
        <SayfaBasligi baslik={`Teklifi düzenle: ${teklif.no}`} alt={`Sürüm ${String(teklif.sonSurumNo ?? '')} ile dolduruldu; kaydedince sürüm ${String((teklif.sonSurumNo ?? 0) + 1)} olur, sürüm ${String(teklif.sonSurumNo ?? '')} aynen kalır.`}
          ek={<Rozet ton={durum.ton}>{durum.etiket}</Rozet>} geriYol={teklifYolu} geriMetni="Teklife dön" />
        {odeme.listeler === undefined
          ? (odeme.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(odeme.error, 'Ödeme seçenekleri alınamadı')} /> : <DurumKutusu durum="yukleniyor" />)
          : (
            // Anahtar kaydın sürümüne bağlı değildir: başkası araya girince kayıt yenilenir, yazılanlar formda kalır.
            <TalepKademeleri key="duzenle" teklif={teklif} fiyatVerir={fiyatVerir} odemeListeleri={odeme.listeler} altindaFiyat={false} kirliYaz={talepKirliYaz}
              kaydedildi={({ teklif: cevap }) => verilenYaz(cevap)} vazgec={() => { void gezin(teklifYolu); }} />
          )}
      </section>
    );
  }

  // 4423: yeni teklif listenin sayfasında açılır. 4457: tek form; fiyat yetkisi olan kalem fiyatlarını ve koşulları da girer.
  if (teklif === null) {
    const yeni = fiyatVerir && odeme.listeler === undefined
      ? (odeme.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(odeme.error, 'Ödeme seçenekleri alınamadı')} /> : <DurumKutusu durum="yukleniyor" />)
      : (
        <TalepKademeleri key="yeni" teklif={null} fiyatVerir={fiyatVerir} odemeListeleri={odeme.listeler} altindaFiyat={false} kirliYaz={talepKirliYaz} kaydedildi={kaydedildi}
          {...(kapat === undefined ? {} : { vazgec: kapat })} />
      );
    const alt = fiyatVerir ? 'Müşteri, kalemler, fiyat ve koşullar tek formda; bütün kalemler fiyatlıysa teklif ilk sürümüyle açılır.' : 'Müşteri ve kalemler; fiyatı fiyat yetkisi olan girer.';
    if (kapat !== undefined) return <SayfaIciForm baslik="Yeni teklif" alt={alt} kapat={kapat}>{yeni}</SayfaIciForm>;
    return (
      <section className="tc-sp">
        <SayfaBasligi baslik="Yeni teklif" alt={alt} geriYol={teklifYolu} geriMetni="Tekliflere dön" />
        {yeni}
      </section>
    );
  }

  return (
    <section className="tc-sp">
      <SayfaBasligi
        baslik={teklif === null ? 'Yeni teklif' : `Teklif ver: ${teklif.no}`}
        alt={teklif === null
          ? 'Müşteri, kalemler, fiyat ve termin, koşullar: aynı sayfada alt alta.'
          : `${teklif.baslik} · ${teklif.firmaAd ?? `Firma ${String(teklif.firmaId)}`} · İstenen teslim ${tarihMetni(teklif.istenenTarih)}`}
        {...(durum === null ? {} : { ek: <Rozet ton={durum.ton}>{durum.etiket}</Rozet> })}
        geriYol={teklifYolu}
        geriMetni={teklif === null ? 'Tekliflere dön' : 'Teklife dön'}
      />
      {teklif !== null && teklif.rfqId !== null && (
        <p className="tc-sp-ipucu tc-sp-rfq-bagi">Dayandığı RFQ: <GitBaglantisi to={`/siparisler/rfq/${String(teklif.rfqId)}`}>{teklif.rfqNo ?? `RFQ ${String(teklif.rfqId)}`}</GitBaglantisi></p>
      )}
      <nav ref={atlamaRef} className="tc-sp-atlama" aria-label="Teklif bölümleri">
        {bolumler.map((b) => (
          <Dugme key={b.id} tur="ikincil" aria-current={secili === b.id ? 'location' : undefined} onClick={() => { seciliYaz(b.id); bolumeGit(b.id); }}>{b.baslik}</Dugme>
        ))}
      </nav>
      {talepAcik ? (
        <TalepKademeleri
          key={teklif === null ? 'yeni' : `${String(teklif.id)}-${String(talepSurumu)}`}
          teklif={teklif}
          fiyatVerir={fiyatVerir}
          altindaFiyat={fiyatAcik}
          kirliYaz={talepKirliYaz}
          kaydedildi={kaydedildi}
        />
      ) : teklif !== null && (
        <section id="teklif-kalemler" className="tc-sp-bolum" aria-label="Kalemler">
          <Kart baslik="Müşteri ve kalemler">
            <div className="tc-sp-kilitli">
              <p className="tc-sp-bildirim" role="status">{kabulSonrasiMi(teklif) ? 'Kabulden sonra kalem ve miktar değişmez; yalnız fiyat ve koşullar değişir.' : 'Burada yalnız fiyat ve koşullar değişir; kalemler teklifte "Düzenle"den değişir.'}</p>
              {talepKirli && <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">Siz yazarken bu teklife sürüm verildi; talepte kaydetmediğiniz değişiklik alınmadı.</p>}
              <ul className="tc-sp-surumler" aria-label="Talep kalemleri">
                {teklif.satirlar.map((s) => <li key={s.id}><span>{s.tanim}</span><span>{`${miktarMetni(s.miktar)}${s.birim ? ` ${s.birim}` : ''}`}</span></li>)}
              </ul>
            </div>
          </Kart>
        </section>
      )}
      {fiyatAcik ? (
        odeme.listeler === undefined
          ? (odeme.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(odeme.error, 'Ödeme seçenekleri alınamadı')} /> : <DurumKutusu durum="yukleniyor" />)
          : <TerminFiyat teklif={teklif} talepKirli={talepAcik && talepKirli} verildi={verilenYaz} odemeListeleri={odeme.listeler} />
      ) : fiyatNedeni !== null && (
        <section id="teklif-fiyat" className="tc-sp-bolum" aria-label="Fiyat ve termin">
          <Kart baslik="Fiyat ve termin">
            <p className="tc-sp-bildirim" role="status">{fiyatNedeni}</p>
          </Kart>
        </section>
      )}
    </section>
  );
}

// /siparisler/teklifler/yeni ve /:id/duzenle: sayfa başından; /:id/teklif-ver: fiyat bölümünden (yeni sürüm).
export function TeklifVer({ duzenle = false, kapat }: { duzenle?: boolean; kapat?: () => void }) {
  const ham = useParams()['id'];
  const id = ham === undefined ? null : Number(ham);
  const yolDurumu = (useLocation().state ?? {}) as YolDurumu;
  const teklif = useQuery({
    queryKey: anahtarlar.teklif(id ?? 0),
    queryFn: () => api.get<TeklifAyrintiCevabi>(`/siparisler/teklifler/${String(id)}`),
    enabled: id !== null && Number.isInteger(id) && id > 0,
    refetchOnWindowFocus: false,
  });
  if (id === null) return <Sayfa teklif={null} yol={{}} {...(kapat === undefined ? {} : { kapat })} />;
  if (teklif.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (teklif.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(teklif.error, 'Teklif alınamadı')} yenile={() => { void teklif.refetch(); }} />;
  const t = teklif.data;
  if (t.arsiv !== null) return <DurumKutusu durum="bos" mesaj={duzenle ? 'Arşivdeki teklif düzenlenmez.' : 'Arşivdeki teklife sürüm verilmez.'} />;
  if (duzenle && t.durum !== 'yeni' && surumVerilir(t) && !kabulSonrasiMi(t)) return <Sayfa key={t.id} teklif={t} yol={{}} tekForm />;
  if (duzenle && t.durum !== 'yeni') return <DurumKutusu durum="bos" mesaj="Kabul edilmiş, siparişe dönmüş ya da reddedilmiş teklif düzenlenmez." />;
  if (!duzenle && !surumVerilir(t)) return <DurumKutusu durum="bos" mesaj={`Bu teklife sürüm verilmez (${TEKLIF_DURUMU[t.durum].etiket}).`} />;
  return <Sayfa key={t.id} teklif={t} yol={duzenle ? yolDurumu : { bolum: 'fiyat', ...yolDurumu }} />;
}
