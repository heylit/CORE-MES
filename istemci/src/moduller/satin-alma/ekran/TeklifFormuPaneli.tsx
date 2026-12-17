import { useCallback, useState } from 'react';
import type { TeklifFormuKaydetYazimi, TeklifFormuMetinleri, TeklifFormuTaslagi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { CokSatir, Dugme, Girdi } from '../../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../../ortak/veri/api.ts';
import { S, yenile } from '../merkez/store.ts';
import { toast } from '../merkez/ui.ts';
import { SURE } from '../talep/ortak.ts';
import { TeklifFormuDuzenle, teklifKalemleriVar, type KalemKaydi } from './TeklifFormuDuzenle.tsx';

// 4551 a (kullanıcı 17.12 05:07Z madde 2, kart 08:05Z): Teklif Talep Formu'nun yan paneli. Bölümler kâğıttaki sırayla durur ve kâğıtla
// aynı kaydırma kabındadır (paralel kayar); her değişiklik kâğıda kısa bir beklemeyle yansır. Genel (firmasız) ve firmalı formda aynıdır.
// Tek "Kaydet" panelin bütün değişikliğini (kalemler dahil) bu talep için saklar; e-postayla giden PDF de bununla basılır, ayar değişmez.
// "Ayardaki metne dön" metinleri ayardakine getirir; kaydedince talepte boş kalır (ayar değişirse talep de izler).
export interface PanelFormu { metinler: TeklifFormuMetinleri; ayar: Omit<TeklifFormuMetinleri, 'sonTarih'>; formSurum: number | null }

interface Ozellikler {
  form: PanelFormu | null;
  taslak: TeklifFormuTaslagi;
  degistir: (x: TeklifFormuTaslagi) => void;
  talepId: string;
  formTalepId: string | null;
  firmaId: number | null;
  kaydedildi: () => void;
  kilitli: boolean;
}

const satirlar = (m: string): string[] => m.split('\n');
const sartlarAyni = (a: readonly string[], b: readonly string[]) => JSON.stringify(a.map((x) => x.trim()).filter(Boolean)) === JSON.stringify(b);

export function TeklifFormuPaneli({ form, taslak, degistir, talepId, formTalepId, firmaId, kaydedildi, kilitli }: Ozellikler) {
  const [kalem, kalemYaz] = useState<KalemKaydi | null>(null);
  const kalemBildir = useCallback((k: KalemKaydi | null) => { kalemYaz(k); }, []);
  const [bekliyor, bekliyorYaz] = useState(false);
  const [sonKayit, sonKayitYaz] = useState<'tamam' | 'hata' | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  if (form === null) return <section className="sa-belge-panel" aria-label="Formu düzenle" aria-busy="true"><p className="sa-belge-duzenle-not">Form okunuyor…</p></section>;
  const { metinler, ayar } = form;
  const d = { ...metinler, ...taslak };
  const sartlarMetni = (taslak.genelSartlar ?? metinler.genelSartlar).join('\n');
  const kalemli = formTalepId !== null && teklifKalemleriVar(formTalepId);
  const metinDegisti = Object.keys(taslak).length > 0;
  const ayardanFarkli = d.giris !== ayar.giris || d.kapanis !== ayar.kapanis || d.alt !== ayar.alt || !sartlarAyni(d.genelSartlar, ayar.genelSartlar);
  const kaydedilecek = (metinDegisti ? 1 : 0) + (kalem?.degisen ?? 0);
  const degistirVeSifirla = (x: TeklifFormuTaslagi) => { sonKayitYaz(null); degistir(x); };
  const kaydet = async () => {
    bekliyorYaz(true);
    hataYaz(null);
    try {
      const kalemOk = kalem ? await kalem.kaydet() : true;
      if (!kalemOk) throw new Error('Kalem bilgisi kaydedilemedi.');
      if (metinDegisti) {
        const govde: TeklifFormuKaydetYazimi = {
          firmaId, formSurum: form.formSurum, giris: d.giris, kapanis: d.kapanis, alt: d.alt,
          genelSartlar: d.genelSartlar.map((x) => x.trim()).filter(Boolean),
          ...(taslak.sonTarih !== undefined ? { sonTarih: taslak.sonTarih || null } : {}),
        };
        await api.post(`/satin-alma-talepleri/${encodeURIComponent(talepId)}/teklif-formu`, govde, SURE);
        // Firmalı formun son tarihi teklif isteğindedir: talep merkezde açıksa yeni hâli alınır.
        if (taslak.sonTarih !== undefined && firmaId !== null && S.requests[talepId]) await yenile();
      }
      sonKayitYaz('tamam');
      kaydedildi();
      toast('Form bu talep için kaydedildi; e-postayla giden PDF de bununla basılır.');
    } catch (h) {
      sonKayitYaz('hata');
      hataYaz(h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : h instanceof Error ? h.message : 'Kaydedilemedi.');
    } finally {
      bekliyorYaz(false);
    }
  };
  const ayaraDon = () => {
    degistir({ giris: ayar.giris, kapanis: ayar.kapanis, alt: ayar.alt, genelSartlar: [...ayar.genelSartlar] });
    sonKayitYaz(null);
  };
  // Hata, kaydedilmemiş değişiklikten önce söylenir: değişiklik durur, kişi nedenini görür.
  const durum = kilitli ? 'Talep onayda ya da siparişte: form değişmez, yalnız basılır.'
    : sonKayit === 'hata' ? `Kaydedilemedi: ${hata ?? 'yeniden deneyin.'}`
      : kaydedilecek > 0 ? 'Kaydedilmemiş değişiklik var; kâğıt yazılanı gösteriyor.'
        : sonKayit === 'tamam' ? 'Kaydedildi.'
          : 'Değişiklik yandaki kâğıda yansır; Kaydet bu talep için saklar. Ayar değişmez.';
  return (
    <section className="sa-belge-panel" aria-label="Formu düzenle">
      <h3 className="sa-belge-duzenle-baslik">Formu düzenle</h3>
      <p className="sa-belge-panel-durum" role="status" data-durum={kilitli ? 'kilitli' : sonKayit === 'hata' ? 'hata' : kaydedilecek > 0 ? 'degisti' : sonKayit ?? 'bos'}>{durum}</p>
      <fieldset className="sa-belge-panel-alanlar" disabled={kilitli}>
        <div className="sa-belge-panel-bolum">
          <h4>Son teklif tarihi</h4>
          <Girdi etiket={firmaId === null ? 'Son teklif tarihi (genel form)' : 'Son teklif tarihi (bu tedarikçi)'} type="date" value={d.sonTarih}
            onChange={(e) => { degistirVeSifirla({ sonTarih: e.target.value }); }} />
        </div>
        <div className="sa-belge-panel-bolum">
          <h4>Giriş</h4>
          <CokSatir etiket="Giriş metni" rows={4} maxLength={1000} value={d.giris} ipucu="{YETKILI}, {SON_TARIH}, {IHTIYAC} basılırken doldurulur."
            onChange={(e) => { degistirVeSifirla({ giris: e.target.value }); }} />
        </div>
        {kalemli && formTalepId !== null && (
          <div className="sa-belge-panel-bolum">
            <h4>Kalemler</h4>
            <TeklifFormuDuzenle gomulu talepId={formTalepId} firmaId={firmaId} formuGoster={() => undefined} kayitBildir={kalemBildir} />
          </div>
        )}
        <div className="sa-belge-panel-bolum">
          <h4>Tablo altı</h4>
          <CokSatir etiket="Kapanış metni" rows={3} maxLength={1000} value={d.kapanis} onChange={(e) => { degistirVeSifirla({ kapanis: e.target.value }); }} />
          <Girdi etiket="Alt not" maxLength={200} value={d.alt} onChange={(e) => { degistirVeSifirla({ alt: e.target.value }); }} />
        </div>
        <div className="sa-belge-panel-bolum">
          <h4>Genel şartlar</h4>
          <CokSatir etiket="Genel şartlar (her satır bir şart)" rows={5} value={sartlarMetni}
            onChange={(e) => { degistirVeSifirla({ genelSartlar: satirlar(e.target.value).slice(0, 10) }); }} />
        </div>
      </fieldset>
      {!kilitli && (
        <div className="sa-belge-duzenle-eylem">
          <Dugme simge="rotate" disabled={!ayardanFarkli} onClick={ayaraDon}>Ayardaki metne dön</Dugme>
          <Dugme tur="birincil" simge="check" yukleniyor={bekliyor} disabled={bekliyor || kaydedilecek === 0} onClick={() => { void kaydet(); }}>Kaydet</Dugme>
        </div>
      )}
    </section>
  );
}
