import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BELGE_EK_TOPLAM_EN_COK, BELGE_GONDERIM_METIN_EN_UZUN, BELGE_KONU_EN_UZUN, BELGE_PDF_ADLARI, BELGE_TURU_ADLARI, type BelgeTuru,
} from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { BelgeGonderimSatiri, PostaHesabimCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import type { BelgeEpostasiGecmisiCevabi, BelgeEpostasiGonderGovdesi, BelgeEpostasiHazirligiCevabi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Pencere, Rozet, useBildirim } from '../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle } from '../../../ortak/veri/dosya-aktarimi.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../../ortak/veri/istek-kimligi.ts';
import './belge-epostasi.css';

// 4425 E6: belgeyi (Teklif Talep Formu, Sipariş Emri) kişinin kendi hesabıyla tedarikçiye gönderme penceresi. Kime yalnız firma
// kartındaki adrestir (sunucu çözer, burada yazılmaz); belge PDF'i her gönderimde sunucuda kayıttan üretilir. Gönderim kuyruğa girer,
// sonucu Gönderim geçmişi'nde görünür; gönderilemeyen için pencere yeniden gönderilir.
export interface BelgeEpostasiIstegi { tur: BelgeTuru; talepId: string; firmaId: number; firma: string }

const anahtar = (i: BelgeEpostasiIstegi, ek: 'hazirlik' | 'gecmis') => ['satin-alma', 'belge-epostasi', i.tur, i.talepId, i.firmaId, ek] as const;
const yolu = (i: BelgeEpostasiIstegi) => `/satin-alma-talepleri/${encodeURIComponent(i.talepId)}/belge-epostasi/${i.tur}`;
const DURUM: Record<BelgeGonderimSatiri['durum'], { metin: string; ton: 'bilgi' | 'tamam' | 'hata' }> = {
  bekliyor: { metin: 'Sırada', ton: 'bilgi' }, gonderildi: { metin: 'Gönderildi', ton: 'tamam' }, gonderilemedi: { metin: 'Gönderilemedi', ton: 'hata' },
};
const YUKLEME_KABUL = '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,application/pdf,image/png,image/jpeg';
export const boyutMetni = (b: number) => (b < 1024 * 1024 ? `${String(Math.max(1, Math.round(b / 1024)))} KB` : `${(b / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`);
const zaman = (z: string) => new Date(z).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
const ccListesi = (m: string) => m.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

/** E-posta düğmesi yalnız satın almayı yazana ve belge e-postası açıkken görünür (kapalıyken eski yol: yazdır ve kendi programından gönder). */
export function useBelgeEpostasiAcik(): boolean {
  const { data: kullanici } = useOturum();
  const yazar = kullanici?.islemler.includes('satin-alma.yaz') ?? false;
  const durum = useQuery({
    queryKey: ['satin-alma', 'belge-epostasi', 'durum'] as const, enabled: yazar, staleTime: 60_000,
    queryFn: () => api.get<PostaHesabimCevabi>('/bildirimler/posta-hesabim'),
  });
  return yazar && durum.data?.ozellik.acik === true;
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
  if (!hazirlik.data) return <DurumKutusu durum={hazirlik.isError ? 'hata' : 'yukleniyor'} hata={hazirlik.error} yenile={() => { void hazirlik.refetch(); }} />;
  return (
    <div className="sa-belge-eposta">
      <Form istek={istek} h={hazirlik.data} kapat={kapat} />
      <Gecmis istek={istek} />
    </div>
  );
}

interface Yuklenen { ozet: string; ad: string; boyut: number }

function Form({ istek, h, kapat }: { istek: BelgeEpostasiIstegi; h: BelgeEpostasiHazirligiCevabi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [cc, ccYaz] = useState(h.cc.join(', '));
  const [konu, konuYaz] = useState(h.konu);
  const [metin, metinYaz] = useState(h.metin);
  const [sablonEkleri, sablonEkleriYaz] = useState<Set<string>>(() => new Set(h.sablonEkleri.map((e) => e.ozet)));
  const [talepDosyalari, talepDosyalariYaz] = useState<Set<string>>(() => new Set());
  const [yuklenenler, yuklenenlerYaz] = useState<Yuklenen[]>([]);
  const [oran, oranYaz] = useState<number | null>(null);
  // Sonucu bilinmeyen gönderim (ağ, zaman aşımı, 5xx) aynı kimlikle yinelenir; sunucu reddederse ya da gönderim girerse yeni kimlik.
  const kimlik = useRef<string | null>(null);
  const turAdi = BELGE_TURU_ADLARI[istek.tur];

  const toplam = (h.belge?.boyut ?? 0)
    + h.sablonEkleri.filter((e) => sablonEkleri.has(e.ozet)).reduce((t, e) => t + e.boyut, 0)
    + h.talepDosyalari.filter((e) => talepDosyalari.has(e.ozet)).reduce((t, e) => t + e.boyut, 0)
    + yuklenenler.reduce((t, e) => t + e.boyut, 0);
  const asim = toplam > BELGE_EK_TOPLAM_EN_COK;
  const engel = h.engel ?? (asim ? `Eklerin toplamı ${boyutMetni(toplam)}; en çok ${boyutMetni(BELGE_EK_TOPLAM_EN_COK)} gönderilir.` : null);

  const gonder = useMutation({
    mutationFn: () => {
      kimlik.current ??= yeniIstekKimligi();
      const govde = {
        firmaId: istek.firmaId, surum: h.surum, cc: ccListesi(cc), konu, metin, sablonEkleri: [...sablonEkleri], talepDosyalari: [...talepDosyalari],
        yuklenenler: yuklenenler.map(({ ozet, ad }) => ({ ozet, ad })),
      } satisfies BelgeEpostasiGonderGovdesi;
      return tekrarKorumaliGonder(
        (d) => api.post<BelgeEpostasiGecmisiCevabi>(`${yolu(istek)}/gonder`, govde, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }),
        { istekKimligi: kimlik.current, zamanAsimiMs: 30_000 },
      );
    },
    onSuccess: (c) => {
      kimlik.current = null;
      istemci.setQueryData(anahtar(istek, 'gecmis'), c);
      yuklenenlerYaz([]);
      bildir('tamam', `${turAdi} ${istek.firma} için gönderim sırasına alındı.`);
    },
    onError: (e) => {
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
  const formKimligi = `belge-eposta-${istek.tur}`;
  const sunmak = (e: FormEvent) => { e.preventDefault(); if (engel === null) gonder.mutate(); };
  return (
    <>
      {engel !== null && <p className="sa-belge-eposta-engel" role="note">{engel}</p>}
      <form id={formKimligi} className="sa-belge-eposta-form" onSubmit={sunmak}>
        <dl className="sa-belge-eposta-kime">
          <dt>Gönderen</dt><dd>{h.hesapVar ? 'Kendi e-posta hesabınız' : 'Hesap yok'}</dd>
          <dt>Kime</dt><dd>{h.kime ?? 'Firma kartında e-posta yok'}<small>Firma kartındaki adres; burada değiştirilmez.</small></dd>
        </dl>
        <Girdi etiket="CC" value={cc} onChange={(e) => { ccYaz(e.target.value); }}
          ipucu={h.alanAdlari.length === 0 ? 'Şirket alan adı tanımlı değil; CC eklenemez.' : `Yalnız şirket adresleri (${h.alanAdlari.join(', ')}); virgülle ayırın.`} />
        <Girdi etiket="Konu" value={konu} required maxLength={BELGE_KONU_EN_UZUN} onChange={(e) => { konuYaz(e.target.value); }} />
        <CokSatir etiket="Metin" rows={8} value={metin} maxLength={BELGE_GONDERIM_METIN_EN_UZUN} onChange={(e) => { metinYaz(e.target.value); }} />
        <fieldset className="sa-belge-eposta-ekler" disabled={oran !== null || gonder.isPending}>
          <legend>Ekler</legend>
          <IsaretKutusu etiket={h.belge ? `${h.belge.ad} (${boyutMetni(h.belge.boyut)})` : `${BELGE_PDF_ADLARI[istek.tur]} PDF'i`} checked disabled readOnly />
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
      <div className="sa-belge-eposta-eylemler">
        <Dugme onClick={kapat}>Kapat</Dugme>
        <Dugme tur="birincil" simge="mail" type="submit" form={formKimligi} disabled={engel !== null || oran !== null} yukleniyor={gonder.isPending}>Gönder</Dugme>
      </div>
    </>
  );
}

function Gecmis({ istek }: { istek: BelgeEpostasiIstegi }) {
  const gecmis = useQuery({
    queryKey: anahtar(istek, 'gecmis'),
    queryFn: () => api.get<BelgeEpostasiGecmisiCevabi>(`${yolu(istek)}/gecmis?firmaId=${String(istek.firmaId)}`),
    // Sıradaki gönderim iş sırasıyla sonuçlanır; pencere açıkken sonucu görünsün.
    refetchInterval: (q) => (q.state.data?.gonderimler.some((g) => g.durum === 'bekliyor') ? 5000 : false),
  });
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
