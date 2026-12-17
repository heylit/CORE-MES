import type { TeklifFormuMetinleri, TeklifFormuTaslagi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { CokSatir, Dugme, Girdi } from '../../../ortak/arayuz/index.ts';
import { TeklifFormuDuzenle, teklifDetayiDuzenlenir } from './TeklifFormuDuzenle.tsx';

// 4551 (kullanıcı 17.12 05:07Z madde 2): Teklif Talep Formu'nun yan paneli. Bölümler kâğıttaki sırayla durur ve kâğıtla aynı kaydırma
// kabındadır (paralel kayar); her değişiklik kâğıda kısa bir beklemeyle yansır. Genel (firmasız) ve firmalı formda aynıdır.
// kayit 'talep' (öneri A): metinler bu talep için saklanır, "Ayardaki metne dön" ayarı geri getirir. 'baski' (B): yalnız bu baskı içindir.
export type TeklifFormuKaydi = 'talep' | 'baski';

interface Ozellikler {
  metinler: TeklifFormuMetinleri | null;
  taslak: TeklifFormuTaslagi;
  degistir: (x: TeklifFormuTaslagi) => void;
  ayaraDon: () => void;
  formTalepId: string | null;
  firmaId: number | null;
  kalemlerKaydedildi: () => void;
  kayit: TeklifFormuKaydi;
}

const satirlar = (m: string): string[] => m.split('\n');

export function TeklifFormuPaneli({ metinler, taslak, degistir, ayaraDon, formTalepId, firmaId, kalemlerKaydedildi, kayit }: Ozellikler) {
  if (metinler === null) return <section className="sa-belge-panel" aria-label="Formu düzenle" aria-busy="true"><p className="sa-belge-duzenle-not">Form okunuyor…</p></section>;
  const d = { ...metinler, ...taslak };
  const sartlar = (taslak.genelSartlar ?? metinler.genelSartlar).join('\n');
  const kalemli = formTalepId !== null && teklifDetayiDuzenlenir(formTalepId);
  const degisti = Object.keys(taslak).length > 0;
  return (
    <section className="sa-belge-panel" aria-label="Formu düzenle">
      <h3 className="sa-belge-duzenle-baslik">Formu düzenle</h3>
      <p className="sa-belge-duzenle-not">
        {kayit === 'talep'
          ? 'Değişiklik yandaki kâğıda yansır; bu talep için saklanır, e-postayla giden PDF de bununla basılır. Ayar değişmez.'
          : 'Değişiklik yandaki kâğıda ve bu baskıya yansır; pencere kapanınca ayardaki metne döner.'}
      </p>
      <div className="sa-belge-panel-bolum">
        <h4>Son teklif tarihi</h4>
        <Girdi etiket="Son teklif tarihi" type="date" value={d.sonTarih} onChange={(e) => { degistir({ sonTarih: e.target.value }); }} />
      </div>
      <div className="sa-belge-panel-bolum">
        <h4>Giriş</h4>
        <CokSatir etiket="Giriş metni" rows={4} maxLength={1000} value={d.giris} ipucu="{YETKILI}, {SON_TARIH}, {IHTIYAC} basılırken doldurulur."
          onChange={(e) => { degistir({ giris: e.target.value }); }} />
      </div>
      {kalemli && formTalepId !== null && (
        <div className="sa-belge-panel-bolum">
          <h4>Kalemler</h4>
          <TeklifFormuDuzenle gomulu talepId={formTalepId} firmaId={firmaId} formuGoster={() => undefined} kaydedildi={kalemlerKaydedildi} />
        </div>
      )}
      <div className="sa-belge-panel-bolum">
        <h4>Tablo altı</h4>
        <CokSatir etiket="Kapanış metni" rows={3} maxLength={1000} value={d.kapanis} onChange={(e) => { degistir({ kapanis: e.target.value }); }} />
        <Girdi etiket="Alt not" maxLength={200} value={d.alt} onChange={(e) => { degistir({ alt: e.target.value }); }} />
      </div>
      <div className="sa-belge-panel-bolum">
        <h4>Genel şartlar</h4>
        <CokSatir etiket="Genel şartlar (her satır bir şart)" rows={5} value={sartlar}
          onChange={(e) => { degistir({ genelSartlar: satirlar(e.target.value).slice(0, 10) }); }} />
      </div>
      <div className="sa-belge-duzenle-eylem">
        <Dugme simge="rotate" disabled={!degisti} onClick={ayaraDon}>Ayardaki metne dön</Dugme>
        {kayit === 'talep' && <Dugme tur="birincil" simge="check" disabled={!degisti}>Bu talep için kaydet</Dugme>}
      </div>
    </section>
  );
}
