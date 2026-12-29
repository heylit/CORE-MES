import { useQueries } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { SmartesEmirDurumlariCevabi, SmartesRozetDurumu } from '#paylasilan/sozlesme/smartes.ts';
import { Rozet, Simge, useTelefon, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { gidecekOzeti, SmartesIslemMenusu } from './SmartesIslemleri.tsx';

// 3346: emrin ve adımın SmartES'e gidiş rozeti. Ad ve ton Logo rozetiyle (3344) aynı dildedir: gitti yeşil, sırada gri, yeniden denenecek
// turuncu, durdu kırmızı. İki rozet bağlamada tek ortak bileşene iner (UYUM-BORCU).
export type SmartesEmirBilgisi = SmartesEmirDurumlariCevabi['emirler'][number];
export type SmartesAdimBilgisi = SmartesEmirBilgisi['adimlar'][number];
type Gonderilmez = SmartesAdimBilgisi['gonderilmez'];
// Sunucudaki SMARTES_EMIR_DURUMU_AZAMI ile aynı (paylasilan sözleşmesi zod taşır, istemciye değer olarak alınmaz).
const PAKET = 200;

export const SMARTES_DURUM_ADI: Record<SmartesRozetDurumu, string> = {
  gonderildi: 'SmartES\'te', gonderilmedi: 'Gönderilmedi', degisti: 'Değişti, gönderilmedi', pasif: 'SmartES\'te pasif', sirada: 'Sırada', 'yeniden-denenecek': 'Yeniden denenecek', 'guncelleme-bekliyor': 'Güncelleme bekliyor', 'proje-bekliyor': 'Proje açılıyor', durdu: 'Durdu', kopuk: 'Bağı koparıldı', 'acik-kaldi': 'SmartES\'te açık kaldı', smartesten: 'SmartES\'ten', 'core-yonetir': 'CORE yönetiyor',
  'core-yonetir-al': 'CORE yönetiyor, SmartES sayıyor',
};
const GONDERILMEYEN: readonly SmartesRozetDurumu[] = ['smartesten', 'core-yonetir', 'core-yonetir-al'];
// 4850: SmartES'ten alınan emri yöneten sistem; emrin toplam rozeti. SmartES'ten gelmeyen emirde null.
export const emriYoneten = (durum: SmartesRozetDurumu | null | undefined): 'smartes' | 'core' | null =>
  (durum == null || !GONDERILMEYEN.includes(durum) ? null : durum === 'smartesten' ? 'smartes' : 'core');
export const SMARTES_DURUM_TONU: Record<SmartesRozetDurumu, RozetTonu> = {
  gonderildi: 'tamam', gonderilmedi: 'pasif', degisti: 'uyari', pasif: 'pasif', sirada: 'pasif', 'yeniden-denenecek': 'uyari', 'guncelleme-bekliyor': 'uyari', 'proje-bekliyor': 'bilgi', durdu: 'hata', kopuk: 'pasif', 'acik-kaldi': 'uyari', smartesten: 'bilgi', 'core-yonetir': 'tamam', 'core-yonetir-al': 'tamam',
};
// "—" tek başına üç ayrı şey diyebilir; ipucu ve ekran okuyucu hangisi olduğunu söyler.
export function gonderilmezMetni(g: Gonderilmez): string {
  if (g === 'esleme-yok') return 'SmartES\'e gönderilmez: istasyonun SmartES eşlemesi yok';
  if (g === 'baglanti-kapali') return 'SmartES\'e gönderilmez: SmartES bağlantısı kapalı';
  if (g === 'beklemede') return 'Emir beklemede: başlamamış adım SmartES\'e gönderilmez';
  if (g === 'core-adimi') return 'CORE\'da sayılır: adımın SmartES iş emri yok (emir SmartES\'ten alındı)';
  return 'SmartES\'e gönderilmez: adım gönderilecek durumda değil (taslak, bitmiş ya da fason)';
}

// Görünen emirlerin rozeti 200'lük paketlerle sorulur (açık emir listesi sayfasızdır). Okunamazsa `hata`: ekran "Okunamadı" yazar,
// "—" (gönderilmez) ile karışmasın.
export function useSmartesRozetleri(emirIdleri: readonly number[], etkin = true): { emir: (id: number) => SmartesEmirBilgisi | null; hata: boolean } {
  const tekil = [...new Set(emirIdleri)].sort((a, b) => a - b);
  const paketler: number[][] = [];
  for (let i = 0; i < tekil.length; i += PAKET) paketler.push(tekil.slice(i, i + PAKET));
  const sorgular = useQueries({
    queries: paketler.map((p) => ({
      queryKey: ['smartes', 'emir-durumlari', p.join(',')],
      queryFn: () => api.get<SmartesEmirDurumlariCevabi>(`/smartes/emir-durumlari?emir=${p.join(',')}`),
      enabled: etkin,
      staleTime: 30_000,
      retry: false,
    })),
  });
  const harita = new Map(sorgular.flatMap((s) => s.data?.emirler ?? []).map((e) => [e.emirId, e]));
  return { emir: (id) => harita.get(id) ?? null, hata: sorgular.some((s) => s.isError) };
}

// Başlıkta `baslik` ile "SmartES: Durdu" biçimi (yalnız "Durdu" emrin kendi durumu gibi okunur); "SmartES'te" aynı kalır. `emir`: rozet emrin
// toplamıdır, SmartES'ten alınmış emirde yöneteni yazar; adımda nereden geldiği yazar.
export function SmartesRozeti({ durum, gonderilmez, ipucu, hata = false, baslik = false, emir = false, acilir = false }: {
  durum: SmartesRozetDurumu | null; gonderilmez: Gonderilmez; ipucu?: string | null; hata?: boolean; baslik?: boolean; emir?: boolean;
  // Rozet bir menünün düğmesidir: açılır liste oku rozetin içindedir.
  acilir?: boolean;
}) {
  if (hata) return <span className="tc-smartes-rozet-yok">{baslik ? 'SmartES: okunamadı' : 'Okunamadı'}</span>;
  if (durum === null) {
    if (baslik) return null;
    const metin = gonderilmezMetni(gonderilmez);
    return <span className="tc-smartes-rozet-yok" title={metin} aria-label={metin}>{gonderilmez === 'beklemede' ? 'Beklemede' : '—'}</span>;
  }
  const ad = baslik && durum === 'degisti' ? 'Değişti' : emir && durum === 'smartesten' ? 'SmartES yönetiyor' : SMARTES_DURUM_ADI[durum];
  return (
    <span className="tc-smartes-rozet" {...(ipucu ? { title: ipucu } : {})}>
      <Rozet ton={SMARTES_DURUM_TONU[durum]}>
        {(durum === 'gonderildi' || durum === 'core-yonetir' || durum === 'core-yonetir-al') && <Simge ad="check" boyut="k" />}
        {durum === 'gonderilmedi' && <Simge ad="upload" boyut="k" />}
        {(durum === 'degisti' || durum === 'acik-kaldi') && <Simge ad="alert" boyut="k" />}
        {durum === 'pasif' && <Simge ad="pause" boyut="k" />}
        {durum === 'kopuk' && <Simge ad="x" boyut="k" />}
        {durum === 'durdu' && <Simge ad="alert" boyut="k" />}
        {(durum === 'yeniden-denenecek' || durum === 'guncelleme-bekliyor') && <Simge ad="rotate" boyut="k" />}
        {(durum === 'sirada' || durum === 'proje-bekliyor') && <Simge ad="clock" boyut="k" />}
        {durum === 'smartesten' && <Simge ad="download" boyut="k" />}
        {baslik && durum !== 'gonderildi' && durum !== 'pasif' && durum !== 'acik-kaldi' && !GONDERILMEYEN.includes(durum) ? `SmartES: ${ad}` : ad}
        {acilir && <span className="tc-smartes-ok"><Simge ad="chev-right" boyut="k" /></span>}
      </Rozet>
    </span>
  );
}

const onePlan = (d: SmartesRozetDurumu | null) => d === 'durdu' || d === 'yeniden-denenecek' || d === 'guncelleme-bekliyor' || d === 'proje-bekliyor' || d === 'sirada' || d === 'acik-kaldi';

// 4760: emir CORE'a eşitlenmeyi bekliyor. Eşitlemeyi yalnız yönetici açar; başkası durumu görür.
const DEVREYE_METNI: Record<NonNullable<SmartesEmirBilgisi['devreye']>, string> = { bekliyor: 'Devreye alma bekliyor', 'onay-bekliyor': 'Devreye alma onay bekliyor' };
function DevreyeDurumu({ bilgi }: { bilgi: SmartesEmirBilgisi | null }) {
  const acar = useOturum().data?.islemler.includes('ayarlar.yaz') === true;
  if (bilgi === null || bilgi.devreye === null) return null;
  const metin = DEVREYE_METNI[bilgi.devreye];
  return acar ? <Link className="tc-smartes-devreye" to={`/smartes/devreye-alma/${String(bilgi.emirId)}`}>{metin}</Link> : <small className="tc-smartes-devreye">{metin}</small>;
}

// Liste hücresi: emrin toplam rozeti; altında öne çıkan adım ("OP 20 Freze") ve kısa neden, ya da "2/2 adım" (dokunmatikte ipucu okunmaz).
export function SmartesEmirHucresi({ bilgi, hata }: { bilgi: SmartesEmirBilgisi | null; hata: boolean }) {
  const t = bilgi?.toplam ?? null;
  // Telefonda kartta sütun başlığı yoktur: rozet hangi sistemin durumu olduğunu kendisi söyler.
  const telefon = useTelefon();
  // 4619: SmartES'ten alınan emirde geçmiş sayım durumu ya da kalan fark da öne çıkar.
  const one = t && (onePlan(t.durum) || ((t.durum === 'smartesten' || t.durum === 'pasif') && t.neden !== null)) && t.opNo !== null ? bilgi!.adimlar.find((a) => a.opNo === t.opNo) ?? null : null;
  return (
    <span className="tc-smartes-hucre tc-smartes-emir-liste">
      {bilgi !== null && !hata && t !== null && t.durum !== null && emriYoneten(t.durum) === null
        ? <SmartesIslemMenusu bilgi={bilgi} rozet={(acilir) => <SmartesRozeti durum={t.durum} gonderilmez={t.gonderilmez} ipucu={t.neden} emir baslik={telefon} acilir={acilir} />} />
        : <SmartesRozeti durum={t?.durum ?? null} gonderilmez={t?.gonderilmez ?? 'adim-disi'} hata={hata} ipucu={t?.neden} emir baslik={telefon && t?.durum != null} />}
      {!hata && t?.durum === 'degisti' && bilgi !== null && <small className="tc-smartes-alt">{gidecekOzeti(bilgi)}</small>}
      {!hata && t?.durum === 'gonderildi' && <small className="tc-smartes-alt">{t.gonderilen}/{t.toplam} adım</small>}
      {!hata && one && <small className="tc-smartes-alt"><span className="tc-smartes-op">OP {one.opNo} {one.ad}</span>{t?.neden && <> · {t.neden}</>}</small>}
      {!hata && <DevreyeDurumu bilgi={bilgi} />}
    </span>
  );
}

// Ayrıntı başlığı: toplam rozet; duran adım varsa nerede düzeltileceği. Bağlantı izlemeyi gören oraya gider, görmeyen yöneticiye bildirir.
export function SmartesEmirBasligi({ bilgi, hata }: { bilgi: SmartesEmirBilgisi | null; hata: boolean }) {
  const izlemeGorur = useOturum().data?.islemler.includes('sayfa.guvenlik') === true;
  const t = bilgi?.toplam ?? null;
  const ipucu = t?.durum === 'gonderildi' ? `${String(t.gonderilen)}/${String(t.toplam)} adım SmartES'te`
    : emriYoneten(t?.durum) !== null && t !== null ? `Emir SmartES'ten alındı; SmartES'e gönderilmez${t.neden === null ? '' : ` · ${t.neden}`}` : t?.neden ?? null;
  return (
    <>
      {bilgi !== null && !hata && t !== null && t.durum !== null && emriYoneten(t.durum) === null
        ? <SmartesIslemMenusu bilgi={bilgi} rozet={(acilir) => <SmartesRozeti durum={t.durum} gonderilmez={t.gonderilmez} ipucu={ipucu} emir baslik acilir={acilir} />} />
        : <SmartesRozeti durum={t?.durum ?? null} gonderilmez={t?.gonderilmez ?? 'adim-disi'} ipucu={ipucu} hata={hata} emir baslik />}
      {!hata && (t?.durum === 'smartesten' || t?.durum === 'sirada' || t?.durum === 'degisti' || (t?.durum != null && bilgi?.adimlar.some((a) => a.beklemede))) && t.neden !== null && <small className="tc-smartes-alt">{t.neden}</small>}
      {!hata && <DevreyeDurumu bilgi={bilgi} />}
      {!hata && t?.durum === 'durdu' && (izlemeGorur
        ? <Link className="tc-smartes-izleme" to="/sistem/bakim/baglantilar">Bağlantı izlemede aç</Link>
        : <small className="tc-smartes-izleme">Yöneticiye bildirin</small>)}
    </>
  );
}

// Adım satırında: adımın rozeti ve nedeni; SmartES iş emri no ipucunda.
// Okuma hatası yalnız başlıkta yazılır; her adımda yinelenmez.
export function SmartesAdimRozeti({ adim, hata, emirId }: { adim: SmartesAdimBilgisi | null; hata: boolean; emirId?: number }) {
  if (hata || adim === null) return null;
  // Gitmeyen adımda tek başına "—" satırdaki öteki bilgilerle karışır: kısa metin, nedeni ipucunda.
  if (adim.durum === null) {
    const metin = gonderilmezMetni(adim.gonderilmez);
    return <small className="tc-smartes-rozet-yok" title={metin} aria-label={metin}>{adim.gonderilmez === 'core-adimi' ? 'CORE\'da sayılır' : adim.gonderilmez === 'beklemede' ? adim.neden : 'SmartES\'e gitmez'}</small>;
  }
  const { durum } = adim;
  const ipucu = durum === 'gonderildi' || durum === 'smartesten' ? (adim.smartesNo ? `SmartES iş emri ${adim.smartesNo}` : null) : adim.neden;
  const rozet = (acilir: boolean) => <SmartesRozeti durum={durum} gonderilmez={adim.gonderilmez} baslik ipucu={ipucu} acilir={acilir} />;
  return (
    <span className="tc-smartes-hucre tc-smartes-adim">
      {emirId !== undefined && !GONDERILMEYEN.includes(adim.durum) ? <SmartesIslemMenusu bilgi={{ emirId, adimlar: [adim] }} opNo={adim.opNo} rozet={rozet} /> : rozet(false)}
      {adim.neden && adim.durum !== 'gonderildi' && <small className="tc-smartes-alt">{adim.neden}</small>}
    </span>
  );
}
