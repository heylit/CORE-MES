import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { LogoOtomatikAlmaTuru, LogoSipariseEkleCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { LogoBekleyenBelge, LogoBekleyenHali, LogoBekleyenlerCevabi, LogoBelgeAyrintisiCevabi, LogoEksigi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { Bant, DurumKutusu, Dugme, FirmaLogoCariEylemleri, useBildirim, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { AYNA_TURU, AynaKalemTablosu, basHarf, useLogoAyna } from './AynaSatiri.tsx';
import { CiftSayimKarari, LogoFarkUyarisi } from './LogoKarari.tsx';
import './otomatik-alma.css';

export { KalemKarti } from './AynaSatiri.tsx';

// 4763: eksiği yüzünden CORE kaydı olmamış Logo belgesi (sipariş, teklif, talep) ve açılmış kayda girmemiş Logo satırları. Liste, belge
// sayfası ve kaydın sayfası aynı parçaları kullanır: neyin eksik olduğu, firma ve kart eylemleri (yetkisi olana), Logo kalemleri.
export const BEKLEYEN_HALI: Readonly<Record<LogoBekleyenHali, { ton: RozetTonu; metin: string }>> = {
  eksik: { ton: 'uyari', metin: 'Eksik belge' }, oneri: { ton: 'bilgi', metin: 'Logo\'da öneri' }, 'cift-sayim': { ton: 'uyari', metin: 'Çift sayım şüphesi' },
  iptal: { ton: 'pasif', metin: 'Logo\'da iptal' }, okunamadi: { ton: 'hata', metin: 'Okunamadı' }, alinmaz: { ton: 'pasif', metin: 'Açık satırı yok' },
};
function halMetni(tur: LogoOtomatikAlmaTuru, hal: LogoBekleyenHali): { baslik: string; sonra: string } {
  const ad = AYNA_TURU[tur].cogul;
  switch (hal) {
    case 'eksik': return { baslik: `Eksiği var, henüz ${ad} değil`, sonra: `Eksik giderilince aynı numarayla ${ad} olur.` };
    case 'oneri': return { baslik: 'Logo\'da öneri durumunda', sonra: `Logo'da sevk edilebilir yapılınca ve eksiği kalmayınca aynı numarayla ${ad} olur.` };
    case 'cift-sayim': return { baslik: 'Çift sayılmasın diye bekliyor', sonra: `CORE'da aynı ${ad} olabilir; bağlanınca ya da yeni ${ad} olarak alınınca kalkar.` };
    case 'iptal': return { baslik: 'Logo\'da iptal edildi ya da silindi', sonra: `${basHarf(ad)} olmaz.` };
    case 'okunamadi': return { baslik: 'Logo\'dan okunamadı', sonra: 'Sonraki turda yeniden okunur.' };
    case 'alinmaz': return { baslik: 'Logo\'da açık satırı kalmadı', sonra: `${basHarf(ad)} olmaz.` };
  }
}

// "2 malzeme, firma": listedeki Eksik sütunu, sipariş başlığı ve PDF ibaresi aynı metni yazar. Eksik yoksa null.
export function eksikOzeti(e: LogoEksigi | null): string | null {
  if (e === null) return null;
  const p = [
    e.malzeme > 0 && `${String(e.malzeme)} malzeme`, e.satir > 0 && `${String(e.satir)} satır`, e.eklenecek > 0 && `${String(e.eklenecek)} eklenecek satır`,
    e.fiyat > 0 && `${String(e.fiyat)} fiyat`, e.firma && 'firma', e.termin && 'termin', e.diger && 'belge bilgisi',
  ].filter((x) => x !== false);
  return p.length === 0 ? null : p.join(', ');
}
// Listenin Eksik sütunu: eksiği ve Logo'da sonradan değişmiş olması. Değişiklik eksik sayılmaz, kâğıda EKSİK ibaresi yazdırmaz.
export const eksikHucreMetni = (e: LogoEksigi | null): string | null =>
  [eksikOzeti(e), e?.logodaDegisti === true ? 'Logo\'da değişti' : null].filter((x) => x !== null).join(' · ') || null;
// Listenin Eksik hücresi: basınca eksiği tamamlama penceresi açılır; satıra basış (belgeyi açma) tetiklenmez.
export function EksikDugmesi({ no, metin, ipucu, ac }: { no: string; metin: string; ipucu: string | undefined; ac: () => void }) {
  return (
    <Dugme className="tc-ayna-eksik-dugme" simge="alert" title={ipucu} aria-label={`${no} eksiği: ${metin}`} aria-haspopup="dialog"
      onClick={(o) => { o.stopPropagation(); ac(); }}>{metin}</Dugme>
  );
}
export const logodaKalanSatir = (e: LogoEksigi | null): number => (e === null ? 0 : e.malzeme + e.satir + e.eklenecek);
// Yan pencerede gösterilecek bir şey var mı: Logo'da kalan satır ya da değişiklik; yoksa null, varsa düğmenin ipucu.
export const logoPenceresiIpucu = (e: LogoEksigi | null): string | null => (logodaKalanSatir(e) > 0 ? 'Logo\'da kalan satırları göster' : e?.logodaDegisti === true ? 'Logo\'da değişeni göster' : null);

// Listenin Eksik hücresi. Henüz CORE kaydı olmamış belgede (`bekleyen`) hep düğmedir; açılmış kayıtta yalnız pencerede gösterilecek bir şey varsa.
// Bileşen değil işlevdir: tablo boş hücreyi (null) görüp eksiği olmayan listede sütunu gizler.
export function eksikHucresi({ no, eksik, bekleyen, ac }: { no: string; eksik: LogoEksigi | null; bekleyen: Pick<LogoBekleyenBelge, 'hal' | 'nedenler'> | null; ac: () => void }): ReactNode {
  const metin = eksikHucreMetni(eksik);
  if (bekleyen !== null) return <EksikDugmesi no={no} metin={metin ?? BEKLEYEN_HALI[bekleyen.hal].metin} ipucu={bekleyen.nedenler.join('\n') || undefined} ac={ac} />;
  const ipucu = logoPenceresiIpucu(eksik);
  return metin === null || ipucu === null ? metin : <EksikDugmesi no={no} metin={metin} ipucu={ipucu} ac={ac} />;
}

export const useLogoBelgesi = (tur: LogoOtomatikAlmaTuru, logoKayitNo: number) => useQuery({
  queryKey: ['logo', 'ayna', tur, 'belge', logoKayitNo],
  queryFn: () => api.get<LogoBelgeAyrintisiCevabi>(`/logo/ayna/${tur}/${String(logoKayitNo)}/belge`),
  enabled: Number.isSafeInteger(logoKayitNo) && logoKayitNo > 0,
});
// 4763 S4: istemcide süzülen sipariş listesine bekleyen belgeler ve siparişlerin Logo'da kalan satırları.
export const useLogoBekleyenleri = (tur: LogoOtomatikAlmaTuru, acik: boolean) => useQuery({
  queryKey: ['logo', 'ayna', tur, 'bekleyenler'],
  queryFn: () => api.get<LogoBekleyenlerCevabi>(`/logo/ayna/${tur}/bekleyenler`),
  enabled: acik,
});
export const useSiparisinLogoEksigi = (tur: LogoOtomatikAlmaTuru, siparisId: number) => useQuery({
  queryKey: ['logo', 'ayna', tur, 'siparis', siparisId],
  queryFn: () => api.get<SiparisinLogoEksigiCevabi>(`/logo/ayna/${tur}/siparis/${String(siparisId)}/eksik`),
  enabled: Number.isSafeInteger(siparisId) && siparisId > 0,
});

// Kart ya da firma hazır olunca belge yalnız işaretlenir, sunucu onu sıradaki uyanışta (5 sn) değerlendirir: ekran hemen ve o arada iki
// kez daha tazelenir, kişi sayfayı yenilemek zorunda kalmaz.
export const DEGERLENDIRME_BEKLEMELERI_MS: readonly number[] = [6_000, 15_000];
function useBelgeleriTazele(tur: LogoOtomatikAlmaTuru): () => void {
  const istemci = useQueryClient();
  const tazele = () => {
    void istemci.invalidateQueries({ queryKey: ['logo', 'ayna', tur] });
    void istemci.invalidateQueries({ queryKey: tur.startsWith('satin-alma') ? ['satin-alma'] : ['siparisler', tur === 'satis-teklifi' ? 'teklif' : 'siparis'] });
  };
  return () => {
    tazele();
    for (const ms of DEGERLENDIRME_BEKLEMELERI_MS) setTimeout(tazele, ms);
  };
}

const TAMAMLANIR: ReadonlySet<LogoBekleyenHali> = new Set(['eksik', 'oneri', 'cift-sayim']);

function SenkronKapaliNotu({ tur }: { tur: LogoOtomatikAlmaTuru }) {
  const durum = useLogoAyna(tur).data?.durum;
  if (durum === undefined || durum === 'calisiyor') return null;
  return <p>Logo senkronu şu an çalışmıyor; eksik giderilse de senkron çalışana kadar bekler.</p>;
}

// Bekleyen belgenin eksiği: nedenler, firma eylemleri ve kalemler.
export function LogoBelgeEksikleri({ tur, belge }: { tur: LogoOtomatikAlmaTuru; belge: LogoBekleyenBelge }) {
  const tazele = useBelgeleriTazele(tur);
  const firma = AYNA_TURU[tur].firma;
  const { ton } = BEKLEYEN_HALI[belge.hal];
  const h = halMetni(tur, belge.hal);
  const tamamlanir = TAMAMLANIR.has(belge.hal);
  return (
    <div className="tc-ayna-ayrinti">
      <Bant ton={ton === 'hata' ? 'hata' : ton === 'pasif' ? 'bilgi' : 'uyari'} rol="note" baslik={h.baslik}>
        {belge.nedenler.length > 0 && <ul className="tc-ayna-nedenler">{belge.nedenler.map((n) => <li key={n}>{n}</li>)}</ul>}
        <p>{`${h.sonra} O zamana kadar plana, stoka ve toplamlara girmez.`}</p>
        {tamamlanir && <SenkronKapaliNotu tur={tur} />}
      </Bant>
      {belge.hal === 'cift-sayim' && <CiftSayimKarari tur={tur} belge={belge} tazele={tazele} />}
      {tamamlanir && firma !== null && belge.coreFirma === null && belge.cariKodu !== null && (
        <section className="tc-ayna-firma-eylem" aria-label={`${firma} CORE'da yok`}>
          <p>{`${firma} ${belge.cariAdi ?? ''} (Logo ${belge.cariKodu}) CORE'da yok.`}</p>
          <FirmaLogoCariEylemleri kod={belge.cariKodu} tur={firma === 'Müşteri' ? 'musteri' : 'tedarikci'} bitti={() => { tazele(); }} />
        </section>
      )}
      {belge.kalemler.length > 0 && <AynaKalemTablosu a={{ satirlar: belge.kalemler, paraBirimi: belge.paraBirimi }} kalemDegisti={tazele} eylemsiz={!tamamlanir} />}
    </div>
  );
}

// Listedeki yan pencerenin içi: belge taze okunur; bu arada CORE kaydı olduysa ona bağlantı. Numarası bilinen talebe numarasıyla gidilir.
export function LogoBelgePenceresi({ tur, logoKayitNo, no = null }: { tur: LogoOtomatikAlmaTuru; logoKayitNo: number; no?: string | null }) {
  const s = useLogoBelgesi(tur, logoKayitNo);
  if (s.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (s.isError) return <DurumKutusu durum="hata" mesaj="Logo belgesi alınamadı" hata={s.error} yenile={() => { void s.refetch(); }} />;
  if (s.data.siparisId !== null) {
    const t = AYNA_TURU[tur];
    return (
      <Bant ton="tamam">
        {`Bu belge artık CORE ${t.i}. `}
        {(t.baglanti === undefined || no !== null) && <Link to={t.baglanti?.({ coreId: s.data.siparisId, coreNo: no ?? '' }) ?? `${t.yol}${String(s.data.siparisId)}`}>{`${basHarf(t.i)} aç`}</Link>}
      </Bant>
    );
  }
  return s.data.belge === null ? <DurumKutusu durum="bos" mesaj="Bu Logo belgesi artık beklemiyor." /> : <LogoBelgeEksikleri tur={tur} belge={s.data.belge} />;
}

// Açılmış siparişe girmemiş Logo satırları. Taslağa kendiliğinden eklenir; onaylıya onaylama yetkisi olan "Siparişe ekle" ile ekler
// (onaylayanın görmediği satır onaylı sayılmaz). 'islemde': talep taslaktan çıkmış, taslağa dönmeden satır eklenmez. Eksik yoksa hiçbir
// şey çizilmez (bosMetni verilirse o yazılır).
export function SiparisinLogoEksikleri({ tur, siparisId, durum, onaylayabilir = false, bosMetni }: {
  tur: LogoOtomatikAlmaTuru; siparisId: number; durum: 'taslak' | 'onayli' | 'islemde' | 'kapali'; onaylayabilir?: boolean;
  // Yan pencerede: eksik kalmayınca (ya da okunurken) pencere boş durmasın.
  bosMetni?: string;
}) {
  const s = useSiparisinLogoEksigi(tur, siparisId);
  const tazele = useBelgeleriTazele(tur);
  const { bildir } = useBildirim();
  const e = s.data?.eksik ?? null;
  const ekle = useMutation({
    mutationFn: (logoKayitNo: number) => tekrarKorumaliGonder((deneme) =>
      api.post<LogoSipariseEkleCevabi>(`/logo/ayna/${tur}/${String(logoKayitNo)}/siparise-ekle`, {}, deneme)),
    onSuccess: (c) => {
      bildir('tamam', `${String(c.eklenen)} satır ${c.siparisNo} siparişine eklendi.${c.eksikSatir > 0 ? ` ${String(c.eksikSatir)} satır eksik kaldı.` : ''}`);
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Satır siparişe eklenemedi')); },
    onSettled: tazele,
  });
  if (s.isError) return <DurumKutusu durum="hata" mesaj="Logo'da kalan satırlar alınamadı" hata={s.error} yenile={() => { void s.refetch(); }} />;
  const fark = s.data?.fark ?? null;
  const farkUyarisi = fark === null ? null : <LogoFarkUyarisi tur={tur} siparisId={siparisId} fark={fark} kapali={durum === 'kapali'} tazele={tazele} />;
  if (e === null && farkUyarisi !== null) return farkUyarisi;
  if (e === null) return bosMetni === undefined ? null : s.isPending ? <DurumKutusu durum="yukleniyor" /> : <DurumKutusu durum="bos" mesaj={bosMetni} />;
  const n = e.satirlar.length;
  const eklenecek = e.ozet.eklenecek;
  const t = AYNA_TURU[tur];
  const sonra = durum === 'kapali' ? `${basHarf(t.cogul)} kapandığı için eklenmez.`
    : durum === 'islemde' ? `${basHarf(t.cogul)} taslak olmadığı için eklenmez; taslağa dönerse kendiliğinden eklenir.`
    : durum === 'taslak' ? `Eksik giderilince ${t.e} kendiliğinden eklenir.`
      : onaylayabilir ? 'Sipariş onaylı: eksik giderilince "Siparişe ekle" ile eklenir.' : 'Sipariş onaylı: eksik giderilince siparişi onaylama yetkisi olan ekler.';
  return (
    <>
    {farkUyarisi}
    <section className="tc-ayna-ayrinti" aria-label="Logo'da kalan satırlar">
      <Bant
        ton={durum === 'kapali' ? 'bilgi' : 'uyari'} rol="note" baslik={`Logo ${e.logoNo}: ${String(n)} satır bu ${t.de} yok`}
        eylem={durum === 'onayli' && onaylayabilir && eklenecek > 0
          ? <Dugme tur="birincil" simge="plus" yukleniyor={ekle.isPending} onClick={() => { ekle.mutate(e.logoKayitNo); }}>{`Siparişe ekle (${String(eklenecek)})`}</Dugme>
          : undefined}
      >
        {e.nedenler.length > 0 && <ul className="tc-ayna-nedenler">{e.nedenler.map((x) => <li key={x}>{x}</li>)}</ul>}
        <p>{`${sonra} Toplama, plana ve stoka girmedi.`}</p>
        {durum !== 'kapali' && <SenkronKapaliNotu tur={tur} />}
      </Bant>
      <AynaKalemTablosu a={{ satirlar: e.satirlar, paraBirimi: e.paraBirimi }} kalemDegisti={tazele} eylemsiz={durum === 'kapali'} />
    </section>
    </>
  );
}
