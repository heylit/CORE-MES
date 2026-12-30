import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  BELGE_EK_TOPLAM_EN_COK, BELGE_GONDERIM_METIN_EN_UZUN, BELGE_KONU_EN_UZUN, BELGE_PDF_ADLARI, BELGE_TURU_ADLARI, type SatinAlmaEpostaTuru,
} from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { BelgeGonderimSatiri, PostaHesabimCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import type { BelgeEpostasiGecmisiCevabi, BelgeEpostasiGonderGovdesi, BelgeEpostasiHazirligiCevabi, BelgeEpostasiTaslagiCevabi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, OnayPenceresi, Pencere, Rozet, Simge, useBildirim } from '../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle, kaydet } from '../../../ortak/veri/dosya-aktarimi.ts';
import { belgePdfAl, belgeyiOrtakDosyayaKaydet, type BelgePdfKaynagi } from '../merkez/belge-pdf.ts';
import { teklifIstendiIsaretle } from '../merkez/ui.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../../ortak/veri/istek-kimligi.ts';
import './belge-epostasi.css';

// 4425 E6: belgeyi (Teklif Talep Formu, Sipariş Emri) kişinin kendi hesabıyla tedarikçiye gönderme penceresi. Kime firma kartındaki
// adresle dolu gelir, pencerede değiştirilebilir (4452); belge PDF'i her gönderimde sunucuda kayıttan üretilir. Gönderim kuyruğa girer,
// sonucu Gönderim geçmişi'nde görünür; gönderilemeyen için pencere yeniden gönderilir.
export interface BelgeEpostasiIstegi { tur: SatinAlmaEpostaTuru; talepId: string; firmaId: number; firma: string }

const anahtar = (i: BelgeEpostasiIstegi, ek: 'hazirlik' | 'gecmis') => ['satin-alma', 'belge-epostasi', i.tur, i.talepId, i.firmaId, ek] as const;
const yolu = (i: BelgeEpostasiIstegi) => `/satin-alma-talepleri/${encodeURIComponent(i.talepId)}/belge-epostasi/${i.tur}`;
const DURUM: Record<BelgeGonderimSatiri['durum'], { metin: string; ton: 'bilgi' | 'tamam' | 'hata' }> = {
  bekliyor: { metin: 'Sırada', ton: 'bilgi' }, gonderildi: { metin: 'Gönderildi', ton: 'tamam' }, gonderilemedi: { metin: 'Gönderilemedi', ton: 'hata' },
};
const YUKLEME_KABUL = '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,application/pdf,image/png,image/jpeg';
export const boyutMetni = (b: number) => (b < 1024 * 1024 ? `${String(Math.max(1, Math.round(b / 1024)))} KB` : `${(b / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`);
const zaman = (z: string) => new Date(z).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
const ccListesi = (m: string) => m.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
// Sunucudaki kuralın kaba eşi (tek adres, boşluk ve açılı ayraç yok); kesin denetim sunucuda.
export const kimeGecerliMi = (a: string) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(a.trim());
/** 4452: Kime alanı. Firma kartındaki adresle dolu gelir; farklıysa uyarır ve karttakine döndürür, gönderimi engellemez. */
function KimeAlani({ kart, kime, yaz }: { kart: string | null; kime: string; yaz: (x: string) => void }) {
  const farkli = kart !== null && kime.trim().toLowerCase() !== kart.toLowerCase();
  const hata = kime.trim() !== '' && !kimeGecerliMi(kime) ? 'Geçerli bir e-posta adresi yazın.' : undefined;
  const ipucu = kart === null ? 'Firma kartında e-posta yok; adresi yazın.' : farkli ? undefined : 'Firma kartındaki adres; değiştirebilirsiniz.';
  return (
    <div className="sa-belge-eposta-kime-alan">
      <Girdi etiket="Kime" type="email" value={kime} required hata={hata} ipucu={ipucu} autoComplete="off" onChange={(e) => { yaz(e.target.value); }} />
      {farkli && (
        <p className="sa-belge-eposta-kime-uyari" role="note">
          <span>{`Firma kartındaki adresten farklı. Kartta: ${kart}`}</span>
          <Dugme simge="back" onClick={() => { yaz(kart); }}>Karttakine dön</Dugme>
        </p>
      )}
    </div>
  );
}

/** 4441 madde 8 (4425 "kapalıyken görünmez" kararı değişti): E-posta düğmesi satın almayı yazana her zaman görünür; eksik şart pencerede yazar. */
export function useBelgeEpostasiAcik(): boolean {
  const { data: kullanici } = useOturum();
  return kullanici?.islemler.includes('satin-alma.yaz') ?? false;
}

/** Gönderenin adresi (İK'daki iş e-postası): ön izlemenin "Kimden" satırı. Okunamazsa adres yazılmaz, gönderim sunucuda çözülür. */
function useGonderenAdresi(): string | null {
  const durum = useQuery({
    queryKey: ['satin-alma', 'belge-epostasi', 'durum'] as const, staleTime: 60_000,
    queryFn: () => api.get<PostaHesabimCevabi>('/bildirimler/posta-hesabim'),
  });
  return durum.data?.adres ?? null;
}

// Eksik şartın düzeltildiği yer (E2): özellik Bildirim ayarları > E-posta'da, parola Profil > E-posta hesabı'nda.
const AYAR_YOLU = '/bildirim-merkezi/yonetim?sekme=eposta';
const HESAP_YOLU = '/profil#eposta-hesabi';
function EngelSatiri({ h, engel }: { h: BelgeEpostasiHazirligiCevabi; engel: string }) {
  const yer = !h.acik ? { yol: AYAR_YOLU, metin: 'Bildirim ayarları > E-posta' } : !h.hesapVar ? { yol: HESAP_YOLU, metin: 'Profil > E-posta hesabı' } : null;
  return (
    <p className="sa-belge-eposta-engel" role="note">
      {engel}{yer && <> <Link to={yer.yol}>{yer.metin}</Link></>}
    </p>
  );
}

/** Son başarılı ya da sıradaki gönderim (E9 uyarısı); gönderilemeyen sayılmaz. */
export const oncekiGonderim = (g: readonly BelgeGonderimSatiri[]): BelgeGonderimSatiri | null =>
  g.filter((x) => x.durum !== 'gonderilemedi').sort((a, b) => b.zaman.localeCompare(a.zaman))[0] ?? null;

export interface SartnameOzeti { ad: string; sayfa: number; boyut: number }

// 4441 referans 2b: Sipariş Emri PDF'inin arkasına Formlar'daki şartname sipariş başına eklenir. Yüklüyse kutu açık gelir; yüklü değilse
// pasiftir ve yükleneceği yer bağlantıyla gösterilir. Seçim yalnız bu belgeye (Yazdır / PDF, e-posta eki) uygulanır, saklanmaz.
export function SartnameSecimi({ sartname, secili, sec }: { sartname: SartnameOzeti | null; secili: boolean; sec: (x: boolean) => void }) {
  return (
    <div className="sa-belge-sartname">
      <IsaretKutusu etiket={sartname ? `Şartnameyi ekle: ${sartname.ad} (${String(sartname.sayfa)} sayfa, ${boyutMetni(sartname.boyut)})` : 'Şartnameyi ekle'}
        checked={sartname !== null && secili} disabled={sartname === null} onChange={(e) => { sec(e.target.checked); }} />
      {sartname === null
        ? <span className="sa-ekran-not">Şartname yüklü değil. <Link to="/ayarlar?bolum=belge&konu=siparis-emri-formu">Sistem Ayarları &gt; Belge ve numaralar &gt; Sipariş emri formu</Link></span>
        : <span className="sa-ekran-not">Sipariş Emri PDF&apos;inin arkasına eklenir.</span>}
    </div>
  );
}

/** E-posta programında açma bağlantısı (E10): belge üretilemezken aynı alıcı, CC, konu ve metinle. mailto ek taşıyamaz; belge varken
 *  pencere ekli taslak dosyası (.eml) indirir. */
export function postaProgramiAdresi(kime: string, cc: readonly string[], konu: string, metin: string): string {
  const p = [cc.length ? `cc=${encodeURIComponent(cc.join(','))}` : '', `subject=${encodeURIComponent(konu)}`, `body=${encodeURIComponent(metin)}`].filter(Boolean);
  return `mailto:${encodeURIComponent(kime)}?${p.join('&')}`;
}

export function BelgeEpostasiPenceresi({ istek, kapat }: { istek: BelgeEpostasiIstegi | null; kapat: () => void }) {
  const baslik = istek ? `${BELGE_TURU_ADLARI[istek.tur]} e-postası: ${istek.firma}` : 'Belge e-postası';
  return (
    <Pencere acik={istek !== null} kapat={kapat} baslik={baslik} tur="yan">
      {istek && <Icerik key={`${istek.tur}:${istek.talepId}:${String(istek.firmaId)}`} istek={istek} kapat={kapat} />}
    </Pencere>
  );
}

function Icerik({ istek, kapat }: { istek: BelgeEpostasiIstegi; kapat: () => void }) {
  const hazirlik = useQuery({
    queryKey: anahtar(istek, 'hazirlik'),
    queryFn: () => api.get<BelgeEpostasiHazirligiCevabi>(`${yolu(istek)}?firmaId=${String(istek.firmaId)}`),
  });
  const gecmis = useQuery({
    queryKey: anahtar(istek, 'gecmis'),
    queryFn: () => api.get<BelgeEpostasiGecmisiCevabi>(`${yolu(istek)}/gecmis?firmaId=${String(istek.firmaId)}`),
    // Sıradaki gönderim iş sırasıyla sonuçlanır; pencere açıkken sonucu görünsün.
    refetchInterval: (q) => (q.state.data?.gonderimler.some((g) => g.durum === 'bekliyor') ? 5000 : false),
  });
  if (!hazirlik.data) return <DurumKutusu durum={hazirlik.isError ? 'hata' : 'yukleniyor'} hata={hazirlik.error} yenile={() => { void hazirlik.refetch(); }} />;
  return (
    <div className="sa-belge-eposta">
      <Form istek={istek} h={hazirlik.data} onceki={gecmis.data ? oncekiGonderim(gecmis.data.gonderimler) : null} kapat={kapat} />
      <Gecmis gecmis={gecmis} />
    </div>
  );
}

interface Yuklenen { ozet: string; ad: string; boyut: number }

function Form({ istek, h, onceki, kapat }: { istek: BelgeEpostasiIstegi; h: BelgeEpostasiHazirligiCevabi; onceki: BelgeGonderimSatiri | null; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [kime, kimeYaz] = useState(h.kime ?? '');
  const [cc, ccYaz] = useState(h.cc.join(', '));
  const [konu, konuYaz] = useState(h.konu);
  const [metin, metinYaz] = useState(h.metin);
  const [sablonEkleri, sablonEkleriYaz] = useState<Set<string>>(() => new Set(h.sablonEkleri.map((e) => e.ozet)));
  const [talepDosyalari, talepDosyalariYaz] = useState<Set<string>>(() => new Set());
  const [yuklenenler, yuklenenlerYaz] = useState<Yuklenen[]>([]);
  const [oran, oranYaz] = useState<number | null>(null);
  const [onay, onayYaz] = useState(false);
  const [pdfBekliyor, pdfBekliyorYaz] = useState(false);
  const sartname = istek.tur === 'siparis-emri' ? h.sartname ?? null : null;
  const [sartnameli, sartnameliYaz] = useState(true);
  const sartnameEkli = sartname !== null && sartnameli;
  // Sonucu bilinmeyen gönderim (ağ, zaman aşımı, 5xx) aynı kimlikle yinelenir; sunucu reddederse ya da gönderim girerse yeni kimlik.
  const kimlik = useRef<string | null>(null);
  const turAdi = BELGE_TURU_ADLARI[istek.tur];
  // D9 (kullanıcı 17:31Z madde 7, karar 4462 b): yazılanı firmanın göreceği biçimde gösteren ön izleme düzenlemenin yanında
  // (dar ekranda altında) durur ve yazdıkça değişir; gönderim aynı pencereden.
  const gonderen = useGonderenAdresi();

  const toplam = (h.belge?.boyut ?? 0) + (sartnameEkli ? sartname.boyut : 0)
    + h.sablonEkleri.filter((e) => sablonEkleri.has(e.ozet)).reduce((t, e) => t + e.boyut, 0)
    + h.talepDosyalari.filter((e) => talepDosyalari.has(e.ozet)).reduce((t, e) => t + e.boyut, 0)
    + yuklenenler.reduce((t, e) => t + e.boyut, 0);
  const asim = toplam > BELGE_EK_TOPLAM_EN_COK;
  const engel = h.engel ?? (asim ? `Eklerin toplamı ${boyutMetni(toplam)}; en çok ${boyutMetni(BELGE_EK_TOPLAM_EN_COK)} gönderilir.` : null);
  const kimeTamam = kimeGecerliMi(kime);
  const kimeFarkli = h.kime !== null && kime.trim().toLowerCase() !== h.kime.toLowerCase();

  const govdeKur = (): BelgeEpostasiGonderGovdesi => ({
    firmaId: istek.firmaId, surum: h.surum, kime: kime.trim(), cc: ccListesi(cc), konu, metin, sablonEkleri: [...sablonEkleri], talepDosyalari: [...talepDosyalari],
    yuklenenler: yuklenenler.map(({ ozet, ad }) => ({ ozet, ad })), ...(sartname === null ? {} : { sartname: sartnameli }),
  });
  // Kişinin kendi programı (sistemden gönderilebilse de seçilir): PDF ve seçili ekler taslak dosyasıyla (.eml) gelir; açılınca ekleriyle hazır taslaktır.
  // İndirmeden sonra değişen içerik: inen dosya eskidir, satır yeniden indirmeyi söyler. Seçim sırası içerik sayılmaz.
  const taslakIcerigi = JSON.stringify({ ...govdeKur(), sablonEkleri: [...sablonEkleri].sort(), talepDosyalari: [...talepDosyalari].sort() });
  const taslak = useMutation({
    mutationFn: (_icerik: string) => api.post<BelgeEpostasiTaslagiCevabi>(`${yolu(istek)}/taslak`, govdeKur(), { zamanAsimiMs: 30_000 }),
    onSuccess: (c) => {
      kaydet(Uint8Array.from(atob(c.veri), (k) => k.charCodeAt(0)), c.ad, 'message/rfc822');
    },
    onError: (e) => { bildir('hata', hataIletisi(e, 'E-posta indirilemedi.')); },
  });

  const gonder = useMutation({
    mutationFn: () => {
      kimlik.current ??= yeniIstekKimligi();
      const govde = govdeKur();
      return tekrarKorumaliGonder(
        (d) => api.post<BelgeEpostasiGecmisiCevabi>(`${yolu(istek)}/gonder`, govde, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }),
        { istekKimligi: kimlik.current, zamanAsimiMs: 30_000 },
      );
    },
    onSuccess: (c) => {
      kimlik.current = null;
      onayYaz(false);
      istemci.setQueryData(anahtar(istek, 'gecmis'), c);
      yuklenenlerYaz([]);
      bildir('tamam', `${turAdi} ${istek.firma} için gönderim sırasına alındı.`);
      // 4450: gönderim tarihini sunucu yazdı; ekran yalnız yerelde güncellenir.
      if (istek.tur === 'teklif-talebi') teklifIstendiIsaretle(istek.talepId, String(istek.firmaId), 'e-posta', false);
    },
    onError: (e) => {
      onayYaz(false);
      if (!yenidenDenenebilirMi(e)) kimlik.current = null;
      bildir('hata', hataIletisi(e, 'E-posta gönderilemedi.'));
      // Belge değiştiyse (sürüm) ya da ayar kapandıysa pencere sunucunun son hâlini göstersin.
      void istemci.invalidateQueries({ queryKey: anahtar(istek, 'hazirlik') });
    },
  });
  const yukle = async (d: File | null): Promise<void> => {
    if (d === null) return;
    oranYaz(0);
    try {
      const ozet = await dosyaYukle(new Uint8Array(await d.arrayBuffer()), oranYaz);
      yuklenenlerYaz((l) => (l.some((x) => x.ozet === ozet) ? l : [...l, { ozet, ad: d.name, boyut: d.size }]));
    } catch (e) {
      bildir('hata', e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'Yükleme kesildi; yeniden seçin.'));
    } finally {
      oranYaz(null);
    }
  };
  const degistir = (yaz: typeof sablonEkleriYaz, ozet: string, acik: boolean) => {
    yaz((s) => { const y = new Set(s); if (acik) y.add(ozet); else y.delete(ozet); return y; });
  };
  const pdf: BelgePdfKaynagi | null = h.belge ? { tur: istek.tur, talepId: istek.talepId, firmaId: istek.firmaId, no: h.belge.no, ...(sartname === null ? {} : { sartname: sartnameli }) } : null;
  // E7 "Önizle": ekteki PDF yeni sekmede açılır. Sekme tıklamayla açılır (sonradan açılan pencereyi tarayıcı engeller); açılamazsa indirilir.
  const onizle = async (indir: boolean): Promise<void> => {
    if (!pdf) return;
    const sekme = indir ? null : window.open('', '_blank');
    pdfBekliyorYaz(true);
    try {
      const d = await belgePdfAl(pdf);
      if (sekme) sekme.location.href = URL.createObjectURL(new Blob([new Uint8Array(d.veri)], { type: 'application/pdf' }));
      else { kaydet(d.veri, h.belge?.ad ?? d.dosyaAdi, 'application/pdf'); belgeyiOrtakDosyayaKaydet(pdf); }
    } catch (e) {
      sekme?.close();
      bildir('hata', hataIletisi(e, 'PDF alınamadı.'));
    } finally {
      pdfBekliyorYaz(false);
    }
  };
  const formKimligi = `belge-eposta-${istek.tur}`;
  // E8: gönderim onaydan sonra; Vazgeç yazma yapmaz.
  const sunmak = (e: FormEvent) => { e.preventDefault(); if (engel === null && kimeTamam) onayYaz(true); };
  return (
    <>
      {engel !== null && <EngelSatiri h={h} engel={engel} />}
      {onceki && (
        <p className="sa-belge-eposta-once" role="note">
          {`Bu belge bu firmaya ${zaman(onceki.zaman)} tarihinde ${onceki.durum === 'bekliyor' ? 'gönderim sırasına alındı' : 'gönderildi'}; yeniden gönderirseniz ikinci e-posta gider.`}
          {istek.tur === 'teklif-talebi' && !hatirlatmaMi(konu) && (
            <> <Dugme simge="clock" onClick={() => { const y = hatirlatmaYazisi(h.konu, h.metin, onceki.zaman); konuYaz(y.konu); metinYaz(y.metin); }}>Hatırlatma olarak yaz</Dugme></>
          )}
        </p>
      )}
      <div className="sa-eposta-yan">
      <form id={formKimligi} className="sa-belge-eposta-form" aria-label="E-postayı düzenle" onSubmit={sunmak}>
        <dl className="sa-belge-eposta-kime">
          <dt>Gönderen</dt><dd>{gonderen ?? (h.hesapVar ? 'Kendi e-posta hesabınız' : 'Hesap yok')}{!h.hesapVar && <small>Kendi hesabınızla gider; parolası Profil &gt; E-posta hesabı&apos;nda.</small>}</dd>
        </dl>
        <KimeAlani kart={h.kime} kime={kime} yaz={kimeYaz} />
        <Girdi etiket="CC" value={cc} onChange={(e) => { ccYaz(e.target.value); }}
          ipucu={h.alanAdlari.length === 0 ? 'Şirket alan adı tanımlı değil; CC eklenemez.' : `Yalnız şirket adresleri (${h.alanAdlari.join(', ')}); virgülle ayırın.`} />
        <Girdi etiket="Konu" value={konu} required maxLength={BELGE_KONU_EN_UZUN} onChange={(e) => { konuYaz(e.target.value); }} />
        <CokSatir etiket="Metin" rows={8} value={metin} maxLength={BELGE_GONDERIM_METIN_EN_UZUN} onChange={(e) => { metinYaz(e.target.value); }} />
        <fieldset className="sa-belge-eposta-ekler" disabled={oran !== null || gonder.isPending}>
          <legend>Ekler</legend>
          <div className="sa-belge-eposta-ek">
            <IsaretKutusu etiket={h.belge ? `${h.belge.ad} (${boyutMetni(h.belge.boyut)})` : `${BELGE_PDF_ADLARI[istek.tur]} PDF'i`} checked disabled readOnly />
            {h.belge && <Dugme simge="eye" disabled={pdfBekliyor} onClick={() => { void onizle(false); }} aria-label={`${turAdi} PDF'ini önizle`}>Önizle</Dugme>}
          </div>
          {istek.tur === 'siparis-emri' && h.belge && <SartnameSecimi sartname={sartname} secili={sartnameli} sec={sartnameliYaz} />}
          {h.sablonEkleri.map((e) => (
            <IsaretKutusu key={e.ozet} etiket={`${e.ad} (${boyutMetni(e.boyut)}, şablondan)`} checked={sablonEkleri.has(e.ozet)}
              onChange={(x) => { degistir(sablonEkleriYaz, e.ozet, x.target.checked); }} />
          ))}
          {h.talepDosyalari.map((e) => (
            <IsaretKutusu key={e.ozet} etiket={`${e.ad} (${boyutMetni(e.boyut)}, talepten)`} checked={talepDosyalari.has(e.ozet)}
              onChange={(x) => { degistir(talepDosyalariYaz, e.ozet, x.target.checked); }} />
          ))}
          {yuklenenler.map((e) => (
            <div key={e.ozet} className="sa-belge-eposta-ek">
              <span>{`${e.ad} (${boyutMetni(e.boyut)})`}</span>
              <Dugme simge="trash" aria-label={`${e.ad} çıkar`} onClick={() => { yuklenenlerYaz((l) => l.filter((x) => x.ozet !== e.ozet)); }} />
            </div>
          ))}
          <Girdi etiket="Bilgisayardan dosya ekle" type="file" accept={YUKLEME_KABUL}
            onChange={(e) => { const d = e.target.files?.[0] ?? null; e.target.value = ''; void yukle(d); }}
            ipucu={`PDF, resim ya da Office dosyası. Toplam ${boyutMetni(toplam)}, en çok ${boyutMetni(BELGE_EK_TOPLAM_EN_COK)}.`} />
          {oran !== null && <span className="sa-belge-eposta-yukleme"><progress max={1} value={oran} aria-label="Yükleniyor" />{`Yükleniyor %${String(Math.round(oran * 100))}`}</span>}
        </fieldset>
      </form>
      <div className="sa-eposta-oniz-yer">
        <EpostaOnizlemesi gonderen={gonderen ?? (h.hesapVar ? 'Kendi e-posta hesabınız' : 'Hesap yok')} kime={kime.trim() === '' ? null : kime.trim()} cc={ccListesi(cc)} konu={konu} metin={metin}
          toplam={toplam} onizle={pdf ? () => { void onizle(false); } : null} bekliyor={pdfBekliyor}
          ekler={[
            ...(h.belge ? [{ ad: h.belge.ad, boyut: h.belge.boyut + (sartnameEkli ? sartname.boyut : 0), not: sartnameEkli ? 'şartname arkasında' : null, belge: true }] : []),
            ...h.sablonEkleri.filter((e) => sablonEkleri.has(e.ozet)).map((e) => ({ ad: e.ad, boyut: e.boyut, not: null, belge: false })),
            ...h.talepDosyalari.filter((e) => talepDosyalari.has(e.ozet)).map((e) => ({ ad: e.ad, boyut: e.boyut, not: null, belge: false })),
            ...yuklenenler.map((e) => ({ ad: e.ad, boyut: e.boyut, not: null, belge: false })),
          ]} />
      </div>
      </div>
      <div className="sa-belge-eposta-eylemler">
        {taslak.isSuccess && <p className="sa-belge-eposta-indi" role="status">{taslak.variables === taslakIcerigi
          ? 'İnen dosyayı açın; e-posta programınızda taslak olarak gelir. Göndermeden önce ekleri kontrol edin.'
          : 'Değişiklik yaptınız; inen dosya eski. Yeniden indirin.'}</p>}
        <Dugme onClick={kapat}>Kapat</Dugme>
        {h.belge && <Dugme simge="download" disabled={pdfBekliyor} onClick={() => { void onizle(true); }}>PDF indir</Dugme>}
        {h.belge
          ? <Dugme simge="download" disabled={oran !== null || konu.trim() === '' || !kimeTamam} yukleniyor={taslak.isPending} onClick={() => { taslak.mutate(taslakIcerigi); }}
            title={kimeTamam ? 'E-posta, PDF ve seçili eklerle dosya (.eml) olarak iner; açınca e-posta programınızda taslak gelir.' : 'Kime adresini yazın.'}>E-postayı indir ve aç</Dugme>
          : kimeTamam && <a className="tc-dugme tc-dugme-ikincil tc-dugme-normal" href={postaProgramiAdresi(kime.trim(), ccListesi(cc), konu, metin)}>E-posta programında aç</a>}
        <Dugme tur="birincil" simge="mail" type="submit" form={formKimligi} disabled={engel !== null || oran !== null || konu.trim() === '' || !kimeTamam} yukleniyor={gonder.isPending}
          title={engel ?? (kimeTamam ? undefined : 'Kime adresini yazın.')}>Gönder</Dugme>
      </div>
      <OnayPenceresi acik={onay} baslik="E-posta gönderilsin mi?" onayMetni="Gönder" yukleniyor={gonder.isPending}
        onayla={() => { gonder.mutate(); }} vazgec={() => { onayYaz(false); }}>
        <p>{`${turAdi} ${kime.trim()} adresine gönderilsin mi?`}</p>
        {kimeFarkli && <p className="sa-belge-eposta-kime-uyari" role="note">{`Bu adres firma kartındakinden (${h.kime ?? ''}) farklı.`}</p>}
      </OnayPenceresi>
    </>
  );
}

// Teklif tablosundaki eski taslağın "Hatırlatma metni" seçeneği (4442) bu pencerede: cevabı beklenen firmaya ikinci yazı.
const HATIRLATMA = 'Hatırlatma: ';
export const hatirlatmaMi = (konu: string): boolean => konu.startsWith(HATIRLATMA);
export function hatirlatmaYazisi(konu: string, metin: string, ilk: string): { konu: string; metin: string } {
  const tarih = new Date(ilk).toLocaleDateString('tr-TR');
  return { konu: `${HATIRLATMA}${konu}`.slice(0, BELGE_KONU_EN_UZUN), metin: `${tarih} tarihinde gönderdiğimiz teklif talebimize cevabınızı bekliyoruz.\n\n${metin}`.slice(0, BELGE_GONDERIM_METIN_EN_UZUN) };
}

interface OnizlemeEki { ad: string; boyut: number; not: string | null; belge: boolean }
/** Firmanın göreceği e-posta: üst bilgi, metin ve ekler; yalnız gösterir, gönderim Gönder'le. */
function EpostaOnizlemesi({ gonderen, kime, cc, konu, metin, ekler, toplam, onizle, bekliyor }: {
  gonderen: string; kime: string | null; cc: readonly string[]; konu: string; metin: string; ekler: readonly OnizlemeEki[]; toplam: number;
  onizle: (() => void) | null; bekliyor: boolean;
}) {
  return (
    <article className="sa-eposta-oniz" aria-label="E-postanın ön izlemesi">
      <header className="sa-eposta-oniz-bas">
        <h3 className="sa-eposta-oniz-konu">{konu.trim() || '(Konu yok)'}</h3>
        <dl className="sa-eposta-oniz-kim">
          <dt>Kimden</dt><dd>{gonderen}</dd>
          <dt>Kime</dt><dd>{kime ?? 'Kime yazılmadı'}</dd>
          {cc.length > 0 && <><dt>CC</dt><dd>{cc.join(', ')}</dd></>}
        </dl>
      </header>
      <div className="sa-eposta-oniz-metin">{metin}</div>
      <footer className="sa-eposta-oniz-ekler">
        <p className="sa-eposta-oniz-ek-baslik">{`${String(ekler.length)} ek · ${boyutMetni(toplam)}`}</p>
        <ul aria-label="Ekler">
          {ekler.map((e) => (
            <li key={`${e.ad}:${String(e.boyut)}`} className="sa-eposta-oniz-ek">
              <Simge ad="file" />
              <span className="sa-eposta-oniz-ek-ad">{e.ad}<small>{e.not ? `${boyutMetni(e.boyut)}, ${e.not}` : boyutMetni(e.boyut)}</small></span>
              {e.belge && onizle && <Dugme simge="eye" disabled={bekliyor} onClick={onizle} aria-label={`${e.ad} önizle`}>Önizle</Dugme>}
            </li>
          ))}
        </ul>
      </footer>
    </article>
  );
}

function Gecmis({ gecmis }: { gecmis: UseQueryResult<BelgeEpostasiGecmisiCevabi> }) {
  return (
    <section className="sa-belge-eposta-gecmis" aria-label="Gönderim geçmişi">
      <h3>Gönderim geçmişi</h3>
      {!gecmis.data ? <DurumKutusu durum={gecmis.isError ? 'hata' : 'yukleniyor'} hata={gecmis.error} yenile={() => { void gecmis.refetch(); }} />
        : gecmis.data.gonderimler.length === 0 ? <p className="sa-belge-eposta-bos">Bu belge bu firmaya henüz gönderilmedi.</p>
          : (
            <ul>
              {gecmis.data.gonderimler.map((g) => (
                <li key={g.id}>
                  <Rozet ton={DURUM[g.durum].ton}>{DURUM[g.durum].metin}</Rozet>
                  <span>{`${zaman(g.zaman)}, ${g.kisi}: ${g.belgeNo} ${g.kime} adresine, ${String(g.ekler.length)} ek`}{g.cc.length > 0 ? `, CC ${g.cc.join(', ')}` : ''}</span>
                  {g.neden && <small>{g.neden}</small>}
                </li>
              ))}
            </ul>
          )}
    </section>
  );
}
